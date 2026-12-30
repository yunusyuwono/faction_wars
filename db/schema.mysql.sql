-- Pocket Legions MySQL / MariaDB Schema (Hostinger compatible)
-- Covers: Google-Bound Accounts, Rank (Recruit-Sovereign), Season Anti-Win-Trade Ledger,
-- Trials Coin Cosmetics, Non-P2W Faction Decks, Match History & Idempotent Payment Webhooks.

CREATE TABLE IF NOT EXISTS users (
  user_id      VARCHAR(128) PRIMARY KEY,
  google_sub   VARCHAR(128) UNIQUE,
  display_name VARCHAR(64) NOT NULL,
  auth_type    VARCHAR(16) NOT NULL DEFAULT 'guest',
  is_flagged   TINYINT(1) NOT NULL DEFAULT 0,
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS player_profiles (
  user_id          VARCHAR(128) PRIMARY KEY,
  rp               INT NOT NULL DEFAULT 600,
  mmr              INT NOT NULL DEFAULT 600,
  peak_rp          INT NOT NULL DEFAULT 600,
  placement_done   INT NOT NULL DEFAULT 0,
  placement_total  INT NOT NULL DEFAULT 5,
  shield_matches   INT NOT NULL DEFAULT 0,
  demotion_buffer  INT NOT NULL DEFAULT 0,
  season_id        VARCHAR(16) NOT NULL DEFAULT 'S1',
  season_points    DOUBLE NOT NULL DEFAULT 0,
  season_matches   INT NOT NULL DEFAULT 0,
  win_streak       INT NOT NULL DEFAULT 0,
  daily_match_cnt  INT NOT NULL DEFAULT 0,
  daily_date       VARCHAR(16) NOT NULL DEFAULT '',
  first_win_date   VARCHAR(16) NOT NULL DEFAULT '',
  ad_count_date    VARCHAR(16) NOT NULL DEFAULT '',
  ad_count         INT NOT NULL DEFAULT 0,
  trials_coins     INT NOT NULL DEFAULT 150,
  equipped_frame   VARCHAR(64) DEFAULT 'frame_wood',
  equipped_title   VARCHAR(64) DEFAULT 'Grid Cadet',
  equipped_banner  VARCHAR(64),
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_profile_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  INDEX idx_profiles_season_rank (season_id, season_points, rp)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_cosmetics (
  user_id     VARCHAR(128) NOT NULL,
  item_id     VARCHAR(64) NOT NULL,
  acquired_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, item_id),
  CONSTRAINT fk_cosmetic_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS user_decks (
  user_id     VARCHAR(128) NOT NULL,
  faction     VARCHAR(32) NOT NULL,
  source      VARCHAR(32) NOT NULL DEFAULT 'starter',
  order_ref   VARCHAR(128),
  acquired_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, faction),
  CONSTRAINT fk_deck_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS match_history (
  match_id          VARCHAR(128) PRIMARY KEY,
  room_code         VARCHAR(16) NOT NULL,
  arena             VARCHAR(32) NOT NULL DEFAULT 'general',
  duration_sec      INT NOT NULL DEFAULT 0,
  overdrive_reached TINYINT(1) NOT NULL DEFAULT 0,
  winner            VARCHAR(32),
  ai_level          VARCHAR(32),
  game_mode         VARCHAR(16) NOT NULL DEFAULT 'pvp',
  settings_json     JSON,
  stats_json        JSON,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS match_season_ledger (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  match_id       VARCHAR(128) NOT NULL,
  season_id      VARCHAR(16) NOT NULL,
  user_id        VARCHAR(128) NOT NULL,
  opponent_id    VARCHAR(128),
  points_delta   DOUBLE NOT NULL DEFAULT 0,
  rp_delta       INT NOT NULL DEFAULT 0,
  pair_count_24h INT NOT NULL DEFAULT 1,
  is_flagged     TINYINT(1) NOT NULL DEFAULT 0,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ledger_match_user (match_id, user_id),
  INDEX idx_ledger_user_ts (user_id, created_at),
  CONSTRAINT fk_ledger_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS payment_webhooks (
  event_id     VARCHAR(128) PRIMARY KEY,
  provider     VARCHAR(32) NOT NULL,
  user_id      VARCHAR(128),
  status       VARCHAR(32) NOT NULL DEFAULT 'processed',
  payload_json JSON,
  processed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS app_settings (
  setting_key   VARCHAR(128) PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
