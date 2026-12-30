const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('./constants');

let dbMode = 'json'; // 'mysql' | 'postgresql' | 'json'
let pgPool = null;
let mysqlPool = null;

function isPgEnabled() {
  return dbMode !== 'json' && (Boolean(pgPool) || Boolean(mysqlPool));
}

function getDbMode() {
  return dbMode;
}

async function initDb() {
  const url = process.env.DATABASE_URL || '';
  const isMysqlUrl = /^mysql2?:\/\//i.test(url);

  // Priority 1: MySQL / MariaDB (Hostinger DATABASE_URL=mysql://... OR MYSQL_* env vars)
  if (isMysqlUrl || (process.env.MYSQL_HOST && process.env.MYSQL_USER && process.env.MYSQL_DATABASE)) {
    try {
      const mysql = require('mysql2/promise');
      const poolConfig = isMysqlUrl
        ? {
            uri: url,
            waitForConnections: true,
            connectionLimit: Number(process.env.DB_MAX_POOL || 10),
            multipleStatements: true,
          }
        : {
            host: process.env.MYSQL_HOST,
            port: Number(process.env.MYSQL_PORT || 3306),
            user: process.env.MYSQL_USER,
            password: process.env.MYSQL_PASSWORD || '',
            database: process.env.MYSQL_DATABASE,
            waitForConnections: true,
            connectionLimit: Number(process.env.DB_MAX_POOL || 10),
            multipleStatements: true,
          };
      mysqlPool = mysql.createPool(poolConfig);
      const schemaPath = path.join(ROOT_DIR, 'db', 'schema.mysql.sql');
      const sql = fs.readFileSync(schemaPath, 'utf8');
      await mysqlPool.query(sql);
      dbMode = 'mysql';
      console.log('[DB] MySQL terhubung & schema siap.');
      return true;
    } catch (err) {
      console.error('[DB] Gagal koneksi MySQL, lanjut fallback:', err.message);
      mysqlPool = null;
    }
  }

  // Priority 2: PostgreSQL
  if (url && /^postgres(ql)?:\/\//i.test(url)) {
    try {
      const { Pool } = require('pg');
      pgPool = new Pool({
        connectionString: url,
        max: Number(process.env.PG_MAX_POOL || process.env.DB_MAX_POOL || 10),
        idleTimeoutMillis: 30000,
        ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
      });
      const schemaPath = path.join(ROOT_DIR, 'db', 'schema.sql');
      const sql = fs.readFileSync(schemaPath, 'utf8');
      await pgPool.query(sql);
      dbMode = 'postgresql';
      console.log('[DB] PostgreSQL terhubung & schema siap.');
      return true;
    } catch (err) {
      console.error('[DB] Gagal koneksi PostgreSQL, lanjut fallback JSON:', err.message);
      pgPool = null;
    }
  }

  dbMode = 'json';
  console.log('[DB] Tidak ada DB eksternal diset — menggunakan penyimpanan JSON atomik (fallback aman).');
  return false;
}

