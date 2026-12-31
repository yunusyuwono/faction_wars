const path = require('path');
const { ROOT_DIR } = require('./constants');
const { loadJsonSafe, writeJsonAtomic } = require('./storage');
const { isPgEnabled, upsertProfileToPg, appendLedgerToPg, loadAllFromDb, deletePlayerFromDb } = require('./db');

const CURRENT_SEASON_ID = 'S1';

const RANK_TIERS = [
  { id: 'recruit', label: 'Recruit', min: 0, max: 999, hasDivisions: true, anchor: 300, lossCap: 15, rewardCoins: 150, frame: 'Timber Pin', title: 'Grid Cadet' },
  { id: 'scout', label: 'Scout', min: 1000, max: 1499, hasDivisions: true, anchor: 1000, lossCap: 15, rewardCoins: 300, frame: 'Compass Rim', title: 'Lane Spotter' },
  { id: 'vanguard', label: 'Vanguard', min: 1500, max: 1999, hasDivisions: true, anchor: 1500, lossCap: 24, rewardCoins: 550, frame: 'Iron Bulwark', title: 'Frontline Breaker' },
  { id: 'commander', label: 'Commander', min: 2000, max: 2499, hasDivisions: true, anchor: 2000, lossCap: 28, rewardCoins: 900, frame: 'Silver Epaulette', title: 'Tactical Marshal' },
  { id: 'warlord', label: 'Warlord', min: 2500, max: 2999, hasDivisions: true, anchor: 2500, lossCap: 32, rewardCoins: 1400, frame: 'Bronze Crown', title: 'Deck Sovereign' },
  { id: 'sovereign', label: 'Sovereign', min: 3000, max: Infinity, hasDivisions: false, anchor: 2800, lossCap: 32, rewardCoins: 2200, frame: 'Gilded Crest', title: 'Pocket Overlord' },
];

const FREE_FACTIONS = ['human', 'plant', 'zombie', 'robot'];
const PAID_FACTION_ITEMS = [
  { id: 'faction_worm', category: 'faction', unlockFaction: 'worm', name: 'Faksi Worm', currency: 'coin', price: 3000, faction: 'worm', requiredTier: null, popularity: 96 },
  { id: 'faction_shinobi', category: 'faction', unlockFaction: 'shinobi', name: 'Faksi Shinobi', currency: 'idr', price: 10000, faction: 'shinobi', requiredTier: null, popularity: 99 },
  { id: 'faction_military', category: 'faction', unlockFaction: 'military', name: 'Faksi Military', currency: 'idr', price: 12000, faction: 'military', requiredTier: null, popularity: 98 },
  { id: 'faction_pirate', category: 'faction', unlockFaction: 'pirate', name: 'Faksi Pirate', currency: 'idr', price: 15000, faction: 'pirate', requiredTier: null, popularity: 100 },
];

