const {
  ROWS,
  COLS,
  DT,
  AI_LEVELS,
  ARENA_HAZARDS,
  PASSIVE_INCOME_AMOUNT,
  PASSIVE_INCOME_INTERVAL,
  OVERDRIVE_INCOME_INTERVAL,
  OVERDRIVE_TIME,
  OVERDRIVE_CHEST_INTERVAL,
  COMBO_WINDOW,
  MAX_CHESTS,
  OVERDRIVE_MAX_CHESTS,
  CHEST_MIN_REWARD,
  CHEST_MAX_REWARD,
  CHEST_COLLECT_RADIUS,
  FACTION_ADV_MULT,
  FACTION_DIS_MULT,
  RAID_BOSS_WAVES,
  mobMap,
} = require('./constants');
const { recordMatchResult } = require('./storage');
const {
  getFactionAdvantage,
  computeUnitStats,
  applyOnHitStatuses,
  getTeamDir,
  findClosestTarget,
  canAttackEnemyBase,
  canWalkerAdvance,
} = require('./combat');
const { runAiTurn } = require('./ai');
const { randomChestTimer, broadcastRoomState } = require('./room');

function spawnRaidWave(room, waveCfg, roomEmit) {
  const gs = room.gameState;
  gs.raidWave = waveCfg.wave;
  const bossMob = mobMap.get(waveCfg.fallbackMobId || waveCfg.bossMobId);
  if (!bossMob) return;
  const stats = computeUnitStats(bossMob, 'walker', 0);
  const bossRow = 2;
  gs.units.push({
    id: room.nextUnitId++,
    team: 2,
    ...stats,
    mobId: waveCfg.bossMobId,
    name: waveCfg.bossName,
    maxHp: waveCfg.bossHp,
    hp: waveCfg.bossHp,
    damage: waveCfg.bossDmg,
    maxRange: waveCfg.bossMobId === 'boss_robot_clockwork_leviathan' ? 8 : 3,
    laneSpread: 2,
    moveSpeed: 0.36,
    bounty: 250 * waveCfg.wave,
    isLegendary: true,
    isBoss: true,
    bossSpecialTimer: 6.0,
    row: bossRow,
    col: COLS - 1,
    attackTimer: 0,
  });
  roomEmit(room, 'raid_boss_spawned', {
    wave: waveCfg.wave,
    totalWaves: RAID_BOSS_WAVES.length,
    name: waveCfg.bossName,
    hp: waveCfg.bossHp,
    mobId: waveCfg.bossMobId,
  });
}

