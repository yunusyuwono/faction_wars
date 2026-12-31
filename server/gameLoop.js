const {
  ROWS,
  COLS,
  DT,
  AI_LEVELS,
  ARENA_HAZARDS,
  ARENA_TERRAIN_EFFECTS,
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
  AFK_WARNING_SECONDS,
  AFK_FORFEIT_SECONDS,
  AFK_PRESENCE_TIMEOUT,
  AFK_SAVING_WARN_SECONDS,
  AFK_SAVING_FORFEIT_SECONDS,
  RAID_TOTAL_WAVES,
  RAID_BOSS_CATALOG,
  mobMap,
} = require('./constants');
const { recordMatchResult } = require('./storage');
const {
  getFactionAdvantage,
  getFactionDamageMult,
  computeTagDamageMult,
  rollDamageVariance,
  computeLinearBarrierMult,
  computeUnitStats,
  applyOnHitStatuses,
  getTeamDir,
  findClosestTarget,
  canAttackEnemyBase,
  canWalkerAdvance,
} = require('./combat');
const { runAiTurn } = require('./ai');
const { evaluateTowerCombinations } = require('./combinations');
const { randomChestTimer, broadcastRoomState } = require('./room');

function spawnMiniBoss(room, mobId, label, hpMult, dmgMult, row) {
  const m = mobMap.get(mobId);
  if (!m) return;
  const st = computeUnitStats(m, 'walker', 0);
  room.gameState.units.push({
    id: room.nextUnitId++,
    team: 2,
    ...st,
    name: label || `★ ${m.name} (Mini-Boss)`,
    maxHp: Math.round(st.maxHp * hpMult),
    hp: Math.round(st.maxHp * hpMult),
    damage: Math.round(st.damage * dmgMult),
    bounty: Math.round(st.bounty * 2.5),
    isLegendary: true,
    isMiniBoss: true,
    row,
    col: COLS - 1,
    attackTimer: 0,
  });
}

