-- Pocket Legions PostgreSQL Schema
-- Covers: Google-Bound Accounts, Rank (Recruit-Sovereign), Season Anti-Win-Trade Ledger,
-- Trials Coin Cosmetics, Non-P2W Faction Decks, Match History & Idempotent Payment Webhooks.

CREATE TABLE IF NOT EXISTS users (
  user_id      TEXT PRIMARY KEY,
  google_sub   TEXT UNIQUE,
  display_name TEXT NOT NULL,
  auth_type    TEXT NOT NULL DEFAULT 'guest', -- 'guest' | 'google'
  is_flagged   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS player_profiles (
  user_id          TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
  rp               INTEGER NOT NULL DEFAULT 600,
  mmr              INTEGER NOT NULL DEFAULT 600,
  peak_rp          INTEGER NOT NULL DEFAULT 600,
  placement_done   INTEGER NOT NULL DEFAULT 0,
  placement_total  INTEGER NOT NULL DEFAULT 5,
  shield_matches   INTEGER NOT NULL DEFAULT 0,
  demotion_buffer  INTEGER NOT NULL DEFAULT 0,
  season_id        TEXT NOT NULL DEFAULT 'S1',
  season_points    DOUBLE PRECISION NOT NULL DEFAULT 0,
  season_matches   INTEGER NOT NULL DEFAULT 0,
  win_streak       INTEGER NOT NULL DEFAULT 0,
  daily_match_cnt  INTEGER NOT NULL DEFAULT 0,
  daily_date       TEXT NOT NULL DEFAULT '',
  first_win_date   TEXT NOT NULL DEFAULT '',
  ad_count_date    TEXT NOT NULL DEFAULT '',
  ad_count         INTEGER NOT NULL DEFAULT 0,
  trials_coins     INTEGER NOT NULL DEFAULT 150,
  equipped_frame   TEXT DEFAULT 'frame_wood',
  equipped_title   TEXT DEFAULT 'Grid Cadet',
  equipped_banner  TEXT,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id     TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS user_decks (
  user_id     TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  faction     TEXT NOT NULL, -- plant | zombie | human | robot | worm
  source      TEXT NOT NULL DEFAULT 'starter', -- starter | purchase | event
  order_ref   TEXT,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, faction)
);

CREATE TABLE IF NOT EXISTS match_history (
  match_id          TEXT PRIMARY KEY,
  room_code         TEXT NOT NULL,
  arena             TEXT NOT NULL DEFAULT 'general',
  duration_sec      INTEGER NOT NULL DEFAULT 0,
  overdrive_reached BOOLEAN NOT NULL DEFAULT FALSE,
  winner            TEXT,
  ai_level          TEXT,
  game_mode         TEXT NOT NULL DEFAULT 'pvp',
  settings_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  stats_json        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS match_season_ledger (
  id             BIGSERIAL PRIMARY KEY,
  match_id       TEXT NOT NULL,
  season_id      TEXT NOT NULL,
  user_id        TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  opponent_id    TEXT,
  points_delta   DOUBLE PRECISION NOT NULL DEFAULT 0,
  rp_delta       INTEGER NOT NULL DEFAULT 0,
  pair_count_24h INTEGER NOT NULL DEFAULT 1,
  is_flagged     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_ledger_user_ts
  ON match_season_ledger (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_season_rank
  ON player_profiles (season_id, season_points DESC, rp DESC);

CREATE TABLE IF NOT EXISTS payment_webhooks (
  event_id     TEXT PRIMARY KEY,
  provider     TEXT NOT NULL,
  user_id      TEXT,
  status       TEXT NOT NULL DEFAULT 'processed',
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key   TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
