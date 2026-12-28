const path = require('path');
const { ROOT_DIR } = require('./constants');
const { loadJsonSafe, writeJsonAtomic } = require('./storage');
const { isPgEnabled, upsertProfileToPg, appendLedgerToPg, loadAllFromDb } = require('./db');

const CURRENT_SEASON_ID = 'S1';

const RANK_TIERS = [
  { id: 'recruit', label: 'Recruit', min: 0, max: 999, hasDivisions: true, anchor: 300, lossCap: 15, rewardCoins: 150, frame: 'Timber Pin', title: 'Grid Cadet' },
  { id: 'scout', label: 'Scout', min: 1000, max: 1499, hasDivisions: true, anchor: 1000, lossCap: 15, rewardCoins: 300, frame: 'Compass Rim', title: 'Lane Spotter' },
  { id: 'vanguard', label: 'Vanguard', min: 1500, max: 1999, hasDivisions: true, anchor: 1500, lossCap: 24, rewardCoins: 550, frame: 'Iron Bulwark', title: 'Frontline Breaker' },
  { id: 'commander', label: 'Commander', min: 2000, max: 2499, hasDivisions: true, anchor: 2000, lossCap: 28, rewardCoins: 900, frame: 'Silver Epaulette', title: 'Tactical Marshal' },
  { id: 'warlord', label: 'Warlord', min: 2500, max: 2999, hasDivisions: true, anchor: 2500, lossCap: 32, rewardCoins: 1400, frame: 'Bronze Crown', title: 'Deck Sovereign' },
  { id: 'sovereign', label: 'Sovereign', min: 3000, max: Infinity, hasDivisions: false, anchor: 2800, lossCap: 32, rewardCoins: 2200, frame: 'Gilded Crest', title: 'Pocket Overlord' },
];

const COSMETIC_CATALOG = [
  { id: 'emote_wave', category: 'emote', name: 'Salam Grid', price: 250 },
  { id: 'emote_shock', category: 'emote', name: 'Kaget Chibi', price: 320 },
  { id: 'frame_wood', category: 'frame', name: 'Frame Kayu', price: 500 },
  { id: 'frame_stone', category: 'frame', name: 'Frame Batu', price: 700 },
  { id: 'banner_worm', category: 'banner', name: 'Banner Giant Worm', price: 650 },
  { id: 'banner_human', category: 'banner', name: 'Banner Human', price: 600 },
  { id: 'title_tactician', category: 'title', name: 'Tactician', price: 750 },
  { id: 'title_collector', category: 'title', name: 'Collector', price: 950 },
  { id: 'border_gold', category: 'tile_border', name: 'Bingkai Arena Emas', price: 1600 },
  { id: 'bundle_starter', category: 'bundle', name: 'Bundle Koleksi Faksi', price: 3200 },
];

function getDataDir() {
  return process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
}

function getPaths() {
  const dir = getDataDir();
  return {
    profilesPath: path.join(dir, 'profiles.json'),
    ledgerPath: path.join(dir, 'season_ledger.json'),
  };
}

let profiles = loadJsonSafe(getPaths().profilesPath, {});
let seasonLedger = loadJsonSafe(getPaths().ledgerPath, []);

function saveAll() {
  const { profilesPath, ledgerPath } = getPaths();
  try {
    writeJsonAtomic(profilesPath, profiles);
    writeJsonAtomic(ledgerPath, seasonLedger);
  } catch (err) {
    console.error('[RANK] Failed to save:', err.message);
  }
}

function getTierInfo(rp) {
  const val = Math.max(0, Math.round(rp || 0));
  const tier = RANK_TIERS.find((t) => val >= t.min && val <= t.max) || RANK_TIERS[0];
  if (!tier.hasDivisions) {
    return { tier: tier.id, label: tier.label, division: null, display: tier.label, rp: val };
  }
  const span = tier.max - tier.min + 1;
  const rel = val - tier.min;
  const divIdx = Math.min(2, Math.floor((rel / span) * 3));
  const divLabel = ['III', 'II', 'I'][divIdx];
  return {
    tier: tier.id,
    label: tier.label,
    division: divLabel,
    display: `${tier.label} ${divLabel}`,
    rp: val,
  };
}

