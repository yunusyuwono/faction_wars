const express = require('express');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

// Match history & adaptive AI learning files (saved ONLY at end of match)
const MATCH_HISTORY_PATH = path.join(__dirname, 'data', 'match_history.json');
const AI_PROFILE_PATH = path.join(__dirname, 'data', 'ai_profile.json');

function loadJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

let matchHistory = loadJsonSafe(MATCH_HISTORY_PATH, []);
let aiProfile = loadJsonSafe(AI_PROFILE_PATH, {
  matchesAnalyzed: 0,
  mobScores: {},   // mobId -> { wins, uses }
  factionWins: { plant: 0, zombie: 0, human: 0, robot: 0 },
});

function createEmptyTeamStats() {
  return {
    spawns: 0,
    kills: 0,
    deaths: 0,
    chestsCollected: 0,
    ultsUsed: 0,
    maxCombo: 0,
    totalDamage: 0,
    crits: 0,
    reactions: 0,
    byMob: {},
    byFaction: { plant: 0, zombie: 0, human: 0, robot: 0 },
  };
}

function recordMatchResult(room) {
  const gs = room.gameState;
  const entry = {
    timestamp: new Date().toISOString(),
    roomCode: room.code,
    arena: room.arena,
    durationSec: Math.floor(gs.elapsed),
    overdriveReached: gs.overdrive,
    winner: gs.winner,
    aiLevel: room.matchSettings.aiLevel,
    settings: {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
    },
    stats: gs.stats,
  };
  matchHistory.push(entry);
  if (matchHistory.length > 200) matchHistory = matchHistory.slice(-200);

  // Update adaptive AI learning profile from winning team's picks
  if (gs.winner === 1 || gs.winner === 2) {
    const winStats = gs.stats[gs.winner];
    const loseTeam = gs.winner === 1 ? 2 : 1;
    const loseStats = gs.stats[loseTeam];
    aiProfile.matchesAnalyzed += 1;
    for (const [mobId, count] of Object.entries(winStats.byMob)) {
      if (!aiProfile.mobScores[mobId]) aiProfile.mobScores[mobId] = { wins: 0, uses: 0 };
      aiProfile.mobScores[mobId].wins += count;
      aiProfile.mobScores[mobId].uses += count;
    }
    for (const [mobId, count] of Object.entries(loseStats.byMob)) {
      if (!aiProfile.mobScores[mobId]) aiProfile.mobScores[mobId] = { wins: 0, uses: 0 };
      aiProfile.mobScores[mobId].uses += count;
    }
    let topF = null;
    let topC = 0;
    for (const [f, c] of Object.entries(winStats.byFaction)) {
      if (c > topC) { topF = f; topC = c; }
    }
    if (topF && aiProfile.factionWins[topF] !== undefined) {
      aiProfile.factionWins[topF] += 1;
    }
  }

  try {
    fs.writeFileSync(MATCH_HISTORY_PATH, JSON.stringify(matchHistory, null, 2), 'utf8');
    fs.writeFileSync(AI_PROFILE_PATH, JSON.stringify(aiProfile, null, 2), 'utf8');
    console.log(`[STATS] Match saved (${room.code}) winner=${gs.winner} total=${matchHistory.length}`);
  } catch (err) {
    console.error('[STATS] Failed to save:', err.message);
  }
}

app.get('/api/stats', (_req, res) => {
  const topMobs = Object.entries(aiProfile.mobScores)
    .map(([mobId, s]) => ({
      mobId,
      winRate: s.uses > 0 ? Number((s.wins / s.uses).toFixed(2)) : 0,
      uses: s.uses,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.uses - a.uses)
    .slice(0, 10);
  res.json({
    totalMatches: matchHistory.length,
    aiProfile: {
      matchesAnalyzed: aiProfile.matchesAnalyzed,
      factionWins: aiProfile.factionWins,
      topMobs,
    },
    recentMatches: matchHistory.slice(-10),
  });
});

// Load static JSON configs
const mobs = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'mobs.json'), 'utf8')
);
const modeModifiers = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'mode_modifiers.json'), 'utf8')
);
const assetManifest = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'public', 'data', 'asset_manifest.json'),
    'utf8'
  )
);

const mobMap = new Map(mobs.map((m) => [m.id, m]));

// Game constants
const ROWS = 5;
const COLS = 20;
const TICK_RATE = 20;
const DT = 1 / TICK_RATE;
const STARTER_OPTIONS = [350, 700, 1200];
const BASE_HP_OPTIONS = [1000, 1500, 2500];
const ARENA_THEMES = [
  'general',
  'plant',
  'zombie',
  'human',
  'robot',
  'volcano',
  'labyrinth',
  'toxic_swamp',
  'ice_peaks',
];
const AI_LEVELS = {
  beginner: { label: 'Beginner', interval: 4.5, incomeMult: 0.7, legChance: 0.08, ultChance: 0.0, smartLane: 0.25, counterPick: 0.0 },
  easy:     { label: 'Easy',     interval: 3.4, incomeMult: 0.9, legChance: 0.16, ultChance: 0.15, smartLane: 0.45, counterPick: 0.2 },
  normal:   { label: 'Normal',   interval: 2.4, incomeMult: 1.0, legChance: 0.30, ultChance: 0.38, smartLane: 0.68, counterPick: 0.45 },
  hard:     { label: 'Hard',     interval: 1.5, incomeMult: 1.25, legChance: 0.50, ultChance: 0.70, smartLane: 0.88, counterPick: 0.75 },
  master:   { label: 'Master',   interval: 0.85, incomeMult: 1.55, legChance: 0.72, ultChance: 0.95, smartLane: 1.0, counterPick: 0.95 },
};