const COSMETIC_CATALOG = [
  // Unlock Faksi (4 starter gratis: human, plant, zombie, robot)
  ...PAID_FACTION_ITEMS,

  // Koin Trials (Evergreen, non-P2W)
  { id: 'emote_wave', category: 'emote', name: 'Salam Grid', currency: 'coin', price: 250, faction: 'all', requiredTier: null, popularity: 92 },
  { id: 'emote_shock', category: 'emote', name: 'Kaget Chibi', currency: 'coin', price: 320, faction: 'all', requiredTier: null, popularity: 78 },
  { id: 'frame_wood', category: 'frame', name: 'Frame Kayu', currency: 'coin', price: 500, faction: 'plant', requiredTier: null, popularity: 85 },
  { id: 'frame_stone', category: 'frame', name: 'Frame Batu', currency: 'coin', price: 700, faction: 'human', requiredTier: null, popularity: 70 },
  { id: 'banner_worm', category: 'banner', name: 'Banner Giant Worm', currency: 'coin', price: 650, faction: 'worm', requiredTier: null, popularity: 95 },
  { id: 'banner_human', category: 'banner', name: 'Banner Human', currency: 'coin', price: 600, faction: 'human', requiredTier: null, popularity: 88 },
  { id: 'title_tactician', category: 'title', name: 'Tactician', currency: 'coin', price: 750, faction: 'all', requiredTier: null, popularity: 81 },
  { id: 'title_collector', category: 'title', name: 'Collector', currency: 'coin', price: 950, faction: 'all', requiredTier: null, popularity: 64 },
  { id: 'border_gold', category: 'tile_border', name: 'Bingkai Arena Emas', currency: 'coin', price: 1600, faction: 'all', requiredTier: null, popularity: 90 },
  { id: 'bundle_starter', category: 'bundle', name: 'Bundle Koleksi Faksi', currency: 'coin', price: 3200, faction: 'all', requiredTier: null, popularity: 76 },

  // QRIS / Rupiah (Rp5.000 - Rp15.000, Non-P2W cosmetic deck themes)
  { id: 'qris_plant_pack', category: 'bundle', name: 'Paket Emerald Plant', currency: 'idr', price: 5000, faction: 'plant', requiredTier: null, popularity: 84 },
  { id: 'qris_worm_pack', category: 'bundle', name: 'Paket Obsidian Worm', currency: 'idr', price: 10000, faction: 'worm', requiredTier: null, popularity: 98 },
  { id: 'qris_robot_pack', category: 'bundle', name: 'Paket Neon Robot', currency: 'idr', price: 10000, faction: 'robot', requiredTier: null, popularity: 94 },
  { id: 'qris_zombie_pack', category: 'bundle', name: 'Paket Plague Zombie', currency: 'idr', price: 10000, faction: 'zombie', requiredTier: null, popularity: 89 },
  { id: 'qris_human_royal', category: 'bundle', name: 'Paket Royal Human', currency: 'idr', price: 15000, faction: 'human', requiredTier: null, popularity: 91 },
  { id: 'qris_border_royal', category: 'tile_border', name: 'Arena Royal Glow', currency: 'idr', price: 15000, faction: 'all', requiredTier: null, popularity: 87 },

  // Rank-Locked Showcase (bisa dipreview semua pemain, terbuka saat mencapai tier)
  { id: 'rank_scout_compass', category: 'frame', name: 'Frame Compass Rim', currency: 'coin', price: 300, faction: 'all', requiredTier: 'scout', popularity: 72 },
  { id: 'rank_vanguard_bulwark', category: 'frame', name: 'Frame Iron Bulwark', currency: 'coin', price: 550, faction: 'human', requiredTier: 'vanguard', popularity: 79 },
  { id: 'rank_commander_epaulette', category: 'title', name: 'Tactical Marshal', currency: 'coin', price: 900, faction: 'robot', requiredTier: 'commander', popularity: 83 },
  { id: 'rank_warlord_crown', category: 'title', name: 'Deck Sovereign', currency: 'coin', price: 1400, faction: 'zombie', requiredTier: 'warlord', popularity: 86 },
  { id: 'rank_sovereign_crest', category: 'tile_border', name: 'Gilded Sovereign Aura', currency: 'coin', price: 2200, faction: 'all', requiredTier: 'sovereign', popularity: 99 },
];

function getDataDir() {
  return process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
}

function getPaths() {
  const dir = getDataDir();
  return {
    profilesPath: path.join(dir, 'profiles.json'),
    ledgerPath: path.join(dir, 'season_ledger.json'),
    shopPath: path.join(dir, 'shop_catalog.json'),
  };
}

let profiles = loadJsonSafe(getPaths().profilesPath, {});
let seasonLedger = loadJsonSafe(getPaths().ledgerPath, []);
const persistedShop = loadJsonSafe(getPaths().shopPath, null);
if (Array.isArray(persistedShop) && persistedShop.length > 0) {
  COSMETIC_CATALOG.splice(0, COSMETIC_CATALOG.length, ...persistedShop);
}
// Ensure core faction unlock items are always present in catalog even with an older persisted shop_catalog.json
for (const fi of PAID_FACTION_ITEMS) {
  if (!COSMETIC_CATALOG.some((c) => c.id === fi.id)) {
    COSMETIC_CATALOG.unshift(fi);
  }
}

function getUnlockedFactions(profile) {
  const set = new Set(FREE_FACTIONS);
  if (profile) {
    if (Array.isArray(profile.unlockedFactions)) {
      for (const f of profile.unlockedFactions) if (f) set.add(String(f));
    }
    if (Array.isArray(profile.ownedCosmetics)) {
      for (const id of profile.ownedCosmetics) {
        const it = COSMETIC_CATALOG.find((c) => c.id === id);
        if (it?.unlockFaction) set.add(String(it.unlockFaction));
      }
    }
  }
  return Array.from(set);
}

