const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { ROOT_DIR, mobs, mobMap, modeModifiers, assetManifest, RAID_BOSS_CATALOG, syncBossWavesInPlace, factionMaster, syncFactionsInPlace } = require('./constants');
const { getStatsSummary, getMatchHistory, writeJsonAtomic, loadJsonSafe } = require('./storage');
const { getDbMode } = require('./db');
const { reloadSprites, getAvailableSprites, getAvailableVfx, mobsAssetsDir, projAssetsDir } = require('./sprites');
const {
  CURRENT_SEASON_ID,
  RANK_TIERS,
  COSMETIC_CATALOG,
  getAllProfilesForAdmin,
  getSeasonLedgerForAdmin,
  adminUpdatePlayer,
  adminDeletePlayer,
  adminSaveCatalogItem,
  adminDeleteCatalogItem,
  adminClearLedgerFlag,
} = require('./rankEconomy');

const GAME_CONFIG_PATH = path.join(ROOT_DIR, 'data', 'game_config.json');
const COMBOS_PATH = path.join(ROOT_DIR, 'data', 'tower_combinations.json');
const MODE_MOD_PATH = path.join(ROOT_DIR, 'data', 'mode_modifiers.json');
const MANIFEST_PATH = path.join(ROOT_DIR, 'public', 'data', 'asset_manifest.json');
const MOBS_PATH = path.join(ROOT_DIR, 'data', 'mobs.json');
const BOSSES_PATH = path.join(ROOT_DIR, 'data', 'bosses.json');
const FACTIONS_PATH = path.join(ROOT_DIR, 'data', 'factions.json');