function normalizeUserKey(raw) {
  return String(raw || '').trim().slice(0, 48).toLowerCase();
}

function resolveProfileKey(rawKey, displayName = '') {
  const key = normalizeUserKey(rawKey);
  if (!key || key === 'ai' || key === 'p1' || key === 'p2') return '';
  if (key.startsWith('g_') && profiles[key]) return key;
  // Prefer matching a Google-bound profile by display name so progress never splits into guest!
  const cleanName = String(displayName || rawKey || '').trim().toLowerCase();
  if (cleanName && !key.startsWith('g_')) {
    const gMatch = Object.values(profiles).find(
      (pr) => pr.authType === 'google' && String(pr.name || '').trim().toLowerCase() === cleanName
    );
    if (gMatch) return gMatch.userId;
  }
  return key;
}

function ensureProfile(userKey, displayName = '') {
  const key = resolveProfileKey(userKey, displayName);
  if (!key) return null;
  if (!profiles[key]) {
    profiles[key] = {
      userId: key,
      name: String(displayName || userKey).trim().slice(0, 14) || key,
      authType: 'guest', // 'guest' | 'google'
      rp: 600,
      mmr: 600,
      peakRp: 600,
      placementDone: 0,
      placementTotal: 5,
      shieldMatches: 0,
      demotionBuffer: 0,
      seasonId: CURRENT_SEASON_ID,
      seasonPoints: 0,
      seasonMatches: 0,
      winStreak: 0,
      dailyMatchCount: 0,
      dailyDate: '',
      firstWinDate: '',
      adCountDate: '',
      adCount: 0,
      trialsCoins: 150,
      ownedCosmetics: ['frame_wood'],
      equipped: { frame: 'frame_wood', title: 'Grid Cadet', banner: null },
    };
    if (isPgEnabled()) upsertProfileToPg(profiles[key]);
  } else if (displayName) {
    profiles[key].name = String(displayName).trim().slice(0, 14);
  }
  return profiles[key];
}

function getProfileSummary(userKey, displayName = '') {
  const p = ensureProfile(userKey, displayName);
  if (!p) return null;
  const info = getTierInfo(p.rp);
  return {
    userId: p.userId,
    name: p.name,
    authType: p.authType,
    rp: p.rp,
    peakRp: p.peakRp,
    rank: p.placementDone < p.placementTotal ? `Placement ${p.placementDone}/${p.placementTotal}` : info.display,
    tier: info.tier,
    division: info.division,
    placementDone: p.placementDone,
    placementTotal: p.placementTotal,
    shieldMatches: p.shieldMatches,
    seasonId: p.seasonId,
    seasonPoints: Math.round(p.seasonPoints),
    seasonMatches: p.seasonMatches,
    winStreak: p.winStreak,
    trialsCoins: p.trialsCoins,
    ownedCosmetics: p.ownedCosmetics,
    equipped: p.equipped,
  };
}

function computeRpDelta({ won, playerMmr, oppMmr, playerRp, forfeit = false, disconnect = false }) {
  const tierObj = RANK_TIERS.find((t) => playerRp >= t.min && playerRp <= t.max) || RANK_TIERS[0];
  if (forfeit) return -25;
  if (disconnect) return -27;
  const diff = (oppMmr || 600) - (playerMmr || 600);
  if (won) {
    if (diff > 50) return Math.min(36, 27 + Math.floor((diff - 50) / 50));
    if (diff < -50) return Math.max(12, 20 - Math.floor((-diff - 50) / 60));
    return 24;
  }
  let rawLoss = 19;
  if (diff > 50) rawLoss = Math.max(10, 15 - Math.floor((diff - 50) / 70));
  else if (diff < -50) rawLoss = Math.min(32, 24 + Math.floor((-diff - 50) / 50));
  return -Math.min(tierObj.lossCap, rawLoss);
}

