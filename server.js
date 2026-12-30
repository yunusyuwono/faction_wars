const fs = require('fs');
const path = require('path');

// Lightweight zero-dependency .env loader (does not overwrite existing process.env)
(function loadLocalEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (!m) continue;
      const key = m[1];
      const val = m[2].replace(/^['"]|['"]$/g, '');
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {}
})();

const express = require('express');
const http = require('http');
const os = require('os');
const { Server } = require('socket.io');

const {
  mobs,
  mobMap,
  modeModifiers,
  assetManifest,
  ROWS,
  COLS,
  TICK_RATE,
  STARTER_OPTIONS,
  BASE_HP_OPTIONS,
  FACTIONS,
  factionMaster,
  ARENA_THEMES,
  AI_LEVELS,
  RAID_BOSS_CATALOG,
  getBossArena,
  AFK_WARNING_SECONDS,
  AFK_FORFEIT_SECONDS,
  RECONNECT_GRACE_SECONDS,
  DEFAULT_ROOM_CODE,
} = require('./server/constants');
const { getStatsSummary, getLeaderboardSummary } = require('./server/storage');
const { initDb, getDbMode } = require('./server/db');
const { mountAdminRoutes } = require('./server/admin');
const {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  getProfileById,
  getProfileSummary,
  isUsernameTaken,
  validateUsername,
  setAccountUsername,
  purchaseCosmetic,
  grantCosmeticItem,
  isFactionUnlocked,
  createQrisIntent,
  equipCosmetic,
  getSeasonLeaderboard,
  linkGoogleAccount,
  hydrateFromDb,
} = require('./server/rankEconomy');
const { getAvailableSprites, getAvailableVfx, reloadSprites } = require('./server/sprites');
const {
  computeUnitStats,
  isValidTowerZone,
  getTeamFactionCounts,
  canSellUnit,
  getSellRefund,
} = require('./server/combat');
const {
  triggerBombUlt,
  triggerFactionUlt,
  triggerLegendaryUlt,
} = require('./server/ultimates');
const {
  rooms,
  sanitizeRoomCode,
  generateRoomCode,
  isP2Active,
  broadcastRoomState,
  resetRoomGame,
  assignTeamInRoom,
  joinSocketToRoom,
  getCurrentRoom,
} = require('./server/room');
const { tickRoom } = require('./server/gameLoop');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const { recordWebhookEvent } = require('./server/db');
const { verifyTemanQrisSignature, getTemanQrisConfig, createGatewayPayment, checkGatewayOrder } = require('./server/temanqris');

// Pending QRIS orders map (orderId -> { userId, itemId, amountIdr, status, paymentUrl, createdAt })
const pendingQrisOrders = new Map();

app.use((req, res, next) => {
  if (req.path === '/api/admin/upload-asset' || req.path === '/webhooks/temanqris') return next();
  express.json()(req, res, next);
});

// TemanQRIS Payment Gateway Webhook (raw body required for HMAC-SHA256 signature verification)
app.post('/webhooks/temanqris', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const { webhookSecret } = await getTemanQrisConfig();
    const sigHeader = req.get('X-TemanQRIS-Signature');
    if (!verifyTemanQrisSignature(req.body, sigHeader, webhookSecret)) {
      return res.status(401).json({ error: 'invalid signature' });
    }
    const event = JSON.parse(req.body.toString('utf8'));
    if (event.event !== 'payment.confirmed') {
      return res.sendStatus(204);
    }
    const orderId = String(event.data?.order_id || '');
    const idemKey = String(event.idempotency_key || orderId);
    const meta = event.data?.metadata || {};
    const order = pendingQrisOrders.get(orderId) || (meta.userId && meta.itemId ? { userId: meta.userId, itemId: meta.itemId, amountIdr: Number(event.data?.total_amount || 0), status: 'pending' } : null);
    const { isNew } = await recordWebhookEvent({
      eventId: idemKey,
      provider: 'temanqris',
      userId: order?.userId || meta.userId || null,
      status: 'confirmed',
      payload: event,
    });
    if (!isNew) return res.status(200).json({ ok: true, duplicate: true });
    if (order && order.userId && order.itemId) {
      const paidAmount = Number(event.data?.total_amount ?? order.amountIdr ?? 0);
      if (!order.amountIdr || paidAmount >= order.amountIdr) {
        const granted = grantCosmeticItem(order.userId, order.itemId);
        if (granted.ok) {
          order.status = 'paid';
          pendingQrisOrders.set(orderId, order);
          console.log('[TEMANQRIS] Unlocked item:', order.itemId, 'for:', order.userId, 'order:', orderId);
        }
      } else {
        console.warn('[TEMANQRIS] Amount mismatch:', orderId, 'expected:', order.amountIdr, 'got:', paidAmount);
      }
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('[TEMANQRIS WEBHOOK ERROR]', err.message);
    return res.status(500).json({ error: 'webhook error' });
  }
});
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    // Always fetch fresh HTML/JS/CSS/SW/manifest so mobile updates arrive immediately
    // while keeping heavy static media (WebP/PNG/WAV/MP3) cached cleanly!
    if (/\.(html|js|css|json)$/i.test(filePath) && !/data[\\/]/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  },
}));

app.get(['/admin', '/admin/:section'], (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

mountAdminRoutes(app, rooms, io);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    db: getDbMode(),
    seasonId: CURRENT_SEASON_ID,
  });
});

app.get('/api/stats', (_req, res) => {
  res.json(getStatsSummary());
});