function isFactionUnlocked(userKey, factionId, displayName = '') {
  const fid = String(factionId || '').trim().toLowerCase();
  if (!fid || FREE_FACTIONS.includes(fid)) return true;
  // Only gate factions that have a paid unlock item in the catalog
  const hasPaidGate = COSMETIC_CATALOG.some((c) => c.unlockFaction === fid);
  if (!hasPaidGate) return true;
  const p = userKey ? ensureProfile(userKey, displayName) : null;
  if (!p) return false;
  return getUnlockedFactions(p).includes(fid);
}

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
      unlockedFactions: [...FREE_FACTIONS],
      equipped: { frame: 'frame_wood', title: 'Grid Cadet', banner: null },
    };
    if (isPgEnabled()) upsertProfileToPg(profiles[key]);
  } else if (displayName) {
    profiles[key].name = String(displayName).trim().slice(0, 14);
  }
  return profiles[key];
}

function isUsernameTaken(username, excludeUserId = '') {
  const target = String(username || '').trim().toLowerCase();
  if (!target) return false;
  const ex = normalizeUserKey(excludeUserId);
  return Object.values(profiles).some(
    (p) => p && p.userId !== ex && String(p.name || '').trim().toLowerCase() === target
  );
}

function validateUsername(raw) {
  const clean = String(raw || '').trim().replace(/\s+/g, ' ');
  if (clean.length < 3 || clean.length > 14) {
    return { ok: false, error: 'Username harus 3–14 karakter.' };
  }
  if (!/^[a-zA-Z0-9_ ]+$/.test(clean)) {
    return { ok: false, error: 'Username hanya boleh huruf, angka, spasi, dan underscore (_).' };
  }
  const low = clean.toLowerCase();
  if (['ai', 'p1', 'p2', 'admin', 'guest', 'player', 'system', 'boss'].includes(low)) {
    return { ok: false, error: `Username "${clean}" tidak boleh dipakai.` };
  }
  return { ok: true, clean };
}

function getProfileById(userId) {
  const key = normalizeUserKey(userId);
  if (!key || !profiles[key]) return null;
  const p = profiles[key];
  const info = getTierInfo(p.rp);
  return {
    userId: p.userId,
    name: p.name,
    authType: p.authType,
    usernameSet: p.usernameSet !== false,
    rp: p.rp,
    peakRp: p.peakRp,
    rank: info.display,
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
    unlockedFactions: getUnlockedFactions(p),
    equipped: p.equipped,
  };
}

function setAccountUsername(userId, rawUsername) {
  const key = normalizeUserKey(userId);
  const p = key ? profiles[key] : null;
  if (!p) return { ok: false, error: 'Akun tidak ditemukan. Silakan login ulang.' };
  const check = validateUsername(rawUsername);
  if (!check.ok) return check;
  if (isUsernameTaken(check.clean, p.userId)) {
    return { ok: false, error: `Username "${check.clean}" sudah dipakai pemain lain!` };
  }
  p.name = check.clean;
  p.usernameSet = true;
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileById(p.userId) };
}

