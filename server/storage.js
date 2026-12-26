const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('./constants');

function getDataDir() {
  return process.env.DATA_DIR || path.join(ROOT_DIR, 'data');
}

function getPaths() {
  const dir = getDataDir();
  return {
    dir,
    historyPath: path.join(dir, 'match_history.json'),
    profilePath: path.join(dir, 'ai_profile.json'),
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
    factionWins: { plant: 0, zombie: 0, human: 0, robot: 0 },
  };
}

const initialPaths = getPaths();
let matchHistory = loadJsonSafe(initialPaths.historyPath, []);
let aiProfile = loadJsonSafe(initialPaths.profilePath, createEmptyAiProfile());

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

  try {
    const paths = getPaths();
    writeJsonAtomic(paths.historyPath, matchHistory);
    writeJsonAtomic(paths.profilePath, aiProfile);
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

module.exports = {
  createEmptyTeamStats,
  recordMatchResult,
  getStatsSummary,
  getAiProfile,
  getMatchHistory,
  reloadFromDisk,
  writeJsonAtomic,
  loadJsonSafe,
};