app.get('/api/leaderboard', (_req, res) => {
  const localMap = new Map(getLeaderboardSummary().map((e) => [String(e.name || '').toLowerCase(), e]));
  const seasonList = getSeasonLeaderboard(25);
  const merged = seasonList.map((p) => {
    const loc = localMap.get(String(p.name || '').toLowerCase()) || {};
    localMap.delete(String(p.name || '').toLowerCase());
    return {
      name: p.name,
      tier: p.tier || 'recruit',
      rank: p.rank || 'Placement 0/5',
      rp: p.rp || 600,
      seasonPoints: p.seasonPoints || 0,
      seasonMatches: p.seasonMatches || 0,
      wins: loc.wins || 0,
      raidWins: loc.raidWins || 0,
      kills: loc.kills || 0,
    };
  });
  for (const loc of localMap.values()) {
    merged.push({
      name: loc.name,
      tier: 'recruit',
      rank: 'Recruit',
      rp: 600,
      seasonPoints: 0,
      seasonMatches: (loc.wins || 0) + (loc.losses || 0),
      wins: loc.wins || 0,
      raidWins: loc.raidWins || 0,
      kills: loc.kills || 0,
    });
  }
  merged.sort((a, b) => b.seasonPoints - a.seasonPoints || b.rp - a.rp || (b.wins + b.raidWins * 2) - (a.wins + a.raidWins * 2) || b.kills - a.kills);
  res.json({ leaderboard: merged.slice(0, 20) });
});

app.get('/api/catalog', (_req, res) => {
  res.json({
    seasonId: CURRENT_SEASON_ID,
    rankTiers: RANK_TIERS.map(({ id, label, min, max, hasDivisions, rewardCoins, frame, title }) => ({
      id, label, min, max: Number.isFinite(max) ? max : null, hasDivisions, rewardCoins, frame, title,
    })),
    cosmetics: COSMETIC_CATALOG,
  });
});

app.get('/api/profile', (req, res) => {
  const rawId = String(req.query.id || '').trim();
  if (rawId) {
    const byId = getProfileById(rawId);
    return res.json({ ok: Boolean(byId), profile: byId });
  }
  const name = String(req.query.name || '').trim();
  const profile = getProfileSummary(name, name);
  if (!profile) return res.json({ ok: false, profile: null });
  res.json({ ok: true, profile });
});

app.get('/api/profile/check-username', (req, res) => {
  const username = String(req.query.username || '').trim();
  const excludeUserId = String(req.query.excludeUserId || '').trim();
  const check = validateUsername(username);
  if (!check.ok) return res.json({ ok: true, available: false, error: check.error });
  const taken = isUsernameTaken(check.clean, excludeUserId);
  res.json({
    ok: true,
    available: !taken,
    username: check.clean,
    error: taken ? `Username "${check.clean}" sudah dipakai pemain lain!` : null,
  });
});

app.post('/api/profile/username', (req, res) => {
  const { userId, username } = req.body || {};
  res.json(setAccountUsername(userId, username));
});

app.get('/api/season/leaderboard', (_req, res) => {
  res.json({ seasonId: CURRENT_SEASON_ID, leaderboard: getSeasonLeaderboard(20) });
});

app.post('/api/shop/buy', (req, res) => {
  const { userId, name, itemId } = req.body || {};
  res.json(purchaseCosmetic(userId || name, itemId));
});

app.post('/api/shop/qris-intent', async (req, res) => {
  const { userId, name, itemId } = req.body || {};
  const userKey = userId || name;
  const intent = createQrisIntent(userKey, itemId);
  if (!intent.ok) return res.json(intent);

  const order = {
    orderId: intent.orderId,
    userId: userKey,
    itemId: intent.itemId,
    itemName: intent.itemName,
    amountIdr: intent.amountIdr,
    status: 'pending',
    paymentUrl: null,
    qrImageUrl: null,
    qrString: null,
    createdAt: Date.now(),
  };
  pendingQrisOrders.set(intent.orderId, order);

  try {
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    const host = req.get('x-forwarded-host') || req.get('host') || 'pocketlegions.yufa.biz.id';
    const webhookUrl = `${proto}://${host}/webhooks/temanqris`;
    const gw = await createGatewayPayment({
      orderId: intent.orderId,
      amount: intent.amountIdr,
      title: `Pocket Legions - ${intent.itemName}`,
      description: `Pembelian ${intent.itemName} (${intent.orderId})`,
      webhookUrl,
      idempotencyKey: intent.orderId,
      metadata: { userId: userKey, itemId: intent.itemId, itemName: intent.itemName },
    });
    const d = gw.payment_link || gw.data || gw;
    const rawQrImg = d.qr_image || d.qr_image_url || d.qr_url || d.qris_image || null;
    const rawQrStr = d.qris_string || d.qris || d.qr_string || d.qris_payload || null;
    const rawPayUrl = d.url || d.payment_url || d.checkout_url || null;
    order.paymentUrl = rawPayUrl
      ? (String(rawPayUrl).startsWith('http') ? rawPayUrl : `https://temanqris.com${rawPayUrl.startsWith('/') ? '' : '/'}${rawPayUrl}`)
      : null;
    order.qrImageUrl = rawQrImg || (rawQrStr ? `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(rawQrStr)}` : null);
    order.qrString = rawQrStr;
    order.totalAmount = Number(d.totalAmount ?? d.total_amount ?? d.amount ?? intent.amountIdr);
    order.uniqueCode = d.uniqueCode ?? d.unique_code ?? null;
    order.expiresAt = d.expiresAt || d.expires_at || d.payable_until || null;
    order.paymentAttemptId = gw.payment_attempt_id || null;
    return res.json({
      ...intent,
      amountIdr: order.totalAmount,
      baseAmountIdr: intent.amountIdr,
      uniqueCode: order.uniqueCode,
      expiresAt: order.expiresAt,
      status: 'awaiting_payment',
      paymentUrl: order.paymentUrl,
      qrImageUrl: order.qrImageUrl,
      qrString: order.qrString,
      note: order.uniqueCode
        ? `Transfer tepat sesuai total (termasuk kode unik +${order.uniqueCode}). Item otomatis terbuka setelah terkonfirmasi.`
        : 'Scan atau Download QRIS untuk membayar. Item otomatis terbuka setelah pembayaran dikonfirmasi.',
    });
  } catch (err) {
    console.error('[TEMANQRIS CHECKOUT ERROR]', err.message);
    return res.json({
      ...intent,
      status: 'gateway_error',
      note: `Order tersimpan (${intent.orderId}), tapi gateway belum merespons: ${err.message}`,
    });
  }
});