const ARENA_HAZARDS = {
  volcano: {
    icon: '🔥',
    damage: 12,
    interval: 1.0,
    cls: 'bomb',
    isHazard: (row, col) => col >= 7 && col <= 12,
  },
  labyrinth: {
    icon: '⚔️',
    damage: 15,
    interval: 1.5,
    cls: 'alert',
    isHazard: (row, col) =>
      [6, 10, 14].includes(Math.round(col)) &&
      (row + Math.floor(Math.round(col) / 2)) % 2 === 0,
  },
  toxic_swamp: {
    icon: '☠️',
    damage: 10,
    interval: 1.0,
    cls: 'plague',
    isHazard: (row, col) => (row === 1 || row === 3) && col >= 6 && col <= 13,
  },
  ice_peaks: {
    icon: '❄️',
    damage: 8,
    interval: 1.0,
    cls: 'emp',
    isHazard: (row, col) => col >= 7 && col <= 12,
  },
};

const PASSIVE_INCOME_AMOUNT = 10;
const PASSIVE_INCOME_INTERVAL = 1.0;
const OVERDRIVE_TIME = 120.0;
const OVERDRIVE_CHEST_INTERVAL = 5.0;
const COMBO_WINDOW = 5.0;
const ROW_BOMB_COOLDOWN = 25.0;
const ROW_BOMB_DAMAGE = 200;
const FACTION_ULT_COOLDOWN = 20.0;
const LEGENDARY_ULT_COOLDOWN = 25.0;
const LEGENDARY_ULT_DAMAGE = 220;

const MAX_CHESTS = 4;
const CHEST_MIN_INTERVAL = 10.0;
const CHEST_MAX_INTERVAL = 15.0;
const CHEST_MIN_REWARD = 50;
const CHEST_MAX_REWARD = 120;
const CHEST_COLLECT_RADIUS = 0.75;

const FACTION_BEATS = {
  plant: 'robot',
  robot: 'zombie',
  zombie: 'human',
  human: 'plant',
};
const FACTION_ADV_MULT = 1.25;
const FACTION_DIS_MULT = 0.85;

// Ensure optional assets folder exists
const mobsAssetsDir = path.join(__dirname, 'public', 'assets', 'mobs');
fs.mkdirSync(mobsAssetsDir, { recursive: true });

// Scan available multi-state sprites once on startup
const SPRITE_STATES = ['idle', 'walk', 'attack', 'hurt', 'dead', 'tower'];

function getAvailableSprites() {
  const available = {};
  for (const mob of mobs) {
    const mobDir = path.join(mobsAssetsDir, mob.id);
    if (!fs.existsSync(mobDir)) continue;
    let files;
    try {
      files = fs
        .readdirSync(mobDir)
        .filter((f) => /\.(png|webp|gif)$/i.test(f));
    } catch {
      continue;
    }
    if (files.length === 0) continue;

    const states = {};
    for (const st of SPRITE_STATES) {
      const match =
        files.find((f) => f.toLowerCase() === `${st}.png`) ||
        files.find((f) => f.toLowerCase() === `${st}.webp`) ||
        files.find((f) => f.toLowerCase() === `${st}.gif`);
      if (match) {
        states[st] = `/assets/mobs/${mob.id}/${match}`;
      }
    }
    if (!states.idle) {
      states.idle = `/assets/mobs/${mob.id}/${files[0]}`;
    }
    available[mob.id] = states;
  }
  return available;
}

const availableSprites = getAvailableSprites();

