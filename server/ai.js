const {
  ROWS,
  COLS,
  AI_LEVELS,
  FACTION_BEATS,
  mobs,
} = require('./constants');
const { getAiProfile } = require('./storage');
const { computeUnitStats, getTeamFactionCounts } = require('./combat');
const { triggerBombUlt, triggerFactionUlt, triggerLegendaryUlt } = require('./ultimates');

function getCounterFactionFor(targetFaction) {
  for (const [atk, def] of Object.entries(FACTION_BEATS)) {
    if (def === targetFaction) return atk;
  }
  return null;
}

function getLearnedMobWeight(mobId) {
  const aiProfile = getAiProfile();
  const s = aiProfile.mobScores[mobId];
  if (!s || s.uses < 3) return 1.0;
  return 0.6 + (s.wins / s.uses) * 1.4;
}

function runAiTurn(room, roomEmit) {
  const gs = room.gameState;
  const levelKey = room.matchSettings.aiLevel;
  if (!levelKey || room.players[2] || gs.status !== 'playing') return;
  const cfg = AI_LEVELS[levelKey];
  if (!cfg) return;

  const team = 2;
  const uinfo = getTeamFactionCounts(room, team);
  const p1Units = gs.units.filter((u) => u.team === 1 && u.hp > 0);

  if (Math.random() < cfg.ultChance) {
    const p1Counts = [0, 0, 0, 0, 0];
    for (const u of p1Units) p1Counts[u.row]++;
    const bestEnemyRow = p1Counts.indexOf(Math.max(...p1Counts));

    if (uinfo.legCount > 0 && gs.ultCooldowns[team].legendary <= 0 && p1Counts[bestEnemyRow] >= 1) {
      triggerLegendaryUlt(room, team, bestEnemyRow, roomEmit);
      return;
    }
    if (uinfo.readyFactions.length > 0 && gs.ultCooldowns[team].faction <= 0) {
      const f = uinfo.readyFactions[Math.floor(Math.random() * uinfo.readyFactions.length)];
      if (f === 'plant') {
        const wounded = gs.units
          .filter((u) => u.team === team && u.hp > 0 && u.hp < u.maxHp * 0.85)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (wounded) {
          triggerFactionUlt(room, team, f, wounded.row, Math.round(wounded.col), roomEmit);
          return;
        }
      } else if (f === 'robot' && p1Units.length > 0) {
        const threat = [...p1Units].sort((a, b) => b.col - a.col)[0];
        triggerFactionUlt(room, team, f, threat.row, Math.round(threat.col), roomEmit);
        return;
      } else if (f === 'zombie' && p1Counts[bestEnemyRow] >= 2) {
        triggerFactionUlt(room, team, f, bestEnemyRow, null, roomEmit);
        return;
      } else if (f === 'human') {
        triggerFactionUlt(room, team, f, bestEnemyRow, null, roomEmit);
        return;
      }
    }
    if (gs.ultCooldowns[team].bomb <= 0 && p1Counts[bestEnemyRow] >= 2) {
      const rowEnemies = p1Units.filter((u) => u.row === bestEnemyRow);
      const targetCol = Math.round(
        rowEnemies.reduce((sum, u) => sum + u.col, 0) / rowEnemies.length
      );
      triggerBombUlt(room, team, bestEnemyRow, targetCol, roomEmit);
      return;
    }
  }

  let row = Math.floor(Math.random() * ROWS);
  let dominantEnemyFaction = null;
  if (Math.random() < cfg.smartLane) {
    let bestThreat = -1;
    let threatRow = -1;
    let threatUnit = null;
    for (const u of p1Units) {
      if (u.col > bestThreat) {
        bestThreat = u.col;
        threatRow = u.row;
        threatUnit = u;
      }
    }
    if (threatRow !== -1 && bestThreat >= 4) {
      row = threatRow;
      dominantEnemyFaction = threatUnit?.faction || null;
    } else if (gs.chests.length > 0 && Math.random() < 0.65) {
      row = gs.chests[0].row;
    }
  }

  const ownTowers = gs.units.filter((u) => u.team === team && u.mode === 'tower');
  const wantTower = ownTowers.length < (levelKey === 'master' ? 8 : 5) && Math.random() < 0.42;
  const mode = wantTower ? 'tower' : 'walker';

  const isFactionMode = room.matchSettings.deckMode === 'faction';
  const aiFaction = room.factions?.[team] || 'zombie';
  const aliveLegs = uinfo.legCount;

  const affordable = mobs.filter((m) => {
    if (isFactionMode && m.faction !== aiFaction) return false;
    if ((gs.cooldowns[team][m.id] || 0) > 0) return false;
    return gs.points[team] >= computeUnitStats(m, mode, aliveLegs).cost;
  });
  if (affordable.length === 0) return;

  let pool = affordable;
  if (!isFactionMode && dominantEnemyFaction && Math.random() < cfg.counterPick) {
    const counterF = getCounterFactionFor(dominantEnemyFaction);
    const counters = affordable.filter((m) => m.faction === counterF);
    if (counters.length > 0) pool = counters;
  }

  const legendaries = pool.filter((m) => m.rarity === 'legendary');
  let chosen;
  if (legendaries.length > 0 && Math.random() < cfg.legChance) {
    chosen = legendaries[Math.floor(Math.random() * legendaries.length)];
  } else {
    const weights = pool.map((m) => getLearnedMobWeight(m.id));
    const totalW = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * totalW;
    chosen = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) { chosen = pool[i]; break; }
    }
  }

  let spawnCol = COLS - 1;
  if (mode === 'tower') {
    const isFront = chosen.range_type === 'melee' || chosen.range_type === 'short';
    const order = isFront ? [16, 17, 18, 19] : [19, 18, 17, 16];
    const candidates = order.filter(
      (c) => !gs.units.some((u) => u.mode === 'tower' && u.row === row && Math.round(u.col) === c)
    );
    if (candidates.length === 0) return;
    spawnCol = candidates[0];
  }

  const stats = computeUnitStats(chosen, mode, aliveLegs);
  gs.points[team] -= stats.cost;
  gs.cooldowns[team][chosen.id] = stats.spawnCooldown;
  if (gs.stats?.[team]) {
    gs.stats[team].spawns += 1;
    gs.stats[team].byMob[chosen.id] = (gs.stats[team].byMob[chosen.id] || 0) + 1;
    if (gs.stats[team].byFaction[chosen.faction] !== undefined) {
      gs.stats[team].byFaction[chosen.faction] += 1;
    }
  }
  gs.units.push({
    id: room.nextUnitId++,
    team,
    ...stats,
    row,
    col: spawnCol,
    attackTimer: 0,
  });
  room.pendingSpawns.push({
    team,
    mobId: stats.mobId,
    name: stats.name,
    mode: stats.mode,
    isLegendary: stats.isLegendary,
  });
  if (stats.isLegendary) {
    roomEmit(room, 'legendary_spawned', {
      team,
      mobId: stats.mobId,
      name: stats.name,
      faction: stats.faction,
      row,
    });
  }
}

module.exports = {
  getCounterFactionFor,
  getLearnedMobWeight,
  runAiTurn,
};
