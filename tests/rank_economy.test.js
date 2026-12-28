const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pl-rank-test-'));
process.env.DATA_DIR = tmpDir;

const {
  getTierInfo,
  computeRpDelta,
  computeSeasonPoints,
  applySoftResetRp,
  recordRankedMatch,
  purchaseCosmetic,
  equipCosmetic,
  getProfileSummary,
} = require('../server/rankEconomy');

test('rank tier & division mapping covers Recruit through Sovereign', () => {
  assert.equal(getTierInfo(0).display, 'Recruit III');
  assert.equal(getTierInfo(1050).display, 'Scout III');
  assert.equal(getTierInfo(1750).display, 'Vanguard II');
  assert.equal(getTierInfo(2499).display, 'Commander I');
  assert.equal(getTierInfo(2999).display, 'Warlord I');
  assert.equal(getTierInfo(3120).display, 'Sovereign');
});

test('RP calculation respects underdog bonus and Recruit-Scout loss cap', () => {
  const evenWin = computeRpDelta({ won: true, playerMmr: 1000, oppMmr: 1000, playerRp: 1000 });
  const underdogWin = computeRpDelta({ won: true, playerMmr: 1000, oppMmr: 1200, playerRp: 1000 });
  const lowLoss = computeRpDelta({ won: false, playerMmr: 1000, oppMmr: 800, playerRp: 800 });
  const highLoss = computeRpDelta({ won: false, playerMmr: 2600, oppMmr: 2400, playerRp: 2600 });
  assert.equal(evenWin, 24);
  assert.ok(underdogWin >= 27 && underdogWin <= 36);
  assert.ok(lowLoss >= -15, `expected soft cap >= -15, got ${lowLoss}`);
  assert.ok(highLoss < -20);
  assert.equal(computeRpDelta({ won: false, playerMmr: 1000, oppMmr: 1000, playerRp: 1000, forfeit: true }), -25);
});

test('season points enforce anti-win-trading diminishing returns & instant forfeit rule', () => {
  const normal = computeSeasonPoints({ won: true, pairCount24h: 1 });
  const thirdPair = computeSeasonPoints({ won: true, pairCount24h: 3 });
  const fourthPair = computeSeasonPoints({ won: true, pairCount24h: 4 });
  const fastForfeit = computeSeasonPoints({ won: true, forfeit: true, durationSec: 30 });
  assert.equal(normal, 25);
  assert.equal(thirdPair, 7.5);
  assert.equal(fourthPair, 0);
  assert.equal(fastForfeit, 0);
});

test('soft reset keeps Sovereign below 3000 and anchors properly', () => {
  assert.ok(applySoftResetRp(3400) < 3000);
  assert.equal(applySoftResetRp(1000), 1000);
});

test('recordRankedMatch is idempotent and Trials Coin shop validates purchases', () => {
  const p1 = recordRankedMatch({
    matchId: 'TEST_M1',
    userKey: 'TesterA',
    displayName: 'TesterA',
    opponentKey: 'TesterB',
    won: true,
    mode: 'ranked',
    durationSec: 180,
  });
  const p1Dup = recordRankedMatch({
    matchId: 'TEST_M1',
    userKey: 'TesterA',
    displayName: 'TesterA',
    opponentKey: 'TesterB',
    won: true,
    mode: 'ranked',
    durationSec: 180,
  });
  assert.equal(p1.rp, p1Dup.rp);
  assert.equal(p1.trialsCoins, p1Dup.trialsCoins);

  // Starts with 150 + 20 win + 25 first win = 195 coins -> cannot buy 250 coin emote yet
  const failBuy = purchaseCosmetic('TesterA', 'emote_wave');
  assert.equal(failBuy.ok, false);

  // Record 2 more wins -> enough for emote_wave (250)
  recordRankedMatch({ matchId: 'TEST_M2', userKey: 'TesterA', opponentKey: 'TesterC', won: true, durationSec: 120 });
  recordRankedMatch({ matchId: 'TEST_M3', userKey: 'TesterA', opponentKey: 'TesterD', won: true, durationSec: 120 });
  recordRankedMatch({ matchId: 'TEST_M4', userKey: 'TesterA', opponentKey: 'TesterE', won: true, durationSec: 120 });
  const okBuy = purchaseCosmetic('TesterA', 'emote_wave');
  assert.equal(okBuy.ok, true);
  const dupBuy = purchaseCosmetic('TesterA', 'emote_wave');
  assert.equal(dupBuy.ok, false);
  const eq = equipCosmetic('TesterA', 'emote_wave');
  assert.equal(eq.ok, true);
  assert.equal(getProfileSummary('TesterA').equipped.emote, 'emote_wave');
});
