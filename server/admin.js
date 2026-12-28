const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, mobMap, RAID_BOSS_CATALOG } = require('./constants');
const { getStatsSummary, getMatchHistory, writeJsonAtomic, loadJsonSafe } = require('./storage');
const { getDbMode } = require('./db');
const {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  getAllProfilesForAdmin,
  getSeasonLedgerForAdmin,
  adminUpdatePlayer,
} = require('./rankEconomy');

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getAdminConfig() {
  return {
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || '',
    secret: process.env.ADMIN_TOKEN_SECRET || EPHEMERAL_SECRET,
  };
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function signToken(username) {
  const { secret } = getAdminConfig();
  const payload = Buffer.from(
    JSON.stringify({ u: username, role: 'admin', exp: Date.now() + 24 * 60 * 60 * 1000 })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const { secret } = getAdminConfig();
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (data.exp < Date.now() || data.role !== 'admin') return null;
    return data;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const hdr = String(req.headers.authorization || '');
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  const session = verifyToken(token);
  if (!session) {
    return res.status(401).json({ ok: false, error: 'Akses ditolak. Silakan login admin dulu.' });
  }
  req.adminUser = session.u;
  next();
}

function mountAdminRoutes(app, roomsMap) {
  // Status endpoint (never leaks secrets)
  app.get('/api/admin/status', (_req, res) => {
    const cfg = getAdminConfig();
    res.json({
      configured: Boolean(cfg.password),
      hint: cfg.password ? null : 'Set ADMIN_PASSWORD di Environment Variables / .env untuk mengaktifkan login admin.',
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const cfg = getAdminConfig();
    if (!cfg.password) {
      return res.status(503).json({
        ok: false,
        error: 'ADMIN_PASSWORD belum diset di server (.env / Hostinger Environment Variables).',
      });
    }
    const { username, password } = req.body || {};
    if (!safeEqual(username, cfg.username) || !safeEqual(password, cfg.password)) {
      return res.status(401).json({ ok: false, error: 'Username atau password admin salah.' });
    }
    const token = signToken(cfg.username);
    res.json({ ok: true, token, username: cfg.username });
  });

  app.post('/api/admin/logout', (_req, res) => {
    res.json({ ok: true });
  });

  // Protected Overview Dashboard
  app.get('/api/admin/overview', requireAdmin, (_req, res) => {
    const players = getAllProfilesForAdmin();
    const ledger = getSeasonLedgerForAdmin();
    const stats = getStatsSummary();
    const activeRooms = Array.from(roomsMap.values());
    const livePlayers = activeRooms.reduce(
      (sum, r) => sum + (r.players?.[1] ? 1 : 0) + (r.players?.[2] ? 1 : 0),
      0
    );
    const totalCoins = players.reduce((s, p) => s + (p.trialsCoins || 0), 0);
    const googleCount = players.filter((p) => p.authType === 'google').length;
    const flaggedCount = ledger.filter((l) => l.isFlagged).length;

    res.json({
      ok: true,
      dbMode: getDbMode(),
      seasonId: CURRENT_SEASON_ID,
      uptimeSec: Math.floor(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
      totals: {
        activeRooms: activeRooms.length,
        livePlayers,
        players: players.length,
        googlePlayers: googleCount,
        matches: stats.totalMatches,
        ledgerRows: ledger.length,
        flaggedAlerts: flaggedCount,
        totalCoins,
        mobs: mobs.length,
        bosses: Object.keys(RAID_BOSS_CATALOG).length,
      },
      aiProfile: stats.aiProfile,
    });
  });

  // Players list + edit RP / Coins / Reset placement
  app.get('/api/admin/players', requireAdmin, (_req, res) => {
    res.json({ ok: true, players: getAllProfilesForAdmin() });
  });

  app.put('/api/admin/players/:userId', requireAdmin, (req, res) => {
    const result = adminUpdatePlayer(req.params.userId, req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  // Master Data: Mobs, Bosses, Shop Catalog, Rank Tiers, Combinations
  app.get('/api/admin/master', requireAdmin, (_req, res) => {
    const comboPath = path.join(ROOT_DIR, 'data', 'tower_combinations.json');
    const combos = loadJsonSafe(comboPath, []);
    res.json({
      ok: true,
      mobs,
      bosses: Object.values(RAID_BOSS_CATALOG),
      cosmetics: COSMETIC_CATALOG,
      rankTiers: RANK_TIERS.map(({ id, label, min, max, hasDivisions, rewardCoins, frame, title }) => ({
        id, label, min, max: Number.isFinite(max) ? max : null, hasDivisions, rewardCoins, frame, title,
      })),
      combinations: combos,
    });
  });

  app.put('/api/admin/mobs/:mobId', requireAdmin, (req, res) => {
    const mobId = req.params.mobId;
    const mob = mobMap.get(mobId);
    if (!mob) return res.status(404).json({ ok: false, error: 'Mob tidak ditemukan.' });
    const allowed = ['base_cost', 'base_hp', 'base_damage', 'attack_cooldown', 'move_speed', 'spawn_cooldown'];
    for (const k of allowed) {
      if (req.body?.[k] !== undefined) {
        const val = Number(req.body[k]);
        if (!Number.isFinite(val) || val < 0) {
          return res.status(400).json({ ok: false, error: `Nilai ${k} tidak valid.` });
        }
        mob[k] = val;
      }
    }
    try {
      const mobsPath = path.join(ROOT_DIR, 'data', 'mobs.json');
      writeJsonAtomic(mobsPath, mobs);
      res.json({ ok: true, mob });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Live Rooms Monitor
  app.get('/api/admin/rooms', requireAdmin, (_req, res) => {
    const list = Array.from(roomsMap.values()).map((r) => ({
      code: r.code,
      status: r.gameState?.status || 'waiting',
      gameMode: r.matchSettings?.gameMode || 'pvp',
      aiLevel: r.matchSettings?.aiLevel || null,
      arena: r.arena || 'general',
      p1: r.players?.[1] ? (r.playerNames?.[1] || 'P1') : null,
      p2: r.players?.[2] ? (r.playerNames?.[2] || 'P2') : (r.matchSettings?.aiLevel ? `AI (${r.matchSettings.aiLevel})` : null),
      elapsedSec: Math.floor(r.gameState?.elapsed || 0),
      unitCount: r.gameState?.units?.length || 0,
      factions: r.factions,
    }));
    res.json({ ok: true, rooms: list });
  });

  app.delete('/api/admin/rooms/:code', requireAdmin, (req, res) => {
    const code = String(req.params.code || '').toUpperCase();
    if (!roomsMap.has(code)) return res.status(404).json({ ok: false, error: 'Room tidak ditemukan.' });
    roomsMap.delete(code);
    res.json({ ok: true, removed: code });
  });

  // Reports: Match History + Season Anti-Win-Trade Ledger + Top Mobs
  app.get('/api/admin/reports', requireAdmin, (_req, res) => {
    const stats = getStatsSummary();
    res.json({
      ok: true,
      matches: getMatchHistory().slice(-60).reverse(),
      ledger: getSeasonLedgerForAdmin().slice(-100).reverse(),
      topMobs: stats.aiProfile?.topMobs || [],
      factionWins: stats.aiProfile?.factionWins || {},
    });
  });

  // CSV Export (Players & Match History)
  app.get('/api/admin/export/:kind', requireAdmin, (req, res) => {
    const kind = req.params.kind;
    if (kind === 'players') {
      const rows = getAllProfilesForAdmin();
      const header = 'userId,name,authType,rank,rp,peakRp,seasonPoints,seasonMatches,winStreak,trialsCoins\n';
      const body = rows.map((p) =>
        [p.userId, p.name, p.authType, p.rank, p.rp, p.peakRp, p.seasonPoints, p.seasonMatches, p.winStreak, p.trialsCoins]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      ).join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pocket-legions-players.csv"');
      return res.send(header + body);
    }
    if (kind === 'matches') {
      const rows = getMatchHistory();
      const header = 'timestamp,roomCode,arena,durationSec,winner,aiLevel,overdriveReached\n';
      const body = rows.map((m) =>
        [m.timestamp, m.roomCode, m.arena, m.durationSec, m.winner, m.aiLevel || '', m.overdriveReached]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(',')
      ).join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pocket-legions-matches.csv"');
      return res.send(header + body);
    }
    res.status(404).json({ ok: false, error: 'Jenis export tidak dikenal.' });
  });
}

module.exports = { mountAdminRoutes };
