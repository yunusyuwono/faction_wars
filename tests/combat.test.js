const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getFactionAdvantage,
  computeUnitStats,
  findClosestTarget,
  canWalkerAdvance,
  canSellUnit,
  getSellRefund,
  isValidTowerZone,
} = require('../server/combat');
const { mobMap, PASSIVE_INCOME_INTERVAL, MAX_CHESTS, LEGENDARY_COST_SCALE_PER_ALIVE } = require('../server/constants');

test('faction > faction RPS is disabled in favor of pure Universal Trait Tags', () => {
  const { getFactionDamageMult } = require('../server/combat');
  assert.equal(getFactionAdvantage('plant', 'robot'), 0);
  assert.equal(getFactionAdvantage('robot', 'zombie'), 0);
  assert.equal(getFactionAdvantage('zombie', 'human'), 0);
  assert.equal(getFactionAdvantage('human', 'plant'), 0);
  assert.equal(getFactionDamageMult('plant', 'robot'), 1.0);
  assert.equal(getFactionDamageMult('robot', 'plant'), 1.0);
});

test('plant_pea renamed to Acorn Piper', () => {
  const mob = mobMap.get('plant_pea');
  assert.ok(mob, 'plant_pea must exist');
  assert.equal(mob.name, 'Acorn Piper');
});

test('legendary cost scales +35% per alive legendary with no hard cap', () => {
  const leg = mobMap.get('human_valkyrie');
  assert.ok(leg && leg.rarity === 'legendary');
  const s0 = computeUnitStats(leg, 'walker', 0);
  const s1 = computeUnitStats(leg, 'walker', 1);
  const s2 = computeUnitStats(leg, 'walker', 2);
  assert.equal(LEGENDARY_COST_SCALE_PER_ALIVE, 0.35);
  assert.ok(s1.cost > s0.cost);
  assert.ok(s2.cost > s1.cost);
  assert.equal(s1.cost, Math.round(leg.base_cost * 1.15 * 1.35));
  assert.equal(s2.cost, Math.round(leg.base_cost * 1.15 * 1.70));
  // Bounty stays based on base cost (not inflated by legendary scaling)
  assert.equal(s0.bounty, s1.bounty);
});

test('sell rule allows towers anywhere and walkers only inside spawn zone', () => {
  const p1Tower = { team: 1, mode: 'tower', col: 2, hp: 100, cost: 100 };
  const p1WalkerInSpawn = { team: 1, mode: 'walker', col: 3, hp: 100, cost: 100 };
  const p1WalkerMid = { team: 1, mode: 'walker', col: 7, hp: 100, cost: 100 };
  const p2WalkerInSpawn = { team: 2, mode: 'walker', col: 17, hp: 100, cost: 100 };
  const p2WalkerMid = { team: 2, mode: 'walker', col: 12, hp: 100, cost: 100 };

  assert.equal(canSellUnit(p1Tower, 1), true);
  assert.equal(canSellUnit(p1Tower, 2), false);
  assert.equal(canSellUnit(p1WalkerInSpawn, 1), true);
  assert.equal(canSellUnit(p1WalkerMid, 1), false);
  assert.equal(canSellUnit(p2WalkerInSpawn, 2), true);
  assert.equal(canSellUnit(p2WalkerMid, 2), false);
  assert.equal(getSellRefund(p1Tower), 50);
  assert.equal(isValidTowerZone(1, 3), true);
  assert.equal(isValidTowerZone(1, 4), false);
  assert.equal(isValidTowerZone(2, 16), true);
  assert.equal(isValidTowerZone(2, 15), false);
});

test('melee combat target detection and walker no-deadlock', () => {
  const p1 = { id: 1, team: 1, row: 2, col: 9.2, maxRange: 1, laneSpread: 0, moveSpeed: 1, hp: 100 };
  const p2 = { id: 2, team: 2, row: 2, col: 10.0, maxRange: 1, laneSpread: 0, moveSpeed: 1, hp: 100 };
  assert.equal(findClosestTarget(p1, [p1, p2]), p2);
  assert.equal(findClosestTarget(p2, [p1, p2]), p1);
  assert.equal(canWalkerAdvance(p1, [p1, p2]), false);
});

test('economy rebalance constants applied', () => {
  assert.equal(PASSIVE_INCOME_INTERVAL, 1.5);
  assert.equal(MAX_CHESTS, 2);
});

