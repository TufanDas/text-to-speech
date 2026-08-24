-- Schema for the text_to_speech database (MariaDB 10.4 / MySQL 8 compatible).
-- Idempotent: safe to re-run. Applied by `npm run migrate`.

CREATE TABLE IF NOT EXISTS users (
  id             CHAR(36)      NOT NULL,
  email          VARCHAR(255)  NOT NULL,
  password_hash  VARCHAR(255)  NOT NULL,
  display_name   VARCHAR(80)   NOT NULL,
  full_name      VARCHAR(120)      NULL,
  bio            VARCHAR(500)      NULL,
  phone          VARCHAR(30)       NULL,
  location       VARCHAR(120)      NULL,
  avatar_path    VARCHAR(255)      NULL,
  default_voice  VARCHAR(120)      NULL,
  default_rate   DECIMAL(3, 2) NOT NULL DEFAULT 1.00,
  theme          ENUM('light', 'dark', 'system') NOT NULL DEFAULT 'system',
  created_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  -- utf8mb4_unicode_ci is case-insensitive, so this also blocks Bob@x.com vs bob@x.com.
  UNIQUE KEY uq_users_email (email),
  CONSTRAINT ck_users_default_rate CHECK (default_rate BETWEEN 0.50 AND 2.00)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS speeches (
  id          CHAR(36)      NOT NULL,
  user_id     CHAR(36)      NOT NULL,
  title       VARCHAR(120)  NOT NULL,
  body        TEXT          NOT NULL,
  provider    VARCHAR(40)   NOT NULL,
  voice       VARCHAR(120)      NULL,
  rate        DECIMAL(3, 2) NOT NULL DEFAULT 1.00,
  audio_path  VARCHAR(255)      NULL,
  mime_type   VARCHAR(40)       NULL,
  byte_size   INT UNSIGNED      NULL,
  char_count  INT UNSIGNED  NOT NULL DEFAULT 0,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  -- Deleting an account removes its speech history.
  CONSTRAINT fk_speeches_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  -- Serves the sidebar query: WHERE user_id = ? ORDER BY created_at DESC.
  KEY idx_speeches_user_created (user_id, created_at),
  CONSTRAINT ck_speeches_rate CHECK (rate BETWEEN 0.50 AND 2.00)
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4 COLLATE = utf8mb4_unicode_ci;