// ---------------- MULTI-ROOM ENGINE ----------------
const rooms = new Map(); // code -> Room object
const DEFAULT_ROOM_CODE = 'MAIN';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function generateRoomCode() {
  for (let i = 0; i < 50; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return String(Date.now()).slice(-6);
}

function randomChestTimer(isOverdrive = false) {
  if (isOverdrive) return OVERDRIVE_CHEST_INTERVAL;
  return CHEST_MIN_INTERVAL + Math.random() * (CHEST_MAX_INTERVAL - CHEST_MIN_INTERVAL);
}

function createInitialState(settings) {
  return {
    status: 'waiting',
    winner: null,
    tick: 0,
    elapsed: 0,
    overdrive: false,
    incomeTimer: PASSIVE_INCOME_INTERVAL,
    chestTimer: randomChestTimer(false),
    chests: [],
    hazardTimer: 1.0,
    aiTimer: 1.8,
    baseMaxHp: settings.baseMaxHp,
    points: { 1: settings.starterPoints, 2: settings.starterPoints },
    baseHp: { 1: settings.baseMaxHp, 2: settings.baseMaxHp },
    lowHpAlerted: { 1: false, 2: false },
    shieldTimer: { 1: 0, 2: 0 },
    frenzyTimer: { 1: 0, 2: 0 },
    ultCooldowns: {
      1: { bomb: 0, faction: 0, legendary: 0 },
      2: { bomb: 0, faction: 0, legendary: 0 },
    },
    combo: {
      1: { count: 0, timer: 0 },
      2: { count: 0, timer: 0 },
    },
    cooldowns: { 1: {}, 2: {} },
    stats: { 1: createEmptyTeamStats(), 2: createEmptyTeamStats() },
    matchSaved: false,
    units: [],
  };
}

function getOrCreateRoom(code) {
  const clean = sanitizeRoomCode(code) || DEFAULT_ROOM_CODE;
  let room = rooms.get(clean);
  if (!room) {
    const matchSettings = { starterPoints: 350, baseMaxHp: 1000, aiLevel: null };
    room = {
      code: clean,
      matchSettings,
      arena: 'general',
      players: { 1: null, 2: null },
      nextUnitId: 1,
      pendingSpawns: [],
      gameState: createInitialState(matchSettings),
      emptySince: null,
    };
    rooms.set(clean, room);
  }
  room.emptySince = null;
  return room;
}

function roomEmit(room, event, payload) {
  io.to(room.code).emit(event, payload);
}

function isP2Active(room) {
  return Boolean(room.players[2]) || Boolean(room.matchSettings.aiLevel);
}

function getFactionAdvantage(attackerFaction, defenderFaction) {
  if (!attackerFaction || !defenderFaction || attackerFaction === defenderFaction) {
    return 0;
  }
  if (FACTION_BEATS[attackerFaction] === defenderFaction) return 1;
  if (FACTION_BEATS[defenderFaction] === attackerFaction) return -1;
  return 0;
}

function computeUnitStats(mob, mode) {
  const mod = modeModifiers[mode];
  const cost = Math.round(mob.base_cost * mod.cost_multiplier);
  const maxHp = Math.round(mob.base_hp * mod.hp_multiplier);
  const isLegendary = mob.rarity === 'legendary';
  const isRare = mob.rarity === 'rare';
  const defaultCritChance = isLegendary ? 0.10 : isRare ? 0.07 : 0.05;
  const defaultCritMult = isLegendary ? 1.85 : isRare ? 1.65 : 1.50;
  const defaultCritRange = isLegendary
    ? 4
    : mob.range_type === 'melee' || mob.range_type === 'short'
      ? mob.max_range + 1
      : mob.max_range;
  return {
    mobId: mob.id,
    name: mob.name,
    faction: mob.faction,
    rangeType: mob.range_type,
    isLegendary,
    mode,
    cost,
    bounty: Math.floor(cost * mod.bounty_ratio),
    maxHp,
    hp: maxHp,
    damage: Math.round(mob.base_damage * mod.damage_multiplier),
    critChance: mob.crit_chance ?? defaultCritChance,
    critMultiplier: mob.crit_multiplier ?? defaultCritMult,
    critRange: mob.crit_range ?? defaultCritRange,
    attackCooldown: Number((mob.attack_cooldown * mod.attack_cooldown_multiplier).toFixed(2)),
    moveSpeed: Number((mob.move_speed * mod.move_speed_multiplier).toFixed(2)),
    minRange: mob.min_range,
    maxRange: mob.max_range,
    laneSpread: mob.lane_spread || 0,
    spawnCooldown: mob.spawn_cooldown,
    statuses: { stun: 0, poison: 0, slow: 0, frozen: 0, burn: 0 },
    statusTick: 0,
  };
}

function getActiveStatusList(u, gs) {
  const list = [];
  if (u.statuses) {
    for (const k of ['stun', 'poison', 'slow', 'frozen', 'burn']) {
      if (u.statuses[k] > 0) list.push(k);
    }
  }
  const isBerserk =
    (gs.frenzyTimer[u.team] > 0) ||
    (u.hp > 0 && u.hp <= u.maxHp * 0.35 && (u.rangeType === 'melee' || u.isLegendary));
  if (isBerserk) list.push('berserk');
  return list;
}

function applyOnHitStatuses(room, attacker, target, isCrit) {
  if (!target.statuses) return;
  const id = attacker.mobId;
  let newStatus = null;
  if (id === 'zombie_spitter' || id === 'zombie_plague_mage') {
    target.statuses.poison = Math.max(target.statuses.poison, 4.0);
    newStatus = 'poison';
  }
  if (id === 'plant_vine_whip' || id === 'plant_druid_sage') {
    target.statuses.slow = Math.max(target.statuses.slow, 3.0);
    newStatus = 'slow';
  }
  if (id === 'zombie_soul_archer') {
    target.statuses.frozen = Math.max(target.statuses.frozen, 2.5);
    newStatus = 'frozen';
  }
  if (id === 'human_pyro_captain' || id === 'human_mortar') {
    target.statuses.burn = Math.max(target.statuses.burn, 3.5);
    newStatus = 'burn';
  }
  if (
    (id === 'robot_crusher' || id === 'robot_tesla_lord' || id === 'robot_omega') &&
    (isCrit || Math.random() < 0.22)
  ) {
    target.statuses.stun = Math.max(target.statuses.stun, 1.2);
    newStatus = 'stun';
  }

  // Elemental / Status Reaction Combos (Atlantica Online style!)
  if (!newStatus || target.hp <= 0) return;
  const st = target.statuses;
  let reaction = null;
  if (newStatus === 'burn' && st.poison > 0) {
    st.poison = 0;
    target.hp -= 65;
    reaction = { name: 'TOXIC BLAST!', icon: '💥', bonus: 65, cls: 'crit' };
  } else if (newStatus === 'burn' && st.frozen > 0) {
    st.frozen = 0;
    target.hp -= 55;
    reaction = { name: 'MELT!', icon: '💧', bonus: 55, cls: 'emp' };
  } else if (newStatus === 'stun' && st.slow > 0) {
    st.slow = 0;
    target.hp -= 45;
    reaction = { name: 'CRUSH!', icon: '🔨', bonus: 45, cls: 'legendary' };
  } else if (newStatus === 'frozen' && st.poison > 0) {
    st.slow = Math.max(st.slow, 3.0);
    target.hp -= 40;
    reaction = { name: 'FROST BITE!', icon: '🧊', bonus: 40, cls: 'emp' };
  }

  if (reaction && room) {
    if (room.gameState.stats?.[attacker.team]) {
      room.gameState.stats[attacker.team].reactions += 1;
    }
    roomEmit(room, 'reaction_fx', {
      team: attacker.team,
      row: target.row,
      col: Number(target.col.toFixed(2)),
      targetId: target.id,
      ...reaction,
    });
  }
}

function isValidTowerZone(team, col) {
  if (team === 1) return col >= 0 && col <= 3;
  return col >= 16 && col <= 19;
}

function getTeamDir(team) {
  return team === 1 ? 1 : -1;
}

function getTeamFactionCounts(room, team) {
  const counts = { plant: 0, zombie: 0, human: 0, robot: 0 };
  let legCount = 0;
  for (const u of room.gameState.units) {
    if (u.team !== team || u.hp <= 0) continue;
    if (counts[u.faction] !== undefined) counts[u.faction]++;
    if (u.isLegendary) legCount++;
  }
  const readyFactions = Object.entries(counts)
    .filter(([, c]) => c >= 3)
    .map(([f]) => f);
  return { counts, readyFactions, readyFaction: readyFactions[0] || null, legCount };
}

function findClosestTarget(unit, allUnits, overrideMaxRange = null) {
  const dir = getTeamDir(unit.team);
  const effectiveMax = overrideMaxRange !== null ? overrideMaxRange : unit.maxRange;
  const spread = unit.laneSpread || 0;
  let closest = null;
  let minScore = Infinity;

  for (const other of allUnits) {
    if (other.team === unit.team || other.hp <= 0) continue;
    const rowDiff = Math.abs(other.row - unit.row);
    if (rowDiff > spread) continue;
    const dist = (other.col - unit.col) * dir;
    if (dist >= -0.35 && dist <= effectiveMax) {
      const score = dist + rowDiff * 0.35;
      if (score < minScore) {
        minScore = score;
        closest = other;
      }
    }
  }
  return closest;
}

function canAttackEnemyBase(unit, overrideMaxRange = null) {
  const dir = getTeamDir(unit.team);
  const effectiveMax = overrideMaxRange !== null ? overrideMaxRange : unit.maxRange;
  const enemyBaseCol = unit.team === 1 ? COLS - 1 : 0;
  const distToBase = (enemyBaseCol - unit.col) * dir;
  return distToBase >= 0 && distToBase <= effectiveMax;
}

function canWalkerAdvance(unit, allUnits) {
  if (findClosestTarget(unit, allUnits) || canAttackEnemyBase(unit)) {
    return false;
  }
  const dir = getTeamDir(unit.team);
  const nextCol = unit.col + dir * unit.moveSpeed * DT;
  if (nextCol < 0 || nextCol > COLS - 1) return false;

  const enemyBlocking = allUnits.some((other) => {
    if (other.team === unit.team || other.row !== unit.row || other.hp <= 0) {
      return false;
    }
    const dist = (other.col - unit.col) * dir;
    return dist >= -0.2 && dist <= 0.65;
  });
  return !enemyBlocking;
}

function resetRoomGame(room, newSettings) {
  if (newSettings && typeof newSettings === 'object') {
    if (STARTER_OPTIONS.includes(Number(newSettings.starterPoints))) {
      room.matchSettings.starterPoints = Number(newSettings.starterPoints);
    }
    if (BASE_HP_OPTIONS.includes(Number(newSettings.baseMaxHp))) {
      room.matchSettings.baseMaxHp = Number(newSettings.baseMaxHp);
    }
    if (newSettings.aiLevel !== undefined) {
      room.matchSettings.aiLevel =
        newSettings.aiLevel && AI_LEVELS[newSettings.aiLevel]
          ? newSettings.aiLevel
          : null;
    }
  }
  room.gameState = createInitialState(room.matchSettings);
  room.nextUnitId = 1;
  room.pendingSpawns = [];
  if (room.players[1] && isP2Active(room)) {
    room.gameState.status = 'playing';
  }
  roomEmit(room, 'settings_updated', {
    starterPoints: room.matchSettings.starterPoints,
    baseMaxHp: room.matchSettings.baseMaxHp,
    aiLevel: room.matchSettings.aiLevel,
  });
  broadcastRoomState(room, []);
}

function triggerBombUlt(room, team, row) {
  const gs = room.gameState;
  gs.ultCooldowns[team].bomb = ROW_BOMB_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const hitUnits = [];
  for (const u of gs.units) {
    if (u.team !== team && u.row === row && u.hp > 0) {
      u.hp -= ROW_BOMB_DAMAGE;
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: ROW_BOMB_DAMAGE });
    }
  }
  roomEmit(room, 'ult_fx', {
    type: 'bomb',
    team,
    row,
    hitUnits,
    label: `☄️ BOM BARIS! (${hitUnits.length} kena)`,
  });
}