function hexToRgba(hex, alpha) {
  const m = String(hex || '').trim().match(/^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i);
  if (!m) return `rgba(58, 87, 232, ${alpha})`;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})`;
}

function sanitizeId(raw) {
  return String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
}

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
    const id = sanitizeId(b.id);
    if (!id || !b.name) return res.status(400).json({ ok: false, error: 'ID & Nama faksi wajib diisi.' });
    const color = String(b.color || '#3a57e8').trim();
    const clean = {
      id,
      name: String(b.name).trim(),
      icon: String(b.icon || '⚔️').trim(),
      color,
      bgTint: String(b.bgTint || hexToRgba(color, 0.28)).trim(),
      borderTint: String(b.borderTint || hexToRgba(color, 0.55)).trim(),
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

  app.delete('/api/admin/players/:userId', requireAdmin, (req, res) => {
    const result = adminDeletePlayer(req.params.userId);
    if (!result.ok) return res.status(404).json(result);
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

  // === Create / Update / Delete Mobs ===
  app.post('/api/admin/mobs', requireAdmin, (req, res) => {
    const b = req.body || {};
    const id = sanitizeId(b.id);
    if (!id || !b.name || !b.faction) {
      return res.status(400).json({ ok: false, error: 'ID, Nama, dan Faksi mob wajib diisi.' });
    }
    if (mobMap.has(id)) {
      return res.status(400).json({ ok: false, error: `Mob ID "${id}" sudah ada. Gunakan tombol Edit.` });
    }
    const cleanNum = (v, def) => {
      if (v === undefined || v === '' || v === null) return def;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : def;
    };
    const rangeType = ['melee', 'short', 'mid', 'long'].includes(b.range_type) ? b.range_type : 'melee';
    const clean = {
      id,
      name: String(b.name).trim(),
      faction: sanitizeId(b.faction),
      rarity: ['common', 'rare', 'legendary'].includes(b.rarity) ? b.rarity : 'common',
      range_type: rangeType,
      min_range: cleanNum(b.min_range, rangeType === 'melee' ? 0 : 1),
      max_range: cleanNum(b.max_range, rangeType === 'melee' ? 1 : rangeType === 'short' ? 2 : rangeType === 'mid' ? 6 : 10),
      lane_spread: cleanNum(b.lane_spread, 0),
      base_cost: Math.max(10, cleanNum(b.base_cost, 60)),
      base_hp: Math.max(10, cleanNum(b.base_hp, 220)),
      base_damage: Math.max(1, cleanNum(b.base_damage, 25)),
      attack_cooldown: Math.max(0.15, cleanNum(b.attack_cooldown, 1.0)),
      move_speed: cleanNum(b.move_speed, 0.7),
      spawn_cooldown: Math.max(0.2, cleanNum(b.spawn_cooldown, 3.0)),
      tags: Array.isArray(b.tags)
        ? b.tags.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
        : String(b.tags || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
      strong_vs_tags: Array.isArray(b.strong_vs_tags)
        ? b.strong_vs_tags.map((s) => String(s).trim().toLowerCase()).filter(Boolean)
        : String(b.strong_vs_tags || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    };
    if (b.crit_chance !== undefined && b.crit_chance !== '') clean.crit_chance = cleanNum(b.crit_chance, 0.05);
    if (b.crit_multiplier !== undefined && b.crit_multiplier !== '') clean.crit_multiplier = cleanNum(b.crit_multiplier, 1.5);
    if (b.crit_range !== undefined && b.crit_range !== '') clean.crit_range = cleanNum(b.crit_range, clean.max_range);
    if (b.tag_bonus_multiplier !== undefined && b.tag_bonus_multiplier !== '') clean.tag_bonus_multiplier = Math.min(1.25, cleanNum(b.tag_bonus_multiplier, 1.18));

    mobs.push(clean);
    mobMap.set(id, clean);
    try {
      fs.mkdirSync(path.join(mobsAssetsDir, id), { recursive: true });
      fs.mkdirSync(path.join(projAssetsDir, id), { recursive: true });
      writeJsonAtomic(MOBS_PATH, mobs);
      if (ioInstance) ioInstance.emit('mobs_master_updated', { mobs });
      res.json({ ok: true, mob: clean, mobs });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/admin/mobs/:mobId', requireAdmin, (req, res) => {
    const mobId = req.params.mobId;
    const idx = mobs.findIndex((m) => m.id === mobId);
    if (idx < 0) return res.status(404).json({ ok: false, error: 'Mob tidak ditemukan.' });
    mobs.splice(idx, 1);
    mobMap.delete(mobId);
    try {
      writeJsonAtomic(MOBS_PATH, mobs);
      if (ioInstance) ioInstance.emit('mobs_master_updated', { mobs });
      res.json({ ok: true, removed: mobId, mobs });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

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
      if (ioInstance) ioInstance.emit('mobs_master_updated', { mobs });
      res.json({ ok: true, mob });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Raid Bosses Master Data CRUD ===
  app.post('/api/admin/bosses', requireAdmin, (req, res) => {
    const b = req.body || {};
    let id = sanitizeId(b.id);
    if (!id || !b.name || !b.faction) {
      return res.status(400).json({ ok: false, error: 'ID, Nama, dan Faksi boss wajib diisi.' });
    }
    if (!id.startsWith('boss_') && !RAID_BOSS_CATALOG[id]) id = `boss_${id}`;
    const toList = (v) =>
      Array.isArray(v)
        ? v.map((s) => String(s).trim()).filter(Boolean)
        : String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
    const clean = {
      id,
      faction: sanitizeId(b.faction),
      fallbackMobId: sanitizeId(b.fallbackMobId || '') || (mobs.find((m) => m.faction === sanitizeId(b.faction))?.id || mobs[0]?.id || ''),
      name: String(b.name).trim(),
      label: String(b.label || `🐉 ${String(b.name).trim()}`).trim(),
      maxHp: Math.max(1000, Number(b.maxHp || 12000)),
      damage: Math.max(10, Number(b.damage || 150)),
      range: Math.max(1, Number(b.range || 3)),
      speed: Math.max(0.1, Number(b.speed || 0.32)),
      earlyMobs: toList(b.earlyMobs),
      midMobs: toList(b.midMobs),
      lateMobs: toList(b.lateMobs),
      miniBosses: toList(b.miniBosses),
    };
    RAID_BOSS_CATALOG[id] = clean;
    syncBossWavesInPlace();
    try {
      fs.mkdirSync(path.join(mobsAssetsDir, id), { recursive: true });
      fs.mkdirSync(path.join(projAssetsDir, id), { recursive: true });
      writeJsonAtomic(BOSSES_PATH, RAID_BOSS_CATALOG);
      const list = Object.values(RAID_BOSS_CATALOG);
      if (ioInstance) ioInstance.emit('bosses_master_updated', { bosses: list });
      res.json({ ok: true, boss: clean, bosses: list });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.delete('/api/admin/bosses/:id', requireAdmin, (req, res) => {
    const id = req.params.id;
    if (!RAID_BOSS_CATALOG[id]) return res.status(404).json({ ok: false, error: 'Boss tidak ditemukan.' });
    if (Object.keys(RAID_BOSS_CATALOG).length <= 1) {
      return res.status(400).json({ ok: false, error: 'Minimal harus tersisa 1 Raid Boss.' });
    }
    delete RAID_BOSS_CATALOG[id];
    syncBossWavesInPlace();
    try {
      writeJsonAtomic(BOSSES_PATH, RAID_BOSS_CATALOG);
      const list = Object.values(RAID_BOSS_CATALOG);
      if (ioInstance) ioInstance.emit('bosses_master_updated', { bosses: list });
      res.json({ ok: true, removed: id, bosses: list });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // === Zero-Dependency Base64 Direct Asset Upload ===
  const ALLOWED_IMG_EXT = new Set(['.webp', '.png', '.jpg', '.jpeg']);
  app.post('/api/admin/upload-asset', requireAdmin, express.json({ limit: '10mb' }), (req, res) => {
    const { target, id, filename, dataUrl } = req.body || {};
    if (!['mob_sprite', 'mob_vfx', 'combo_link', 'faction_emblem'].includes(target)) {
      return res.status(400).json({ ok: false, error: 'Target upload tidak valid.' });
    }
    const cleanId = sanitizeId(id);
    if (!cleanId) return res.status(400).json({ ok: false, error: 'ID unit/faksi tidak valid.' });
    const m = String(dataUrl || '').match(/^data:([a-z0-9/+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!m) return res.status(400).json({ ok: false, error: 'Format file base64 tidak valid.' });
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (!buf.length || buf.length > 6 * 1024 * 1024) {
      return res.status(400).json({ ok: false, error: 'Ukuran file harus 1 byte – 6 MB.' });
    }
    const rawName = path.basename(String(filename || 'asset.webp')).toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const ext = path.extname(rawName);
    if (!ALLOWED_IMG_EXT.has(ext)) {
      return res.status(400).json({ ok: false, error: 'Ekstensi gambar hanya boleh .webp, .png, .jpg, atau .jpeg.' });
    }

    try {
      let destPath = '';
      let outName = rawName;
      let publicUrl = '';
      let updatedFactions = null;

      if (target === 'mob_sprite') {
        const dir = path.join(mobsAssetsDir, cleanId);
        fs.mkdirSync(dir, { recursive: true });
        destPath = path.join(dir, outName);
        publicUrl = `/assets/mobs/${cleanId}/${outName}`;
      } else if (target === 'mob_vfx') {
        const dir = path.join(projAssetsDir, cleanId);
        fs.mkdirSync(dir, { recursive: true });
        destPath = path.join(dir, outName);
        publicUrl = `/assets/projectiles/${cleanId}/${outName}`;
      } else if (target === 'combo_link') {
        const dir = path.join(projAssetsDir, 'combo');
        fs.mkdirSync(dir, { recursive: true });
        outName = `link_${cleanId}${ext}`;
        destPath = path.join(dir, outName);
        publicUrl = `/assets/projectiles/combo/${outName}`;
      } else if (target === 'faction_emblem') {
        const dir = path.join(ROOT_DIR, 'public', 'assets', 'brand');
        fs.mkdirSync(dir, { recursive: true });
        outName = `emblem_${cleanId}${ext}`;
        destPath = path.join(dir, outName);
        publicUrl = `/assets/brand/${outName}`;
      }

      fs.writeFileSync(destPath, buf);

      if (target === 'faction_emblem') {
        const fac = factionMaster.find((f) => f.id === cleanId);
        if (fac) {
          fac.emblemUrl = `${publicUrl}?t=${Date.now()}`;
          syncFactionsInPlace();
          writeJsonAtomic(FACTIONS_PATH, factionMaster);
          updatedFactions = factionMaster;
          if (ioInstance) ioInstance.emit('factions_master_updated', { factions: factionMaster });
        }
      }

      const updatedSprites = reloadSprites();
      const updatedVfx = getAvailableVfx();
      if (ioInstance) {
        ioInstance.emit('sprites_updated', {
          availableSprites: updatedSprites,
          availableVfx: updatedVfx,
        });
      }
      res.json({
        ok: true,
        target,
        id: cleanId,
        filename: outName,
        url: publicUrl,
        sizeKb: Number((buf.length / 1024).toFixed(1)),
        factions: updatedFactions,
      });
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
    const vfx = getAvailableVfx();
    if (ioInstance) ioInstance.emit('sprites_updated', { availableSprites: updated, availableVfx: vfx });
    res.json({ ok: true, count: Object.keys(updated).length, vfxUnits: Object.keys(vfx.units || {}).length });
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
