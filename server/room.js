const {
  ROWS,
  COLS,
  STARTER_OPTIONS,
  BASE_HP_OPTIONS,
  FACTIONS,
  AI_LEVELS,
  PASSIVE_INCOME_INTERVAL,
  OVERDRIVE_CHEST_INTERVAL,
  CHEST_MIN_INTERVAL,
  CHEST_MAX_INTERVAL,
  DEFAULT_ROOM_CODE,
  ROOM_CHARS,
  COUNTDOWN_SECONDS,
  RAID_TOTAL_WAVES,
  RAID_BOSS_CATALOG,
  RAID_BOSS_WAVES,
  getBossArena,
  mobs,
  modeModifiers,
  assetManifest,
} = require('./constants');
const { createEmptyTeamStats } = require('./storage');
const { getAvailableSprites } = require('./sprites');
const { getTeamFactionCounts, getActiveStatusList } = require('./combat');
const { towerCombinations, walkerCombinations, hybridCombinations } = require('./combinations');

const rooms = new Map();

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
    endReason: null,
    lastActionAt: { 1: Date.now(), 2: Date.now() },
    lastHeartbeatAt: { 1: Date.now(), 2: Date.now() },
    afkWarned: { 1: false, 2: false },
    tick: 0,
    elapsed: 0,
    countdownTimer: 0,
    lastCountdownInt: 0,
    overdrive: false,
    raidWave: 0,
    raidBossesDefeated: 0,
    raidNextWaveTimer: 1.2,
    raidWaveSpawnQueue: 0,
    raidMinionTimer: 1.8,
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
    itemCooldowns: {
      1: { heal: 0, barrier: 0, haste: 0, frost: 0 },
      2: { heal: 0, barrier: 0, haste: 0, frost: 0 },
    },
    itemUses: {
      1: { heal: 0, barrier: 0, haste: 0, frost: 0 },
      2: { heal: 0, barrier: 0, haste: 0, frost: 0 },
    },
    combo: {
      1: { count: 0, timer: 0 },
      2: { count: 0, timer: 0 },
    },
    cooldowns: { 1: {}, 2: {} },
    stats: { 1: createEmptyTeamStats(), 2: createEmptyTeamStats() },
    towerLinks: [],
    matchSaved: false,
    units: [],
  };
}

