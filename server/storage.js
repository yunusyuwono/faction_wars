const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('./constants');

function getDataDir() {
  return process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
}

const LEADERBOARD_PATH = (dir) => path.join(dir, 'leaderboard.json');

function getPaths() {
  const dir = getDataDir();
  return {
    dir,
    historyPath: path.join(dir, 'match_history.json'),
    profilePath: path.join(dir, 'ai_profile.json'),
    leaderboardPath: LEADERBOARD_PATH(dir),
  };
}

function loadJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function createEmptyAiProfile() {
  return {
    matchesAnalyzed: 0,
    mobScores: {},
    factionWins: { plant: 0, zombie: 0, human: 0, robot: 0, worm: 0 },
  };
}

const initialPaths = getPaths();
let matchHistory = loadJsonSafe(initialPaths.historyPath, []);
let aiProfile = loadJsonSafe(initialPaths.profilePath, createEmptyAiProfile());
let leaderboard = loadJsonSafe(initialPaths.leaderboardPath, {}); // name -> { name, wins, losses, raidWins, kills }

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
    byFaction: { plant: 0, zombie: 0, human: 0, robot: 0, worm: 0 },
  };
}

function getAiProfile() {
  return aiProfile;
}

function getMatchHistory() {
  return matchHistory;
}

function reloadFromDisk() {
  const paths = getPaths();
  matchHistory = loadJsonSafe(paths.historyPath, []);
  aiProfile = loadJsonSafe(paths.profilePath, createEmptyAiProfile());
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
      deckMode: room.matchSettings.deckMode,
    },
    stats: gs.stats,
  };
  matchHistory.push(entry);
  if (matchHistory.length > 200) matchHistory = matchHistory.slice(-200);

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

  updateLeaderboard(room);
  try {
    const rankEcon = require('./rankEconomy');
    const names = room.playerNames || { 1: 'P1', 2: 'P2' };
    const isRaid = room.matchSettings.gameMode === 'raid';
    const matchId = `${room.code}_${Date.now()}`;
    const isForfeit = gs.endReason === 'forfeit';
    const isDisconnect = gs.endReason === 'afk' || gs.endReason === 'disconnect';
    gs.matchRewards = {};
    const sp = Number(room.matchSettings.starterPoints || 700);
    const lootMult = sp <= 350 ? 1.4 : sp <= 700 ? 1.0 : 0.7;
    if (isRaid) {
      const { RAID_BOSS_CATALOG } = require('./constants');
      const bossCfg = RAID_BOSS_CATALOG[room.matchSettings.raidBossId] || {};
      const bossMult = Number(bossCfg.rewardMult || 1.0);
      const effLootMult = Number((lootMult * bossMult).toFixed(2));
      const bothConnected = Boolean(room.players[1] && room.players[2]);
      const d1 = gs.stats?.[1]?.totalDamage || 0;
      const d2 = gs.stats?.[2]?.totalDamage || 0;
      const totalDmg = d1 + d2;
      const share1 = bothConnected ? (totalDmg > 0 ? Math.max(0.2, Math.min(0.8, d1 / totalDmg)) : 0.5) : 1.0;
      const share2 = bothConnected ? (1 - share1) : 1.0;
      for (const t of [1, 2]) {
        if (!room.players[t]) continue;
        const share = t === 1 ? share1 : share2;
        const r = rankEcon.awardRaidCoins(names[t], names[t], gs.winner === 'raid_win', share, effLootMult);
        if (r) gs.matchRewards[t] = { ...r.matchReward, rp: r.rp, coins: r.trialsCoins, rank: r.rank, tier: r.tier, contributionPct: Math.round(share * 100), lootMult: effLootMult, bossMult };
      }
    } else if (gs.winner === 1 || gs.winner === 2) {
      const mode = room.players[2] ? 'ranked' : 'pve';
      const aiLevel = room.matchSettings.aiLevel || 'normal';
      for (const t of [1, 2]) {
        if (t === 2 && !room.players[2]) continue;
        const oppTeam = t === 1 ? 2 : 1;
        const oppKey = room.players[oppTeam] ? names[oppTeam] : null;
        const r = rankEcon.recordRankedMatch({
          matchId,
          userKey: names[t],
          displayName: names[t],
          opponentKey: oppKey,
          won: gs.winner === t,
          forfeit: isForfeit && gs.winner !== t,
          disconnect: isDisconnect && gs.winner !== t,
          mode,
          aiLevel,
          lootMult,
          durationSec: Math.floor(gs.elapsed || 0),
        });
        if (r) gs.matchRewards[t] = { ...r.matchReward, rp: r.rp, coins: r.trialsCoins, rank: r.rank, tier: r.tier, lootMult };
      }
    }
  } catch (err) {
    console.error('[RANK] Hook failed:', err.message);
  }

  try {
    const paths = getPaths();
    writeJsonAtomic(paths.historyPath, matchHistory);
    writeJsonAtomic(paths.profilePath, aiProfile);
    writeJsonAtomic(paths.leaderboardPath, leaderboard);
    const { isPgEnabled, saveMatchToPg } = require('./db');
    if (isPgEnabled()) {
      saveMatchToPg(`${room.code}_${Date.now()}`, entry);
    }
    console.log(`[STATS] Match saved (${room.code}) winner=${gs.winner} total=${matchHistory.length}`);
  } catch (err) {
    console.error('[STATS] Failed to save:', err.message);
  }
}