function triggerFactionUlt(room, team, f, targetRow = null, targetCol = null) {
  const gs = room.gameState;
  gs.ultCooldowns[team].faction = FACTION_ULT_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const hitUnits = [];
  const healedUnits = [];
  const rowsHit = [];
  let label = '';

  if (f === 'plant') {
    // Targeted 3x3 Heal Bloom (or 4 lowest-HP allies if no cell given)
    let allies;
    if (Number.isInteger(targetRow) && Number.isInteger(targetCol)) {
      allies = gs.units.filter(
        (u) =>
          u.team === team &&
          u.hp > 0 &&
          Math.abs(u.row - targetRow) <= 1 &&
          Math.abs(Math.round(u.col) - targetCol) <= 2
      );
      label = `🌿 HEAL AREA! (+160 HP, ${allies.length} unit)`;
    } else {
      allies = gs.units
        .filter((u) => u.team === team && u.hp > 0)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
        .slice(0, 4);
      label = `🌿 HEAL BLOOM! (+160 HP, ${allies.length} unit)`;
    }
    for (const u of allies) {
      const before = u.hp;
      u.hp = Math.min(u.maxHp, u.hp + 160);
      healedUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), heal: Math.round(u.hp - before) || 160 });
    }
  } else if (f === 'zombie') {
    // Targeted single lane Plague (-100 HP + Poison)
    let row = Number.isInteger(targetRow) ? targetRow : -1;
    if (row < 0 || row >= ROWS) {
      const rowCounts = [0, 0, 0, 0, 0];
      for (const u of gs.units) {
        if (u.team !== team && u.hp > 0) rowCounts[u.row]++;
      }
      row = rowCounts.indexOf(Math.max(...rowCounts));
    }
    rowsHit.push(row);
    for (const u of gs.units) {
      if (u.team !== team && u.row === row && u.hp > 0) {
        u.hp -= 100;
        if (u.statuses) u.statuses.poison = Math.max(u.statuses.poison, 4.5);
        hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 100 });
      }
    }
    label = `🧟 PLAGUE LANE ${row + 1}! (-100 HP + Poison)`;
  } else if (f === 'human') {
    // Targeted lane Frenzy Rally (5s team frenzy + instant +60 HP boost on chosen lane)
    gs.frenzyTimer[team] = 5.0;
    if (Number.isInteger(targetRow) && targetRow >= 0 && targetRow < ROWS) {
      rowsHit.push(targetRow);
      for (const u of gs.units) {
        if (u.team === team && u.row === targetRow && u.hp > 0) {
          const before = u.hp;
          u.hp = Math.min(u.maxHp, u.hp + 60);
          healedUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), heal: Math.round(u.hp - before) || 60 });
        }
      }
      label = `🪖 FRENZY LANE ${targetRow + 1}! (Buff 5 dtk)`;
    } else {
      label = '🪖 FRENZY RALLY! (Buff 5 dtk)';
    }
  } else if (f === 'robot') {
    // Targeted 3x5 EMP area (-85 HP + Stun 1.5s) + Shield 3.5s
    gs.shieldTimer[team] = 3.5;
    let enemies;
    if (Number.isInteger(targetRow) && Number.isInteger(targetCol)) {
      enemies = gs.units.filter(
        (u) =>
          u.team !== team &&
          u.hp > 0 &&
          Math.abs(u.row - targetRow) <= 1 &&
          Math.abs(Math.round(u.col) - targetCol) <= 2
      );
      label = `🤖 EMP AREA! (${enemies.length} stun + Kebal 3.5s)`;
    } else {
      enemies = gs.units
        .filter((u) => u.team !== team && u.hp > 0)
        .sort((a, b) => (team === 1 ? a.col - b.col : b.col - a.col))
        .slice(0, 4);
      label = `🤖 EMP & SHIELD! (${enemies.length} stun + Kebal 3.5s)`;
    }
    for (const u of enemies) {
      u.hp -= 85;
      if (u.statuses) u.statuses.stun = Math.max(u.statuses.stun, 1.5);
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: 85 });
    }
  }
  roomEmit(room, 'ult_fx', { type: 'faction', faction: f, team, rows: rowsHit, hitUnits, healedUnits, label });
}

