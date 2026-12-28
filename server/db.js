const fs = require('fs');
const path = require('path');
const { ROOT_DIR } = require('./constants');

let pool = null;
let pgReady = false;

function isPgEnabled() {
  return Boolean(pgReady && pool);
}

async function initDb() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log('[DB] DATABASE_URL tidak diset — menggunakan penyimpanan JSON atomik (fallback aman).');
    return false;
  }
  try {
    const { Pool } = require('pg');
    pool = new Pool({
      connectionString: url,
      max: Number(process.env.PG_MAX_POOL || 10),
      idleTimeoutMillis: 30000,
      ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    });
    const schemaPath = path.join(ROOT_DIR, 'db', 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');
    await pool.query(sql);
    pgReady = true;
    console.log('[DB] PostgreSQL terhubung & schema siap.');
    return true;
  } catch (err) {
    console.error('[DB] Gagal koneksi PostgreSQL, lanjut mode JSON fallback:', err.message);
    pgReady = false;
    return false;
  }
}

async function upsertProfileToPg(p) {
  if (!isPgEnabled() || !p) return;
  try {
    await pool.query(
      `INSERT INTO users (user_id, display_name, auth_type, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         auth_type = EXCLUDED.auth_type,
         updated_at = NOW()`,
      [p.userId, p.name || p.userId, p.authType || 'guest']
    );
    await pool.query(
      `INSERT INTO player_profiles (
         user_id, rp, mmr, peak_rp, placement_done, placement_total,
         shield_matches, demotion_buffer, season_id, season_points, season_matches,
         win_streak, daily_match_cnt, daily_date, first_win_date, ad_count_date,
         ad_count, trials_coins, equipped_frame, equipped_title, equipped_banner, updated_at
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,NOW()
       )
       ON CONFLICT (user_id) DO UPDATE SET
         rp = EXCLUDED.rp,
         mmr = EXCLUDED.mmr,
         peak_rp = EXCLUDED.peak_rp,
         placement_done = EXCLUDED.placement_done,
         shield_matches = EXCLUDED.shield_matches,
         demotion_buffer = EXCLUDED.demotion_buffer,
         season_id = EXCLUDED.season_id,
         season_points = EXCLUDED.season_points,
         season_matches = EXCLUDED.season_matches,
         win_streak = EXCLUDED.win_streak,
         daily_match_cnt = EXCLUDED.daily_match_cnt,
         daily_date = EXCLUDED.daily_date,
         first_win_date = EXCLUDED.first_win_date,
         ad_count_date = EXCLUDED.ad_count_date,
         ad_count = EXCLUDED.ad_count,
         trials_coins = EXCLUDED.trials_coins,
         equipped_frame = EXCLUDED.equipped_frame,
         equipped_title = EXCLUDED.equipped_title,
         equipped_banner = EXCLUDED.equipped_banner,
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
        await pool.query(
          `INSERT INTO user_cosmetics (user_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [p.userId, itemId]
        );
      }
    }
  } catch (err) {
    console.error('[DB] upsertProfileToPg error:', err.message);
  }
}

async function appendLedgerToPg(row) {
  if (!isPgEnabled() || !row) return;
  try {
    await pool.query(
      `INSERT INTO match_season_ledger (
         match_id, season_id, user_id, opponent_id, points_delta, rp_delta, pair_count_24h, is_flagged
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (match_id, user_id) DO NOTHING`,
      [
        row.matchId, row.seasonId, row.userId, row.opponentId || null,
        row.pointsDelta, row.rpDelta, row.pairCount24h, Boolean(row.isFlagged),
      ]
    );
  } catch (err) {
    console.error('[DB] appendLedgerToPg error:', err.message);
  }
}

async function saveMatchToPg(matchId, entry) {
  if (!isPgEnabled() || !entry) return;
  try {
    await pool.query(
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
  } catch (err) {
    console.error('[DB] saveMatchToPg error:', err.message);
  }
}

async function closeDb() {
  if (pool) {
    await pool.end().catch(() => {});
    pool = null;
    pgReady = false;
  }
}

module.exports = {
  isPgEnabled,
  initDb,
  upsertProfileToPg,
  appendLedgerToPg,
  saveMatchToPg,
  closeDb,
};