function getStatsSummary() {
  const topMobs = Object.entries(aiProfile.mobScores)
    .map(([mobId, s]) => ({
      mobId,
      winRate: s.uses > 0 ? Number((s.wins / s.uses).toFixed(2)) : 0,
      uses: s.uses,
    }))
    .sort((a, b) => b.winRate - a.winRate || b.uses - a.uses)
    .slice(0, 10);
  return {
    totalMatches: matchHistory.length,
    aiProfile: {
      matchesAnalyzed: aiProfile.matchesAnalyzed,
      factionWins: aiProfile.factionWins,
      topMobs,
    },
    recentMatches: matchHistory.slice(-10),
  };
}

function getLeaderboardSummary() {
  return Object.values(leaderboard)
    .sort((a, b) => (b.wins + b.raidWins * 2) - (a.wins + a.raidWins * 2) || b.kills - a.kills)
    .slice(0, 20);
}

function updateLeaderboard(room) {
  const gs = room.gameState;
  const names = room.playerNames || { 1: 'P1', 2: 'P2' };
  const isRaid = room.matchSettings.gameMode === 'raid';
  const ensure = (name) => {
    const clean = String(name || '').trim().slice(0, 14);
    if (!clean || clean === 'AI' || clean === 'P1' || clean === 'P2') return null;
    const key = clean.toLowerCase();
    if (!leaderboard[key]) leaderboard[key] = { name: clean, wins: 0, losses: 0, raidWins: 0, kills: 0 };
    leaderboard[key].name = clean;
    return leaderboard[key];
  };

  if (isRaid) {
    for (const t of [1, 2]) {
      if (!room.players[t]) continue;
      const entry = ensure(names[t]);
      if (!entry) continue;
      entry.kills += gs.stats?.[t]?.kills || 0;
      if (gs.winner === 'raid_win') entry.raidWins += 1;
      else if (gs.winner === 'raid_lose') entry.losses += 1;
    }
  } else if (gs.winner === 1 || gs.winner === 2) {
    for (const t of [1, 2]) {
      if (t === 2 && !room.players[2]) continue; // skip AI
      const entry = ensure(names[t]);
      if (!entry) continue;
      entry.kills += gs.stats?.[t]?.kills || 0;
      if (gs.winner === t) entry.wins += 1;
      else entry.losses += 1;
    }
  }
}

module.exports = {
  createEmptyTeamStats,
  recordMatchResult,
  getStatsSummary,
  getLeaderboardSummary,
  updateLeaderboard,
  getAiProfile,
  getMatchHistory,
  reloadFromDisk,
  writeJsonAtomic,
  loadJsonSafe,
};