function triggerLegendaryUlt(room, team, targetRow = null) {
  const gs = room.gameState;
  const legs = gs.units.filter((u) => u.team === team && u.isLegendary && u.hp > 0);
  if (legs.length === 0) return false;
  gs.ultCooldowns[team].legendary = LEGENDARY_ULT_COOLDOWN;
  if (gs.stats?.[team]) gs.stats[team].ultsUsed += 1;
  const rowsHit =
    Number.isInteger(targetRow) && targetRow >= 0 && targetRow < ROWS
      ? [targetRow]
      : [...new Set(legs.map((l) => l.row))];
  const hitUnits = [];
  for (const u of gs.units) {
    if (u.team !== team && rowsHit.includes(u.row) && u.hp > 0) {
      u.hp -= LEGENDARY_ULT_DAMAGE;
      hitUnits.push({ id: u.id, row: u.row, col: Number(u.col.toFixed(2)), dmg: LEGENDARY_ULT_DAMAGE });
    }
  }
  roomEmit(room, 'ult_fx', {
    type: 'legendary',
    team,
    rows: rowsHit,
    casterIds: legs.map((l) => l.id),
    hitUnits,
    label: `⚡ LEGENDARY BURST${Number.isInteger(targetRow) ? ` LANE ${targetRow + 1}` : ''}! (-${LEGENDARY_ULT_DAMAGE} HP)`,
  });
  return true;
}

function getCounterFactionFor(targetFaction) {
  for (const [atk, def] of Object.entries(FACTION_BEATS)) {
    if (def === targetFaction) return atk;
  }
  return null;
}

function getLearnedMobWeight(mobId) {
  const s = aiProfile.mobScores[mobId];
  if (!s || s.uses < 3) return 1.0;
  return 0.6 + (s.wins / s.uses) * 1.4; // boosts proven winning mobs
}