function computeSeasonPoints({ won, forfeit = false, underdogDelta = 0, streak = 0, mode = 'ranked', dailyMatches = 0, pairCount24h = 1, durationSec = 120 }) {
  if (forfeit && won === false) return 0;
  // Anti-win-trading: instant forfeit (<60s) grants 0 season points
  if (forfeit && won === true && durationSec < 60) return 0;
  const base = won ? 25 : 4;
  const underdogBonus = won && underdogDelta > 0 ? Math.min(8, Math.floor(underdogDelta / 40)) : 0;
  const streakBonus = won ? Math.min(6, Math.max(0, streak - 1) * 2) : 0;
  const matchFactor = mode === 'tournament' ? 1.2 : mode === 'casual' ? 0.25 : 1.0;
  const decayFactor = dailyMatches >= 12 ? 0.25 : 1.0;
  const pairMult = pairCount24h <= 2 ? 1.0 : pairCount24h === 3 ? 0.3 : 0.0;
  return Math.max(0, Math.round((base + underdogBonus + streakBonus) * matchFactor * decayFactor * pairMult * 10) / 10);
}

function applySoftResetRp(oldRp) {
  const tierObj = RANK_TIERS.find((t) => oldRp >= t.min && oldRp <= t.max) || RANK_TIERS[0];
  const next = tierObj.anchor + Math.round(0.35 * (oldRp - tierObj.anchor));
  return Math.min(2999, Math.max(0, next));
}

function countPair24h(a, b, nowMs = Date.now()) {
  const dayAgo = nowMs - 24 * 60 * 60 * 1000;
  let count = 0;
  for (const row of seasonLedger) {
    if (row.ts < dayAgo) continue;
    if ((row.userId === a && row.opponentId === b) || (row.userId === b && row.opponentId === a)) {
      count++;
    }
  }
  return count;
}