app.get('/api/shop/qris-status', async (req, res) => {
  const orderId = String(req.query.orderId || '');
  const order = pendingQrisOrders.get(orderId);
  if (order && order.status === 'paid') {
    return res.json({ ok: true, orderId: order.orderId, itemId: order.itemId, itemName: order.itemName, status: 'paid' });
  }
  // Fallback active check to TemanQRIS (no quota!) in case webhook is delayed or not set
  try {
    const remote = await checkGatewayOrder(orderId);
    if (remote) {
      const isPaid = remote.is_paid === true || String(remote.status || '').toLowerCase() === 'paid';
      const isExpired = remote.is_expired === true || String(remote.status || '').toLowerCase() === 'expired';
      if (isPaid) {
        if (order && order.userId && order.itemId) {
          const granted = grantCosmeticItem(order.userId, order.itemId);
          order.status = 'paid';
          pendingQrisOrders.set(orderId, order);
          if (granted.ok) console.log('[TEMANQRIS POLL] Unlocked item:', order.itemId, 'for:', order.userId, 'order:', orderId);
        }
        return res.json({ ok: true, orderId, itemId: order?.itemId, itemName: order?.itemName, status: 'paid', paidAt: remote.paid_at || null });
      }
      if (isExpired) {
        if (order) order.status = 'expired';
        return res.json({ ok: true, orderId, status: 'expired' });
      }
      return res.json({ ok: true, orderId, itemId: order?.itemId, status: 'awaiting_payment', remoteStatus: remote.status || 'pending' });
    }
  } catch (err) {
    console.warn('[TEMANQRIS STATUS CHECK WARN]', err.message);
  }
  if (!order) return res.json({ ok: false, status: 'not_found' });
  return res.json({ ok: true, orderId: order.orderId, itemId: order.itemId, status: order.status });
});

app.post('/api/shop/equip', (req, res) => {
  const { userId, name, itemId } = req.body || {};
  res.json(equipCosmetic(userId || name, itemId));
});

app.get('/api/auth/config', (_req, res) => {
  res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  });
});

app.post('/api/auth/google', async (req, res) => {
  const { idToken, guestName } = req.body || {};
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  if (!clientId) {
    return res.status(503).json({ ok: false, error: 'Google Login belum dikonfigurasi di server.' });
  }
  if (!idToken || typeof idToken !== 'string') {
    return res.status(400).json({ ok: false, error: 'Token Google tidak valid.' });
  }
  try {
    const verifyRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
    if (!verifyRes.ok) {
      return res.status(401).json({ ok: false, error: 'Verifikasi token Google gagal.' });
    }
    const info = await verifyRes.json();
    if (info.aud !== clientId) {
      return res.status(401).json({ ok: false, error: 'Audience token tidak cocok.' });
    }
    if (info.email_verified !== 'true' && info.email_verified !== true) {
      return res.status(401).json({ ok: false, error: 'Email Google belum terverifikasi.' });
    }
    const result = linkGoogleAccount({
      googleSub: info.sub,
      name: info.given_name || info.name,
      email: info.email,
      guestKey: guestName || '',
    });
    res.json(result);
  } catch (err) {
    console.error('[AUTH] Google verify error:', err.message);
    res.status(500).json({ ok: false, error: 'Gagal menghubungi server verifikasi Google.' });
  }
});

app.get('/api/bosses', (_req, res) => {
  res.json({ ok: true, bosses: Object.values(RAID_BOSS_CATALOG) });
});

app.get('/api/sprites/reload', (_req, res) => {
  const updated = reloadSprites();
  const vfx = getAvailableVfx();
  io.emit('sprites_updated', { availableSprites: updated, availableVfx: vfx });
  res.json({
    ok: true,
    count: Object.keys(updated).length,
    vfxUnits: Object.keys(vfx.units || {}).length,
    total: mobs.length,
  });
});

app.get('/api/lan-info', (_req, res) => {
  const ips = getLocalIPs();
  const port = Number(process.env.PORT || 3000);
  res.json({
    ips,
    port,
    baseUrl: `http://${ips[0]}:${port}`,
  });
});

initDb()
  .then(async (ok) => {
    if (ok) {
      await hydrateFromDb();
      if (process.env.TEMANQRIS_API_KEY || process.env.TEMANQRIS_WEBHOOK_SECRET) {
        const { saveTemanQrisConfig } = require('./server/temanqris');
        await saveTemanQrisConfig({
          apiKey: process.env.TEMANQRIS_API_KEY,
          webhookSecret: process.env.TEMANQRIS_WEBHOOK_SECRET,
        });
      }
    }
  })
  .catch(() => {});

