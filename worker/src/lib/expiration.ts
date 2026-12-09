export const MS_PER_DAY = 24 * 60 * 60 * 1000
export const DEFAULT_EXPIRATION_DAYS = 7

/**
 * Computes exact server-side UTC created_at and expires_at ISO-8601 timestamps
 * at Drop finalization time: expires_at = created_at + expirationDays * 86400s.
 */
export function calculateDropLifetime(
  nowMs: number = Date.now(),
  expirationDays: number = DEFAULT_EXPIRATION_DAYS,
): { createdAt: string; expiresAt: string } {
  const safeDays =
    Number.isFinite(expirationDays) && expirationDays > 0
      ? expirationDays
      : DEFAULT_EXPIRATION_DAYS
  const createdAt = new Date(nowMs).toISOString()
  const expiresAt = new Date(nowMs + safeDays * MS_PER_DAY).toISOString()
  return { createdAt, expiresAt }
}

/**
 * Authoritative server-side UTC expiration check.
 * Returns true whenever current_server_utc_time >= expires_at (or if invalid).
 */
export function isTimestampExpired(
  expiresAtIso: string,
  nowMs: number = Date.now(),
): boolean {
  const expiresAtMs = Date.parse(expiresAtIso)
  if (!Number.isFinite(expiresAtMs)) {
    return true
  }
  return nowMs >= expiresAtMs
}

/**
 * Clamps a short-lived signed Storage URL TTL so it never outlives the Drop's
 * exact UTC expiration boundary.
 */
export function clampSignedUrlTtlSeconds(
  requestedTtlSeconds: number,
  expiresAtIso: string,
  nowMs: number = Date.now(),
): number {
  const expiresAtMs = Date.parse(expiresAtIso)
  if (!Number.isFinite(expiresAtMs)) {
    return 1
  }
  const remainingSeconds = Math.floor((expiresAtMs - nowMs) / 1000)
  return Math.max(1, Math.min(requestedTtlSeconds, remainingSeconds))
}