function runAiTurn(room) {
  const gs = room.gameState;
  const levelKey = room.matchSettings.aiLevel;
  if (!levelKey || room.players[2] || gs.status !== 'playing') return;
  const cfg = AI_LEVELS[levelKey];
  if (!cfg) return;

  const team = 2;
  const uinfo = getTeamFactionCounts(room, team);
  const p1Units = gs.units.filter((u) => u.team === 1 && u.hp > 0);

  // Smart targeted ultimates
  if (Math.random() < cfg.ultChance) {
    const p1Counts = [0, 0, 0, 0, 0];
    for (const u of p1Units) p1Counts[u.row]++;
    const bestEnemyRow = p1Counts.indexOf(Math.max(...p1Counts));

    if (uinfo.legCount > 0 && gs.ultCooldowns[team].legendary <= 0 && p1Counts[bestEnemyRow] >= 1) {
      triggerLegendaryUlt(room, team, bestEnemyRow);
      return;
    }
    if (uinfo.readyFactions.length > 0 && gs.ultCooldowns[team].faction <= 0) {
      const f = uinfo.readyFactions[Math.floor(Math.random() * uinfo.readyFactions.length)];
      if (f === 'plant') {
        const wounded = gs.units
          .filter((u) => u.team === team && u.hp > 0 && u.hp < u.maxHp * 0.85)
          .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
        if (wounded) {
          triggerFactionUlt(room, team, f, wounded.row, Math.round(wounded.col));
          return;
        }
      } else if (f === 'robot' && p1Units.length > 0) {
        const threat = [...p1Units].sort((a, b) => b.col - a.col)[0];
        triggerFactionUlt(room, team, f, threat.row, Math.round(threat.col));
        return;
      } else if (f === 'zombie' && p1Counts[bestEnemyRow] >= 2) {
        triggerFactionUlt(room, team, f, bestEnemyRow, null);
        return;
      } else if (f === 'human') {
        triggerFactionUlt(room, team, f, bestEnemyRow, null);
        return;
      }
    }
    if (gs.ultCooldowns[team].bomb <= 0 && p1Counts[bestEnemyRow] >= 2) {
      triggerBombUlt(room, team, bestEnemyRow);
      return;
    }
  }

  // Pick lane: prioritize most dangerous P1 threat, then bonus chest, then random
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

  // Smart formation: melee/short towers at cols 16-17, ranged towers at cols 18-19
  const ownTowers = gs.units.filter((u) => u.team === team && u.mode === 'tower');
  const wantTower = ownTowers.length < (levelKey === 'master' ? 8 : 5) && Math.random() < 0.42;
  const mode = wantTower ? 'tower' : 'walker';

  const affordable = mobs.filter((m) => {
    if ((gs.cooldowns[team][m.id] || 0) > 0) return false;
    return gs.points[team] >= computeUnitStats(m, mode).cost;
  });
  if (affordable.length === 0) return;

  // Counter-faction selection + adaptive win-rate weighting
  let pool = affordable;
  if (dominantEnemyFaction && Math.random() < cfg.counterPick) {
    const counterF = getCounterFactionFor(dominantEnemyFaction);
    const counters = affordable.filter((m) => m.faction === counterF);
    if (counters.length > 0) pool = counters;
  }

  const legendaries = pool.filter((m) => m.rarity === 'legendary');
  let chosen;
  if (legendaries.length > 0 && Math.random() < cfg.legChance) {
    chosen = legendaries[Math.floor(Math.random() * legendaries.length)];
  } else {
    // Weighted pick using learned match history scores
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

  const stats = computeUnitStats(chosen, mode);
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

function tickRoom(room) {
  const gs = room.gameState;
  if (gs.status !== 'playing') return;

  gs.tick++;
  gs.elapsed += DT;
  const shots = [];

  if (!gs.overdrive && gs.elapsed >= OVERDRIVE_TIME) {
    gs.overdrive = true;
    gs.chestTimer = Math.min(gs.chestTimer, OVERDRIVE_CHEST_INTERVAL);
    roomEmit(room, 'overdrive_started', { elapsed: Math.floor(gs.elapsed) });
  }

  gs.incomeTimer -= DT;
  if (gs.incomeTimer <= 0) {
    gs.points[1] += PASSIVE_INCOME_AMOUNT;
    const aiMult =
      room.matchSettings.aiLevel && !room.players[2]
        ? AI_LEVELS[room.matchSettings.aiLevel].incomeMult
        : 1.0;
    gs.points[2] += Math.round(PASSIVE_INCOME_AMOUNT * aiMult);
    gs.incomeTimer += PASSIVE_INCOME_INTERVAL;
  }

  if (room.matchSettings.aiLevel && !room.players[2]) {
    gs.aiTimer -= DT;
    if (gs.aiTimer <= 0) {
      runAiTurn(room);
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

  if (gs.chests.length < MAX_CHESTS) {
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
      // Poison & Burn Damage-over-Time tick every 1.0s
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
      applyOnHitStatuses(room, u, target, isCrit);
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

  if (gs.baseHp[1] <= 0 || gs.baseHp[2] <= 0) {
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

  broadcastRoomState(room, shots);
}

// Global 20 Hz game loop across all active rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.emptySince && now - room.emptySince > 5 * 60 * 1000 && code !== DEFAULT_ROOM_CODE) {
      rooms.delete(code);
      continue;
    }
    tickRoom(room);
  }
}, 1000 / TICK_RATE);

function broadcastRoomState(room, shots = []) {
  const gs = room.gameState;
  const roundedCooldowns = { 1: {}, 2: {} };
  for (const team of [1, 2]) {
    for (const [mobId, val] of Object.entries(gs.cooldowns[team])) {
      roundedCooldowns[team][mobId] = Number(val.toFixed(1));
    }
  }

  const spawns = room.pendingSpawns;
  room.pendingSpawns = [];

  const ultStatus = {
    1: {
      bombCd: Number(gs.ultCooldowns[1].bomb.toFixed(1)),
      factionCd: Number(gs.ultCooldowns[1].faction.toFixed(1)),
      legendaryCd: Number(gs.ultCooldowns[1].legendary.toFixed(1)),
      shield: Number(gs.shieldTimer[1].toFixed(1)),
      frenzy: Number(gs.frenzyTimer[1].toFixed(1)),
      ...getTeamFactionCounts(room, 1),
    },
    2: {
      bombCd: Number(gs.ultCooldowns[2].bomb.toFixed(1)),
      factionCd: Number(gs.ultCooldowns[2].faction.toFixed(1)),
      legendaryCd: Number(gs.ultCooldowns[2].legendary.toFixed(1)),
      shield: Number(gs.shieldTimer[2].toFixed(1)),
      frenzy: Number(gs.frenzyTimer[2].toFixed(1)),
      ...getTeamFactionCounts(room, 2),
    },
  };

  roomEmit(room, 'state_update', {
    roomCode: room.code,
    status: gs.status,
    winner: gs.winner,
    tick: gs.tick,
    elapsed: Math.floor(gs.elapsed),
    overdrive: gs.overdrive,
    baseMaxHp: gs.baseMaxHp,
    points: gs.points,
    baseHp: gs.baseHp,
    chests: gs.chests,
    ultStatus,
    aiLevel: room.matchSettings.aiLevel,
    combo: { 1: gs.combo[1].count, 2: gs.combo[2].count },
    cooldowns: roundedCooldowns,
    playersConnected: {
      1: Boolean(room.players[1]),
      2: Boolean(room.players[2]),
    },
    units: gs.units.map((u) => ({
      id: u.id,
      team: u.team,
      mobId: u.mobId,
      mode: u.mode,
      row: u.row,
      col: Number(u.col.toFixed(2)),
      hp: Math.max(0, Math.round(u.hp)),
      maxHp: u.maxHp,
      moving: Boolean(u.isMoving),
      statuses: getActiveStatusList(u, gs),
    })),
    shots,
    spawns,
  });
}

function assignTeamInRoom(socket, room, team) {
  if (room.players[1] === socket.id) room.players[1] = null;
  if (room.players[2] === socket.id) room.players[2] = null;
  if (team === 1 || team === 2) room.players[team] = socket.id;
  socket.data.team = team;
  socket.emit('team_assigned', { team });

  if (room.players[1] && isP2Active(room)) {
    if (room.gameState.status === 'waiting') room.gameState.status = 'playing';
  } else if (room.gameState.status === 'playing') {
    room.gameState.status = 'waiting';
  }
}

function joinSocketToRoom(socket, requestedCode) {
  // Leave previous room if any
  const prevCode = socket.data.roomCode;
  if (prevCode) {
    const prevRoom = rooms.get(prevCode);
    socket.leave(prevCode);
    if (prevRoom) {
      if (prevRoom.players[1] === socket.id) prevRoom.players[1] = null;
      if (prevRoom.players[2] === socket.id) prevRoom.players[2] = null;
      if (!prevRoom.players[1] && !prevRoom.players[2]) prevRoom.emptySince = Date.now();
      if (prevRoom.gameState.status === 'playing' && !(prevRoom.players[1] && isP2Active(prevRoom))) {
        prevRoom.gameState.status = 'waiting';
      }
      broadcastRoomState(prevRoom, []);
    }
  }

  const room = getOrCreateRoom(requestedCode);
  socket.join(room.code);
  socket.data.roomCode = room.code;

  let initialTeam = null;
  if (!room.players[1]) initialTeam = 1;
  else if (!room.players[2]) initialTeam = 2;
  if (initialTeam) room.players[initialTeam] = socket.id;
  socket.data.team = initialTeam;

  console.log(
    `[JOIN] ${socket.id.slice(0, 6)} -> Room:${room.code} ${initialTeam ? `P${initialTeam}` : 'Spectator'} | IP:${socket.handshake.address}`
  );

  socket.emit('init', {
    roomCode: room.code,
    team: initialTeam,
    rows: ROWS,
    cols: COLS,
    baseMaxHp: room.gameState.baseMaxHp,
    matchSettings: room.matchSettings,
    arena: room.arena,
    starterOptions: STARTER_OPTIONS,
    baseHpOptions: BASE_HP_OPTIONS,
    aiLevels: Object.entries(AI_LEVELS).map(([id, cfg]) => ({ id, label: cfg.label })),
    mobs,
    modeModifiers,
    assetManifest,
    availableSprites,
  });

  if (room.players[1] && isP2Active(room) && room.gameState.status === 'waiting') {
    room.gameState.status = 'playing';
  }
  broadcastRoomState(room, []);
}

function getCurrentRoom(socket) {
  return socket.data.roomCode ? rooms.get(socket.data.roomCode) : null;
}

// Socket.io connection handling
io.on('connection', (socket) => {
  const queryRoom = sanitizeRoomCode(socket.handshake.query?.room || '');
  joinSocketToRoom(socket, queryRoom || DEFAULT_ROOM_CODE);

  socket.on('create_room', () => {
    const code = generateRoomCode();
    joinSocketToRoom(socket, code);
  });

  socket.on('join_room', (payload = {}) => {
    const code = sanitizeRoomCode(payload.roomCode || '');
    if (!code) return socket.emit('error_msg', 'Kode room tidak valid.');
    joinSocketToRoom(socket, code);
  });

  socket.on('claim_team', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const targetTeam = payload.team;
    if (targetTeam !== 1 && targetTeam !== 2) return;

    const currentHolderId = room.players[targetTeam];
    if (currentHolderId && currentHolderId !== socket.id) {
      if (!payload.force) return socket.emit('error_msg', `Slot P${targetTeam} sedang dipakai.`);
      const oldSocket = io.sockets.sockets.get(currentHolderId);
      if (oldSocket) {
        oldSocket.data.team = null;
        oldSocket.emit('team_assigned', { team: null });
        oldSocket.emit('error_msg', `Slot P${targetTeam} diambil alih perangkat lain.`);
      }
    }
    assignTeamInRoom(socket, room, targetTeam);
    broadcastRoomState(room, []);
  });

  socket.on('reset_slots', () => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    for (const t of [1, 2]) {
      const holderId = room.players[t];
      if (holderId) {
        const s = io.sockets.sockets.get(holderId);
        if (s) {
          s.data.team = null;
          s.emit('team_assigned', { team: null });
        }
        room.players[t] = null;
      }
    }
    if (room.gameState.status === 'playing') room.gameState.status = 'waiting';
    broadcastRoomState(room, []);
  });

  socket.on('spawn_unit', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return socket.emit('error_msg', 'Room tidak ditemukan, refresh browser.');
    const gs = room.gameState;
    const assignedTeam = socket.data.team;
    if (!assignedTeam) {
      return socket.emit('error_msg', 'Kamu mode Spectator — ambil slot P1/P2 dulu!');
    }
    if (gs.status !== 'playing') {
      return socket.emit('error_msg', 'Game belum mulai — tunggu P2 atau aktifkan Lawan AI di ⚙️.');
    }

    const { mobId, mode, row, col } = payload;
    const mob = mobMap.get(mobId);
    if (!mob) return socket.emit('error_msg', 'Mob tidak valid.');
    if (mode !== 'tower' && mode !== 'walker') return socket.emit('error_msg', 'Mode tidak valid.');
    if (!Number.isInteger(row) || row < 0 || row >= ROWS) return socket.emit('error_msg', 'Baris tidak valid.');
    if ((gs.cooldowns[assignedTeam][mobId] || 0) > 0) {
      return socket.emit('error_msg', `${mob.name} masih cooldown (${gs.cooldowns[assignedTeam][mobId].toFixed(1)}s).`);
    }

    const stats = computeUnitStats(mob, mode);
    if (gs.points[assignedTeam] < stats.cost) {
      return socket.emit('error_msg', `Koin kurang! Butuh ${stats.cost}, punya ${gs.points[assignedTeam]}.`);
    }

    let spawnCol = assignedTeam === 1 ? 0 : COLS - 1;
    if (mode === 'tower') {
      if (!Number.isInteger(col) || !isValidTowerZone(assignedTeam, col)) {
        return socket.emit('error_msg', `Di luar zona Tower P${assignedTeam} (${assignedTeam === 1 ? 'kolom 1-4' : 'kolom 17-20'}).`);
      }
      const occupied = gs.units.some(
        (u) => u.mode === 'tower' && u.row === row && Math.round(u.col) === col
      );
      if (occupied) return socket.emit('error_msg', 'Sel sudah terisi Tower.');
      spawnCol = col;
    }

    gs.points[assignedTeam] -= stats.cost;
    gs.cooldowns[assignedTeam][mobId] = stats.spawnCooldown;
    if (gs.stats?.[assignedTeam]) {
      gs.stats[assignedTeam].spawns += 1;
      gs.stats[assignedTeam].byMob[mobId] = (gs.stats[assignedTeam].byMob[mobId] || 0) + 1;
      if (gs.stats[assignedTeam].byFaction[stats.faction] !== undefined) {
        gs.stats[assignedTeam].byFaction[stats.faction] += 1;
      }
    }
    gs.units.push({
      id: room.nextUnitId++,
      team: assignedTeam,
      ...stats,
      row,
      col: spawnCol,
      attackTimer: 0,
    });
    room.pendingSpawns.push({
      team: assignedTeam,
      mobId: stats.mobId,
      name: stats.name,
      mode: stats.mode,
      isLegendary: stats.isLegendary,
    });
    if (stats.isLegendary) {
      roomEmit(room, 'legendary_spawned', {
        team: assignedTeam,
        mobId: stats.mobId,
        name: stats.name,
        faction: stats.faction,
        row,
      });
    }
  });

  socket.on('use_bomb', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].bomb > 0) return socket.emit('error_msg', 'Bom Baris masih cooldown.');
    const row = payload.row;
    if (!Number.isInteger(row) || row < 0 || row >= ROWS) return;
    triggerBombUlt(room, team, row);
    broadcastRoomState(room, []);
  });

  socket.on('use_faction_ult', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].faction > 0) return socket.emit('error_msg', 'Ult Faksi masih cooldown.');
    const info = getTeamFactionCounts(room, team);
    if (info.readyFactions.length === 0) return socket.emit('error_msg', 'Butuh minimal 3 unit dari faksi sama!');
    const chosen =
      payload.faction && info.readyFactions.includes(payload.faction)
        ? payload.faction
        : info.readyFactions[0];
    triggerFactionUlt(room, team, chosen, payload.row, payload.col);
    broadcastRoomState(room, []);
  });

  socket.on('use_legendary_ult', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].legendary > 0) return socket.emit('error_msg', 'Ult Legendary masih cooldown.');
    if (!triggerLegendaryUlt(room, team, payload.row)) return socket.emit('error_msg', 'Panggil ★ Legendary dulu di arena!');
    broadcastRoomState(room, []);
  });

  socket.on('sell_tower', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (!room || !assignedTeam || room.gameState.status !== 'playing') return;
    const { row, col } = payload;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return;

    const gs = room.gameState;
    const idx = gs.units.findIndex(
      (u) => u.team === assignedTeam && u.mode === 'tower' && u.row === row && Math.round(u.col) === col
    );
    if (idx === -1) return socket.emit('error_msg', 'Tidak ada Tower milikmu di sel itu.');

    const removed = gs.units.splice(idx, 1)[0];
    const refund = Math.floor(removed.cost * 0.5);
    gs.points[assignedTeam] += refund;
    roomEmit(room, 'tower_sold', { team: assignedTeam, row: removed.row, col: Math.round(removed.col), refund });
    broadcastRoomState(room, []);
  });

  socket.on('restart_game', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (room && (assignedTeam === 1 || assignedTeam === 2)) {
      resetRoomGame(room, payload);
    }
  });

  socket.on('set_arena', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const theme = payload.arena;
    if (!ARENA_THEMES.includes(theme)) return;
    room.arena = theme;
    room.gameState.hazardTimer = 1.0;
    roomEmit(room, 'arena_updated', { arena: room.arena });
  });

  socket.on('set_ai', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    room.matchSettings.aiLevel = payload.aiLevel && AI_LEVELS[payload.aiLevel] ? payload.aiLevel : null;
    if (room.players[1] && isP2Active(room) && room.gameState.status === 'waiting') {
      room.gameState.status = 'playing';
    } else if (!isP2Active(room) && room.gameState.status === 'playing') {
      room.gameState.status = 'waiting';
    }
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
    });
    broadcastRoomState(room, []);
  });

  socket.on('disconnect', () => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const wasTeam = room.players[1] === socket.id ? 1 : room.players[2] === socket.id ? 2 : null;
    if (room.players[1] === socket.id) room.players[1] = null;
    if (room.players[2] === socket.id) room.players[2] = null;
    if (!room.players[1] && !room.players[2]) room.emptySince = Date.now();
    if (room.gameState.status === 'playing' && !(room.players[1] && isP2Active(room))) {
      room.gameState.status = 'waiting';
    }
    console.log(`[LEAVE] ${socket.id.slice(0, 6)} Room:${room.code} (${wasTeam ? `P${wasTeam}` : 'Spectator'})`);
    broadcastRoomState(room, []);
  });
});

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips.length ? ips : ['localhost'];
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  const spriteCount = Object.keys(availableSprites).length;
  console.log('=== Faction Wars LAN & Online Defense 5x20 ===');
  console.log(`- Lokal   : http://localhost:${PORT}`);
  for (const ip of getLocalIPs()) {
    console.log(`- LAN/HP  : http://${ip}:${PORT}`);
  }
  console.log(`- Sprites : ${spriteCount}/${mobs.length} terdeteksi (multi-room ready)`);
});