function recordRankedMatch({ matchId, userKey, displayName, opponentKey, won, forfeit = false, disconnect = false, mode = 'ranked', aiLevel = 'normal', durationSec = 120, nowMs = Date.now() }) {
  const p = ensureProfile(userKey, displayName);
  if (!p) return null;

  // Idempotency guard: prevent double count for (matchId, userId)
  if (matchId && seasonLedger.some((r) => r.matchId === matchId && r.userId === p.userId)) {
    return getProfileSummary(p.userId);
  }

  const today = new Date(nowMs).toISOString().slice(0, 10);
  if (p.dailyDate !== today) {
    p.dailyDate = today;
    p.dailyMatchCount = 0;
  }
  p.dailyMatchCount += 1;

  const opp = opponentKey ? ensureProfile(opponentKey) : null;
  const aiMmrMap = { beginner: 450, easy: 650, normal: 900, hard: 1350, master: 1850 };
  const aiRpMult = { beginner: 0.45, easy: 0.65, normal: 0.85, hard: 1.0, master: 1.2 };
  const oppMmr = opp ? opp.mmr : (mode === 'pve' ? (aiMmrMap[aiLevel] || 900) : p.mmr);
  const beforeInfo = getTierInfo(p.rp);
  const beforeRankLabel = p.placementDone < p.placementTotal ? `Placement ${p.placementDone}/${p.placementTotal}` : beforeInfo.display;
  const beforeCoins = p.trialsCoins;
  let rpDelta = mode === 'casual' ? 0 : computeRpDelta({
    won,
    playerMmr: p.mmr,
    oppMmr,
    playerRp: p.rp,
    forfeit,
    disconnect,
  });
  if (mode === 'pve' && rpDelta !== 0) {
    const mult = aiRpMult[aiLevel] || 0.85;
    rpDelta = rpDelta > 0 ? Math.max(8, Math.round(rpDelta * mult)) : Math.min(-4, Math.round(rpDelta * 0.6));
  }

  if (rpDelta < 0 && p.shieldMatches > 0) {
    p.shieldMatches -= 1;
  } else {
    p.rp = Math.max(0, p.rp + rpDelta);
  }
  p.mmr = Math.max(100, p.mmr + Math.round(rpDelta * 0.85));
  if (p.rp > p.peakRp) p.peakRp = p.rp;

  const afterInfo = getTierInfo(p.rp);
  if (afterInfo.tier !== beforeInfo.tier && p.rp > beforeInfo.rp) {
    p.shieldMatches = 3; // new tier shield
  } else if (afterInfo.division !== beforeInfo.division && p.rp > beforeInfo.rp) {
    p.shieldMatches = 2; // new division shield
  }

  if (p.placementDone < p.placementTotal && mode !== 'casual') {
    p.placementDone += 1;
  }

  p.winStreak = won ? p.winStreak + 1 : 0;
  p.seasonMatches += 1;

  const pairCount24h = opp ? countPair24h(p.userId, opp.userId, nowMs) + 1 : 1;
  const ptsDelta = computeSeasonPoints({
    won,
    forfeit,
    underdogDelta: oppMmr - p.mmr,
    streak: p.winStreak,
    mode,
    dailyMatches: p.dailyMatchCount,
    pairCount24h,
    durationSec,
  });
  p.seasonPoints = Math.max(0, p.seasonPoints + ptsDelta);

  // Trials Coin rewards: First Win (+25) + participation (+10/+20)
  if (won) {
    p.trialsCoins += 20;
    if (p.firstWinDate !== today) {
      p.firstWinDate = today;
      p.trialsCoins += 25;
    }
  } else if (!forfeit && !disconnect) {
    p.trialsCoins += 10;
  }

  if (matchId) {
    seasonLedger.push({
      matchId,
      seasonId: CURRENT_SEASON_ID,
      userId: p.userId,
      opponentId: opp ? opp.userId : null,
      pointsDelta: ptsDelta,
      rpDelta,
      pairCount24h,
      ts: nowMs,
      isFlagged: pairCount24h >= 4 || (forfeit && durationSec < 60),
    });
    if (seasonLedger.length > 500) seasonLedger = seasonLedger.slice(-500);
  }

  saveAll();
  if (isPgEnabled()) {
    upsertProfileToPg(p);
    if (matchId && seasonLedger.length > 0) {
      appendLedgerToPg(seasonLedger[seasonLedger.length - 1]);
    }
  }
  const summary = getProfileSummary(p.userId);
  const afterInfo = getTierInfo(p.rp);
  const tierOrder = RANK_TIERS.map((t) => t.id);
  const tierUp = tierOrder.indexOf(afterInfo.tier) > tierOrder.indexOf(beforeInfo.tier);
  const divOrder = { III: 0, II: 1, I: 2 };
  const divUp = !tierUp && afterInfo.tier === beforeInfo.tier && (divOrder[afterInfo.division] ?? 0) > (divOrder[beforeInfo.division] ?? 0);
  const placementCompleted = p.placementDone >= p.placementTotal && beforeRankLabel.startsWith('Placement');
  return {
    ...summary,
    matchReward: {
      rpDelta,
      coinsDelta: p.trialsCoins - beforeCoins,
      ptsDelta,
      beforeRank: beforeRankLabel,
      afterRank: summary.rank,
      beforeTier: beforeInfo.tier,
      afterTier: afterInfo.tier,
      rankedUp: tierUp || divUp || placementCompleted,
      tierUp,
      placementCompleted,
    },
  };
}