function getOrCreateRoom(code) {
  const clean = sanitizeRoomCode(code) || DEFAULT_ROOM_CODE;
  let room = rooms.get(clean);
  if (!room) {
    const matchSettings = {
      starterPoints: 350,
      baseMaxHp: 1000,
      aiLevel: null,
      deckMode: 'faction', // 'faction' | 'mix'
      gameMode: 'pvp',     // 'pvp' | 'raid'
      raidBossId: 'boss_human_king_arthur',
    };
    room = {
      code: clean,
      matchSettings,
      arena: 'general',
      factions: { 1: 'human', 2: 'zombie' },
      playerNames: { 1: 'P1', 2: 'P2' },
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

function isP2Active(room) {
  return Boolean(room.players[2]) || Boolean(room.matchSettings.aiLevel) || room.matchSettings.gameMode === 'raid';
}

function broadcastRoomState(io, room, shots = []) {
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

  const activeBoss = gs.units.find((u) => (u.isBoss || u.isMiniBoss) && u.hp > 0) || null;
  const selectedBoss = RAID_BOSS_CATALOG[room.matchSettings.raidBossId] || RAID_BOSS_CATALOG.boss_human_king_arthur;
  const raidInfo = room.matchSettings.gameMode === 'raid' ? {
    wave: gs.raidWave,
    totalWaves: RAID_TOTAL_WAVES,
    bossesDefeated: gs.raidBossesDefeated,
    selectedBossId: selectedBoss.id,
    selectedBossName: selectedBoss.name,
    boss: activeBoss ? {
      name: activeBoss.name,
      hp: Math.max(0, Math.round(activeBoss.hp)),
      maxHp: activeBoss.maxHp,
      mobId: activeBoss.mobId,
      isMiniBoss: Boolean(activeBoss.isMiniBoss),
    } : null,
  } : null;

  const playerRanks = { 1: null, 2: null };
  try {
    const rankEcon = require('./rankEconomy');
    for (const t of [1, 2]) {
      const nm = room.playerNames?.[t];
      if (!room.players[t] || !nm) continue;
      const ps = rankEcon.getProfileSummary(nm, nm);
      if (ps) playerRanks[t] = { rank: ps.rank, rp: ps.rp, tier: ps.tier };
    }
  } catch {}

  const raidItemStatus = room.matchSettings.gameMode === 'raid' ? {
    1: {
      heal: Number((gs.itemCooldowns?.[1]?.heal || 0).toFixed(1)),
      barrier: Number((gs.itemCooldowns?.[1]?.barrier || 0).toFixed(1)),
      haste: Number((gs.itemCooldowns?.[1]?.haste || 0).toFixed(1)),
      frost: Number((gs.itemCooldowns?.[1]?.frost || 0).toFixed(1)),
    },
    2: {
      heal: Number((gs.itemCooldowns?.[2]?.heal || 0).toFixed(1)),
      barrier: Number((gs.itemCooldowns?.[2]?.barrier || 0).toFixed(1)),
      haste: Number((gs.itemCooldowns?.[2]?.haste || 0).toFixed(1)),
      frost: Number((gs.itemCooldowns?.[2]?.frost || 0).toFixed(1)),
    },
  } : null;

  io.to(room.code).emit('state_update', {
    roomCode: room.code,
    status: gs.status,
    winner: gs.winner,
    endReason: gs.endReason || null,
    tick: gs.tick,
    elapsed: Math.floor(gs.elapsed),
    countdown: gs.status === 'countdown' ? Math.max(0, Math.ceil(gs.countdownTimer)) : 0,
    overdrive: gs.overdrive,
    baseMaxHp: gs.baseMaxHp,
    points: gs.points,
    baseHp: gs.baseHp,
    chests: gs.chests,
    towerLinks: gs.towerLinks || [],
    ultStatus,
    raidItemStatus,
    aiLevel: room.matchSettings.aiLevel,
    deckMode: room.matchSettings.deckMode,
    gameMode: room.matchSettings.gameMode,
    raidInfo,
    factions: room.factions,
    combo: { 1: gs.combo[1].count, 2: gs.combo[2].count },
    cooldowns: roundedCooldowns,
    playersConnected: {
      1: Boolean(room.players[1]),
      2: Boolean(room.players[2]),
    },
    playerNames: room.playerNames || { 1: 'P1', 2: 'P2' },
    playerRanks,
    stats: gs.status === 'ended' ? gs.stats : undefined,
    rewards: gs.status === 'ended' ? (gs.matchRewards || null) : undefined,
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
      isBoss: Boolean(u.isBoss),
      isBarrier: Boolean(u.isBarrier),
      statuses: getActiveStatusList(u, gs),
    })),
    shots,
    spawns,
  });
}

function resetRoomGame(io, room, newSettings) {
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
    if (newSettings.deckMode === 'faction' || newSettings.deckMode === 'mix') {
      room.matchSettings.deckMode = newSettings.deckMode;
    }
    if (newSettings.gameMode === 'pvp' || newSettings.gameMode === 'raid') {
      room.matchSettings.gameMode = newSettings.gameMode;
    }
    if (newSettings.raidBossId && RAID_BOSS_CATALOG[newSettings.raidBossId]) {
      room.matchSettings.raidBossId = newSettings.raidBossId;
    }
    if (room.matchSettings.gameMode === 'raid') {
      const autoArena = getBossArena(room.matchSettings.raidBossId);
      if (room.arena !== autoArena) {
        room.arena = autoArena;
        io.to(room.code).emit('arena_updated', { arena: autoArena, autoRaid: true });
      }
    }
    if (newSettings.p1Faction && FACTIONS.includes(newSettings.p1Faction)) {
      room.factions[1] = newSettings.p1Faction;
    }
    if (newSettings.p2Faction && FACTIONS.includes(newSettings.p2Faction)) {
      room.factions[2] = newSettings.p2Faction;
    } else if (room.matchSettings.aiLevel && !room.players[2] && room.matchSettings.gameMode !== 'raid') {
      // Randomize PvE AI faction across all 5 factions (preferring a different faction from P1)
      const pool = FACTIONS.filter((f) => f !== room.factions[1]);
      const pick = pool.length ? pool : FACTIONS;
      room.factions[2] = pick[Math.floor(Math.random() * pick.length)];
    }
  }
  room.gameState = createInitialState(room.matchSettings);
  room.nextUnitId = 1;
  room.pendingSpawns = [];
  if (room.players[1] && isP2Active(room)) {
    room.gameState.status = 'countdown';
    room.gameState.countdownTimer = COUNTDOWN_SECONDS;
    room.gameState.lastCountdownInt = Math.ceil(COUNTDOWN_SECONDS);
    io.to(room.code).emit('countdown', { count: Math.ceil(COUNTDOWN_SECONDS) });
  }
  io.to(room.code).emit('settings_updated', {
    starterPoints: room.matchSettings.starterPoints,
    baseMaxHp: room.matchSettings.baseMaxHp,
    aiLevel: room.matchSettings.aiLevel,
    deckMode: room.matchSettings.deckMode,
    gameMode: room.matchSettings.gameMode,
    raidBossId: room.matchSettings.raidBossId,
    factions: room.factions,
  });
  broadcastRoomState(io, room, []);
}

