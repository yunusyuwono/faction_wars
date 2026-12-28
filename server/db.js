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
  closeDb,
};
