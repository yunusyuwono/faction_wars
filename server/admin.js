const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, mobMap, modeModifiers, assetManifest, RAID_BOSS_CATALOG, factionMaster, syncFactionsInPlace } = require('./constants');
const { getStatsSummary, getMatchHistory, writeJsonAtomic, loadJsonSafe } = require('./storage');
const { getDbMode } = require('./db');
const { reloadSprites } = require('./sprites');
const {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  getAllProfilesForAdmin,
  getSeasonLedgerForAdmin,
  adminUpdatePlayer,
  adminSaveCatalogItem,
  adminDeleteCatalogItem,
  adminClearLedgerFlag,
} = require('./rankEconomy');

const GAME_CONFIG_PATH = path.join(ROOT_DIR, 'data', 'game_config.json');
const COMBOS_PATH = path.join(ROOT_DIR, 'data', 'tower_combinations.json');
const MODE_MOD_PATH = path.join(ROOT_DIR, 'data', 'mode_modifiers.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'public', 'data', 'asset_manifest.json');
const MOBS_PATH = path.join(ROOT_DIR, 'data', 'mobs.json');
const FACTIONS_PATH = path.join(ROOT_DIR, 'data', 'factions.json');

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getAdminConfig() {
  return {
    username: process.env.ADMIN_USERNAME || 'admin',
    password: process.env.ADMIN_PASSWORD || '',
    secret: process.env.ADMIN_TOKEN_SECRET || EPHEMERAL_SECRET,
  };
}

function getGameConfig() {
  return loadJsonSafe(GAME_CONFIG_PATH, {
    audio: { bgmVolume: 0.12, sfxVolume: 0.72, bgmIdleUrl: '/assets/music/bgm_idle.mp3', bgmBattleUrl: '/assets/music/bgm_battle.mp3', enableBgmDefault: true },
    vfx: { maxActiveVfxMobile: 10, maxActiveVfxDesktop: 22, projBaseFlightMs: 165, projMsPerBlock: 24, projMinFlightMs: 190, projMaxFlightMs: 380, enableCritWave: true, enableScreenShake: true },
    skills: { rowBombDamage: 130, rowBombCooldown: 35, factionUltCooldown: 20, legendaryUltDamage: 150, legendaryUltCooldown: 40, ultTowerDamageMult: 0.6 },
    economy: { passiveIncomeAmount: 10, passiveIncomeInterval: 1.5, overdriveIncomeInterval: 1.0, overdriveTime: 120, legendaryCostScalePerAlive: 0.35, chestMinReward: 40, chestMaxReward: 80 },
    rank: { seasonId: CURRENT_SEASON_ID, firstWinCoins: 25, winCoins: 20, lossCoins: 10, raidWinCoins: 30, raidLossCoins: 12 },
  });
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

function listDirFilesSafe(dirPath, exts = null) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    return fs.readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isFile() && (!exts || exts.some((e) => d.name.toLowerCase().endsWith(e))))
      .map((d) => {
        const fp = path.join(dirPath, d.name);
        const st = fs.statSync(fp);
        return { name: d.name, sizeKb: Number((st.size / 1024).toFixed(1)) };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function scanAllAssets() {
  const pub = path.join(ROOT_DIR, 'public', 'assets');
  const mobsDir = path.join(pub, 'mobs');
  const projDir = path.join(pub, 'projectiles');

  const mobSprites = mobs.map((m) => {
    const dir = path.join(mobsDir, m.id);
    const files = listDirFilesSafe(dir, ['.png', '.webp']);
    const names = new Set(files.map((f) => f.name));
    return {
      id: m.id,
      name: m.name,
      faction: m.faction,
      rarity: m.rarity,
      hasIdle: names.has('idle.png'),
      hasSheet25d: names.has('sheet25d.webp'),
      files,
      scale: assetManifest.mobs?.[m.id]?.scale ?? 1.0,
      offset_y: assetManifest.mobs?.[m.id]?.offset_y ?? 0,
      tint_p2: assetManifest.mobs?.[m.id]?.tint_p2 || '',
    };
  });

  const projectiles = mobs.map((m) => {
    const dir = path.join(projDir, m.id);
    const files = listDirFilesSafe(dir, ['.png', '.webp']);
    const names = new Set(files.map((f) => f.name));
    return {
      id: m.id,
      name: m.name,
      faction: m.faction,
      rarity: m.rarity,
      range_type: m.range_type,
      hasStrip: names.has('vfx_strip.webp'),
      hasProj: names.has('proj.png'),
      hasImpact: names.has('impact.png'),
      hasCritProj: names.has('crit_proj.png'),
      hasWave: names.has('wave.png'),
      files,
    };
  });

  const bossIds = Object.keys(RAID_BOSS_CATALOG);
  const bossAssets = bossIds.map((id) => ({
    id,
    label: RAID_BOSS_CATALOG[id].label,
    sprites: listDirFilesSafe(path.join(mobsDir, id), ['.png', '.webp']),
    vfx: listDirFilesSafe(path.join(projDir, id), ['.png', '.webp']),
  }));

  const comboVfx = listDirFilesSafe(path.join(projDir, 'combo'), ['.png', '.webp']);
  const sfx = listDirFilesSafe(path.join(pub, 'audio'), ['.wav', '.mp3', '.ogg']);
  const music = listDirFilesSafe(path.join(pub, 'music'), ['.mp3', '.ogg', '.wav']);
  const brand = listDirFilesSafe(path.join(pub, 'brand'), ['.png', '.webp', '.jpg']);

  const totalSizeKb = [
    ...mobSprites.flatMap((x) => x.files),
    ...projectiles.flatMap((x) => x.files),
    ...bossAssets.flatMap((x) => [...x.sprites, ...x.vfx]),
    ...comboVfx,
    ...sfx,
    ...music,
    ...brand,
  ].reduce((sum, f) => sum + (f.sizeKb || 0), 0);

  return {
    summary: {
      mobSpriteCount: mobSprites.filter((x) => x.hasSheet25d).length,
      mobTotal: mobSprites.length,
      vfxStripCount: projectiles.filter((x) => x.hasStrip).length,
      projCount: projectiles.filter((x) => x.hasProj).length,
      sfxCount: sfx.length,
      musicCount: music.length,
      brandCount: brand.length,
      comboCount: comboVfx.length,
      totalAssetMb: Number((totalSizeKb / 1024).toFixed(2)),
    },
    mobSprites,
    projectiles,
    bossAssets,
    comboVfx,
    sfx,
    music,
    brand,
  };
}

function mountAdminRoutes(app, roomsMap, ioInstance = null) {
  // Public lightweight client runtime config (safe values only!)
  app.get('/api/game-config', (_req, res) => {
    const cfg = getGameConfig();
    res.json({
      audio: cfg.audio,
      vfx: cfg.vfx,
    });
  });

  app.get('/api/factions', (_req, res) => {
    res.json({ ok: true, factions: factionMaster });
  });

  // === Factions Master Data CRUD ===
  app.get('/api/admin/factions', requireAdmin, (_req, res) => {
    res.json({ ok: true, factions: factionMaster });
  });

  app.post('/api/admin/factions', requireAdmin, (req, res) => {
    const b = req.body || {};
    const id = String(b.id || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (!id || !b.name) return res.status(400).json({ ok: false, error: 'ID & Nama faksi wajib diisi.' });
    const clean = {
      id,
      name: String(b.name).trim(),
      icon: String(b.icon || '⚔️').trim(),
      color: String(b.color || '#3a57e8').trim(),
      bgTint: String(b.bgTint || 'rgba(58, 87, 232, 0.25)').trim(),
      borderTint: String(b.borderTint || 'rgba(58, 87, 232, 0.55)').trim(),
      traits: Array.isArray(b.traits) ? b.traits : String(b.traits || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      counters: Array.isArray(b.counters) ? b.counters : String(b.counters || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      ultTitle: String(b.ultTitle || `${b.name} Ult`).trim(),
      ultDesc: String(b.ultDesc || '').trim(),
      ultType: String(b.ultType || 'area_burn').trim(),
      ultDamage: Math.max(0, Number(b.ultDamage || 0)),
      ultHeal: Math.max(0, Number(b.ultHeal || 0)),
      ultDuration: Math.max(0, Number(b.ultDuration || 0)),
      ultCooldown: Math.max(1, Number(b.ultCooldown || 20)),
      emblemPos: String(b.emblemPos || '').trim(),
      emblemUrl: String(b.emblemUrl || '').trim(),
      previewMobId: String(b.previewMobId || '').trim(),
      desc: String(b.desc || '').trim(),
      enabled: b.enabled !== false,
    };
    const idx = factionMaster.findIndex((f) => f.id === id);
    if (idx >= 0) factionMaster[idx] = { ...factionMaster[idx], ...clean };
    else factionMaster.push(clean);
    syncFactionsInPlace();
    try {
      writeJsonAtomic(FACTIONS_PATH, factionMaster);
      if (ioInstance) ioInstance.emit('factions_master_updated', { factions: factionMaster });
      res.json({ ok: true, faction: clean, factions: factionMaster });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/admin/factions/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').toLowerCase();
    const usedBy = mobs.filter((m) => m.faction === id).length;
    if (usedBy > 0 && req.query.force !== '1') {
      return res.status(400).json({ ok: false, error: `Faksi "${id}" masih dipakai ${usedBy} mob! Pindahkan mob atau nonaktifkan saja.` });
    }
    const idx = factionMaster.findIndex((f) => f.id === id);
    if (idx < 0) return res.status(404).json({ ok: false, error: 'Faksi tidak ditemukan.' });
    factionMaster.splice(idx, 1);
    syncFactionsInPlace();
    try {
      writeJsonAtomic(FACTIONS_PATH, factionMaster);
      if (ioInstance) ioInstance.emit('factions_master_updated', { factions: factionMaster });
      res.json({ ok: true, factions: factionMaster });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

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

  // === Dashboard Overview ===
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
    const assets = scanAllAssets();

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
      assetSummary: assets.summary,
      aiProfile: stats.aiProfile,
    });
  });

  // === Game Config (SFX, VFX, Projectile timing, Skills, Economy, Rank) ===
  app.get('/api/admin/game-config', requireAdmin, (_req, res) => {
    res.json({ ok: true, config: getGameConfig() });
  });

  app.put('/api/admin/game-config', requireAdmin, (req, res) => {
    const cur = getGameConfig();
    const next = req.body || {};
    const merged = {
      audio: { ...cur.audio, ...(next.audio || {}) },
      vfx: { ...cur.vfx, ...(next.vfx || {}) },
      skills: { ...cur.skills, ...(next.skills || {}) },
      economy: { ...cur.economy, ...(next.economy || {}) },
      rank: { ...cur.rank, ...(next.rank || {}) },
    };
    try {
      writeJsonAtomic(GAME_CONFIG_PATH, merged);
      if (ioInstance) ioInstance.emit('game_config_updated', { audio: merged.audio, vfx: merged.vfx });
      res.json({ ok: true, config: merged });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Assets Gallery & Scanner ===
  app.get('/api/admin/assets', requireAdmin, (_req, res) => {
    res.json({ ok: true, ...scanAllAssets() });
  });

  app.put('/api/admin/asset-manifest/:mobId', requireAdmin, (req, res) => {
    const mobId = req.params.mobId;
    if (!assetManifest.mobs) assetManifest.mobs = {};
    const cur = assetManifest.mobs[mobId] || { folder: `/assets/mobs/${mobId}`, scale: 1.0, offset_y: 0 };
    if (req.body?.scale !== undefined) cur.scale = Number(req.body.scale) || 1.0;
    if (req.body?.offset_y !== undefined) cur.offset_y = Number(req.body.offset_y) || 0;
    if (req.body?.tint_p2 !== undefined) cur.tint_p2 = String(req.body.tint_p2 || '');
    assetManifest.mobs[mobId] = cur;
    try {
      writeJsonAtomic(MANIFEST_PATH, assetManifest);
      res.json({ ok: true, mobId, entry: cur });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Mode Modifiers (Tower vs Walker) ===
  app.get('/api/admin/mode-modifiers', requireAdmin, (_req, res) => {
    res.json({ ok: true, modeModifiers });
  });

  app.put('/api/admin/mode-modifiers', requireAdmin, (req, res) => {
    const body = req.body || {};
    for (const mode of ['tower', 'walker']) {
      if (!body[mode] || typeof body[mode] !== 'object') continue;
      if (!modeModifiers[mode]) modeModifiers[mode] = {};
      for (const k of ['cost_multiplier', 'hp_multiplier', 'damage_multiplier', 'attack_cooldown_multiplier', 'move_speed_multiplier', 'bounty_ratio']) {
        if (body[mode][k] !== undefined) {
          const val = Number(body[mode][k]);
          if (Number.isFinite(val) && val >= 0) modeModifiers[mode][k] = val;
        }
      }
    }
    try {
      writeJsonAtomic(MODE_MOD_PATH, modeModifiers);
      res.json({ ok: true, modeModifiers });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Players Management ===
  app.get('/api/admin/players', requireAdmin, (_req, res) => {
    res.json({ ok: true, players: getAllProfilesForAdmin() });
  });

  app.put('/api/admin/players/:userId', requireAdmin, (req, res) => {
    const result = adminUpdatePlayer(req.params.userId, req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  // === Master Data Overview (Mobs, Bosses, Shop, Tiers, Combinations) ===
  app.get('/api/admin/master', requireAdmin, (_req, res) => {
    const combos = loadJsonSafe(COMBOS_PATH, { tower: [], walker: [], hybrid: [], universal: [] });
    res.json({
      ok: true,
      mobs,
      factions: factionMaster,
      bosses: Object.values(RAID_BOSS_CATALOG),
      cosmetics: COSMETIC_CATALOG,
      modeModifiers,
      rankTiers: RANK_TIERS.map(({ id, label, min, max, hasDivisions, rewardCoins, frame, title }) => ({
        id, label, min, max: Number.isFinite(max) ? max : null, hasDivisions, rewardCoins, frame, title,
      })),
      combinations: combos,
    });
  });

  // === Full Mob Stats Editor ===
  app.put('/api/admin/mobs/:mobId', requireAdmin, (req, res) => {
    const mobId = req.params.mobId;
    const mob = mobMap.get(mobId);
    if (!mob) return res.status(404).json({ ok: false, error: 'Mob tidak ditemukan.' });
    const numFields = [
      'base_cost', 'base_hp', 'base_damage', 'attack_cooldown', 'move_speed',
      'spawn_cooldown', 'min_range', 'max_range', 'lane_spread',
      'crit_chance', 'crit_multiplier', 'crit_range', 'tag_bonus_multiplier',
    ];
    for (const k of numFields) {
      if (req.body?.[k] !== undefined && req.body[k] !== '') {
        const val = Number(req.body[k]);
        if (!Number.isFinite(val) || val < 0) {
          return res.status(400).json({ ok: false, error: `Nilai ${k} tidak valid.` });
        }
        mob[k] = val;
      }
    }
    for (const k of ['name', 'faction', 'rarity', 'range_type']) {
      if (req.body?.[k] !== undefined && String(req.body[k]).trim()) {
        mob[k] = String(req.body[k]).trim();
      }
    }
    for (const k of ['tags', 'strong_vs_tags']) {
      if (Array.isArray(req.body?.[k])) {
        mob[k] = req.body[k].map((s) => String(s).trim().toLowerCase()).filter(Boolean);
      }
    }
    try {
      writeJsonAtomic(MOBS_PATH, mobs);
      res.json({ ok: true, mob });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Combinations Full CRUD ===
  app.post('/api/admin/combinations/:group', requireAdmin, (req, res) => {
    const group = req.params.group;
    if (!['tower', 'walker', 'hybrid', 'universal'].includes(group)) {
      return res.status(400).json({ ok: false, error: 'Group kombinasi tidak valid.' });
    }
    const combos = loadJsonSafe(COMBOS_PATH, { tower: [], walker: [], hybrid: [], universal: [] });
    if (!Array.isArray(combos[group])) combos[group] = [];
    const item = req.body || {};
    if (!item.id || !item.name) return res.status(400).json({ ok: false, error: 'ID & Nama wajib diisi.' });
    const idx = combos[group].findIndex((c) => c.id === item.id);
    if (idx >= 0) combos[group][idx] = { ...combos[group][idx], ...item };
    else combos[group].push(item);
    try {
      writeJsonAtomic(COMBOS_PATH, combos);
      res.json({ ok: true, combinations: combos });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/admin/combinations/:group/:id', requireAdmin, (req, res) => {
    const { group, id } = req.params;
    const combos = loadJsonSafe(COMBOS_PATH, { tower: [], walker: [], hybrid: [], universal: [] });
    if (!Array.isArray(combos[group])) return res.status(404).json({ ok: false, error: 'Group tidak ada.' });
    combos[group] = combos[group].filter((c) => c.id !== id);
    try {
      writeJsonAtomic(COMBOS_PATH, combos);
      res.json({ ok: true, combinations: combos });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Shop Catalog CRUD ===
  app.post('/api/admin/shop', requireAdmin, (req, res) => {
    const result = adminSaveCatalogItem(req.body || {});
    if (!result.ok) return res.status(400).json(result);
    res.json(result);
  });

  app.delete('/api/admin/shop/:itemId', requireAdmin, (req, res) => {
    const result = adminDeleteCatalogItem(req.params.itemId);
    if (!result.ok) return res.status(404).json(result);
    res.json(result);
  });

  // === Live Rooms & Server Broadcast ===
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

  app.post('/api/admin/broadcast', requireAdmin, (req, res) => {
    const msg = String(req.body?.message || '').trim().slice(0, 140);
    if (!msg) return res.status(400).json({ ok: false, error: 'Pesan broadcast kosong.' });
    if (ioInstance) ioInstance.emit('admin_broadcast', { message: msg, from: req.adminUser || 'Admin', ts: Date.now() });
    res.json({ ok: true, sent: true, message: msg });
  });

  app.post('/api/admin/reload-sprites', requireAdmin, (_req, res) => {
    const updated = reloadSprites();
    res.json({ ok: true, count: Object.keys(updated).length });
  });

  // === Reports & Anti-Cheat ===
  app.get('/api/admin/reports', requireAdmin, (_req, res) => {
    const stats = getStatsSummary();
    res.json({
      ok: true,
      matches: getMatchHistory().slice(-80).reverse(),
      ledger: getSeasonLedgerForAdmin().slice(-120).reverse(),
      topMobs: stats.aiProfile?.topMobs || [],
      factionWins: stats.aiProfile?.factionWins || {},
    });
  });

  app.post('/api/admin/ledger/clear-flag', requireAdmin, (req, res) => {
    const { matchId, userId } = req.body || {};
    res.json(adminClearLedgerFlag(matchId, userId));
  });

  // === CSV Exports ===
  app.get('/api/admin/export/:kind', requireAdmin, (req, res) => {
    const kind = req.params.kind;
    if (kind === 'players') {
      const rows = getAllProfilesForAdmin();
      const header = 'userId,name,authType,rank,rp,peakRp,seasonPoints,seasonMatches,winStreak,trialsCoins\n';
      const body = rows.map((p) =>
        [p.userId, p.name, p.authType, p.rank, p.rp, p.peakRp, p.seasonPoints, p.seasonMatches, p.winStreak, p.trialsCoins]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')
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
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')
      ).join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pocket-legions-matches.csv"');
      return res.send(header + body);
    }
    if (kind === 'mobs') {
      const header = 'id,name,faction,rarity,range_type,min_range,max_range,lane_spread,base_cost,base_hp,base_damage,attack_cooldown,move_speed,spawn_cooldown,tags,strong_vs_tags\n';
      const body = mobs.map((m) =>
        [m.id, m.name, m.faction, m.rarity, m.range_type, m.min_range, m.max_range, m.lane_spread || 0, m.base_cost, m.base_hp, m.base_damage, m.attack_cooldown, m.move_speed, m.spawn_cooldown, (m.tags || []).join('|'), (m.strong_vs_tags || []).join('|')]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')
      ).join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="pocket-legions-mobs.csv"');
      return res.send(header + body);
    }
    res.status(404).json({ ok: false, error: 'Jenis export tidak dikenal.' });
  });
}

module.exports = { mountAdminRoutes, getGameConfig };
