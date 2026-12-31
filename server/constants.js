const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');

const mobs = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'data', 'mobs.json'), 'utf8')
);
const modeModifiers = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'data', 'mode_modifiers.json'), 'utf8')
);
const assetManifest = JSON.parse(
  fs.readFileSync(path.join(ROOT_DIR, 'public', 'data', 'asset_manifest.json'), 'utf8')
);
const FACTIONS_PATH = path.join(ROOT_DIR, 'data', 'factions.json');
const factionMaster = fs.existsSync(FACTIONS_PATH)
  ? JSON.parse(fs.readFileSync(FACTIONS_PATH, 'utf8'))
  : [
      { id: 'plant', name: 'Plant', enabled: true },
      { id: 'zombie', name: 'Zombie', enabled: true },
      { id: 'human', name: 'Human', enabled: true },
      { id: 'robot', name: 'Robot', enabled: true },
      { id: 'worm', name: 'Giant Worm', enabled: true },
    ];

const mobMap = new Map(mobs.map((m) => [m.id, m]));

const ROWS = 5;
const COLS = 20;
const TICK_RATE = 20;
const DT = 1 / TICK_RATE;
const STARTER_OPTIONS = [350, 700, 1200];
const BASE_HP_OPTIONS = [1000, 1500, 2500];
const FACTIONS = factionMaster.filter((f) => f.enabled !== false).map((f) => f.id);

function syncFactionsInPlace() {
  const active = factionMaster.filter((f) => f.enabled !== false).map((f) => f.id);
  FACTIONS.splice(0, FACTIONS.length, ...active);
}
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

const ARENA_TERRAIN_EFFECTS = {
  general: { label: 'Netral' },
  plant: {
    label: 'Hutan: +2 Regen HP/s di tengah',
    regenPerSec: 2,
    inZone: (col) => col >= 6 && col <= 13,
  },
  human: {
    label: 'Benteng: Shield -10% DMG di zona tower',
    shieldPct: 0.10,
    inZone: (col) => col <= 3 || col >= 16,
  },
  zombie: {
    label: 'Kuburan: +5% Lifesteal di tengah',
    lifeStealPct: 0.05,
    inZone: (col) => col >= 6 && col <= 13,
  },
  robot: {
    label: 'Pabrik: +8% ASPD di seluruh arena',
    atkSpeedBonus: 0.08,
    inZone: () => true,
  },
  volcano: {
    label: 'Volcano: +10% DMG di zona tengah',
    dmgBonus: 0.10,
    inZone: (col) => col >= 7 && col <= 12,
  },
  labyrinth: {
    label: 'Labirin: +10% Speed unit ringan',
    moveSpeedBonusNonHeavy: 0.10,
    inZone: () => true,
  },
  toxic_swamp: {
    label: 'Rawa: -15% Speed unit heavy',
    heavySlowPct: 0.15,
    inZone: () => true,
  },
  ice_peaks: {
    label: 'Es: Knockback +25% lebih jauh',
    knockbackBonus: 0.25,
    inZone: () => true,
  },
};

const BOSS_FACTION_ARENA = {
  human: 'human',
  plant: 'plant',
  zombie: 'zombie',
  robot: 'robot',
  worm: 'volcano',
  military: 'labyrinth',
  shinobi: 'ice_peaks',
  pirate: 'labyrinth',
};

function getBossArena(bossId) {
  const boss = RAID_BOSS_CATALOG[bossId];
  if (!boss) return 'general';
  return BOSS_FACTION_ARENA[boss.faction] || 'general';
}

// Economy & Balancing constants (Phase 3 ready)
const PASSIVE_INCOME_AMOUNT = 10;
const PASSIVE_INCOME_INTERVAL = 1.5;
const OVERDRIVE_INCOME_INTERVAL = 1.0;
const OVERDRIVE_TIME = 120.0;
const OVERDRIVE_CHEST_INTERVAL = 5.0;
const COMBO_WINDOW = 5.0;
const ROW_BOMB_COOLDOWN = 35.0;
const ROW_BOMB_DAMAGE = 130;
const FACTION_ULT_COOLDOWN = 20.0;
const LEGENDARY_ULT_COOLDOWN = 40.0;
const LEGENDARY_ULT_DAMAGE = 150;
const ULT_TOWER_DAMAGE_MULT = 0.6;

// +35% cost per currently alive Legendary on the same team (no hard cap)
const LEGENDARY_COST_SCALE_PER_ALIVE = 0.35;