// Global 20 Hz game loop across all active rooms
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.emptySince && now - room.emptySince > 5 * 60 * 1000 && code !== DEFAULT_ROOM_CODE) {
      rooms.delete(code);
      continue;
    }
    try {
      tickRoom(io, room);
    } catch (err) {
      console.error(`[TICK ERROR] Room ${code}:`, err.message);
    }
  }
}, 1000 / TICK_RATE);

const roomEmit = (room, ev, payload) => io.to(room.code).emit(ev, payload);

// 35s Reconnect Grace Period (clientId -> { roomCode, team, playerName, timer })
const reconnectReservations = new Map();
const RECONNECT_GRACE_MS = RECONNECT_GRACE_SECONDS * 1000;

function markPlayerActive(room, team) {
  if (!room?.gameState?.lastActionAt || (team !== 1 && team !== 2)) return;
  const now = Date.now();
  room.gameState.lastActionAt[team] = now;
  if (room.gameState.lastHeartbeatAt) room.gameState.lastHeartbeatAt[team] = now;
  if (room.gameState.afkWarned?.[team]) {
    room.gameState.afkWarned[team] = false;
    roomEmit(room, 'afk_cleared', { team });
  }
}

function markPlayerPresence(room, team) {
  if (!room?.gameState?.lastHeartbeatAt || (team !== 1 && team !== 2)) return;
  room.gameState.lastHeartbeatAt[team] = Date.now();
}

