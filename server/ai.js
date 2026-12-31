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
const { towerCombinations } = require('./combinations');

// Unique tactical AI personality per faction
const AI_FACTION_PROFILES = {
  human:    { towerChance: 0.52, maxTowers: 7, comboChance: 0.55, legBonus: 0.02, preferOuter: 0.35 },
  plant:    { towerChance: 0.58, maxTowers: 8, comboChance: 0.60, legBonus: 0.00, preferOuter: 0.40 },
  zombie:   { towerChance: 0.38, maxTowers: 5, comboChance: 0.45, legBonus: 0.02, preferOuter: 0.42 },
  robot:    { towerChance: 0.50, maxTowers: 7, comboChance: 0.58, legBonus: 0.06, preferOuter: 0.32 },
  worm:     { towerChance: 0.36, maxTowers: 5, comboChance: 0.48, legBonus: 0.04, preferOuter: 0.46 },
  military: { towerChance: 0.56, maxTowers: 7, comboChance: 0.55, legBonus: 0.04, preferOuter: 0.34 },
  shinobi:  { towerChance: 0.44, maxTowers: 6, comboChance: 0.52, legBonus: 0.05, preferOuter: 0.48 },
  pirate:   { towerChance: 0.50, maxTowers: 6, comboChance: 0.55, legBonus: 0.06, preferOuter: 0.38 },
};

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

// Actively look for a partner Tower Combination cell to complete!
function findTowerComboPlan(gs, team, faction, affordable) {
  const recipes = towerCombinations.filter((c) => c.faction === faction);
  if (!recipes.length) return null;
  const ownTowers = gs.units.filter((u) => u.team === team && u.mode === 'tower' && u.hp > 0);
  if (!ownTowers.length) return null;
  const towerCols = team === 1 ? [0, 1, 2, 3] : [16, 17, 18, 19];
  const isOccupied = (r, c) => ownTowers.some((u) => u.row === r && Math.round(u.col) === c);

  for (const rec of recipes) {
    for (const anchor of ownTowers) {
      if (!rec.units.includes(anchor.mobId)) continue;
      // Pick the first missing partner unit that is affordable
      const missing = rec.units.filter((uid) => uid !== anchor.mobId);
      const partnerId = missing.find((uid) => affordable.some((m) => m.id === uid));
      if (!partnerId) continue;

      const ar = anchor.row;
      const ac = Math.round(anchor.col);
      let candidates = [];
      if (rec.pattern === 'vertical') {
        candidates = [[ar - 1, ac], [ar + 1, ac]];
      } else if (rec.pattern === 'horizontal' || rec.pattern === 'line3') {
        candidates = [[ar, ac - 1], [ar, ac + 1], [ar - 1, ac], [ar + 1, ac]];
      } else if (rec.pattern === 'diagonal') {
        candidates = [[ar - 1, ac - 1], [ar - 1, ac + 1], [ar + 1, ac - 1], [ar + 1, ac + 1]];
      } else if (rec.pattern === 'gap2') {
        candidates = [[ar, ac - 2], [ar, ac + 2], [ar, ac - 3], [ar, ac + 3]];
      } else {
        candidates = [[ar - 1, ac], [ar + 1, ac], [ar, ac - 1], [ar, ac + 1]];
      }
      const valid = candidates.find(([r, c]) => r >= 0 && r < ROWS && towerCols.includes(c) && !isOccupied(r, c));
      if (valid) {
        const mob = affordable.find((m) => m.id === partnerId);
        if (mob) return { mob, row: valid[0], col: valid[1] };
      }
    }
  }
  return null;
}