function getProfileSummary(userKey, displayName = '') {
  const p = ensureProfile(userKey, displayName);
  if (!p) return null;
  return getProfileById(p.userId);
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

function recordRankedMatch({ matchId, userKey, displayName, opponentKey, won, forfeit = false, disconnect = false, mode = 'ranked', aiLevel = 'normal', durationSec = 120, lootMult = 1.0, nowMs = Date.now() }) {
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
  const beforeRankLabel = beforeInfo.display;
  const beforeCoins = p.trialsCoins;
  let rpDelta = mode === 'casual' ? 0 : computeRpDelta({
    won,
    playerMmr: p.mmr,
    oppMmr,
    playerRp: p.rp,
    forfeit,
    disconnect,
  });
  if (mode === 'ranked' && rpDelta > 0) {
    // PvP vs real player rewards larger RP gain (+40%)
    rpDelta = Math.round(rpDelta * 1.4);
  } else if (mode === 'pve' && rpDelta !== 0) {
    const mult = aiRpMult[aiLevel] || 0.85;
    rpDelta = rpDelta > 0 ? Math.max(8, Math.round(rpDelta * mult)) : Math.min(-4, Math.round(rpDelta * 0.6));
  }

  const safeLootMult = Math.max(0.5, Math.min(2.0, Number(lootMult || 1.0)));
  if (rpDelta > 0) {
    rpDelta = Math.max(1, Math.round(rpDelta * safeLootMult));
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
  const rawPts = computeSeasonPoints({
    won,
    forfeit,
    underdogDelta: oppMmr - p.mmr,
    streak: p.winStreak,
    mode,
    dailyMatches: p.dailyMatchCount,
    pairCount24h,
    durationSec,
  });
  const ptsDelta = rawPts > 0 ? Math.max(1, Math.round(rawPts * safeLootMult)) : rawPts;
  p.seasonPoints = Math.max(0, p.seasonPoints + ptsDelta);

  // Trials Coin rewards scaled by Resource Awal loot multiplier (less starting resource = bigger loot!)
  if (won) {
    p.trialsCoins += Math.round(20 * safeLootMult);
    if (p.firstWinDate !== today) {
      p.firstWinDate = today;
      p.trialsCoins += 25;
    }
  } else if (!forfeit && !disconnect) {
    p.trialsCoins += Math.max(5, Math.round(10 * safeLootMult));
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

function awardRaidCoins(userKey, displayName, won, contributionShare = 1.0, lootMult = 1.0) {
  const p = ensureProfile(userKey, displayName);
  if (!p) return null;
  const share = Math.max(0.2, Math.min(1.0, Number(contributionShare || 1.0)));
  const safeLootMult = Math.max(0.5, Math.min(2.0, Number(lootMult || 1.0)));
  const beforeInfo = getTierInfo(p.rp);
  const beforeRankLabel = beforeInfo.display;
  // Co-op Raid Boss total win pool = 30 RP / 30 Pt / 60 Coins (2.5x old flat reward), split by damage contribution & scaled by Resource Awal loot!
  const coinsDelta = won ? Math.max(10, Math.round(60 * share * safeLootMult)) : Math.max(5, Math.round(20 * share * safeLootMult));
  const ptsDelta = won ? Math.max(6, Math.round(30 * share * safeLootMult)) : Math.max(2, Math.round(10 * share * safeLootMult));
  const rpDelta = won ? Math.max(6, Math.round(30 * share * safeLootMult)) : 0;

  p.trialsCoins += coinsDelta;
  p.seasonPoints = Math.max(0, p.seasonPoints + ptsDelta);
  p.seasonMatches += 1;
  if (rpDelta > 0) {
    p.rp = Math.max(0, p.rp + rpDelta);
    p.mmr = Math.max(100, p.mmr + Math.round(rpDelta * 0.75));
    if (p.rp > p.peakRp) p.peakRp = p.rp;
  }
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  const summary = getProfileSummary(p.userId);
  const afterInfo = getTierInfo(p.rp);
  const tierOrder = RANK_TIERS.map((t) => t.id);
  const tierUp = tierOrder.indexOf(afterInfo.tier) > tierOrder.indexOf(beforeInfo.tier);
  const divOrder = { III: 0, II: 1, I: 2 };
  const divUp = !tierUp && afterInfo.tier === beforeInfo.tier && (divOrder[afterInfo.division] ?? 0) > (divOrder[beforeInfo.division] ?? 0);
  return {
    ...summary,
    matchReward: {
      rpDelta,
      coinsDelta,
      ptsDelta,
      beforeRank: beforeRankLabel,
      afterRank: summary.rank,
      beforeTier: beforeInfo.tier,
      afterTier: afterInfo.tier,
      rankedUp: tierUp || divUp,
      tierUp,
      placementCompleted: false,
    },
  };
}

function isTierUnlocked(playerTier, requiredTier) {
  if (!requiredTier) return true;
  const order = RANK_TIERS.map((t) => t.id);
  return order.indexOf(playerTier || 'recruit') >= order.indexOf(requiredTier);
}

function purchaseCosmetic(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Isi nama pemain dulu.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item) return { ok: false, error: 'Item tidak ditemukan.' };
  if (p.ownedCosmetics.includes(itemId)) {
    return { ok: false, error: 'Item sudah dimiliki.' };
  }
  const pTier = getTierInfo(p.rp).tier;
  if (!isTierUnlocked(pTier, item.requiredTier)) {
    return { ok: false, error: `Butuh Rank ${item.requiredTier.toUpperCase()} untuk membeli item ini.` };
  }
  if (item.currency === 'idr') {
    return { ok: false, error: 'Item ini dibeli lewat QRIS (Rupiah).' };
  }
  if (p.trialsCoins < item.price) {
    return { ok: false, error: 'Koin Trials tidak cukup.' };
  }
  p.trialsCoins -= item.price;
  p.ownedCosmetics.push(itemId);
  if (item.unlockFaction) {
    if (!Array.isArray(p.unlockedFactions)) p.unlockedFactions = [...FREE_FACTIONS];
    if (!p.unlockedFactions.includes(item.unlockFaction)) p.unlockedFactions.push(item.unlockFaction);
  }
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileSummary(p.userId), item };
}

function createQrisIntent(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Isi nama pemain / Login Google dulu.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item || item.currency !== 'idr') {
    return { ok: false, error: 'Item QRIS tidak ditemukan.' };
  }
  const pTier = getTierInfo(p.rp).tier;
  if (!isTierUnlocked(pTier, item.requiredTier)) {
    return { ok: false, error: `Butuh Rank ${item.requiredTier.toUpperCase()}.` };
  }
  if (p.ownedCosmetics.includes(itemId)) {
    return { ok: false, error: 'Item sudah dimiliki.' };
  }
  const orderId = `PL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  return {
    ok: true,
    orderId,
    itemId: item.id,
    itemName: item.name,
    amountIdr: item.price,
    status: 'pending_gateway',
    note: 'QRIS siap dihubungkan ke payment gateway (Midtrans / Xendit / Tripay) via webhook idempoten.',
  };
}

function grantCosmeticItem(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Akun tidak ditemukan.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item) return { ok: false, error: 'Item tidak ditemukan.' };
  if (!p.ownedCosmetics.includes(itemId)) {
    p.ownedCosmetics.push(itemId);
    if (item.unlockFaction) {
      if (!Array.isArray(p.unlockedFactions)) p.unlockedFactions = [...FREE_FACTIONS];
      if (!p.unlockedFactions.includes(item.unlockFaction)) p.unlockedFactions.push(item.unlockFaction);
    }
    saveAll();
    if (isPgEnabled()) upsertProfileToPg(p);
  }
  return { ok: true, profile: getProfileSummary(p.userId), item };
}

function equipCosmetic(userKey, itemId) {
  const p = ensureProfile(userKey);
  if (!p) return { ok: false, error: 'Isi nama pemain dulu.' };
  const item = COSMETIC_CATALOG.find((c) => c.id === itemId);
  if (!item || !p.ownedCosmetics.includes(itemId)) {
    return { ok: false, error: 'Item belum dimiliki.' };
  }
  if (item.category === 'faction') {
    return { ok: true, profile: getProfileSummary(p.userId) };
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
  const cleanGoogleName = String(name || email?.split('@')[0] || 'Player').trim().slice(0, 14) || 'Player';

  let p = profiles[userKey];
  let isNew = false;
  if (!p) {
    isNew = true;
    // Migrate existing guest progress ONLY if guestKey is genuinely a guest (never another Google account!)
    const gKey = normalizeUserKey(guestKey);
    const guest =
      gKey &&
      !gKey.startsWith('g_') &&
      gKey !== userKey &&
      profiles[gKey] &&
      profiles[gKey].authType === 'guest'
        ? profiles[gKey]
        : null;
    if (guest) {
      p = {
        ...guest,
        userId: userKey,
        googleSub: sub,
        name: cleanGoogleName,
        email: email || '',
        authType: 'google',
        usernameSet: false, // Ask new Google user to confirm/create a unique username
      };
    } else {
      p = ensureProfile(userKey, cleanGoogleName);
      p.googleSub = sub;
      p.email = email || '';
      p.authType = 'google';
      p.usernameSet = false;
    }
    profiles[userKey] = p;
  } else {
    // Existing Google account: KEEP their chosen username & stats untouched!
    p.email = email || p.email || '';
    p.authType = 'google';
    p.googleSub = sub;
    if (p.usernameSet === undefined) p.usernameSet = true;
  }
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, isNew, needsUsername: p.usernameSet === false, profile: getProfileById(userKey) };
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

function getAllProfilesForAdmin() {
  return Object.values(profiles)
    .map((p) => getProfileSummary(p.userId))
    .filter(Boolean)
    .sort((a, b) => b.seasonPoints - a.seasonPoints || b.rp - a.rp);
}

function getSeasonLedgerForAdmin() {
  return seasonLedger.slice();
}

function adminUpdatePlayer(userId, patch = {}) {
  const key = normalizeUserKey(userId);
  const p = profiles[key];
  if (!p) return { ok: false, error: 'Pemain tidak ditemukan.' };
  if (patch.rp !== undefined) {
    const val = Math.max(0, Math.round(Number(patch.rp)));
    if (Number.isFinite(val)) {
      p.rp = val;
      if (val > p.peakRp) p.peakRp = val;
    }
  }
  if (patch.trialsCoins !== undefined) {
    const val = Math.max(0, Math.round(Number(patch.trialsCoins)));
    if (Number.isFinite(val)) p.trialsCoins = val;
  }
  if (patch.seasonPoints !== undefined) {
    const val = Math.max(0, Number(patch.seasonPoints));
    if (Number.isFinite(val)) p.seasonPoints = val;
  }
  if (patch.resetPlacement === true) {
    p.placementDone = 0;
  }
  saveAll();
  if (isPgEnabled()) upsertProfileToPg(p);
  return { ok: true, profile: getProfileSummary(p.userId) };
}

function adminDeletePlayer(userId) {
  const key = normalizeUserKey(userId);
  const p = profiles[key];
  if (!p) return { ok: false, error: 'Pemain tidak ditemukan.' };
  const removedName = p.name;
  delete profiles[key];
  seasonLedger = seasonLedger.filter((r) => r.userId !== key);
  for (const r of seasonLedger) {
    if (r.opponentId === key) r.opponentId = null;
  }
  saveAll();
  if (isPgEnabled()) deletePlayerFromDb(key);
  return { ok: true, removed: key, name: removedName };
}

function adminSaveCatalogItem(item = {}) {
  const id = String(item.id || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
  if (!id || !item.name) return { ok: false, error: 'ID & Nama item wajib diisi.' };
  const clean = {
    id,
    name: String(item.name).trim(),
    category: String(item.category || 'emote').trim(),
    currency: item.currency === 'idr' ? 'idr' : 'coin',
    price: Math.max(0, Math.round(Number(item.price || 0))),
    faction: String(item.faction || 'all').trim(),
    requiredTier: item.requiredTier ? String(item.requiredTier).trim() : null,
    popularity: Math.max(0, Math.round(Number(item.popularity || 50))),
  };
  const idx = COSMETIC_CATALOG.findIndex((c) => c.id === id);
  if (idx >= 0) COSMETIC_CATALOG[idx] = clean;
  else COSMETIC_CATALOG.push(clean);
  try {
    writeJsonAtomic(getPaths().shopPath, COSMETIC_CATALOG);
    return { ok: true, item: clean, cosmetics: COSMETIC_CATALOG };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function adminDeleteCatalogItem(itemId) {
  const idx = COSMETIC_CATALOG.findIndex((c) => c.id === itemId);
  if (idx < 0) return { ok: false, error: 'Item tidak ditemukan.' };
  COSMETIC_CATALOG.splice(idx, 1);
  try {
    writeJsonAtomic(getPaths().shopPath, COSMETIC_CATALOG);
    return { ok: true, cosmetics: COSMETIC_CATALOG };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function adminClearLedgerFlag(matchId, userId) {
  const row = seasonLedger.find((r) => r.matchId === matchId && r.userId === userId);
  if (!row) return { ok: false, error: 'Entri ledger tidak ditemukan.' };
  row.isFlagged = false;
  saveAll();
  return { ok: true };
}

module.exports = {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  FREE_FACTIONS,
  getUnlockedFactions,
  isFactionUnlocked,
  getTierInfo,
  ensureProfile,
  getProfileById,
  getProfileSummary,
  isUsernameTaken,
  validateUsername,
  setAccountUsername,
  computeRpDelta,
  computeSeasonPoints,
  applySoftResetRp,
  recordRankedMatch,
  awardRaidCoins,
  purchaseCosmetic,
  grantCosmeticItem,
  createQrisIntent,
  equipCosmetic,
  getSeasonLeaderboard,
  linkGoogleAccount,
  reloadRankFromDisk,
  hydrateFromDb,
  getAllProfilesForAdmin,
  getSeasonLedgerForAdmin,
  adminUpdatePlayer,
  adminDeletePlayer,
  adminSaveCatalogItem,
  adminDeleteCatalogItem,
  adminClearLedgerFlag,
};
