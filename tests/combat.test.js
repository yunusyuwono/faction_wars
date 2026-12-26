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

test('faction counter cycle plant > robot > zombie > human > plant', () => {
  assert.equal(getFactionAdvantage('plant', 'robot'), 1);
  assert.equal(getFactionAdvantage('robot', 'zombie'), 1);
  assert.equal(getFactionAdvantage('zombie', 'human'), 1);
  assert.equal(getFactionAdvantage('human', 'plant'), 1);

  assert.equal(getFactionAdvantage('robot', 'plant'), -1);
  assert.equal(getFactionAdvantage('plant', 'plant'), 0);
  assert.equal(getFactionAdvantage('plant', 'zombie'), 0);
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