function assignTeamInRoom(socket, room, team) {
  if (room.players[1] === socket.id) room.players[1] = null;
  if (room.players[2] === socket.id) room.players[2] = null;
  if (team === 1 || team === 2) room.players[team] = socket.id;
  socket.data.team = team;
  socket.emit('team_assigned', { team });

  if (room.players[1] && isP2Active(room)) {
    if (room.gameState.status === 'waiting') {
      // Wait for explicit start_game from lobby so players can pick factions & settings first!
    }
  } else if (room.gameState.status === 'playing' || room.gameState.status === 'countdown') {
    room.gameState.status = 'waiting';
  }
}

function sanitizePlayerName(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/[<>]/g, '').slice(0, 14);
  return cleaned || fallback;
}

function joinSocketToRoom(io, socket, requestedCode, playerName = '') {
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
      broadcastRoomState(io, prevRoom, []);
    }
  }

  const room = getOrCreateRoom(requestedCode);
  socket.join(room.code);
  socket.data.roomCode = room.code;

  let initialTeam = null;
  if (!room.players[1]) initialTeam = 1;
  else if (!room.players[2]) initialTeam = 2;
  if (initialTeam) {
    room.players[initialTeam] = socket.id;
    room.playerNames[initialTeam] = sanitizePlayerName(playerName || socket.data.playerName, `P${initialTeam}`);
  }
  socket.data.team = initialTeam;

  console.log(
    `[JOIN] ${socket.id.slice(0, 6)} (${room.playerNames[initialTeam] || 'Spec'}) -> Room:${room.code} ${initialTeam ? `P${initialTeam}` : 'Spectator'} | IP:${socket.handshake.address}`
  );

  socket.emit('init', {
    roomCode: room.code,
    team: initialTeam,
    rows: ROWS,
    cols: COLS,
    baseMaxHp: room.gameState.baseMaxHp,
    matchSettings: room.matchSettings,
    factions: room.factions,
    playerNames: room.playerNames,
    arena: room.arena,
    starterOptions: STARTER_OPTIONS,
    baseHpOptions: BASE_HP_OPTIONS,
    aiLevels: Object.entries(AI_LEVELS).map(([id, cfg]) => ({ id, label: cfg.label })),
    mobs,
    modeModifiers,
    assetManifest,
    availableSprites: getAvailableSprites(),
    comboCatalog: { tower: towerCombinations, walker: walkerCombinations, hybrid: hybridCombinations },
  });

  broadcastRoomState(io, room, []);
}

function getCurrentRoom(socket) {
  return socket.data.roomCode ? rooms.get(socket.data.roomCode) : null;
}

module.exports = {
  rooms,
  sanitizeRoomCode,
  sanitizePlayerName,
  generateRoomCode,
  randomChestTimer,
  createInitialState,
  getOrCreateRoom,
  isP2Active,
  broadcastRoomState,
  resetRoomGame,
  assignTeamInRoom,
  joinSocketToRoom,
  getCurrentRoom,
};
