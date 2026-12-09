import { logEvent } from './logger'
import { deleteObjects, isSupabaseStorageConfigured } from './supabaseStorage'
import type { WorkerEnv } from '../types'

export const DEFAULT_MAX_EXPIRED_DROPS_PER_RUN = 15
export const DEFAULT_MAX_ABANDONED_DROPS_PER_RUN = 15
export const DEFAULT_MAX_SUBREQUESTS_PER_RUN = 30
export const DEFAULT_TIME_BUDGET_MS = 20_000
export const DEFAULT_LEASE_DURATION_MS = 5 * 60 * 1000 // 5 minutes
export const DEFAULT_MAX_RETRY_ATTEMPTS = 10
export const DEFAULT_RETRY_BASE_DELAY_MS = 15 * 60 * 1000 // 15 minutes
export const MAX_RETRY_BACKOFF_MS = 6 * 60 * 60 * 1000 // 6 hours
const ORPHAN_PENDING_GRACE_MS = 2 * 60 * 60 * 1000 // Matches 2-hour upload session TTL
const RATE_LIMIT_RETENTION_MS = 24 * 60 * 60 * 1000 // 24 hours

export interface DropDeletionResult {
  deletedObjects: number
  missingObjects: number
  storageFailed: boolean
  dbDeleted: boolean
  subrequestsUsed: number
  errorCategory?: string
}

export interface CleanupRunOptions {
  trigger?: string
  nowMs?: number
  maxExpiredDrops?: number
  maxAbandonedDrops?: number
  maxSubrequests?: number
  timeBudgetMs?: number
  leaseDurationMs?: number
  maxRetryAttempts?: number
  retryBaseDelayMs?: number
}

export interface CleanupRunSummary {
  runId: string
  trigger: string
  startedAt: string
  completedAt: string
  durationMs: number
  expiredDiscovered: number
  expiredCleaned: number
  abandonedDiscovered: number
  abandonedCleaned: number
  objectsDeleted: number
  objectsAlreadyMissing: number
  failedCount: number
  skippedDueToLock: number
  rateLimitRowsPruned: number
  stoppedEarlyReason:
    | 'none'
    | 'time_budget'
    | 'subrequest_budget'
    | 'storage_not_configured'
  failureCategories: Record<string, number>
}

function sanitizeErrorCategory(raw?: string): string {
  const cleaned = (raw ?? 'CLEANUP_STORAGE_ERROR')
    .replace(/[^A-Za-z0-9_:-]/g, '_')
    .slice(0, 64)
  return cleaned || 'CLEANUP_STORAGE_ERROR'
}

function computeNextRetryIso(
  attemptsAfterFailure: number,
  nowMs: number,
  baseDelayMs: number,
): string {
  const exponent = Math.max(0, Math.min(attemptsAfterFailure - 1, 6))
  const delayMs = Math.min(MAX_RETRY_BACKOFF_MS, baseDelayMs * 2 ** exponent)
  return new Date(nowMs + delayMs).toISOString()
}

function verifyDropKeyOwnership(dropId: string, keys: string[]): boolean {
  const expectedPrefix = `drops/${dropId}/`
  return keys.every(
    (key) =>
      typeof key === 'string' &&
      key.startsWith(expectedPrefix) &&
      key.length > expectedPrefix.length &&
      !key.includes('..'),
  )
}

function getAffectedRows(result: D1Result<unknown>): number {
  return typeof result.meta?.changes === 'number' ? result.meta.changes : 0
}

/**
 * Deletes a single Drop's stored objects from private Supabase Storage first,
 * then removes its D1 metadata & Drop record. Used for immediate abort of
 * pending Drops; if Storage deletion fails, records safe retry state in D1
 * so scheduled cleanup retries later without stranding objects.
 */