function spawnRaidWave(room, waveNum, roomEmit) {
  const gs = room.gameState;
  const bossCfg = RAID_BOSS_CATALOG[room.matchSettings.raidBossId] || RAID_BOSS_CATALOG.boss_human_king_arthur;
  gs.raidWave = waveNum;

  if (waveNum === RAID_TOTAL_WAVES) {
    // WAVE 10: FINAL RAID BOSS (12,000 - 16,000 HP!)
    const bossMob = mobMap.get(bossCfg.fallbackMobId);
    if (!bossMob) return;
    const stats = computeUnitStats(bossMob, 'walker', 0);
    gs.units.push({
      id: room.nextUnitId++,
      team: 2,
      ...stats,
      mobId: bossCfg.id,
      name: `${bossCfg.name} (FINAL BOSS)`,
      maxHp: bossCfg.maxHp,
      hp: bossCfg.maxHp,
      damage: bossCfg.damage,
      maxRange: bossCfg.range,
      laneSpread: 2,
      moveSpeed: bossCfg.speed,
      bounty: 1000,
      isLegendary: true,
      isBoss: true,
      bossSpecialTimer: 5.5,
      bossUltTimer: 12.0,
      row: 2,
      col: COLS - 1,
      attackTimer: 0,
    });
    gs.raidWaveSpawnQueue = 8; // Escort minions during final boss fight
    gs.raidMinionTimer = 2.5;
    roomEmit(room, 'raid_boss_spawned', {
      wave: waveNum,
      totalWaves: RAID_TOTAL_WAVES,
      name: `${bossCfg.name} (FINAL BOSS)`,
      hp: bossCfg.maxHp,
      mobId: bossCfg.id,
    });
    return;
  }

  // Waves 1-9: escalating faction mobs + Legendary Mini-Bosses on Waves 3, 6, 9!
  gs.raidWaveSpawnQueue = 4 + waveNum * 2;
  gs.raidMinionTimer = 0.6;
  if (waveNum === 3) {
    spawnMiniBoss(room, bossCfg.miniBosses[0], `★ Mini-Boss Lv.1: ${mobMap.get(bossCfg.miniBosses[0])?.name || 'Guard'}`, 1.7, 1.25, 2);
  } else if (waveNum === 6) {
    spawnMiniBoss(room, bossCfg.miniBosses[1], `★ Mini-Boss Lv.2: ${mobMap.get(bossCfg.miniBosses[1])?.name || 'Captain'}`, 2.2, 1.4, 1);
  } else if (waveNum === 9) {
    spawnMiniBoss(room, bossCfg.miniBosses[1], `★ Mini-Boss: ${mobMap.get(bossCfg.miniBosses[1])?.name || 'Champion'}`, 2.2, 1.4, 1);
    spawnMiniBoss(room, bossCfg.miniBosses[2], `★ Mini-Boss: ${mobMap.get(bossCfg.miniBosses[2])?.name || 'Lord'}`, 2.1, 1.35, 3);
  }
  const tag = (waveNum === 3 || waveNum === 6 || waveNum === 9) ? ' (MINI-BOSS!)' : '';
  roomEmit(room, 'raid_boss_spawned', {
    wave: waveNum,
    totalWaves: RAID_TOTAL_WAVES,
    name: `WAVE ${waveNum}/${RAID_TOTAL_WAVES}${tag} — Pasukan ${bossCfg.faction.toUpperCase()}`,
    hp: 0,
    mobId: bossCfg.id,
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

  // Dedicated Boss Ultimate (ALL 5 LANES!) every 14s
  boss.bossUltTimer = (boss.bossUltTimer ?? 12.0) - DT;
  if (boss.bossUltTimer <= 0) {
    boss.bossUltTimer = 14.0;
    const allRows = [0, 1, 2, 3, 4];
    const hitUnits = [];
    if (boss.mobId === 'boss_human_king_arthur') {
      for (const u of gs.units) {
        if (u.team === 1 && u.hp > 0) {
          const dmg = u.mode === 'tower' ? 135 : 180;
          u.hp -= dmg;
          hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg });
        }
      }
      roomEmit(room, 'ult_fx', { type: 'legendary', team: 2, rows: allRows, hitUnits, label: '👑 EXCALIBUR JUDGMENT (ALL 5 LANES)!' });
    } else if (boss.mobId === 'boss_plant_worldtree_wyrm') {
      for (const u of gs.units) {
        if (u.team === 1 && u.hp > 0) {
          u.hp -= 140;
          if (u.statuses) {
            u.statuses.poison = Math.max(u.statuses.poison, 4.0);
            u.statuses.slow = Math.max(u.statuses.slow, 3.0);
          }
          hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 140 });
        }
      }
      boss.hp = Math.min(boss.maxHp, boss.hp + 650);
      roomEmit(room, 'ult_fx', { type: 'faction', faction: 'plant', team: 2, rows: allRows, hitUnits, healedUnits: [{ id: boss.id, row: boss.row, col: Number(boss.col.toFixed(2)), heal: 650 }], label: '🌸 WORLDTREE CATACLYSM (+650 HP)!' });
    } else if (boss.mobId === 'boss_zombie_grave_behemoth') {
      for (const u of gs.units) {
        if (u.team === 1 && u.hp > 0) {
          u.hp -= 165;
          if (u.statuses) {
            u.statuses.poison = Math.max(u.statuses.poison, 4.0);
            u.statuses.frozen = Math.max(u.statuses.frozen, 2.0);
          }
          hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 165 });
        }
      }
      for (const r of [0, 2, 4]) {
        const m = mobMap.get('zombie_shambler');
        if (m) {
          const st = computeUnitStats(m, 'walker', 0);
          gs.units.push({ id: room.nextUnitId++, team: 2, ...st, row: r, col: Math.min(COLS - 1, Math.round(boss.col) + 1), attackTimer: 0 });
        }
      }
      roomEmit(room, 'ult_fx', { type: 'faction', faction: 'zombie', team: 2, rows: allRows, hitUnits, label: '💀 SOUL APOCALYPSE (ALL 5 LANES)!' });
    } else if (boss.mobId === 'boss_robot_clockwork_leviathan') {
      for (const u of gs.units) {
        if (u.team === 1 && u.hp > 0) {
          u.hp -= 210;
          if (u.statuses) u.statuses.stun = Math.max(u.statuses.stun, 1.5);
          hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 210 });
        }
      }
      roomEmit(room, 'ult_fx', { type: 'faction', faction: 'robot', team: 2, rows: allRows, hitUnits, label: '⚡ CHRONO ANNIHILATION (STUN ALL 5 LANES)!' });
    }
    return;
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
  const bossCfg = RAID_BOSS_CATALOG[room.matchSettings.raidBossId] || RAID_BOSS_CATALOG.boss_human_king_arthur;
  const aliveEnemies = gs.units.filter((u) => u.team === 2 && u.hp > 0).length;

  // Spawn queued mobs of current wave
  if (gs.raidWaveSpawnQueue > 0) {
    gs.raidMinionTimer -= DT;
    if (gs.raidMinionTimer <= 0) {
      gs.raidMinionTimer = Math.max(0.95, 2.2 - gs.raidWave * 0.12);
      const pool = gs.raidWave <= 3
        ? bossCfg.earlyMobs
        : gs.raidWave <= 6
          ? [...bossCfg.earlyMobs, ...bossCfg.midMobs]
          : [...bossCfg.midMobs, ...bossCfg.lateMobs];
      const mid = pool[Math.floor(Math.random() * pool.length)];
      const m = mobMap.get(mid);
      if (m) {
        const stats = computeUnitStats(m, 'walker', 0);
        const waveMult = 1 + (gs.raidWave - 1) * 0.12;
        gs.units.push({
          id: room.nextUnitId++,
          team: 2,
          ...stats,
          maxHp: Math.round(stats.maxHp * waveMult),
          hp: Math.round(stats.maxHp * waveMult),
          damage: Math.round(stats.damage * (1 + (gs.raidWave - 1) * 0.08)),
          row: Math.floor(Math.random() * ROWS),
          col: COLS - 1,
          attackTimer: 0,
        });
      }
      gs.raidWaveSpawnQueue -= 1;
    }
  } else if (gs.raidWave < RAID_TOTAL_WAVES && aliveEnemies === 0) {
    // Advance to next wave 2.5s after clearing the current wave!
    gs.raidNextWaveTimer = (gs.raidNextWaveTimer ?? 2.5) - DT;
    if (gs.raidNextWaveTimer <= 0) {
      gs.raidNextWaveTimer = 2.5;
      spawnRaidWave(room, gs.raidWave + 1, roomEmit);
    }
  }
  // Keep right-side base shielded in Raid mode so players truly fight all 10 waves + Final Boss
  gs.baseHp[2] = gs.baseMaxHp;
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
          const hDmg = rollDamageVariance(hazard.damage);
          u.hp -= hDmg;
          if (u.statuses) {
            if (room.arena === 'volcano') u.statuses.burn = Math.max(u.statuses.burn, 2.5);
            if (room.arena === 'toxic_swamp') u.statuses.poison = Math.max(u.statuses.poison, 3.0);
            if (room.arena === 'ice_peaks') u.statuses.frozen = Math.max(u.statuses.frozen, 2.0);
          }
          hits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: hDmg });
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

  // Smart AFK Detector:
  // Distinguishes truly away players (no UI heartbeat + no action: 30s warn / 60s forfeit)
  // from players actively watching & saving coins/strategizing (90s gentle check-in / 120s forfeit).
  const nowMs = Date.now();
  if (gs.lastActionAt && gs.status === 'playing') {
    for (const t of [1, 2]) {
      if (!room.players[t]) continue;
      const idleActionSec = (nowMs - (gs.lastActionAt[t] || nowMs)) / 1000;
      const idlePresenceSec = (nowMs - (gs.lastHeartbeatAt?.[t] || gs.lastActionAt[t] || nowMs)) / 1000;
      const isPresent = idlePresenceSec < AFK_PRESENCE_TIMEOUT;
      const warnAt = isPresent ? AFK_SAVING_WARN_SECONDS : AFK_WARNING_SECONDS;
      const forfeitAt = isPresent ? AFK_SAVING_FORFEIT_SECONDS : AFK_FORFEIT_SECONDS;

      // Clear warning if player returned via heartbeat before saving check-in threshold
      if (gs.afkWarned[t] && isPresent && idleActionSec < AFK_SAVING_WARN_SECONDS) {
        gs.afkWarned[t] = false;
        roomEmit(room, 'afk_cleared', { team: t });
      }

      if (!gs.afkWarned[t] && idleActionSec >= warnAt && idleActionSec < forfeitAt) {
        gs.afkWarned[t] = true;
        roomEmit(room, 'afk_warning', {
          team: t,
          mode: isPresent ? 'checkin' : 'away',
          secondsLeft: Math.ceil(forfeitAt - idleActionSec),
        });
      }
      if (idleActionSec >= forfeitAt) {
        gs.status = 'ended';
        gs.endReason = 'afk_forfeit';
        if (isRaid) {
          gs.winner = 'raid_lose';
        } else {
          gs.winner = t === 1 ? 2 : 1;
        }
        if (!gs.matchSaved) {
          gs.matchSaved = true;
          recordMatchResult(room);
        }
        roomEmit(room, 'afk_forfeit', { team: t });
        broadcastRoomState(io, room, shots);
        return;
      }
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
    if (gs.itemCooldowns?.[team]) {
      for (const ik of ['heal', 'barrier', 'haste', 'frost']) {
        gs.itemCooldowns[team][ik] = Math.max(0, (gs.itemCooldowns[team][ik] || 0) - DT);
      }
    }
    if (gs.combo[team].timer > 0) {
      gs.combo[team].timer = Math.max(0, gs.combo[team].timer - DT);
      if (gs.combo[team].timer === 0) gs.combo[team].count = 0;
    }
  }

  if (gs.tick % 10 === 0) {
    evaluateTowerCombinations(room, roomEmit);
  }

  const terrain = ARENA_TERRAIN_EFFECTS[room.arena] || null;
  for (const u of gs.units) {
    if (u.knockbackCd > 0) u.knockbackCd = Math.max(0, u.knockbackCd - DT);
    if (u.hasteTimer > 0) u.hasteTimer = Math.max(0, u.hasteTimer - DT);
    if (u.isBarrier && u.barrierLifeTimer !== undefined) {
      u.barrierLifeTimer -= DT;
      if (u.barrierLifeTimer <= 0) u.hp = 0;
    }
    const inTerrainZone = Boolean(terrain && typeof terrain.inZone === 'function' && terrain.inZone(u.col));
    const terrainRegen = inTerrainZone && terrain.regenPerSec ? terrain.regenPerSec : 0;
    const totalRegen = (u.comboRegenPerSec || 0) + terrainRegen;
    if (totalRegen > 0 && u.hp > 0 && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + totalRegen * DT);
    }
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
    if (inTerrainZone && terrain.atkSpeedBonus) atkMult *= (1 + terrain.atkSpeedBonus);
    if (u.hasteTimer > 0) atkMult *= 1.25;
    if (isFrozen) atkMult *= 0.45;
    if (!isStunned) {
      u.attackTimer = Math.max(0, u.attackTimer - DT * atkMult);
    }
  }

  for (const u of gs.units) {
    if (u.hp <= 0 || u.attackTimer > 0 || u.isBarrier) continue;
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
      const advantage = 0;
      const tagMult = computeTagDamageMult(u, target);
      const isBerserk = u.hp > 0 && u.hp <= u.maxHp * 0.35 && (u.rangeType === 'melee' || u.isLegendary);
      const berserkMult = isBerserk ? 1.2 : 1.0;
      const attackerInZone = Boolean(terrain && typeof terrain.inZone === 'function' && terrain.inZone(u.col));
      const targetInZone = Boolean(terrain && typeof terrain.inZone === 'function' && terrain.inZone(target.col));
      const terrainDmgMult = attackerInZone && terrain.dmgBonus ? (1 + terrain.dmgBonus) : 1.0;
      const comboDmgMult = (1 + (u.comboDmgBonus || 0)) * terrainDmgMult;
      if (!isCrit && u.comboCritBonus > 0 && Math.random() < u.comboCritBonus) {
        isCrit = true;
      }
      const totalShieldPct = Math.min(0.35, (target.comboShieldPct || 0) + (targetInZone && terrain.shieldPct ? terrain.shieldPct : 0));
      const shieldMult = totalShieldPct > 0 ? Math.max(0.65, 1 - totalShieldPct) : 1.0;
      // Dodge & Block checks (CRIT and Piercing attacks cannot be dodged!)
      const canDodge = !isCrit && !(u.piercing > 0) && !target.isBoss && target.dodgePct > 0;
      const dodged = canDodge && Math.random() < target.dodgePct;
      const blocked = !dodged && target.blockPct > 0 && Math.random() < target.blockPct;
      const blockMult = blocked ? 0.55 : 1.0;
      const finalDamage = dodged
        ? 0
        : rollDamageVariance(u.damage * tagMult * berserkMult * comboDmgMult * shieldMult * blockMult * (isCrit ? u.critMultiplier : 1.0));
      if (!dodged) {
        target.hp -= finalDamage;
        const totalLifeSteal = Math.min(0.25, (u.comboLifeStealPct || 0) + (u.lifestealPct || 0) + (attackerInZone && terrain.lifeStealPct ? terrain.lifeStealPct : 0));
        if (totalLifeSteal > 0 && u.hp > 0 && u.hp < u.maxHp) {
          u.hp = Math.min(u.maxHp, u.hp + Math.round(finalDamage * totalLifeSteal));
        }
      }
      // Knockback (fair: non-boss targets only, internal 2.0s cooldown per target, boosted +25% on ice_peaks)
      if (u.knockback > 0 && !target.isBoss && target.hp > 0 && (target.knockbackCd || 0) <= 0) {
        const kbBonus = terrain && terrain.knockbackBonus ? (1 + terrain.knockbackBonus) : 1.0;
        const pushDir = getTeamDir(u.team);
        const pushDist = u.knockback * kbBonus;
        target.col = Math.max(0, Math.min(COLS - 1, target.col + pushDir * pushDist));
        target.knockbackCd = 2.0;
      }
      // Piercing shot (hits extra target(s) behind primary target in the same lane at 60% damage)
      if (u.piercing > 0) {
        const dir = getTeamDir(u.team);
        const behindTargets = gs.units
          .filter((other) => other.id !== target.id && other.team !== u.team && other.hp > 0 && other.row === target.row && ((dir === 1 && other.col > target.col && other.col - target.col <= 4.0) || (dir === -1 && other.col < target.col && target.col - other.col <= 4.0)))
          .sort((a, b) => (dir === 1 ? a.col - b.col : b.col - a.col))
          .slice(0, u.piercing);
        for (const pt of behindTargets) {
          const pDmg = rollDamageVariance(finalDamage * 0.60);
          pt.hp -= pDmg;
        }
      }
      if (target.comboThornsPct > 0 && u.hp > 0) {
        u.hp = Math.max(1, u.hp - Math.round(finalDamage * target.comboThornsPct));
      }
      if (u.comboSlowChance > 0 && target.statuses && Math.random() < u.comboSlowChance) {
        target.statuses.slow = Math.max(target.statuses.slow, 2.0);
      }
      if (u.comboPoisonChance > 0 && target.statuses && Math.random() < u.comboPoisonChance) {
        target.statuses.poison = Math.max(target.statuses.poison, 3.0);
      }
      if (u.comboBurnChance > 0 && target.statuses && Math.random() < u.comboBurnChance) {
        target.statuses.burn = Math.max(target.statuses.burn, 3.0);
      }
      if (u.comboStunChance > 0 && target.statuses && Math.random() < u.comboStunChance) {
        target.statuses.stun = Math.max(target.statuses.stun, 0.9);
      }
      // Colossal Raid Boss DUAL ATTACKS (attack1 = 3-lane cleave, attack2 = deep multi-lane/column sweep!)
      let attackVariant = 1;
      if (u.isBoss) {
        u.bossAttackCount = (u.bossAttackCount || 0) + 1;
        attackVariant = u.bossAttackCount % 3 === 0 ? 2 : 1;

        if (attackVariant === 2) {
          // Signature wide/deep sweep across 2-3 lanes and 5-7 columns with linear barrier falloff!
          const maxDepth = u.mobId === 'boss_robot_clockwork_leviathan' ? 7.0 : u.mobId === 'boss_plant_worldtree_wyrm' ? 5.0 : 6.0;
          const laneSpan = u.mobId === 'boss_plant_worldtree_wyrm' ? 1 : 2;
          const sweepTargets = gs.units
            .filter((other) => other.id !== target.id && other.team !== u.team && other.hp > 0 && Math.abs(other.row - target.row) <= laneSpan && Math.abs(other.col - target.col) <= maxDepth)
            .sort((a, b) => (u.team === 1 ? a.col - b.col : b.col - a.col));
          sweepTargets.forEach((other, idx) => {
            const barrierMult = computeLinearBarrierMult(idx + 1);
            const tm = computeTagDamageMult(u, other);
            const dmg2 = rollDamageVariance(u.damage * 0.85 * barrierMult * tm);
            other.hp -= dmg2;
            if (other.statuses) {
              if (u.mobId === 'boss_plant_worldtree_wyrm') {
                other.statuses.poison = Math.max(other.statuses.poison, 4.0);
                other.statuses.slow = Math.max(other.statuses.slow, 2.0);
              } else if (u.mobId === 'boss_zombie_grave_behemoth') {
                other.statuses.poison = Math.max(other.statuses.poison, 4.0);
                other.statuses.frozen = Math.max(other.statuses.frozen, 1.5);
              } else if (u.mobId === 'boss_robot_clockwork_leviathan') {
                other.statuses.stun = Math.max(other.statuses.stun, 1.2);
              } else if (u.mobId === 'boss_human_king_arthur') {
                other.statuses.burn = Math.max(other.statuses.burn, 3.0);
                other.statuses.stun = Math.max(other.statuses.stun, 0.6);
              } else if (u.mobId === 'boss_worm_obsidian_magma_wyrm') {
                other.statuses.burn = Math.max(other.statuses.burn, 4.0);
              } else if (u.mobId === 'boss_military_titan_dreadnought') {
                other.statuses.stun = Math.max(other.statuses.stun, 0.9);
                other.statuses.slow = Math.max(other.statuses.slow, 2.0);
              } else if (u.mobId === 'boss_shinobi_kage_phantom') {
                other.statuses.poison = Math.max(other.statuses.poison, 3.5);
                other.statuses.slow = Math.max(other.statuses.slow, 2.0);
              } else if (u.mobId === 'boss_pirate_revenant') {
                other.statuses.poison = Math.max(other.statuses.poison, 3.0);
                other.statuses.burn = Math.max(other.statuses.burn, 2.5);
              }
            }
          });
        } else {
          // Heavy frontline cleave across 3 lanes (row±1), depth 2.5 cols
          const others = gs.units
            .filter((other) => other.id !== target.id && other.team !== u.team && other.hp > 0 && Math.abs(other.row - target.row) <= 1 && Math.abs(other.col - target.col) <= 2.5)
            .sort((a, b) => (u.team === 1 ? a.col - b.col : b.col - a.col));
          others.forEach((other, idx) => {
            const barrierMult = computeLinearBarrierMult(idx + 1);
            const tm = computeTagDamageMult(u, other);
            const splashDmg = rollDamageVariance(u.damage * 0.65 * barrierMult * tm);
            other.hp -= splashDmg;
            if (other.statuses) {
              if (u.mobId === 'boss_plant_worldtree_wyrm') other.statuses.slow = Math.max(other.statuses.slow, 2.5);
              if (u.mobId === 'boss_zombie_grave_behemoth') other.statuses.poison = Math.max(other.statuses.poison, 3.5);
              if (u.mobId === 'boss_robot_clockwork_leviathan') other.statuses.stun = Math.max(other.statuses.stun, 0.8);
              if (u.mobId === 'boss_human_king_arthur') other.statuses.burn = Math.max(other.statuses.burn, 2.0);
              if (u.mobId === 'boss_worm_obsidian_magma_wyrm') other.statuses.burn = Math.max(other.statuses.burn, 3.0);
              if (u.mobId === 'boss_military_titan_dreadnought') other.statuses.stun = Math.max(other.statuses.stun, 0.6);
              if (u.mobId === 'boss_shinobi_kage_phantom') other.statuses.poison = Math.max(other.statuses.poison, 2.5);
              if (u.mobId === 'boss_pirate_revenant') other.statuses.burn = Math.max(other.statuses.burn, 2.2);
            }
          });
        }
      }
      if (gs.stats?.[u.team]) {
        gs.stats[u.team].totalDamage += finalDamage;
        if (isCrit) gs.stats[u.team].crits += 1;
      }
      applyOnHitStatuses(room, u, target, isCrit, roomEmit);
      const atkSpdMult = 1 + (u.comboAtkSpeedBonus || 0);
      u.attackTimer = u.attackCooldown / atkSpdMult;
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
        dodged,
        blocked,
        advantage,
        attackerId: u.id,
        targetId: target.id,
        isLegendary: u.isLegendary,
        attackVariant,
        hitBase: false,
      });
    } else if (canAttackEnemyBase(u, isCrit ? u.critRange : u.maxRange)) {
      const enemyTeam = u.team === 1 ? 2 : 1;
      const enemyBaseCol = enemyTeam === 1 ? 0 : COLS - 1;
      const shielded = gs.shieldTimer[enemyTeam] > 0;
      const finalDamage = shielded ? 0 : rollDamageVariance(u.damage * (isCrit ? u.critMultiplier : 1.0));
      if (!shielded) {
        gs.baseHp[enemyTeam] = Math.max(0, gs.baseHp[enemyTeam] - finalDamage);
      }
      const atkSpdMult = 1 + (u.comboAtkSpeedBonus || 0);
      u.attackTimer = u.attackCooldown / atkSpdMult;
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
        const half = Math.round((u.bounty || 1000) / 2);
        gs.points[1] += half;
        gs.points[2] += half;
        roomEmit(room, 'raid_boss_defeated', { name: u.name, defeated: 1, total: 1 });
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
      if (u.hasteTimer > 0) speedMult *= 1.25;
      speedMult *= 1 + (u.comboMoveSpeedBonus || 0);
      const isHeavyUnit = Array.isArray(u.tags) && u.tags.includes('heavy');
      if (terrain && terrain.heavySlowPct && isHeavyUnit) speedMult *= (1 - terrain.heavySlowPct);
      if (terrain && terrain.moveSpeedBonusNonHeavy && !isHeavyUnit) speedMult *= (1 + terrain.moveSpeedBonusNonHeavy);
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
    // Win strictly when the Wave 10 Final Raid Boss is defeated!
    if (gs.raidBossesDefeated >= 1) {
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