test('option B ultimate nerf + linear/radial barrier falloff + damage variance', () => {
  const { triggerBombUlt, triggerLegendaryUlt } = require('../server/ultimates');
  const { computeLinearBarrierMult, computeRadialFalloffMult, rollDamageVariance } = require('../server/combat');
  assert.equal(computeLinearBarrierMult(0), 1.0);
  assert.equal(computeLinearBarrierMult(1), 0.8);
  assert.equal(computeLinearBarrierMult(2), 0.65);
  assert.equal(computeRadialFalloffMult(0, 0), 1.0);
  assert.ok(computeRadialFalloffMult(0, 1) < 1.0);
  assert.ok(computeRadialFalloffMult(0, 2) < computeRadialFalloffMult(0, 1));
  for (let i = 0; i < 30; i++) {
    const r = rollDamageVariance(100);
    assert.ok(r >= 88 && r <= 115, `expected 88..115, got ${r}`);
  }

  const room = {
    gameState: {
      ultCooldowns: { 1: { bomb: 0, faction: 0, legendary: 0 }, 2: { bomb: 0, faction: 0, legendary: 0 } },
      stats: { 1: { ultsUsed: 0 }, 2: { ultsUsed: 0 } },
      units: [
        { id: 1, team: 1, faction: 'human', isLegendary: true, mode: 'walker', row: 2, col: 2, hp: 500 },
        { id: 2, team: 2, faction: 'robot', mode: 'walker', row: 2, col: 10, hp: 300 },
        { id: 3, team: 2, faction: 'robot', mode: 'tower', row: 2, col: 11, hp: 300 },
        { id: 4, team: 2, faction: 'robot', mode: 'walker', row: 2, col: 18, hp: 300 },
      ],
    },
  };
  const noopEmit = () => {};
  triggerBombUlt(room, 1, 2, 10, noopEmit);
  const bombDmgCenter = 300 - room.gameState.units[1].hp;
  const bombDmgEdge = 300 - room.gameState.units[2].hp;
  assert.ok(bombDmgCenter >= 114 && bombDmgCenter <= 150, `bomb center=${bombDmgCenter}`);
  assert.ok(bombDmgEdge >= 53 && bombDmgEdge <= 70, `bomb edge tower=${bombDmgEdge}`);
  assert.equal(room.gameState.units[3].hp, 300); // untouched outside 1x5!
  assert.equal(room.gameState.ultCooldowns[1].bomb, 35);

  const hp1Before = room.gameState.units[1].hp;
  const hp2Before = room.gameState.units[2].hp;
  triggerLegendaryUlt(room, 1, 2, noopEmit);
  const legDmgFront = hp1Before - room.gameState.units[1].hp;
  const legDmgMidTower = hp2Before - room.gameState.units[2].hp;
  const legDmgBack = 300 - room.gameState.units[3].hp;
  assert.ok(legDmgFront >= 132 && legDmgFront <= 173, `leg front=${legDmgFront}`);
  assert.ok(legDmgMidTower >= 63 && legDmgMidTower <= 83, `leg mid tower=${legDmgMidTower}`);
  assert.ok(legDmgBack >= 85 && legDmgBack <= 113, `leg back=${legDmgBack}`);
  assert.equal(room.gameState.ultCooldowns[1].legendary, 40);
});

test('coop boss raid waves and full 8-faction roster complete (72 mobs, 9 per faction)', () => {
  const { mobs, RAID_BOSS_WAVES, RAID_TOTAL_WAVES, RAID_BOSS_CATALOG, COUNTDOWN_SECONDS } = require('../server/constants');
  assert.equal(mobs.length, 72);
  for (const f of ['plant', 'zombie', 'human', 'robot', 'worm', 'military', 'shinobi', 'pirate']) {
    assert.equal(mobs.filter((m) => m.faction === f).length, 9, `${f} must have 9 mobs`);
  }
  assert.equal(COUNTDOWN_SECONDS, 3.0);
  assert.equal(RAID_TOTAL_WAVES, 10);
  assert.equal(RAID_BOSS_WAVES.length, 8);
  assert.ok(RAID_BOSS_CATALOG.boss_human_king_arthur.maxHp >= 12000);
  assert.ok(RAID_BOSS_CATALOG.boss_robot_clockwork_leviathan.maxHp >= 16000);
  assert.ok(RAID_BOSS_CATALOG.boss_worm_obsidian_magma_wyrm.maxHp >= 15000);
  assert.ok(RAID_BOSS_CATALOG.boss_military_titan_dreadnought.maxHp >= 12000);
  assert.ok(RAID_BOSS_CATALOG.boss_shinobi_kage_phantom.maxHp >= 12000);
  assert.ok(RAID_BOSS_CATALOG.boss_pirate_revenant.maxHp >= 12000);
  assert.ok(mobMap.get('robot_spark_bot'));
  assert.ok(mobMap.get('worm_sand_wyrmling'));
  assert.ok(mobMap.get('military_siege_mech'));
  assert.ok(mobMap.get('shinobi_shadow_ronin'));
  assert.ok(mobMap.get('pirate_dread_captain'));
});