export async function deleteDropAndStorageObjects(
  env: WorkerEnv,
  dropId: string,
  nowMs: number = Date.now(),
): Promise<DropDeletionResult> {
  const itemRows = await env.DB.prepare(
    'SELECT object_key FROM content_items WHERE drop_id = ?',
  )
    .bind(dropId)
    .all<{ object_key: string }>()

  const keys = (itemRows.results ?? []).map((row) => row.object_key)
  if (!verifyDropKeyOwnership(dropId, keys)) {
    const errorCategory = 'INVALID_OBJECT_KEY_OWNERSHIP'
    logEvent('error', 'cleanup.key_ownership_mismatch', { dropId })
    return {
      deletedObjects: 0,
      missingObjects: 0,
      storageFailed: true,
      dbDeleted: false,
      subrequestsUsed: 0,
      errorCategory,
    }
  }

  const storageResult = await deleteObjects(env, keys)

  if (storageResult.failed) {
    const errorCategory = sanitizeErrorCategory(storageResult.errorCategory)
    const nextRetryAt = computeNextRetryIso(
      1,
      nowMs,
      DEFAULT_RETRY_BASE_DELAY_MS,
    )
    await env.DB.prepare(
      `UPDATE drops
          SET status = 'deleting',
              cleanup_lease_owner = NULL,
              cleanup_lease_expires_at = NULL,
              cleanup_attempts = COALESCE(cleanup_attempts, 0) + 1,
              cleanup_next_retry_at = ?,
              cleanup_last_error = ?
        WHERE id = ?`,
    )
      .bind(nextRetryAt, errorCategory, dropId)
      .run()

    logEvent('warn', 'cleanup.storage_delete_failed', {
      dropId,
      objectCount: keys.length,
      errorCategory,
    })
    return {
      deletedObjects: storageResult.deletedCount,
      missingObjects: storageResult.missingCount,
      storageFailed: true,
      dbDeleted: false,
      subrequestsUsed: storageResult.subrequestsUsed,
      errorCategory,
    }
  }

  await env.DB.batch([
    env.DB.prepare('DELETE FROM content_items WHERE drop_id = ?').bind(dropId),
    env.DB.prepare('DELETE FROM upload_sessions WHERE drop_id = ?').bind(dropId),
    env.DB.prepare('DELETE FROM drops WHERE id = ?').bind(dropId),
  ])

  logEvent('info', 'cleanup.drop_deleted', {
    dropId,
    deletedObjects: storageResult.deletedCount,
    missingObjects: storageResult.missingCount,
  })

  return {
    deletedObjects: storageResult.deletedCount,
    missingObjects: storageResult.missingCount,
    storageFailed: false,
    dbDeleted: true,
    subrequestsUsed: storageResult.subrequestsUsed,
  }
}