function tickBossSpecials(room, roomEmit) {
  const gs = room.gameState;
  const boss = gs.units.find((u) => u.isBoss && u.hp > 0);
  if (!boss) return;

  const hpPct = boss.hp / boss.maxHp;

  // Zombie Boss Enrage (<25% HP)
  if (boss.mobId === 'boss_zombie_grave_behemoth' && hpPct <= 0.25 && boss.statuses) {
    boss.damage = Math.max(boss.damage, 112);
  }
  // Robot Boss Meltdown Protocol (<30% HP): faster advance!
  if (boss.mobId === 'boss_robot_clockwork_leviathan' && hpPct <= 0.30) {
    boss.moveSpeed = 0.62;
  }

  boss.bossSpecialTimer = (boss.bossSpecialTimer ?? 6.0) - DT;
  if (boss.bossSpecialTimer > 0) return;
  boss.bossSpecialTimer = 8.5;

  if (boss.mobId === 'boss_human_king_arthur' && hpPct <= 0.50) {
    // Solar Judgment: blast 2 random lanes!
    const r1 = Math.floor(Math.random() * ROWS);
    const r2 = (r1 + 2) % ROWS;
    const hitUnits = [];
    for (const u of gs.units) {
      if (u.team === 1 && u.hp > 0 && (u.row === r1 || u.row === r2)) {
        u.hp -= 85;
        hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 85 });
      }
    }
    roomEmit(room, 'ult_fx', { type: 'legendary', team: 2, rows: [r1, r2], hitUnits, label: '☀️ SOLAR JUDGMENT!' });
  } else if (boss.mobId === 'boss_plant_worldtree_wyrm' && hpPct <= 0.60) {
    // Photosynthesis Surge: heals per empty lane (cut if burned/frozen!)
    const burnedOrFrozen = boss.statuses && (boss.statuses.burn > 0 || boss.statuses.frozen > 0);
    if (!burnedOrFrozen) {
      let emptyLanes = 0;
      for (let r = 0; r < ROWS; r++) {
        if (!gs.units.some((u) => u.team === 1 && u.hp > 0 && u.row === r)) emptyLanes++;
      }
      if (emptyLanes > 0) {
        const heal = emptyLanes * 65;
        boss.hp = Math.min(boss.maxHp, boss.hp + heal);
        roomEmit(room, 'ult_fx', {
          type: 'faction',
          faction: 'plant',
          team: 2,
          rows: [],
          healedUnits: [{ id: boss.id, row: boss.row, col: Number(boss.col.toFixed(2)), heal }],
          label: `🌿 PHOTOSYNTHESIS (+${heal} HP)!`,
        });
      }
    }
  } else if (boss.mobId === 'boss_zombie_grave_behemoth') {
    // Endless Tide: raise 2 crawlers/shamblers!
    for (const r of [1, 3]) {
      const m = mobMap.get(Math.random() < 0.5 ? 'zombie_crawler' : 'zombie_shambler');
      if (m) {
        const st = computeUnitStats(m, 'walker', 0);
        gs.units.push({ id: room.nextUnitId++, team: 2, ...st, row: r, col: Math.min(COLS - 1, Math.round(boss.col) + 1), attackTimer: 0 });
      }
    }
    roomEmit(room, 'ult_fx', { type: 'faction', faction: 'zombie', team: 2, rows: [1, 3], hitUnits: [], label: '☠️ ENDLESS TIDE!' });
  } else if (boss.mobId === 'boss_robot_clockwork_leviathan' && hpPct <= 0.65) {
    // Overclocked Ion Beam: blast 1 full lane + brief stun!
    const laneCounts = [0, 0, 0, 0, 0];
    for (const u of gs.units) if (u.team === 1 && u.hp > 0) laneCounts[u.row]++;
    const targetRow = laneCounts.indexOf(Math.max(...laneCounts));
    const hitUnits = [];
    for (const u of gs.units) {
      if (u.team === 1 && u.hp > 0 && u.row === targetRow) {
        u.hp -= 110;
        if (u.statuses) u.statuses.stun = Math.max(u.statuses.stun, 1.0);
        hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 110 });
      }
    }
    roomEmit(room, 'ult_fx', { type: 'faction', faction: 'robot', team: 2, rows: [targetRow], hitUnits, label: `⚡ ION BEAM LANE ${targetRow + 1}!` });
  }
}

function tickRaidWaves(room, roomEmit) {
  const gs = room.gameState;
  const aliveBoss = gs.units.some((u) => u.isBoss && u.hp > 0);
  const nextWaveCfg = RAID_BOSS_WAVES[gs.raidWave];

  // Spawn next boss immediately 3.5s after previous boss dies (zero dead air!)
  if (!aliveBoss && nextWaveCfg) {
    gs.raidNextWaveTimer = (gs.raidNextWaveTimer ?? 1.0) - DT;
    if (gs.raidNextWaveTimer <= 0) {
      spawnRaidWave(room, nextWaveCfg, roomEmit);
    }
  }
  const currentWaveCfg = RAID_BOSS_WAVES[Math.max(0, gs.raidWave - 1)];
  if (!currentWaveCfg) return;
  gs.raidMinionTimer -= DT;
  if (gs.raidMinionTimer <= 0) {
    gs.raidMinionTimer = currentWaveCfg.minionInterval;
    const mid = currentWaveCfg.minions[Math.floor(Math.random() * currentWaveCfg.minions.length)];
    const m = mobMap.get(mid);
    if (m) {
      const stats = computeUnitStats(m, 'walker', 0);
      const r = Math.floor(Math.random() * ROWS);
      gs.units.push({
        id: room.nextUnitId++,
        team: 2,
        ...stats,
        row: r,
        col: COLS - 1,
        attackTimer: 0,
      });
    }
  }
}