function awardRaidCoins(userKey, displayName, won) {
  const p = ensureProfile(userKey, displayName);
  if (!p) return null;
  const coinsDelta = won ? 30 : 12;
  p.trialsCoins += coinsDelta;
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  const summary = getProfileSummary(p.userId);
  return {
    ...summary,
    matchReward: {
      rpDelta: 0,
      coinsDelta,
      ptsDelta: won ? 15 : 5,
      beforeRank: summary.rank,
      afterRank: summary.rank,
      beforeTier: summary.tier,
      afterTier: summary.tier,
      rankedUp: false,
      tierUp: false,
      placementCompleted: false,
    },
  };
}

function purchaseCosmetic(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Isi nama pemain dulu.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item) return { ok: false, error: 'Item tidak ditemukan.' };
  if (p.ownedCosmetics.includes(itemId)) {
    return { ok: false, error: 'Item sudah dimiliki.' };
  }
  if (p.trialsCoins < item.price) {
    return { ok: false, error: 'Koin Trials tidak cukup.' };
  }
  p.trialsCoins -= item.price;
  p.ownedCosmetics.push(itemId);
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileSummary(p.userId), item };
}

function equipCosmetic(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Isi nama pemain dulu.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item || !p.ownedCosmetics.includes(itemId)) {
    return { ok: false, error: 'Item belum dimiliki.' };
  }
  p.equipped[item.category] = item.id;
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileSummary(p.userId) };
}

function getSeasonLeaderboard(limit = 20) {
  return Object.values(profiles)
    .map((p) => getProfileSummary(p.userId))
    .filter(Boolean)
    .sort((a, b) => b.seasonPoints - a.seasonPoints || b.rp - a.rp)
    .slice(0, limit);
}

function linkGoogleAccount({ googleSub, name, email, guestKey = '' }) {
  const sub = String(googleSub || '').trim();
  if (!sub) return { ok: false, error: 'Google sub tidak valid.' };
  const userKey = `g_${sub}`;
  const cleanName = String(name || email?.split('@')[0] || 'Player').trim().slice(0, 14) || 'Player';

  let p = profiles[userKey];
  if (!p) {
    // Migrate existing guest progress seamlessly if player was playing locally
    const gKey = normalizeUserKey(guestKey);
    const guest = gKey && gKey !== userKey && profiles[gKey] && profiles[gKey].authType === 'guest' ? profiles[gKey] : null;
    if (guest) {
      p = {
        ...guest,
        userId: userKey,
        googleSub: sub,
        name: cleanName,
        email: email || '',
        authType: 'google',
      };
    } else {
      p = ensureProfile(userKey, cleanName);
      p.googleSub = sub;
      p.email = email || '';
      p.authType = 'google';
    }
    profiles[userKey] = p;
  } else {
    p.name = cleanName;
    p.email = email || p.email || '';
    p.authType = 'google';
    p.googleSub = sub;
  }
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileSummary(userKey) };
}

function reloadRankFromDisk() {
  const { profilesPath, ledgerPath } = getPaths();
  profiles = loadJsonSafe(profilesPath, {});
  seasonLedger = loadJsonSafe(ledgerPath, []);
}

async function hydrateFromDb() {
  const data = await loadAllFromDb();
  if (!data) return false;
  const dbProfiles = data.profiles || {};
  const count = Object.keys(dbProfiles).length;
  if (count > 0) {
    profiles = { ...profiles, ...dbProfiles };
  }
  if (Array.isArray(data.ledger) && data.ledger.length > 0) {
    seasonLedger = data.ledger;
  }
  console.log(`[RANK] Hydrated ${count} profil & ${seasonLedger.length} ledger dari DB.`);
  return true;
}

module.exports = {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  getTierInfo,
  ensureProfile,
  getProfileSummary,
  computeRpDelta,
  computeSeasonPoints,
  applySoftResetRp,
  recordRankedMatch,
  awardRaidCoins,
  purchaseCosmetic,
  equipCosmetic,
  getSeasonLeaderboard,
  linkGoogleAccount,
  reloadRankFromDisk,
  hydrateFromDb,
};
