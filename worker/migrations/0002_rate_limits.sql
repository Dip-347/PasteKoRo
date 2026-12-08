-- PasteKoRo Rate Limiting Table (Privacy-Preserving)
-- Stores ONLY HMAC-hashed client identifiers (never raw IP addresses)
-- Provides globally consistent brute-force protection across Worker isolates.

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window_start
  ON rate_limits (window_start);