async function processLeasedDrop(
  env: WorkerEnv,
  dropId: string,
  leaseOwner: string,
  nowMs: number,
  retryBaseDelayMs: number,
): Promise<{
  cleaned: boolean
  objectsDeleted: number
  objectsMissing: number
  subrequestsUsed: number
  errorCategory?: string
  attemptsAfterFailure?: number
}> {
  const itemRows = await env.DB.prepare(
    'SELECT object_key FROM content_items WHERE drop_id = ?',
  )
    .bind(dropId)
    .all<{ object_key: string }>()

  const keys = (itemRows.results ?? []).map((row) => row.object_key)
  let storageResult: {
    deletedCount: number
    missingCount: number
    subrequestsUsed: number
    failed: boolean
    errorCategory?: string
  }

  if (!verifyDropKeyOwnership(dropId, keys)) {
    storageResult = {
      deletedCount: 0,
      missingCount: 0,
      subrequestsUsed: 0,
      failed: true,
      errorCategory: 'INVALID_OBJECT_KEY_OWNERSHIP',
    }
  } else {
    storageResult = await deleteObjects(env, keys)
  }

  if (storageResult.failed) {
    const errorCategory = sanitizeErrorCategory(storageResult.errorCategory)
    const currentRow = await env.DB.prepare(
      'SELECT cleanup_attempts FROM drops WHERE id = ? AND cleanup_lease_owner = ?',
    )
      .bind(dropId, leaseOwner)
      .first<{ cleanup_attempts?: number }>()

    const attemptsAfterFailure = (currentRow?.cleanup_attempts ?? 0) + 1
    const nextRetryAt = computeNextRetryIso(
      attemptsAfterFailure,
      nowMs,
      retryBaseDelayMs,
    )

    await env.DB.prepare(
      `UPDATE drops
          SET cleanup_lease_owner = NULL,
              cleanup_lease_expires_at = NULL,
              cleanup_attempts = ?,
              cleanup_next_retry_at = ?,
              cleanup_last_error = ?
        WHERE id = ? AND cleanup_lease_owner = ?`,
    )
      .bind(attemptsAfterFailure, nextRetryAt, errorCategory, dropId, leaseOwner)
      .run()

    logEvent('warn', 'cleanup.drop_failed', {
      dropId,
      attempts: attemptsAfterFailure,
      errorCategory,
      nextRetryAt,
    })

    return {
      cleaned: false,
      objectsDeleted: storageResult.deletedCount,
      objectsMissing: storageResult.missingCount,
      subrequestsUsed: storageResult.subrequestsUsed,
      errorCategory,
      attemptsAfterFailure,
    }
  }

  // Delete D1 rows ONLY while still holding the exclusive cleanup lease
  const batchResults = await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM content_items
        WHERE drop_id = ?
          AND EXISTS (SELECT 1 FROM drops WHERE id = ? AND cleanup_lease_owner = ?)`,
    ).bind(dropId, dropId, leaseOwner),
    env.DB.prepare(
      `DELETE FROM upload_sessions
        WHERE drop_id = ?
          AND EXISTS (SELECT 1 FROM drops WHERE id = ? AND cleanup_lease_owner = ?)`,
    ).bind(dropId, dropId, leaseOwner),
    env.DB.prepare(
      'DELETE FROM drops WHERE id = ? AND cleanup_lease_owner = ?',
    ).bind(dropId, leaseOwner),
  ])

  const dropDeleteResult = batchResults[2]
  const dropDeleted = dropDeleteResult
    ? getAffectedRows(dropDeleteResult) === 1
    : true

  if (!dropDeleted) {
    logEvent('warn', 'cleanup.lease_lost_before_db_delete', { dropId })
    return {
      cleaned: false,
      objectsDeleted: storageResult.deletedCount,
      objectsMissing: storageResult.missingCount,
      subrequestsUsed: storageResult.subrequestsUsed,
      errorCategory: 'LEASE_LOST',
    }
  }

  logEvent('info', 'cleanup.drop_purged', {
    dropId,
    objectsDeleted: storageResult.deletedCount,
    objectsAlreadyMissing: storageResult.missingCount,
  })

  return {
    cleaned: true,
    objectsDeleted: storageResult.deletedCount,
    objectsMissing: storageResult.missingCount,
    subrequestsUsed: storageResult.subrequestsUsed,
  }
}

/**
 * Scheduled cleanup workflow executed by Cloudflare Cron Trigger (`0 * * * *`).
 * - Claims expired Drops and abandoned pending Drops atomically using timed D1 leases
 *   so concurrent executions never collide and crashed Workers never deadlock.
 * - Deletes exact object keys from private Supabase Storage before removing D1 metadata.
 * - Preserves D1 metadata with exponential backoff on Storage errors for safe retries.
 * - Enforces batch, time, and subrequest budgets for Cloudflare Worker Free-plan safety.
 */
export async function runScheduledCleanup(
  env: WorkerEnv,
  options: CleanupRunOptions = {},
): Promise<CleanupRunSummary> {
  const runId = crypto.randomUUID()
  const trigger = options.trigger ?? 'cron'
  const wallStartMs = Date.now()
  const nowMs = options.nowMs ?? wallStartMs
  const nowIso = new Date(nowMs).toISOString()

  const maxExpiredDrops =
    options.maxExpiredDrops ?? DEFAULT_MAX_EXPIRED_DROPS_PER_RUN
  const maxAbandonedDrops =
    options.maxAbandonedDrops ?? DEFAULT_MAX_ABANDONED_DROPS_PER_RUN
  const maxSubrequests =
    options.maxSubrequests ?? DEFAULT_MAX_SUBREQUESTS_PER_RUN
  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_TIME_BUDGET_MS
  const leaseDurationMs = options.leaseDurationMs ?? DEFAULT_LEASE_DURATION_MS
  const maxRetryAttempts =
    options.maxRetryAttempts ?? DEFAULT_MAX_RETRY_ATTEMPTS
  const retryBaseDelayMs =
    options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS

  const leaseExpiresAtIso = new Date(nowMs + leaseDurationMs).toISOString()
  const orphanCutoffIso = new Date(nowMs - ORPHAN_PENDING_GRACE_MS).toISOString()

  const summary: CleanupRunSummary = {
    runId,
    trigger,
    startedAt: nowIso,
    completedAt: nowIso,
    durationMs: 0,
    expiredDiscovered: 0,
    expiredCleaned: 0,
    abandonedDiscovered: 0,
    abandonedCleaned: 0,
    objectsDeleted: 0,
    objectsAlreadyMissing: 0,
    failedCount: 0,
    skippedDueToLock: 0,
    rateLimitRowsPruned: 0,
    stoppedEarlyReason: 'none',
    failureCategories: {},
  }

  if (!isSupabaseStorageConfigured(env)) {
    summary.stoppedEarlyReason = 'storage_not_configured'
    summary.completedAt = new Date().toISOString()
    summary.durationMs = Math.max(0, Date.now() - wallStartMs)
    logEvent('warn', 'cleanup.skipped_storage_unconfigured', {
      runId,
      trigger,
    })
    return summary
  }

  logEvent('info', 'cleanup.run_started', {
    runId,
    trigger,
    nowIso,
  })

  let subrequestsUsed = 0
  const hasBudget = (): boolean => {
    if (Date.now() - wallStartMs >= timeBudgetMs) {
      summary.stoppedEarlyReason = 'time_budget'
      return false
    }
    if (subrequestsUsed >= maxSubrequests) {
      summary.stoppedEarlyReason = 'subrequest_budget'
      return false
    }
    return true
  }

  // 1. Discover & process expired Drops and retryable failed cleanups
  const expiredCandidatesResult = await env.DB.prepare(
    `SELECT id
       FROM drops
      WHERE (
              (status IN ('active', 'expired') AND expires_at <= ?)
              OR (status = 'deleting' AND (cleanup_lease_expires_at IS NULL OR cleanup_lease_expires_at <= ?))
            )
        AND (cleanup_lease_expires_at IS NULL OR cleanup_lease_expires_at <= ?)
        AND (cleanup_next_retry_at IS NULL OR cleanup_next_retry_at <= ?)
        AND COALESCE(cleanup_attempts, 0) < ?
      ORDER BY expires_at ASC
      LIMIT ?`,
  )
    .bind(nowIso, nowIso, nowIso, nowIso, maxRetryAttempts, maxExpiredDrops)
    .all<{ id: string }>()

  const expiredCandidates = expiredCandidatesResult.results ?? []
  summary.expiredDiscovered = expiredCandidates.length

  for (const candidate of expiredCandidates) {
    if (!hasBudget()) break

    const claimResult = await env.DB.prepare(
      `UPDATE drops
          SET status = 'deleting',
              cleanup_lease_owner = ?,
              cleanup_lease_expires_at = ?
        WHERE id = ?
          AND (
                (status IN ('active', 'expired') AND expires_at <= ?)
                OR (status = 'deleting' AND (cleanup_lease_expires_at IS NULL OR cleanup_lease_expires_at <= ?))
              )
          AND (cleanup_lease_expires_at IS NULL OR cleanup_lease_expires_at <= ?)
          AND (cleanup_next_retry_at IS NULL OR cleanup_next_retry_at <= ?)
          AND COALESCE(cleanup_attempts, 0) < ?`,
    )
      .bind(
        runId,
        leaseExpiresAtIso,
        candidate.id,
        nowIso,
        nowIso,
        nowIso,
        nowIso,
        maxRetryAttempts,
      )
      .run()

    if (getAffectedRows(claimResult) !== 1) {
      summary.skippedDueToLock += 1
      continue
    }

    const outcome = await processLeasedDrop(
      env,
      candidate.id,
      runId,
      nowMs,
      retryBaseDelayMs,
    )
    subrequestsUsed += outcome.subrequestsUsed
    summary.objectsDeleted += outcome.objectsDeleted
    summary.objectsAlreadyMissing += outcome.objectsMissing

    if (outcome.cleaned) {
      summary.expiredCleaned += 1
    } else if (outcome.errorCategory === 'LEASE_LOST') {
      summary.skippedDueToLock += 1
    } else {
      summary.failedCount += 1
      const category = outcome.errorCategory ?? 'CLEANUP_STORAGE_ERROR'
      summary.failureCategories[category] =
        (summary.failureCategories[category] ?? 0) + 1
    }
  }

  // 2. Discover & process abandoned pending Drops whose upload sessions expired or failed
  if (hasBudget()) {
    const abandonedCandidatesResult = await env.DB.prepare(
      `SELECT d.id
         FROM drops d
        WHERE d.status = 'pending'
          AND (d.cleanup_lease_expires_at IS NULL OR d.cleanup_lease_expires_at <= ?)
          AND (d.cleanup_next_retry_at IS NULL OR d.cleanup_next_retry_at <= ?)
          AND COALESCE(d.cleanup_attempts, 0) < ?
          AND NOT EXISTS (
            SELECT 1
              FROM upload_sessions us
             WHERE us.drop_id = d.id
               AND us.status IN ('pending', 'uploading')
               AND us.expires_at > ?
          )
          AND (
            EXISTS (SELECT 1 FROM upload_sessions us2 WHERE us2.drop_id = d.id)
            OR d.created_at <= ?
          )
        ORDER BY d.created_at ASC
        LIMIT ?`,
    )
      .bind(
        nowIso,
        nowIso,
        maxRetryAttempts,
        nowIso,
        orphanCutoffIso,
        maxAbandonedDrops,
      )
      .all<{ id: string }>()

    const abandonedCandidates = abandonedCandidatesResult.results ?? []
    summary.abandonedDiscovered = abandonedCandidates.length

    for (const candidate of abandonedCandidates) {
      if (!hasBudget()) break

      const claimResult = await env.DB.prepare(
        `UPDATE drops
            SET status = 'deleting',
                cleanup_lease_owner = ?,
                cleanup_lease_expires_at = ?
          WHERE id = ?
            AND status = 'pending'
            AND (cleanup_lease_expires_at IS NULL OR cleanup_lease_expires_at <= ?)
            AND NOT EXISTS (
              SELECT 1
                FROM upload_sessions us
               WHERE us.drop_id = drops.id
                 AND us.status IN ('pending', 'uploading')
                 AND us.expires_at > ?
            )`,
      )
        .bind(runId, leaseExpiresAtIso, candidate.id, nowIso, nowIso)
        .run()

      if (getAffectedRows(claimResult) !== 1) {
        summary.skippedDueToLock += 1
        continue
      }

      const outcome = await processLeasedDrop(
        env,
        candidate.id,
        runId,
        nowMs,
        retryBaseDelayMs,
      )
      subrequestsUsed += outcome.subrequestsUsed
      summary.objectsDeleted += outcome.objectsDeleted
      summary.objectsAlreadyMissing += outcome.objectsMissing

      if (outcome.cleaned) {
        summary.abandonedCleaned += 1
      } else if (outcome.errorCategory === 'LEASE_LOST') {
        summary.skippedDueToLock += 1
      } else {
        summary.failedCount += 1
        const category = outcome.errorCategory ?? 'CLEANUP_STORAGE_ERROR'
        summary.failureCategories[category] =
          (summary.failureCategories[category] ?? 0) + 1
      }
    }
  }

  // 3. Prune expired rate-limit entries older than 24h to keep D1 compact
  try {
    const pruneCutoffMs = nowMs - RATE_LIMIT_RETENTION_MS
    const pruneResult = await env.DB.prepare(
      'DELETE FROM rate_limits WHERE window_start < ? AND blocked_until < ?',
    )
      .bind(pruneCutoffMs, nowMs)
      .run()
    summary.rateLimitRowsPruned = getAffectedRows(pruneResult)
  } catch (error) {
    logEvent('warn', 'cleanup.rate_limit_prune_failed', {
      runId,
      message: error instanceof Error ? error.message : 'unknown_error',
    })
  }

  summary.completedAt = new Date().toISOString()
  summary.durationMs = Math.max(0, Date.now() - wallStartMs)

  logEvent('info', 'cleanup.run_completed', {
    runId: summary.runId,
    trigger: summary.trigger,
    durationMs: summary.durationMs,
    expiredDiscovered: summary.expiredDiscovered,
    expiredCleaned: summary.expiredCleaned,
    abandonedDiscovered: summary.abandonedDiscovered,
    abandonedCleaned: summary.abandonedCleaned,
    objectsDeleted: summary.objectsDeleted,
    objectsAlreadyMissing: summary.objectsAlreadyMissing,
    failedCount: summary.failedCount,
    skippedDueToLock: summary.skippedDueToLock,
    rateLimitRowsPruned: summary.rateLimitRowsPruned,
    stoppedEarlyReason: summary.stoppedEarlyReason,
  })

  return summary
}