test('universal trait tags cover all 36 mobs and respect cap (+25%)', () => {
  const { mobs, TAG_BONUS_CAP } = require('../server/constants');
  const { computeTagDamageMult } = require('../server/combat');
  assert.equal(TAG_BONUS_CAP, 1.25);
  for (const m of mobs) {
    assert.ok(Array.isArray(m.tags), `${m.id} must have tags array`);
    assert.ok(Array.isArray(m.strong_vs_tags), `${m.id} must have strong_vs_tags array`);
  }
  const atk = { strongVsTags: ['heavy', 'shielded'], tagBonusMultiplier: 1.5 };
  const defMatch = { tags: ['heavy', 'shielded'] };
  const defNone = { tags: ['swarm'] };
  assert.equal(computeTagDamageMult(atk, defMatch), 1.25); // capped at +25%!
  assert.equal(computeTagDamageMult(atk, defNone), 1.0);
});

test('smart AFK detector distinguishes away vs active coin-saving strategy', () => {
  const { tickRoom } = require('../server/gameLoop');
  const { createInitialState } = require('../server/room');
  const {
    AFK_WARNING_SECONDS,
    AFK_FORFEIT_SECONDS,
    AFK_SAVING_WARN_SECONDS,
    AFK_SAVING_FORFEIT_SECONDS,
  } = require('../server/constants');

  const events = [];
  const fakeIo = {
    to: () => ({
      emit: (ev, payload) => events.push({ ev, payload }),
    }),
  };

  function makeRoom() {
    const matchSettings = { starterPoints: 350, baseMaxHp: 1000, aiLevel: null, deckMode: 'faction', gameMode: 'pvp' };
    const gs = createInitialState(matchSettings);
    gs.status = 'playing';
    return {
      code: 'TEST',
      matchSettings,
      arena: 'general',
      factions: { 1: 'human', 2: 'zombie' },
      playerNames: { 1: 'P1', 2: 'P2' },
      players: { 1: 'sock1', 2: 'sock2' },
      nextUnitId: 1,
      pendingSpawns: [],
      gameState: gs,
    };
  }

  // Case 1: Player 1 has recent UI heartbeat (saving coins for 65s) -> MUST NOT forfeit!
  const r1 = makeRoom();
  const now = Date.now();
  r1.gameState.lastActionAt[1] = now - 65 * 1000;
  r1.gameState.lastHeartbeatAt[1] = now - 4 * 1000;
  r1.gameState.lastActionAt[2] = now;
  r1.gameState.lastHeartbeatAt[2] = now;
  tickRoom(fakeIo, r1);
  assert.equal(r1.gameState.status, 'playing');
  assert.equal(events.filter((e) => e.ev === 'afk_warning' || e.ev === 'afk_forfeit').length, 0);

  // Case 2: Player 1 saving coins past 90s -> gentle 'checkin' warning, still playing!
  r1.gameState.lastActionAt[1] = now - (AFK_SAVING_WARN_SECONDS + 2) * 1000;
  tickRoom(fakeIo, r1);
  assert.equal(r1.gameState.status, 'playing');
  assert.ok(events.some((e) => e.ev === 'afk_warning' && e.payload.mode === 'checkin' && e.payload.team === 1));

  // Case 3: Player 1 ignores check-in past 120s -> forfeit
  events.length = 0;
  r1.gameState.lastActionAt[1] = now - (AFK_SAVING_FORFEIT_SECONDS + 2) * 1000;
  tickRoom(fakeIo, r1);
  assert.equal(r1.gameState.status, 'ended');
  assert.equal(r1.gameState.endReason, 'afk_forfeit');
  assert.equal(r1.gameState.winner, 2);

  // Case 4: Truly away (no heartbeat & no action) -> warn at 30s, forfeit at 60s
  events.length = 0;
  const r2 = makeRoom();
  r2.gameState.lastActionAt[1] = now - (AFK_WARNING_SECONDS + 2) * 1000;
  r2.gameState.lastHeartbeatAt[1] = now - (AFK_WARNING_SECONDS + 2) * 1000;
  tickRoom(fakeIo, r2);
  assert.equal(r2.gameState.status, 'playing');
  assert.ok(events.some((e) => e.ev === 'afk_warning' && e.payload.mode === 'away' && e.payload.team === 1));

  r2.gameState.lastActionAt[1] = now - (AFK_FORFEIT_SECONDS + 2) * 1000;
  r2.gameState.lastHeartbeatAt[1] = now - (AFK_FORFEIT_SECONDS + 2) * 1000;
  tickRoom(fakeIo, r2);
  assert.equal(r2.gameState.status, 'ended');
  assert.equal(r2.gameState.endReason, 'afk_forfeit');
});