async function upsertProfileToPg(p) {
  if (!isPgEnabled() || !p) return;
  try {
    if (dbMode === 'mysql' && mysqlPool) {
      await mysqlPool.execute(
        `INSERT INTO users (user_id, google_sub, display_name, auth_type)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           google_sub = COALESCE(VALUES(google_sub), google_sub),
           display_name = VALUES(display_name),
           auth_type = VALUES(auth_type)`,
        [p.userId, p.googleSub || null, p.name || p.userId, p.authType || 'guest']
      );
      await mysqlPool.execute(
        `INSERT INTO player_profiles (
           user_id, rp, mmr, peak_rp, placement_done, placement_total,
           shield_matches, demotion_buffer, season_id, season_points, season_matches,
           win_streak, daily_match_cnt, daily_date, first_win_date, ad_count_date,
           ad_count, trials_coins, equipped_frame, equipped_title, equipped_banner
         ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON DUPLICATE KEY UPDATE
           rp = VALUES(rp), mmr = VALUES(mmr), peak_rp = VALUES(peak_rp),
           placement_done = VALUES(placement_done), shield_matches = VALUES(shield_matches),
           demotion_buffer = VALUES(demotion_buffer), season_id = VALUES(season_id),
           season_points = VALUES(season_points), season_matches = VALUES(season_matches),
           win_streak = VALUES(win_streak), daily_match_cnt = VALUES(daily_match_cnt),
           daily_date = VALUES(daily_date), first_win_date = VALUES(first_win_date),
           ad_count_date = VALUES(ad_count_date), ad_count = VALUES(ad_count),
           trials_coins = VALUES(trials_coins), equipped_frame = VALUES(equipped_frame),
           equipped_title = VALUES(equipped_title), equipped_banner = VALUES(equipped_banner)`,
        [
          p.userId, p.rp, p.mmr, p.peakRp, p.placementDone, p.placementTotal,
          p.shieldMatches, p.demotionBuffer || 0, p.seasonId, p.seasonPoints, p.seasonMatches,
          p.winStreak, p.dailyMatchCount || 0, p.dailyDate || '', p.firstWinDate || '', p.adCountDate || '',
          p.adCount || 0, p.trialsCoins, p.equipped?.frame || null, p.equipped?.title || null, p.equipped?.banner || null,
        ]
      );
      if (Array.isArray(p.ownedCosmetics)) {
        for (const itemId of p.ownedCosmetics) {
          await mysqlPool.execute(
            `INSERT IGNORE INTO user_cosmetics (user_id, item_id) VALUES (?, ?)`,
            [p.userId, itemId]
          );
        }
      }
      return;
    }

    if (dbMode === 'postgresql' && pgPool) {
      await pgPool.query(
        `INSERT INTO users (user_id, google_sub, display_name, auth_type, updated_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           google_sub = COALESCE(EXCLUDED.google_sub, users.google_sub),
           display_name = EXCLUDED.display_name,
           auth_type = EXCLUDED.auth_type,
           updated_at = NOW()`,
        [p.userId, p.googleSub || null, p.name || p.userId, p.authType || 'guest']
      );
      await pgPool.query(
        `INSERT INTO player_profiles (
           user_id, rp, mmr, peak_rp, placement_done, placement_total,
           shield_matches, demotion_buffer, season_id, season_points, season_matches,
           win_streak, daily_match_cnt, daily_date, first_win_date, ad_count_date,
           ad_count, trials_coins, equipped_frame, equipped_title, equipped_banner, updated_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,NOW()
         )
         ON CONFLICT (user_id) DO UPDATE SET
           rp = EXCLUDED.rp, mmr = EXCLUDED.mmr, peak_rp = EXCLUDED.peak_rp,
           placement_done = EXCLUDED.placement_done, shield_matches = EXCLUDED.shield_matches,
           demotion_buffer = EXCLUDED.demotion_buffer, season_id = EXCLUDED.season_id,
           season_points = EXCLUDED.season_points, season_matches = EXCLUDED.season_matches,
           win_streak = EXCLUDED.win_streak, daily_match_cnt = EXCLUDED.daily_match_cnt,
           daily_date = EXCLUDED.daily_date, first_win_date = EXCLUDED.first_win_date,
           ad_count_date = EXCLUDED.ad_count_date, ad_count = EXCLUDED.ad_count,
           trials_coins = EXCLUDED.trials_coins, equipped_frame = EXCLUDED.equipped_frame,
           equipped_title = EXCLUDED.equipped_title, equipped_banner = EXCLUDED.equipped_banner,
           updated_at = NOW()`,
        [
          p.userId, p.rp, p.mmr, p.peakRp, p.placementDone, p.placementTotal,
          p.shieldMatches, p.demotionBuffer || 0, p.seasonId, p.seasonPoints, p.seasonMatches,
          p.winStreak, p.dailyMatchCount || 0, p.dailyDate || '', p.firstWinDate || '', p.adCountDate || '',
          p.adCount || 0, p.trialsCoins, p.equipped?.frame || null, p.equipped?.title || null, p.equipped?.banner || null,
        ]
      );
      if (Array.isArray(p.ownedCosmetics)) {
        for (const itemId of p.ownedCosmetics) {
          await pgPool.query(
            `INSERT INTO user_cosmetics (user_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [p.userId, itemId]
          );
        }
      }
    }
  } catch (err) {
    console.error(`[DB:${dbMode}] upsertProfile error:`, err.message);
  }
}

async function appendLedgerToPg(row) {
  if (!isPgEnabled() || !row) return;
  try {
    if (dbMode === 'mysql' && mysqlPool) {
      await mysqlPool.execute(
        `INSERT IGNORE INTO match_season_ledger (
           match_id, season_id, user_id, opponent_id, points_delta, rp_delta, pair_count_24h, is_flagged
         ) VALUES (?,?,?,?,?,?,?,?)`,
        [
          row.matchId, row.seasonId, row.userId, row.opponentId || null,
          row.pointsDelta, row.rpDelta, row.pairCount24h, row.isFlagged ? 1 : 0,
        ]
      );
      return;
    }
    if (dbMode === 'postgresql' && pgPool) {
      await pgPool.query(
        `INSERT INTO match_season_ledger (
           match_id, season_id, user_id, opponent_id, points_delta, rp_delta, pair_count_24h, is_flagged
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (match_id, user_id) DO NOTHING`,
        [
          row.matchId, row.seasonId, row.userId, row.opponentId || null,
          row.pointsDelta, row.rpDelta, row.pairCount24h, Boolean(row.isFlagged),
        ]
      );
    }
  } catch (err) {
    console.error(`[DB:${dbMode}] appendLedger error:`, err.message);
  }
}

async function saveMatchToPg(matchId, entry) {
  if (!isPgEnabled() || !entry) return;
  try {
    if (dbMode === 'mysql' && mysqlPool) {
      await mysqlPool.execute(
        `INSERT IGNORE INTO match_history (
           match_id, room_code, arena, duration_sec, overdrive_reached,
           winner, ai_level, game_mode, settings_json, stats_json
         ) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          matchId,
          entry.roomCode,
          entry.arena || 'general',
          entry.durationSec || 0,
          entry.overdriveReached ? 1 : 0,
          entry.winner != null ? String(entry.winner) : null,
          entry.aiLevel || null,
          entry.settings?.gameMode || 'pvp',
          JSON.stringify(entry.settings || {}),
          JSON.stringify(entry.stats || {}),
        ]
      );
      return;
    }
    if (dbMode === 'postgresql' && pgPool) {
      await pgPool.query(
        `INSERT INTO match_history (
           match_id, room_code, arena, duration_sec, overdrive_reached,
           winner, ai_level, game_mode, settings_json, stats_json
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb)
         ON CONFLICT (match_id) DO NOTHING`,
        [
          matchId,
          entry.roomCode,
          entry.arena || 'general',
          entry.durationSec || 0,
          Boolean(entry.overdriveReached),
          entry.winner != null ? String(entry.winner) : null,
          entry.aiLevel || null,
          entry.settings?.gameMode || 'pvp',
          JSON.stringify(entry.settings || {}),
          JSON.stringify(entry.stats || {}),
        ]
      );
    }
  } catch (err) {
    console.error(`[DB:${dbMode}] saveMatch error:`, err.message);
  }
}

async function loadAllFromDb() {
  if (!isPgEnabled()) return null;
  try {
    let userRows = [];
    let profileRows = [];
    let cosmeticRows = [];
    let ledgerRows = [];

    if (dbMode === 'mysql' && mysqlPool) {
      [userRows] = await mysqlPool.query('SELECT * FROM users');
      [profileRows] = await mysqlPool.query('SELECT * FROM player_profiles');
      [cosmeticRows] = await mysqlPool.query('SELECT user_id, item_id FROM user_cosmetics');
      [ledgerRows] = await mysqlPool.query(
        'SELECT * FROM match_season_ledger ORDER BY created_at DESC LIMIT 500'
      );
    } else if (dbMode === 'postgresql' && pgPool) {
      userRows = (await pgPool.query('SELECT * FROM users')).rows;
      profileRows = (await pgPool.query('SELECT * FROM player_profiles')).rows;
      cosmeticRows = (await pgPool.query('SELECT user_id, item_id FROM user_cosmetics')).rows;
      ledgerRows = (
        await pgPool.query('SELECT * FROM match_season_ledger ORDER BY created_at DESC LIMIT 500')
      ).rows;
    } else {
      return null;
    }

    const userMap = new Map(userRows.map((u) => [u.user_id, u]));
    const cosMap = new Map();
    for (const c of cosmeticRows) {
      if (!cosMap.has(c.user_id)) cosMap.set(c.user_id, []);
      cosMap.get(c.user_id).push(c.item_id);
    }

    const profiles = {};
    for (const r of profileRows) {
      const u = userMap.get(r.user_id) || {};
      const owned = cosMap.get(r.user_id) || ['frame_wood'];
      if (!owned.includes('frame_wood')) owned.unshift('frame_wood');
      profiles[r.user_id] = {
        userId: r.user_id,
        googleSub: u.google_sub || undefined,
        name: u.display_name || r.user_id,
        authType: u.auth_type || 'guest',
        rp: Number(r.rp ?? 600),
        mmr: Number(r.mmr ?? 600),
        peakRp: Number(r.peak_rp ?? 600),
        placementDone: Number(r.placement_done ?? 0),
        placementTotal: Number(r.placement_total ?? 5),
        shieldMatches: Number(r.shield_matches ?? 0),
        demotionBuffer: Number(r.demotion_buffer ?? 0),
        seasonId: r.season_id || 'S1',
        seasonPoints: Number(r.season_points ?? 0),
        seasonMatches: Number(r.season_matches ?? 0),
        winStreak: Number(r.win_streak ?? 0),
        dailyMatchCount: Number(r.daily_match_cnt ?? 0),
        dailyDate: r.daily_date || '',
        firstWinDate: r.first_win_date || '',
        adCountDate: r.ad_count_date || '',
        adCount: Number(r.ad_count ?? 0),
        trialsCoins: Number(r.trials_coins ?? 150),
        ownedCosmetics: owned,
        equipped: {
          frame: r.equipped_frame || 'frame_wood',
          title: r.equipped_title || 'Grid Cadet',
          banner: r.equipped_banner || null,
        },
      };
    }

    const ledger = ledgerRows.reverse().map((l) => ({
      matchId: l.match_id,
      seasonId: l.season_id,
      userId: l.user_id,
      opponentId: l.opponent_id || null,
      pointsDelta: Number(l.points_delta ?? 0),
      rpDelta: Number(l.rp_delta ?? 0),
      pairCount24h: Number(l.pair_count_24h ?? 1),
      ts: l.created_at ? new Date(l.created_at).getTime() : Date.now(),
      isFlagged: Boolean(l.is_flagged),
    }));

    return { profiles, ledger };
  } catch (err) {
    console.error(`[DB:${dbMode}] loadAllFromDb error:`, err.message);
    return null;
  }
}

async function deletePlayerFromDb(userId) {
  if (!isPgEnabled() || !userId) return;
  try {
    if (dbMode === 'mysql' && mysqlPool) {
      await mysqlPool.execute('DELETE FROM user_cosmetics WHERE user_id = ?', [userId]);
      await mysqlPool.execute('UPDATE match_season_ledger SET opponent_id = NULL WHERE opponent_id = ?', [userId]);
      await mysqlPool.execute('DELETE FROM match_season_ledger WHERE user_id = ?', [userId]);
      await mysqlPool.execute('DELETE FROM player_profiles WHERE user_id = ?', [userId]);
      await mysqlPool.execute('DELETE FROM users WHERE user_id = ?', [userId]);
      return;
    }
    if (dbMode === 'postgresql' && pgPool) {
      await pgPool.query('DELETE FROM user_cosmetics WHERE user_id = $1', [userId]);
      await pgPool.query('UPDATE match_season_ledger SET opponent_id = NULL WHERE opponent_id = $1', [userId]);
      await pgPool.query('DELETE FROM match_season_ledger WHERE user_id = $1', [userId]);
      await pgPool.query('DELETE FROM player_profiles WHERE user_id = $1', [userId]);
      await pgPool.query('DELETE FROM users WHERE user_id = $1', [userId]);
    }
  } catch (err) {
    console.error(`[DB:${dbMode}] deletePlayer error:`, err.message);
  }
}

const SETTINGS_FALLBACK_PATH = path.join(ROOT_DIR, 'data', 'app_settings.json');

function readSettingsFallback() {
  try {
    if (!fs.existsSync(SETTINGS_FALLBACK_PATH)) return {};
    return JSON.parse(fs.readFileSync(SETTINGS_FALLBACK_PATH, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeSettingsFallback(obj) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FALLBACK_PATH), { recursive: true });
    fs.writeFileSync(SETTINGS_FALLBACK_PATH, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  } catch (err) {
    console.error('[DB] fallback app_settings write error:', err.message);
  }
}

async function getAppSetting(key) {
  if (!key) return null;
  if (isPgEnabled()) {
    try {
      if (dbMode === 'mysql' && mysqlPool) {
        const [rows] = await mysqlPool.execute('SELECT setting_value FROM app_settings WHERE setting_key = ? LIMIT 1', [key]);
        if (rows && rows[0]) return rows[0].setting_value;
      } else if (dbMode === 'postgresql' && pgPool) {
        const res = await pgPool.query('SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1', [key]);
        if (res.rows && res.rows[0]) return res.rows[0].setting_value;
      }
    } catch (err) {
      console.error(`[DB:${dbMode}] getAppSetting error:`, err.message);
    }
  }
  const fb = readSettingsFallback();
  return fb[key] !== undefined ? fb[key] : null;
}

async function setAppSetting(key, value) {
  if (!key) return false;
  const strVal = String(value ?? '');
  if (isPgEnabled()) {
    try {
      if (dbMode === 'mysql' && mysqlPool) {
        await mysqlPool.execute(
          `INSERT INTO app_settings (setting_key, setting_value) VALUES (?, ?)
           ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
          [key, strVal]
        );
        return true;
      }
      if (dbMode === 'postgresql' && pgPool) {
        await pgPool.query(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES ($1, $2, NOW())
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
          [key, strVal]
        );
        return true;
      }
    } catch (err) {
      console.error(`[DB:${dbMode}] setAppSetting error:`, err.message);
    }
  }
  const fb = readSettingsFallback();
  fb[key] = strVal;
  writeSettingsFallback(fb);
  return true;
}

async function recordWebhookEvent({ eventId, provider, userId = null, status = 'processed', payload = {} }) {
  if (!eventId) return { isNew: false };
  if (isPgEnabled()) {
    try {
      const jsonStr = JSON.stringify(payload || {});
      if (dbMode === 'mysql' && mysqlPool) {
        const [res] = await mysqlPool.execute(
          `INSERT IGNORE INTO payment_webhooks (event_id, provider, user_id, status, payload_json)
           VALUES (?, ?, ?, ?, ?)`,
          [eventId, provider, userId, status, jsonStr]
        );
        return { isNew: Boolean(res && res.affectedRows > 0) };
      }
      if (dbMode === 'postgresql' && pgPool) {
        const res = await pgPool.query(
          `INSERT INTO payment_webhooks (event_id, provider, user_id, status, payload_json)
           VALUES ($1, $2, $3, $4, $5::jsonb)
           ON CONFLICT (event_id) DO NOTHING`,
          [eventId, provider, userId, status, jsonStr]
        );
        return { isNew: Boolean(res && res.rowCount > 0) };
      }
    } catch (err) {
      console.error(`[DB:${dbMode}] recordWebhookEvent error:`, err.message);
    }
  }
  return { isNew: true };
}

async function closeDb() {
  if (mysqlPool) {
    await mysqlPool.end().catch(() => {});
    mysqlPool = null;
  }
  if (pgPool) {
    await pgPool.end().catch(() => {});
    pgPool = null;
  }
  dbMode = 'json';
}

module.exports = {
  isPgEnabled,
  getDbMode,
  initDb,
  upsertProfileToPg,
  appendLedgerToPg,
  saveMatchToPg,
  loadAllFromDb,
  deletePlayerFromDb,
  getAppSetting,
  setAppSetting,
  recordWebhookEvent,
  closeDb,
};
