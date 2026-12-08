import { computeHmacHex } from './security'
import type { WorkerEnv } from '../types'

interface RateLimitRow {
  key: string
  count: number
  window_start: number
  blocked_until: number
}

export interface RateLimitResult {
  allowed: boolean
  retryAfterSeconds: number
}

function getClientIp(request: Request): string {
  return (
    request.headers.get('CF-Connecting-IP') ??
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ??
    'unknown'
  )
}

async function buildHashedRateKey(
  request: Request,
  scope: string,
  secret: string,
): Promise<string> {
  const ip = getClientIp(request)
  const hashed = await computeHmacHex(`pastekoro:rl:${scope}:${ip}`, secret)
  return `${scope}:${hashed.slice(0, 32)}`
}

/**
 * Persistent D1-backed sliding-window rate limiter with optional cooldown lockout.
 * Uses HMAC-hashed client IP keys so raw user IPs are never stored in D1.
 */
export async function enforceRateLimit(
  request: Request,
  env: WorkerEnv,
  scope: string,
  options: {
    limit: number
    windowMs: number
    cooldownMs?: number
    nowMs?: number
  },
): Promise<RateLimitResult> {
  const nowMs = options.nowMs ?? Date.now()
  const secret = env.ACCESS_CODE_HMAC_SECRET ?? 'fallback-local-key'
  const key = await buildHashedRateKey(request, scope, secret)

  const existing = await env.DB.prepare(
    'SELECT key, count, window_start, blocked_until FROM rate_limits WHERE key = ?',
  )
    .bind(key)
    .first<RateLimitRow>()

  if (existing && existing.blocked_until > nowMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.blocked_until - nowMs) / 1000),
      ),
    }
  }

  if (!existing || nowMs - existing.window_start >= options.windowMs) {
    await env.DB.prepare(
      `INSERT INTO rate_limits (key, count, window_start, blocked_until)
       VALUES (?, 1, ?, 0)
       ON CONFLICT(key) DO UPDATE SET count = 1, window_start = excluded.window_start, blocked_until = 0`,
    )
      .bind(key, nowMs)
      .run()
    return { allowed: true, retryAfterSeconds: 0 }
  }

  const nextCount = existing.count + 1
  if (nextCount > options.limit) {
    const blockedUntil =
      options.cooldownMs && options.cooldownMs > 0
        ? nowMs + options.cooldownMs
        : existing.window_start + options.windowMs
    await env.DB.prepare(
      'UPDATE rate_limits SET count = ?, blocked_until = ? WHERE key = ?',
    )
      .bind(nextCount, blockedUntil, key)
      .run()
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - nowMs) / 1000)),
    }
  }

  await env.DB.prepare('UPDATE rate_limits SET count = ? WHERE key = ?')
    .bind(nextCount, key)
    .run()

  return { allowed: true, retryAfterSeconds: 0 }
}

/**
 * Checks whether a client is currently locked out from failed access-code guesses
 * without incrementing the counter (only failed guesses increment via recordFailedLookup).
 */
export async function checkFailedLookupLockout(
  request: Request,
  env: WorkerEnv,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  const secret = env.ACCESS_CODE_HMAC_SECRET ?? 'fallback-local-key'
  const key = await buildHashedRateKey(request, 'lookup_fail', secret)

  const existing = await env.DB.prepare(
    'SELECT key, count, window_start, blocked_until FROM rate_limits WHERE key = ?',
  )
    .bind(key)
    .first<RateLimitRow>()

  if (existing && existing.blocked_until > nowMs) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((existing.blocked_until - nowMs) / 1000),
      ),
    }
  }

  return { allowed: true, retryAfterSeconds: 0 }
}

/**
 * Records an invalid 6-digit code attempt; locks out client for 15 minutes
 * after 10 failed attempts within 15 minutes to stop brute-force guessing.
 */
export async function recordFailedLookup(
  request: Request,
  env: WorkerEnv,
  nowMs: number = Date.now(),
): Promise<void> {
  await enforceRateLimit(request, env, 'lookup_fail', {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    cooldownMs: 15 * 60 * 1000,
    nowMs,
  })
}