test('combination system has 8-faction recipes (4T+2W+2H each) + 2 universal synergies with 8s hybrid CD', () => {
  const {
    towerCombinations,
    walkerCombinations,
    hybridCombinations,
    universalCombinations,
    evaluateTowerCombinations,
    MAX_COMBO_DMG_BONUS,
  } = require('../server/combinations');

  assert.equal(towerCombinations.length, 32);
  assert.equal(walkerCombinations.length, 16);
  assert.equal(hybridCombinations.length, 16);
  assert.equal(universalCombinations.length, 2);

  for (const f of ['human', 'plant', 'robot', 'zombie', 'worm', 'military', 'shinobi', 'pirate']) {
    assert.equal(towerCombinations.filter((r) => r.faction === f).length, 4);
    assert.equal(walkerCombinations.filter((r) => r.faction === f).length, 2);
    assert.equal(hybridCombinations.filter((r) => r.faction === f).length, 2);
  }

  // Every referenced unit ID must exist in data/mobs.json!
  for (const r of [...towerCombinations, ...walkerCombinations]) {
    for (const id of r.units) assert.ok(mobMap.get(id), `Missing mobId: ${id}`);
  }
  for (const r of hybridCombinations) {
    assert.ok(mobMap.get(r.tower), `Missing tower mobId: ${r.tower}`);
    assert.ok(mobMap.get(r.walker), `Missing walker mobId: ${r.walker}`);
    assert.equal(r.cooldown, 8.0);
  }

  const events = [];
  const emit = (_r, ev, p) => events.push({ ev, p });
  const room = {
    gameState: {
      towerLinks: [],
      units: [
        { id: 1, team: 1, mobId: 'human_riot', mode: 'tower', row: 2, col: 2, hp: 200, maxHp: 200, tags: ['heavy'] },
        { id: 2, team: 1, mobId: 'human_rifle', mode: 'tower', row: 2, col: 1, hp: 150, maxHp: 150, tags: ['shielded'] },
        { id: 3, team: 1, mobId: 'human_knight', mode: 'walker', row: 2, col: 2.1, hp: 200, maxHp: 250, tags: ['heavy'] },
      ],
    },
  };
  const links1 = evaluateTowerCombinations(room, emit);
  assert.equal(links1.length, 1);
  assert.equal(links1[0].id, 'human_firing_line');
  assert.ok(room.gameState.units[0].comboDmgBonus <= MAX_COMBO_DMG_BONUS);
  assert.ok(events.some((e) => e.ev === 'tower_combo_event' && e.p.type === 'activated'));
  assert.ok(events.some((e) => e.ev === 'tower_combo_event' && e.p.type === 'hybrid' && e.p.id === 'human_rally_point'));

  // Remove one tower -> triggers COMBO DENIED!
  events.length = 0;
  room.gameState.units.splice(1, 1);
  const links2 = evaluateTowerCombinations(room, emit);
  assert.equal(links2.length, 0);
  assert.ok(events.some((e) => e.ev === 'tower_combo_event' && e.p.type === 'denied'));
  // Hybrid should NOT re-trigger immediately (8s CD!)
  assert.equal(events.filter((e) => e.p.type === 'hybrid').length, 0);
});
