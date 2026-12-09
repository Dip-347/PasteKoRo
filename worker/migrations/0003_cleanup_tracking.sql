-- PasteKoRo Phase 6 Cleanup Tracking & Concurrency Lease Migration
-- Adds non-destructive lease, retry, and safe failure-category tracking to drops
-- so scheduled cleanup is atomic, idempotent, retry-safe, and crash-resilient.
-- Never stores secrets, access codes, signed URLs, or file contents.

ALTER TABLE drops ADD COLUMN cleanup_lease_owner TEXT;
ALTER TABLE drops ADD COLUMN cleanup_lease_expires_at TEXT;
ALTER TABLE drops ADD COLUMN cleanup_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE drops ADD COLUMN cleanup_next_retry_at TEXT;
ALTER TABLE drops ADD COLUMN cleanup_last_error TEXT;

CREATE INDEX IF NOT EXISTS idx_drops_cleanup_candidates
  ON drops (status, expires_at, cleanup_lease_expires_at, cleanup_next_retry_at);