const MAX_CHESTS = 2;
const OVERDRIVE_MAX_CHESTS = 3;
const CHEST_MIN_INTERVAL = 10.0;
const CHEST_MAX_INTERVAL = 15.0;
const CHEST_MIN_REWARD = 40;
const CHEST_MAX_REWARD = 80;
const CHEST_COLLECT_RADIUS = 0.75;

const FACTION_BEATS = {
  plant: 'robot',
  robot: 'zombie',
  zombie: 'human',
  human: 'plant',
};
const FACTION_ADV_MULT = 1.25;
const FACTION_DIS_MULT = 0.85;

const DEFAULT_ROOM_CODE = 'MAIN';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SPRITE_STATES = ['idle', 'walk', 'attack', 'hurt', 'dead', 'tower'];
const COUNTDOWN_SECONDS = 3.0;
const TAG_BONUS_CAP = 1.25;
const AFK_WARNING_SECONDS = 30.0;
const AFK_FORFEIT_SECONDS = 60.0;
const AFK_PRESENCE_TIMEOUT = 25.0;
const AFK_SAVING_WARN_SECONDS = 90.0;
const AFK_SAVING_FORFEIT_SECONDS = 120.0;
const RECONNECT_GRACE_SECONDS = 35;

const RAID_TOTAL_WAVES = 10;

const BOSSES_PATH = path.join(ROOT_DIR, 'data', 'bosses.json');
const RAID_BOSS_CATALOG = fs.existsSync(BOSSES_PATH)
  ? JSON.parse(fs.readFileSync(BOSSES_PATH, 'utf8'))
  : {};

// Backwards-compatible array of bosses for sprite scanning
const RAID_BOSS_WAVES = Object.values(RAID_BOSS_CATALOG).map((b, i) => ({
  wave: i + 1,
  bossMobId: b.id,
  fallbackMobId: b.fallbackMobId,
  bossName: b.name,
  bossHp: b.maxHp,
  bossDmg: b.damage,
}));

function syncBossWavesInPlace() {
  const next = Object.values(RAID_BOSS_CATALOG).map((b, i) => ({
    wave: i + 1,
    bossMobId: b.id,
    fallbackMobId: b.fallbackMobId,
    bossName: b.name,
    bossHp: b.maxHp,
    bossDmg: b.damage,
  }));
  RAID_BOSS_WAVES.splice(0, RAID_BOSS_WAVES.length, ...next);
}

module.exports = {
  ROOT_DIR,
  mobs,
  mobMap,
  modeModifiers,
  assetManifest,
  ROWS,
  COLS,
  TICK_RATE,
  DT,
  STARTER_OPTIONS,
  BASE_HP_OPTIONS,
  FACTIONS,
  factionMaster,
  syncFactionsInPlace,
  ARENA_THEMES,
  AI_LEVELS,
  ARENA_HAZARDS,
  ARENA_TERRAIN_EFFECTS,
  BOSS_FACTION_ARENA,
  getBossArena,
  PASSIVE_INCOME_AMOUNT,
  PASSIVE_INCOME_INTERVAL,
  OVERDRIVE_INCOME_INTERVAL,
  OVERDRIVE_TIME,
  OVERDRIVE_CHEST_INTERVAL,
  COMBO_WINDOW,
  ROW_BOMB_COOLDOWN,
  ROW_BOMB_DAMAGE,
  FACTION_ULT_COOLDOWN,
  LEGENDARY_ULT_COOLDOWN,
  LEGENDARY_ULT_DAMAGE,
  ULT_TOWER_DAMAGE_MULT,
  LEGENDARY_COST_SCALE_PER_ALIVE,
  MAX_CHESTS,
  OVERDRIVE_MAX_CHESTS,
  CHEST_MIN_INTERVAL,
  CHEST_MAX_INTERVAL,
  CHEST_MIN_REWARD,
  CHEST_MAX_REWARD,
  CHEST_COLLECT_RADIUS,
  FACTION_BEATS,
  FACTION_ADV_MULT,
  FACTION_DIS_MULT,
  DEFAULT_ROOM_CODE,
  ROOM_CHARS,
  SPRITE_STATES,
  COUNTDOWN_SECONDS,
  TAG_BONUS_CAP,
  AFK_WARNING_SECONDS,
  AFK_FORFEIT_SECONDS,
  AFK_PRESENCE_TIMEOUT,
  AFK_SAVING_WARN_SECONDS,
  AFK_SAVING_FORFEIT_SECONDS,
  RECONNECT_GRACE_SECONDS,
  RAID_TOTAL_WAVES,
  RAID_BOSS_CATALOG,
  RAID_BOSS_WAVES,
  syncBossWavesInPlace,
};
