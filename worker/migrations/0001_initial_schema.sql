-- PasteKoRo Initial D1 Schema Migration
-- Tables: drops, content_items, upload_sessions
-- Rules:
--   - Never store plaintext 6-digit access codes (store keyed HMAC in access_code_hash)
--   - Never store uploaded binary files in D1 (store random R2 object_key references)
--   - All timestamps are server-side UTC ISO-8601 strings

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS drops (
  id TEXT PRIMARY KEY,
  access_code_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'expired', 'deleting')),
  total_size_bytes INTEGER NOT NULL DEFAULT 0
    CHECK (total_size_bytes >= 0),
  item_count INTEGER NOT NULL DEFAULT 0
    CHECK (item_count >= 0),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drops_access_code_hash
  ON drops (access_code_hash);

CREATE UNIQUE INDEX IF NOT EXISTS idx_drops_active_code_hash_unique
  ON drops (access_code_hash)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_drops_expires_at
  ON drops (expires_at);

CREATE INDEX IF NOT EXISTS idx_drops_status_expires_at
  ON drops (status, expires_at);

CREATE TABLE IF NOT EXISTS content_items (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL,
  content_type TEXT NOT NULL
    CHECK (content_type IN ('text', 'image', 'file')),
  block_order INTEGER NOT NULL
    CHECK (block_order >= 0),
  item_order INTEGER NOT NULL
    CHECK (item_order >= 0),
  title TEXT,
  object_key TEXT NOT NULL UNIQUE,
  original_filename TEXT NOT NULL,
  stored_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL
    CHECK (size_bytes >= 0),
  upload_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (upload_status IN ('pending', 'uploaded', 'failed')),
  created_at TEXT NOT NULL,
  FOREIGN KEY (drop_id) REFERENCES drops (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_content_items_drop_order
  ON content_items (drop_id, block_order, item_order);

CREATE INDEX IF NOT EXISTS idx_content_items_drop_status
  ON content_items (drop_id, upload_status);

CREATE TABLE IF NOT EXISTS upload_sessions (
  id TEXT PRIMARY KEY,
  drop_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'uploading', 'completed', 'failed')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (drop_id) REFERENCES drops (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_upload_sessions_drop_id
  ON upload_sessions (drop_id);

CREATE INDEX IF NOT EXISTS idx_upload_sessions_status_expires_at
  ON upload_sessions (status, expires_at);