io.on('connection', (socket) => {
  const clientId = String(socket.handshake.query?.clientId || '').slice(0, 40);
  socket.data.clientId = clientId || null;

  // Send static catalog immediately — DO NOT auto-join ghost MAIN room!
  socket.emit('welcome', {
    rows: ROWS,
    cols: COLS,
    starterOptions: STARTER_OPTIONS,
    baseHpOptions: BASE_HP_OPTIONS,
    aiLevels: Object.entries(AI_LEVELS).map(([id, cfg]) => ({ id, label: cfg.label })),
    mobs,
    modeModifiers,
    assetManifest,
    availableSprites: getAvailableSprites(),
    availableVfx: getAvailableVfx(),
    factionsMaster: factionMaster,
    raidBosses: Object.values(RAID_BOSS_CATALOG),
  });

  // Restore slot if this clientId reconnected within 25s grace window!
  if (clientId && reconnectReservations.has(clientId)) {
    const resv = reconnectReservations.get(clientId);
    clearTimeout(resv.timer);
    reconnectReservations.delete(clientId);
    const room = rooms.get(resv.roomCode);
    if (room) {
      socket.join(room.code);
      socket.data.roomCode = room.code;
      socket.data.team = resv.team;
      socket.data.playerName = resv.playerName;
      room.players[resv.team] = socket.id;
      room.playerNames[resv.team] = resv.playerName;
      room.emptySince = null;
      console.log(`[RECONNECT] ${resv.playerName} -> Room:${room.code} P${resv.team}`);
      socket.emit('init', {
        roomCode: room.code,
        team: resv.team,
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
        availableVfx: getAvailableVfx(),
        factionsMaster: factionMaster,
        raidBosses: Object.values(RAID_BOSS_CATALOG),
      });
      broadcastRoomState(io, room, []);
    }
  }

  socket.on('leave_room', () => {
    const prevCode = socket.data.roomCode;
    if (!prevCode) return;
    const prevRoom = rooms.get(prevCode);
    socket.leave(prevCode);
    socket.data.roomCode = null;
    socket.data.team = null;
    if (prevRoom) {
      if (prevRoom.players[1] === socket.id) prevRoom.players[1] = null;
      if (prevRoom.players[2] === socket.id) prevRoom.players[2] = null;
      if (!prevRoom.players[1] && !prevRoom.players[2]) prevRoom.emptySince = Date.now();
      if (prevRoom.gameState.status === 'playing' || prevRoom.gameState.status === 'countdown') {
        prevRoom.gameState.status = 'waiting';
      }
      broadcastRoomState(io, prevRoom, []);
    }
  });

  socket.on('create_room', (payload = {}) => {
    socket.data.playerName = payload.playerName || socket.data.playerName || '';
    joinSocketToRoom(io, socket, generateRoomCode(), socket.data.playerName);
  });

  socket.on('create_lobby', (payload = {}) => {
    socket.data.playerName = payload.playerName || socket.data.playerName || '';
    const code = generateRoomCode();
    joinSocketToRoom(io, socket, code, socket.data.playerName);
    const room = getCurrentRoom(socket);
    if (!room) return;
    const mode = payload.mode;
    if (mode === 'raid') {
      room.matchSettings.gameMode = 'raid';
      room.matchSettings.aiLevel = null;
    } else if (mode === 'pve') {
      room.matchSettings.gameMode = 'pvp';
      room.matchSettings.aiLevel = payload.aiLevel && AI_LEVELS[payload.aiLevel] ? payload.aiLevel : 'normal';
      const aiPool = FACTIONS.filter((f) => f !== room.factions[1]);
      room.factions[2] = aiPool[Math.floor(Math.random() * aiPool.length)] || 'zombie';
    } else {
      room.matchSettings.gameMode = 'pvp';
      room.matchSettings.aiLevel = null;
    }
    if (payload.arena && ARENA_THEMES.includes(payload.arena)) {
      room.arena = payload.arena;
      roomEmit(room, 'arena_updated', { arena: room.arena });
    }
    room.gameState.status = 'waiting';
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      gameMode: room.matchSettings.gameMode,
      factions: room.factions,
    });
    socket.emit('lobby_created', { roomCode: code, mode: mode || 'pvp' });
    broadcastRoomState(io, room, []);
  });

  socket.on('start_game', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team) return socket.emit('error_msg', 'Ambil slot P1/P2 dulu sebelum mulai.');
    const isRaid = (payload.gameMode || room.matchSettings.gameMode) === 'raid';
    const hasAi = Boolean(payload.aiLevel || room.matchSettings.aiLevel);
    if (!isRaid && !hasAi && !(room.players[1] && room.players[2])) {
      return socket.emit('error_msg', 'Menunggu Pemain 2 masuk pakai kode room, atau pilih mode PvE (AI) / Co-op!');
    }
    resetRoomGame(io, room, payload);
  });

  socket.on('peek_room', (payload = {}) => {
    const code = sanitizeRoomCode(payload.roomCode || '');
    if (!code) {
      return socket.emit('room_preview', { ok: false, error: 'Masukkan kode ruangan dulu.' });
    }
    const room = rooms.get(code);
    if (!room) {
      return socket.emit('room_preview', {
        ok: false,
        roomCode: code,
        error: `Ruang "${code}" belum dibuat atau tidak ditemukan.`,
      });
    }
    socket.emit('room_preview', {
      ok: true,
      roomCode: room.code,
      gameMode: room.matchSettings.gameMode,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      arena: room.arena,
      status: room.gameState.status,
      playersConnected: {
        1: Boolean(room.players[1]),
        2: Boolean(room.players[2]),
      },
      playerNames: room.playerNames || { 1: 'P1', 2: 'P2' },
      factions: room.factions,
    });
  });

  socket.on('join_room', (payload = {}) => {
    const code = sanitizeRoomCode(payload.roomCode || '');
    if (!code) return socket.emit('error_msg', 'Kode room tidak valid.');
    if (!rooms.has(code)) return socket.emit('error_msg', `Room "${code}" tidak ditemukan. Cek lagi kode dari Host!`);
    socket.data.playerName = payload.playerName || socket.data.playerName || '';
    joinSocketToRoom(io, socket, code, socket.data.playerName);
  });

  socket.on('claim_team', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const targetTeam = payload.team;
    if (targetTeam !== 1 && targetTeam !== 2) return;

    const currentHolderId = room.players[targetTeam];
    if (currentHolderId && currentHolderId !== socket.id) {
      if (!payload.force) return socket.emit('error_msg', `Slot P${targetTeam} sedang dipakai.`);
      const oldSocket = io.sockets.sockets.get(currentHolderId);
      if (oldSocket) {
        oldSocket.data.team = null;
        oldSocket.emit('team_assigned', { team: null });
        oldSocket.emit('error_msg', `Slot P${targetTeam} diambil alih perangkat lain.`);
      }
    }
    assignTeamInRoom(socket, room, targetTeam);
    broadcastRoomState(io, room, []);
  });

  socket.on('reset_slots', () => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    for (const t of [1, 2]) {
      const holderId = room.players[t];
      if (holderId) {
        const s = io.sockets.sockets.get(holderId);
        if (s) {
          s.data.team = null;
          s.emit('team_assigned', { team: null });
        }
        room.players[t] = null;
      }
    }
    if (room.gameState.status === 'playing') room.gameState.status = 'waiting';
    broadcastRoomState(io, room, []);
  });

  socket.on('set_faction', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team) return;
    if (room.gameState.status === 'playing') {
      return socket.emit('error_msg', 'Faksi terkunci selama pertandingan berlangsung! Ubah sebelum mulai atau saat Restart.');
    }
    if (!FACTIONS.includes(payload.faction)) return;
    const userKey = payload.userId || socket.data.playerName || room.playerNames[team] || '';
    if (!isFactionUnlocked(userKey, payload.faction, socket.data.playerName || '')) {
      return socket.emit('error_msg', `🔒 Faksi ${String(payload.faction).toUpperCase()} masih terkunci! Buka dulu di menu Toko.`);
    }
    room.factions[team] = payload.faction;
    roomEmit(room, 'factions_updated', { factions: room.factions });
    broadcastRoomState(io, room, []);
  });

  socket.on('set_deck_mode', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const mode = payload.deckMode === 'mix' ? 'mix' : 'faction';
    room.matchSettings.deckMode = mode;
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      gameMode: room.matchSettings.gameMode,
      factions: room.factions,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('set_game_mode', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    room.matchSettings.gameMode = payload.gameMode === 'raid' ? 'raid' : 'pvp';
    if (payload.raidBossId && RAID_BOSS_CATALOG[payload.raidBossId]) {
      room.matchSettings.raidBossId = payload.raidBossId;
    }
    if (room.matchSettings.gameMode === 'raid') {
      const autoArena = getBossArena(room.matchSettings.raidBossId);
      if (room.arena !== autoArena) {
        room.arena = autoArena;
        roomEmit(room, 'arena_updated', { arena: autoArena, autoRaid: true });
      }
    }
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      gameMode: room.matchSettings.gameMode,
      raidBossId: room.matchSettings.raidBossId,
      factions: room.factions,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('set_raid_boss', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room || !payload.raidBossId || !RAID_BOSS_CATALOG[payload.raidBossId]) return;
    room.matchSettings.raidBossId = payload.raidBossId;
    if (room.matchSettings.gameMode === 'raid') {
      const autoArena = getBossArena(room.matchSettings.raidBossId);
      if (room.arena !== autoArena) {
        room.arena = autoArena;
        roomEmit(room, 'arena_updated', { arena: autoArena, autoRaid: true });
      }
    }
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      gameMode: room.matchSettings.gameMode,
      raidBossId: room.matchSettings.raidBossId,
      factions: room.factions,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('spawn_unit', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return socket.emit('error_msg', 'Room tidak ditemukan, refresh browser.');
    const gs = room.gameState;
    const assignedTeam = socket.data.team;
    if (!assignedTeam) {
      return socket.emit('error_msg', 'Kamu mode Spectator — ambil slot P1/P2 dulu!');
    }
    if (gs.status !== 'playing') {
      return socket.emit('error_msg', 'Game belum mulai — tunggu P2 atau aktifkan Lawan AI di ⚙️.');
    }

    const { mobId, mode, row, col } = payload;
    const mob = mobMap.get(mobId);
    if (!mob) return socket.emit('error_msg', 'Mob tidak valid.');
    if (room.matchSettings.deckMode === 'faction' && mob.faction !== room.factions[assignedTeam]) {
      return socket.emit('error_msg', `Pilih mob dari faksi ${room.factions[assignedTeam].toUpperCase()} atau aktifkan Mode Mix!`);
    }
    if (mode !== 'tower' && mode !== 'walker') return socket.emit('error_msg', 'Mode tidak valid.');
    if (!Number.isInteger(row) || row < 0 || row >= ROWS) return socket.emit('error_msg', 'Baris tidak valid.');
    if ((gs.cooldowns[assignedTeam][mobId] || 0) > 0) {
      return socket.emit('error_msg', `${mob.name} masih cooldown (${gs.cooldowns[assignedTeam][mobId].toFixed(1)}s).`);
    }

    const aliveLegs = getTeamFactionCounts(room, assignedTeam).legCount;
    const stats = computeUnitStats(mob, mode, aliveLegs);
    if (gs.points[assignedTeam] < stats.cost) {
      return socket.emit('error_msg', `Koin kurang! Butuh ${stats.cost}, punya ${gs.points[assignedTeam]}.`);
    }
    markPlayerActive(room, assignedTeam);

    const isRaid = room.matchSettings.gameMode === 'raid';
    const unitTeam = isRaid ? 1 : assignedTeam;

    let spawnCol = unitTeam === 1 ? 0 : COLS - 1;
    if (mode === 'tower') {
      if (!Number.isInteger(col) || !isValidTowerZone(unitTeam, col)) {
        return socket.emit('error_msg', `Di luar zona Tower (${unitTeam === 1 ? 'kolom 1-4' : 'kolom 17-20'}).`);
      }
      const occupied = gs.units.some(
        (u) => u.mode === 'tower' && u.row === row && Math.round(u.col) === col
      );
      if (occupied) return socket.emit('error_msg', 'Sel sudah terisi Tower.');
      spawnCol = col;
    }

    gs.points[assignedTeam] -= stats.cost;
    gs.cooldowns[assignedTeam][mobId] = stats.spawnCooldown;
    if (gs.stats?.[assignedTeam]) {
      gs.stats[assignedTeam].spawns += 1;
      gs.stats[assignedTeam].byMob[mobId] = (gs.stats[assignedTeam].byMob[mobId] || 0) + 1;
      if (gs.stats[assignedTeam].byFaction[stats.faction] !== undefined) {
        gs.stats[assignedTeam].byFaction[stats.faction] += 1;
      }
    }
    gs.units.push({
      id: room.nextUnitId++,
      team: unitTeam,
      ownerTeam: assignedTeam,
      ...stats,
      row,
      col: spawnCol,
      attackTimer: 0,
    });
    room.pendingSpawns.push({
      team: assignedTeam,
      mobId: stats.mobId,
      name: stats.name,
      mode: stats.mode,
      isLegendary: stats.isLegendary,
    });
    if (stats.isLegendary) {
      roomEmit(room, 'legendary_spawned', {
        team: assignedTeam,
        mobId: stats.mobId,
        name: stats.name,
        faction: stats.faction,
        row,
      });
    }
  });

  socket.on('use_bomb', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].bomb > 0) return socket.emit('error_msg', 'Bom 1×5 masih cooldown.');
    const row = payload.row;
    const col = Number.isInteger(payload.col) ? payload.col : null;
    if (!Number.isInteger(row) || row < 0 || row >= ROWS) return;
    markPlayerActive(room, team);
    triggerBombUlt(room, team, row, col, roomEmit);
    broadcastRoomState(io, room, []);
  });

  socket.on('surrender', () => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || (room.gameState.status !== 'playing' && room.gameState.status !== 'countdown')) return;
    const gs = room.gameState;
    gs.status = 'ended';
    gs.endReason = 'forfeit';
    if (room.matchSettings.gameMode === 'raid') {
      gs.winner = 'raid_lose';
    } else {
      gs.winner = team === 1 ? 2 : 1;
    }
    if (!gs.matchSaved) {
      gs.matchSaved = true;
      require('./server/storage').recordMatchResult(room);
    }
    roomEmit(room, 'player_forfeited', { team, name: room.playerNames[team] || `P${team}` });
    broadcastRoomState(io, room, []);
  });

  socket.on('use_faction_ult', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].faction > 0) return socket.emit('error_msg', 'Ult Faksi masih cooldown.');
    const info = getTeamFactionCounts(room, team);
    if (info.readyFactions.length === 0) return socket.emit('error_msg', 'Butuh minimal 3 unit dari faksi sama!');
    const chosen =
      payload.faction && info.readyFactions.includes(payload.faction)
        ? payload.faction
        : info.readyFactions[0];
    triggerFactionUlt(room, team, chosen, payload.row, payload.col, roomEmit);
    markPlayerActive(room, team);
    broadcastRoomState(io, room, []);
  });

  socket.on('use_legendary_ult', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    if (room.gameState.ultCooldowns[team].legendary > 0) return socket.emit('error_msg', 'Ult Legendary masih cooldown.');
    if (!triggerLegendaryUlt(room, team, payload.row, roomEmit)) return socket.emit('error_msg', 'Panggil ★ Legendary dulu di arena!');
    markPlayerActive(room, team);
    broadcastRoomState(io, room, []);
  });

  socket.on('player_active', () => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    const now = Date.now();
    if (now - (socket.data.lastPresencePing || 0) < 2000) return;
    socket.data.lastPresencePing = now;
    markPlayerPresence(room, team);
  });

  socket.on('afk_confirm', () => {
    const room = getCurrentRoom(socket);
    const team = socket.data.team;
    if (!room || !team || room.gameState.status !== 'playing') return;
    markPlayerActive(room, team);
    socket.emit('afk_cleared', { team });
  });

  socket.on('sell_tower', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (!room || !assignedTeam || room.gameState.status !== 'playing') return;
    const { row, col } = payload;
    if (!Number.isInteger(row) || !Number.isInteger(col)) return;

    const gs = room.gameState;
    // Prefer tower at exact cell; otherwise allow selling walker still inside spawn zone!
    let idx = gs.units.findIndex(
      (u) => u.team === assignedTeam && u.mode === 'tower' && u.row === row && Math.round(u.col) === col
    );
    if (idx === -1) {
      idx = gs.units.findIndex(
        (u) => u.row === row && Math.round(u.col) === col && canSellUnit(u, assignedTeam)
      );
    }
    if (idx === -1) {
      return socket.emit('error_msg', 'Tidak ada Tower/Walker (di area spawn) milikmu di sel itu.');
    }

    const removed = gs.units.splice(idx, 1)[0];
    const refund = getSellRefund(removed);
    gs.points[assignedTeam] += refund;
    markPlayerActive(room, assignedTeam);
    roomEmit(room, 'tower_sold', {
      team: assignedTeam,
      row: removed.row,
      col: Math.round(removed.col),
      refund,
      mode: removed.mode,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('restart_game', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (room && (assignedTeam === 1 || assignedTeam === 2)) {
      resetRoomGame(io, room, payload);
    }
  });

  // Co-op Raid Boss Tactical Items (per-player escalating CD: 20 -> 35 -> 55 -> 75 -> 90s max)
  const RAID_ITEM_CDS = [20, 35, 55, 75, 90];
  socket.on('use_raid_item', (payload = {}) => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (!room || !assignedTeam) return;
    if (room.matchSettings.gameMode !== 'raid') {
      return socket.emit('error_msg', 'Item hanya tersedia di mode Co-op Raid Boss.');
    }
    const gs = room.gameState;
    if (gs.status !== 'playing') return;
    const item = String(payload.item || '');
    if (!['heal', 'barrier', 'haste', 'frost'].includes(item)) return;
    gs.itemCooldowns ||= { 1: { heal: 0, barrier: 0, haste: 0, frost: 0 }, 2: { heal: 0, barrier: 0, haste: 0, frost: 0 } };
    gs.itemUses ||= { 1: { heal: 0, barrier: 0, haste: 0, frost: 0 }, 2: { heal: 0, barrier: 0, haste: 0, frost: 0 } };
    if ((gs.itemCooldowns[assignedTeam][item] || 0) > 0) return;
    const row = Math.max(0, Math.min(ROWS - 1, Number(payload.row)));
    const col = Math.max(0, Math.min(COLS - 1, Number(payload.col)));
    if (Number.isNaN(row) || Number.isNaN(col)) return;

    const uses = gs.itemUses[assignedTeam][item] || 0;
    const cd = RAID_ITEM_CDS[Math.min(RAID_ITEM_CDS.length - 1, uses)];
    gs.itemUses[assignedTeam][item] = uses + 1;
    gs.itemCooldowns[assignedTeam][item] = cd;

    let label = '';
    if (item === 'heal') {
      const allies = gs.units.filter((u) => u.team === 1 && u.hp > 0 && Math.abs(u.row - row) <= 1 && Math.abs(Math.round(u.col) - col) <= 1);
      for (const u of allies) u.hp = Math.min(u.maxHp, u.hp + 260);
      label = `🧪 HEAL POTION! (+260 HP ke ${allies.length} unit, CD ${cd}s)`;
    } else if (item === 'barrier') {
      const occupied = gs.units.some((u) => u.isBarrier && u.hp > 0 && u.row === row && Math.round(u.col) === col);
      if (occupied) {
        gs.itemCooldowns[assignedTeam][item] = 0;
        gs.itemUses[assignedTeam][item] = uses;
        return socket.emit('error_msg', 'Sel sudah ada Iron Barrier!');
      }
      gs.units.push({
        id: room.nextUnitId++,
        team: 1,
        mobId: 'raid_iron_barrier',
        name: 'Iron Barrier',
        faction: 'human',
        rangeType: 'melee',
        isLegendary: false,
        isBarrier: true,
        mode: 'tower',
        cost: 0,
        bounty: 0,
        maxHp: 1000,
        hp: 1000,
        barrierLifeTimer: 45.0,
        damage: 0,
        critChance: 0,
        critMultiplier: 1,
        critRange: 0,
        attackCooldown: 99,
        moveSpeed: 0,
        minRange: 0,
        maxRange: 0,
        row,
        col,
        attackTimer: 99,
        tags: ['heavy', 'shielded'],
        strongVsTags: [],
        statuses: { stun: 0, poison: 0, slow: 0, frozen: 0, burn: 0 },
        statusTick: 0,
      });
      label = `🛡️ IRON BARRIER! (HP 1000 di B${row + 1}K${col + 1}, CD ${cd}s)`;
    } else if (item === 'haste') {
      const allies = gs.units.filter((u) => u.team === 1 && u.hp > 0 && Math.abs(u.row - row) <= 1 && Math.abs(Math.round(u.col) - col) <= 1);
      for (const u of allies) u.hasteTimer = Math.max(u.hasteTimer || 0, 5.0);
      label = `⚡ HASTE TONIC! (+25% ASPD/SPD 5s ke ${allies.length} unit, CD ${cd}s)`;
    } else if (item === 'frost') {
      const enemies = gs.units.filter((u) => u.team !== 1 && u.hp > 0 && Math.abs(u.row - row) <= 1 && Math.abs(Math.round(u.col) - col) <= 1);
      for (const u of enemies) {
        if (u.statuses) {
          u.statuses.frozen = Math.max(u.statuses.frozen, 2.2);
          u.statuses.slow = Math.max(u.statuses.slow, 4.0);
        }
      }
      label = `🧊 FROST FLASK! (Freeze ${enemies.length} musuh, CD ${cd}s)`;
    }
    roomEmit(room, 'raid_item_fx', { item, team: assignedTeam, row, col, cd, label });
    broadcastRoomState(io, room, []);
  });

  socket.on('return_to_lobby', () => {
    const room = getCurrentRoom(socket);
    const assignedTeam = socket.data.team;
    if (!room || (assignedTeam !== 1 && assignedTeam !== 2)) return;
    room.gameState = require('./server/room').createInitialState(room.matchSettings);
    room.nextUnitId = 1;
    room.pendingSpawns = [];
    roomEmit(room, 'return_to_lobby', {
      roomCode: room.code,
      factions: room.factions,
      matchSettings: room.matchSettings,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('set_arena', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const theme = payload.arena;
    if (!ARENA_THEMES.includes(theme)) return;
    room.arena = theme;
    room.gameState.hazardTimer = 1.0;
    roomEmit(room, 'arena_updated', { arena: room.arena });
  });

  socket.on('set_ai', (payload = {}) => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    room.matchSettings.aiLevel = payload.aiLevel && AI_LEVELS[payload.aiLevel] ? payload.aiLevel : null;
    if (room.matchSettings.aiLevel && !room.players[2] && room.matchSettings.gameMode !== 'raid') {
      const aiPool = FACTIONS.filter((f) => f !== room.factions[1]);
      room.factions[2] = aiPool[Math.floor(Math.random() * aiPool.length)] || 'zombie';
    }
    if (!isP2Active(room) && room.gameState.status === 'playing') {
      room.gameState.status = 'waiting';
    }
    roomEmit(room, 'settings_updated', {
      starterPoints: room.matchSettings.starterPoints,
      baseMaxHp: room.matchSettings.baseMaxHp,
      aiLevel: room.matchSettings.aiLevel,
      deckMode: room.matchSettings.deckMode,
      gameMode: room.matchSettings.gameMode,
      raidBossId: room.matchSettings.raidBossId,
      factions: room.factions,
    });
    broadcastRoomState(io, room, []);
  });

  socket.on('disconnect', () => {
    const room = getCurrentRoom(socket);
    if (!room) return;
    const wasTeam = room.players[1] === socket.id ? 1 : room.players[2] === socket.id ? 2 : null;
    if (wasTeam && socket.data.clientId && (room.gameState.status === 'playing' || room.gameState.status === 'countdown')) {
      // Reserve slot for 25 seconds so brief mobile Wi-Fi/tab blips don't drop the player!
      const cid = socket.data.clientId;
      const savedName = room.playerNames[wasTeam] || `P${wasTeam}`;
      const timer = setTimeout(() => {
        reconnectReservations.delete(cid);
        if (room.players[wasTeam] === socket.id) {
          room.players[wasTeam] = null;
          if (!room.players[1] && !room.players[2]) room.emptySince = Date.now();
          if (room.gameState.status === 'playing' && !(room.players[1] && isP2Active(room))) {
            room.gameState.status = 'waiting';
          }
          broadcastRoomState(io, room, []);
        }
      }, RECONNECT_GRACE_MS);
      reconnectReservations.set(cid, { roomCode: room.code, team: wasTeam, playerName: savedName, timer });
      console.log(`[GRACE] ${savedName} Room:${room.code} P${wasTeam} held 25s`);
      return;
    }
    if (room.players[1] === socket.id) room.players[1] = null;
    if (room.players[2] === socket.id) room.players[2] = null;
    if (!room.players[1] && !room.players[2]) room.emptySince = Date.now();
    if (room.gameState.status === 'playing' && !(room.players[1] && isP2Active(room))) {
      room.gameState.status = 'waiting';
    }
    console.log(`[LEAVE] ${socket.id.slice(0, 6)} Room:${room.code} (${wasTeam ? `P${wasTeam}` : 'Spectator'})`);
    broadcastRoomState(io, room, []);
  });
});

function getLocalIPs() {
  const interfaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) ips.push(iface.address);
    }
  }
  return ips.length ? ips : ['localhost'];
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  const spriteCount = Object.keys(getAvailableSprites()).length;
  console.log('=== Pocket Legions — LAN & Online Defense 5x20 ===');
  console.log(`- Lokal   : http://localhost:${PORT}`);
  for (const ip of getLocalIPs()) {
    console.log(`- LAN/HP  : http://${ip}:${PORT}`);
  }
  console.log(`- Sprites : ${spriteCount}/${mobs.length} terdeteksi (modular multi-room ready)`);
});