function runAiTurn(room, roomEmit) {
  const gs = room.gameState;
  const levelKey = room.matchSettings.aiLevel;
  if (!levelKey || room.players[2] || gs.status !== 'playing') return;
  const cfg = AI_LEVELS[levelKey];
  if (!cfg) return;

  const team = 2;
  const aiFaction = room.factions?.[team] || 'zombie';
  const fProf = AI_FACTION_PROFILES[aiFaction] || AI_FACTION_PROFILES.human;
  const uinfo = getTeamFactionCounts(room, team);
  const p1Units = gs.units.filter((u) => u.team === 1 && u.hp > 0);
  const arena = room.arena || 'general';
  const starterPts = Number(room.matchSettings.starterPoints || 700);

  // 1. Ultimate Decision (now covers ALL 7 factions: plant, robot, zombie, human, worm, military, shinobi + custom!)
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
      } else if ((f === 'robot' || f === 'worm') && p1Units.length > 0) {
        const threat = [...p1Units].sort((a, b) => b.col - a.col)[0];
        triggerFactionUlt(room, team, f, threat.row, Math.round(threat.col), roomEmit);
        return;
      } else if (f === 'zombie' && p1Counts[bestEnemyRow] >= 2) {
        triggerFactionUlt(room, team, f, bestEnemyRow, null, roomEmit);
        return;
      } else if (f === 'human') {
        triggerFactionUlt(room, team, f, bestEnemyRow, null, roomEmit);
        return;
      } else if (f === 'military' || f === 'shinobi') {
        // Trigger Military/Shinobi Faction Ult when enemies cluster or team has momentum
        if (p1Counts[bestEnemyRow] >= 1) {
          triggerFactionUlt(room, team, f, bestEnemyRow, null, roomEmit);
          return;
        }
      } else if (p1Counts[bestEnemyRow] >= 1) {
        // Any future custom faction added via Admin Builder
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

  // 2. Balanced Lane Selection (monitors threat, protects flanks B1/B5, captures chests, balances own presence!)
  const ownLaneCounts = [0, 0, 0, 0, 0];
  for (const u of gs.units) {
    if (u.team === team && u.hp > 0) ownLaneCounts[u.row]++;
  }
  let row = Math.floor(Math.random() * ROWS);
  let dominantEnemyFaction = null;
  if (Math.random() < cfg.smartLane) {
    let bestScore = -999;
    let chosenRow = -1;
    let threatUnit = null;
    for (let r = 0; r < ROWS; r++) {
      const rEnemies = p1Units.filter((u) => u.row === r);
      const maxCol = rEnemies.length ? Math.max(...rEnemies.map((u) => u.col)) : -1;
      // Score balances urgency + flank protection (B1=0, B5=4 get slight defense boost if empty) + avoids stacking 1 lane
      let score = rEnemies.length > 0 ? maxCol * 1.4 + rEnemies.length * 1.2 - ownLaneCounts[r] * 1.6 : -ownLaneCounts[r] * 1.2;
      if (r === 0 || r === 4) {
        if (rEnemies.length > 0 && ownLaneCounts[r] === 0) score += 2.6;
        else if (Math.random() < fProf.preferOuter) score += 0.8;
      }
      if (score > bestScore) {
        bestScore = score;
        chosenRow = r;
        threatUnit = rEnemies.sort((a, b) => b.col - a.col)[0] || null;
      }
    }
    if (chosenRow !== -1 && (bestScore > 0 || gs.chests.length === 0)) {
      row = chosenRow;
      dominantEnemyFaction = threatUnit?.faction || null;
    } else if (gs.chests.length > 0 && Math.random() < 0.65) {
      row = gs.chests[0].row;
    }
  }

  // 3. Mode Selection (Faction personality + Arena + Resource awareness!)
  const ownTowers = gs.units.filter((u) => u.team === team && u.mode === 'tower' && u.hp > 0);
  let towerChance = fProf.towerChance;
  if (arena === 'human') towerChance += 0.12;        // Shield -10% in tower zone!
  if (arena === 'volcano') towerChance -= 0.08;      // Push aggressively through center!
  if (starterPts <= 350) towerChance += 0.05;        // Conserve HP/resources on Veteran!
  const maxTowers = levelKey === 'master' ? Math.min(10, fProf.maxTowers + 2) : fProf.maxTowers;
  const wantTower = ownTowers.length < maxTowers && Math.random() < towerChance;
  const mode = wantTower ? 'tower' : 'walker';

  const isFactionMode = room.matchSettings.deckMode === 'faction';
  const aliveLegs = uinfo.legCount;

  const affordable = mobs.filter((m) => {
    if (isFactionMode && m.faction !== aiFaction) return false;
    if ((gs.cooldowns[team][m.id] || 0) > 0) return false;
    return gs.points[team] >= computeUnitStats(m, mode, aliveLegs).cost;
  });
  if (affordable.length === 0) return;

  // 4. Arena-aware & Counter-pick Mob Pool
  let pool = affordable;
  if (arena === 'toxic_swamp') {
    const agile = affordable.filter((m) => !(Array.isArray(m.tags) && m.tags.includes('heavy')));
    if (agile.length >= 2 && Math.random() < 0.55) pool = agile;
  }
  if (!isFactionMode && dominantEnemyFaction && Math.random() < cfg.counterPick) {
    const counterF = getCounterFactionFor(dominantEnemyFaction);
    const counters = pool.filter((m) => m.faction === counterF);
    if (counters.length > 0) pool = counters;
  }

  let chosen = null;
  let spawnCol = COLS - 1;

  // 5. Active Tower Combination Assembly (scaled by difficulty & faction personality!)
  const diffComboMult = levelKey === 'master' ? 1.15 : levelKey === 'hard' ? 1.0 : levelKey === 'normal' ? 0.7 : 0.35;
  if (mode === 'tower' && Math.random() < fProf.comboChance * diffComboMult) {
    const plan = findTowerComboPlan(gs, team, aiFaction, affordable);
    if (plan) {
      chosen = plan.mob;
      row = plan.row;
      spawnCol = plan.col;
    }
  }

  // 6. Standard Choice (Legendary scaled by Resource Awal + personality)
  if (!chosen) {
    const resLegMult = starterPts >= 1200 ? 1.15 : starterPts <= 350 ? 0.75 : 1.0;
    const effLegChance = Math.min(0.85, (cfg.legChance + fProf.legBonus) * resLegMult);
    const legendaries = pool.filter((m) => m.rarity === 'legendary');
    if (legendaries.length > 0 && Math.random() < effLegChance) {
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

    if (mode === 'tower') {
      const isFront = chosen.range_type === 'melee' || chosen.range_type === 'short';
      const order = isFront ? [16, 17, 18, 19] : [19, 18, 17, 16];
      const candidates = order.filter(
        (c) => !gs.units.some((u) => u.mode === 'tower' && u.row === row && Math.round(u.col) === c)
      );
      if (candidates.length === 0) return;
      spawnCol = candidates[0];
    }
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