function tickRoom(io, room) {
  const gs = room.gameState;
  const roomEmit = (r, ev, payload) => io.to(r.code).emit(ev, payload);

  if (gs.status === 'countdown') {
    gs.countdownTimer -= DT;
    const curInt = Math.max(0, Math.ceil(gs.countdownTimer));
    if (curInt !== gs.lastCountdownInt) {
      gs.lastCountdownInt = curInt;
      roomEmit(room, 'countdown', { count: curInt });
    }
    if (gs.countdownTimer <= 0) {
      gs.countdownTimer = 0;
      gs.status = 'playing';
      roomEmit(room, 'countdown', { count: 0 });
    }
    broadcastRoomState(io, room, []);
    return;
  }

  if (gs.status !== 'playing') return;

  gs.tick++;
  gs.elapsed += DT;
  const shots = [];

  const isRaid = room.matchSettings.gameMode === 'raid';

  if (!gs.overdrive && gs.elapsed >= OVERDRIVE_TIME) {
    gs.overdrive = true;
    gs.chestTimer = Math.min(gs.chestTimer, OVERDRIVE_CHEST_INTERVAL);
    roomEmit(room, 'overdrive_started', { elapsed: Math.floor(gs.elapsed) });
  }

  gs.incomeTimer -= DT;
  if (gs.incomeTimer <= 0) {
    gs.points[1] += PASSIVE_INCOME_AMOUNT;
    const aiMult =
      !isRaid && room.matchSettings.aiLevel && !room.players[2]
        ? AI_LEVELS[room.matchSettings.aiLevel].incomeMult
        : 1.0;
    gs.points[2] += Math.round(PASSIVE_INCOME_AMOUNT * aiMult);
    gs.incomeTimer += gs.overdrive ? OVERDRIVE_INCOME_INTERVAL : PASSIVE_INCOME_INTERVAL;
  }

  if (isRaid) {
    tickRaidWaves(room, roomEmit);
    tickBossSpecials(room, roomEmit);
  } else if (room.matchSettings.aiLevel && !room.players[2]) {
    gs.aiTimer -= DT;
    if (gs.aiTimer <= 0) {
      runAiTurn(room, roomEmit);
      gs.aiTimer = AI_LEVELS[room.matchSettings.aiLevel].interval;
    }
  }

  const hazard = ARENA_HAZARDS[room.arena];
  if (hazard) {
    gs.hazardTimer -= DT;
    if (gs.hazardTimer <= 0) {
      gs.hazardTimer = hazard.interval;
      const hits = [];
      for (const u of gs.units) {
        if (u.hp <= 0) continue;
        if (hazard.isHazard(u.row, u.col)) {
          u.hp -= hazard.damage;
          if (u.statuses) {
            if (room.arena === 'volcano') u.statuses.burn = Math.max(u.statuses.burn, 2.5);
            if (room.arena === 'toxic_swamp') u.statuses.poison = Math.max(u.statuses.poison, 3.0);
            if (room.arena === 'ice_peaks') u.statuses.frozen = Math.max(u.statuses.frozen, 2.0);
          }
          hits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: hazard.damage });
        }
      }
      if (hits.length > 0) {
        roomEmit(room, 'hazard_fx', { icon: hazard.icon, cls: hazard.cls, hits });
      }
    }
  }

  const maxChests = gs.overdrive ? OVERDRIVE_MAX_CHESTS : MAX_CHESTS;
  if (gs.chests.length < maxChests) {
    gs.chestTimer -= DT;
    if (gs.chestTimer <= 0) {
      const reward =
        Math.round(
          (CHEST_MIN_REWARD + Math.random() * (CHEST_MAX_REWARD - CHEST_MIN_REWARD)) / 10
        ) * 10;
      let r = 0;
      let c = 4;
      for (let attempt = 0; attempt < 20; attempt++) {
        const rr = Math.floor(Math.random() * ROWS);
        const cc = 4 + Math.floor(Math.random() * 12);
        if (!gs.chests.some((ch) => ch.row === rr && ch.col === cc)) {
          r = rr;
          c = cc;
          break;
        }
      }
      const newChest = { id: room.nextUnitId++, row: r, col: c, reward };
      gs.chests.push(newChest);
      gs.chestTimer = randomChestTimer(gs.overdrive);
      roomEmit(room, 'chest_spawned', newChest);
    }
  }

  for (const team of [1, 2]) {
    const cds = gs.cooldowns[team];
    for (const mobId of Object.keys(cds)) {
      cds[mobId] = Math.max(0, cds[mobId] - DT);
      if (cds[mobId] === 0) delete cds[mobId];
    }
    const ucds = gs.ultCooldowns[team];
    ucds.bomb = Math.max(0, ucds.bomb - DT);
    ucds.faction = Math.max(0, ucds.faction - DT);
    ucds.legendary = Math.max(0, ucds.legendary - DT);
    gs.shieldTimer[team] = Math.max(0, gs.shieldTimer[team] - DT);
    gs.frenzyTimer[team] = Math.max(0, gs.frenzyTimer[team] - DT);
    if (gs.combo[team].timer > 0) {
      gs.combo[team].timer = Math.max(0, gs.combo[team].timer - DT);
      if (gs.combo[team].timer === 0) gs.combo[team].count = 0;
    }
  }

  for (const u of gs.units) {
    if (u.statuses) {
      for (const k of ['stun', 'poison', 'slow', 'frozen', 'burn']) {
        if (u.statuses[k] > 0) u.statuses[k] = Math.max(0, u.statuses[k] - DT);
      }
      if (u.statuses.poison > 0 || u.statuses.burn > 0) {
        u.statusTick = (u.statusTick || 0) + DT;
        if (u.statusTick >= 1.0) {
          u.statusTick = 0;
          if (u.statuses.poison > 0) u.hp -= 8;
          if (u.statuses.burn > 0) u.hp -= 10;
        }
      }
    }
    const isStunned = u.statuses && u.statuses.stun > 0;
    const isFrozen = u.statuses && u.statuses.frozen > 0;
    const isBerserk =
      gs.frenzyTimer[u.team] > 0 ||
      (u.hp > 0 && u.hp <= u.maxHp * 0.35 && (u.rangeType === 'melee' || u.isLegendary));
    let atkMult = 1.0;
    if (gs.frenzyTimer[u.team] > 0) atkMult *= 1.6;
    else if (isBerserk) atkMult *= 1.4;
    if (isFrozen) atkMult *= 0.45;
    if (!isStunned) {
      u.attackTimer = Math.max(0, u.attackTimer - DT * atkMult);
    }
  }

  for (const u of gs.units) {
    if (u.hp <= 0 || u.attackTimer > 0) continue;
    if (u.statuses && u.statuses.stun > 0) continue;

    let target = findClosestTarget(u, gs.units);
    let isCrit = false;

    if (target) {
      isCrit = Math.random() < u.critChance;
    } else if (canAttackEnemyBase(u)) {
      isCrit = Math.random() < u.critChance;
    } else if (u.critRange > u.maxRange) {
      const farTarget = findClosestTarget(u, gs.units, u.critRange);
      if ((farTarget || canAttackEnemyBase(u, u.critRange)) && Math.random() < u.critChance) {
        target = farTarget;
        isCrit = true;
      }
    }

    if (target) {
      const advantage = getFactionAdvantage(u.faction, target.faction);
      const factionMult = advantage === 1 ? FACTION_ADV_MULT : advantage === -1 ? FACTION_DIS_MULT : 1.0;
      const isBerserk = u.hp > 0 && u.hp <= u.maxHp * 0.35 && (u.rangeType === 'melee' || u.isLegendary);
      const berserkMult = isBerserk ? 1.2 : 1.0;
      const finalDamage = Math.max(1, Math.round(u.damage * factionMult * berserkMult * (isCrit ? u.critMultiplier : 1.0)));
      target.hp -= finalDamage;
      if (gs.stats?.[u.team]) {
        gs.stats[u.team].totalDamage += finalDamage;
        if (isCrit) gs.stats[u.team].crits += 1;
      }
      applyOnHitStatuses(room, u, target, isCrit, roomEmit);
      u.attackTimer = u.attackCooldown;
      shots.push({
        team: u.team,
        mobId: u.mobId,
        faction: u.faction,
        row: u.row,
        toRow: target.row,
        fromCol: Number(u.col.toFixed(2)),
        toCol: Number(target.col.toFixed(2)),
        rangeType: u.rangeType,
        damage: finalDamage,
        isCrit,
        advantage,
        attackerId: u.id,
        targetId: target.id,
        isLegendary: u.isLegendary,
        hitBase: false,
      });
    } else if (canAttackEnemyBase(u, isCrit ? u.critRange : u.maxRange)) {
      const enemyTeam = u.team === 1 ? 2 : 1;
      const enemyBaseCol = enemyTeam === 1 ? 0 : COLS - 1;
      const shielded = gs.shieldTimer[enemyTeam] > 0;
      const finalDamage = shielded ? 0 : Math.max(1, Math.round(u.damage * (isCrit ? u.critMultiplier : 1.0)));
      if (!shielded) {
        gs.baseHp[enemyTeam] = Math.max(0, gs.baseHp[enemyTeam] - finalDamage);
      }
      u.attackTimer = u.attackCooldown;
      shots.push({
        team: u.team,
        mobId: u.mobId,
        faction: u.faction,
        row: u.row,
        toRow: u.row,
        fromCol: Number(u.col.toFixed(2)),
        toCol: enemyBaseCol,
        rangeType: u.rangeType,
        damage: finalDamage,
        isCrit,
        advantage: 0,
        attackerId: u.id,
        targetId: null,
        isLegendary: u.isLegendary,
        hitBase: true,
        blocked: shielded,
      });
    }
  }

  const survivors = [];
  for (const u of gs.units) {
    if (u.hp <= 0) {
      if (u.isBoss) {
        gs.raidBossesDefeated = (gs.raidBossesDefeated || 0) + 1;
        gs.raidNextWaveTimer = 3.5; // Next boss spawns in 3.5s!
        // Share boss bounty with both co-op players!
        const half = Math.round((u.bounty || 250) / 2);
        gs.points[1] += half;
        gs.points[2] += half;
        roomEmit(room, 'raid_boss_defeated', { name: u.name, defeated: gs.raidBossesDefeated, total: RAID_BOSS_WAVES.length });
      }
      const killerTeam = u.team === 1 ? 2 : 1;
      gs.points[killerTeam] += u.bounty;
      if (gs.stats?.[killerTeam]) gs.stats[killerTeam].kills += 1;
      if (gs.stats?.[u.team]) gs.stats[u.team].deaths += 1;
      const cb = gs.combo[killerTeam];
      cb.count += 1;
      cb.timer = COMBO_WINDOW;
      if (gs.stats?.[killerTeam] && cb.count > gs.stats[killerTeam].maxCombo) {
        gs.stats[killerTeam].maxCombo = cb.count;
      }
      if (cb.count >= 4) {
        const bonus = (cb.count - 3) * 15;
        gs.points[killerTeam] += bonus;
        roomEmit(room, 'combo_kill', {
          team: killerTeam,
          count: cb.count,
          bonus,
          row: u.row,
          col: Number(u.col.toFixed(2)),
        });
      }
    } else {
      survivors.push(u);
    }
  }
  gs.units = survivors;

  for (const u of gs.units) {
    u.isMoving = false;
    if (u.mode !== 'walker') continue;
    if (u.statuses && u.statuses.stun > 0) continue;
    if (canWalkerAdvance(u, gs.units)) {
      const dir = getTeamDir(u.team);
      let speedMult = gs.frenzyTimer[u.team] > 0 ? 1.5 : 1.0;
      if (u.statuses && u.statuses.frozen > 0) speedMult *= 0.35;
      else if (u.statuses && u.statuses.slow > 0) speedMult *= 0.6;
      u.col = Math.max(0, Math.min(COLS - 1, u.col + dir * u.moveSpeed * speedMult * DT));
      u.isMoving = true;
    }
    if (gs.chests.length > 0) {
      const cIdx = gs.chests.findIndex(
        (ch) => u.row === ch.row && Math.abs(u.col - ch.col) <= CHEST_COLLECT_RADIUS
      );
      if (cIdx !== -1) {
        const picked = gs.chests.splice(cIdx, 1)[0];
        gs.points[u.team] += picked.reward;
        if (gs.stats?.[u.team]) gs.stats[u.team].chestsCollected += 1;
        roomEmit(room, 'chest_collected', {
          team: u.team,
          row: picked.row,
          col: picked.col,
          reward: picked.reward,
        });
      }
    }
  }

  for (const team of [1, 2]) {
    if (!gs.lowHpAlerted[team] && gs.baseHp[team] > 0 && gs.baseHp[team] <= gs.baseMaxHp * 0.1) {
      gs.lowHpAlerted[team] = true;
      roomEmit(room, 'base_critical', { team, hp: gs.baseHp[team] });
    }
  }

  if (isRaid) {
    // End immediately when all 3 bosses are defeated OR when the Raid Castle (P2) is completely destroyed!
    if (gs.raidBossesDefeated >= RAID_BOSS_WAVES.length || gs.baseHp[2] <= 0) {
      gs.status = 'ended';
      gs.winner = 'raid_win';
      if (!gs.matchSaved) {
        gs.matchSaved = true;
        recordMatchResult(room);
      }
    } else if (gs.baseHp[1] <= 0) {
      gs.status = 'ended';
      gs.winner = 'raid_lose';
      if (!gs.matchSaved) {
        gs.matchSaved = true;
        recordMatchResult(room);
      }
    }
  } else if (gs.baseHp[1] <= 0 || gs.baseHp[2] <= 0) {
    gs.status = 'ended';
    if (gs.baseHp[1] <= 0 && gs.baseHp[2] <= 0) {
      gs.winner = 'draw';
    } else {
      gs.winner = gs.baseHp[2] <= 0 ? 1 : 2;
    }
    if (!gs.matchSaved) {
      gs.matchSaved = true;
      recordMatchResult(room);
    }
  }

  broadcastRoomState(io, room, shots);
}

module.exports = { tickRoom };
