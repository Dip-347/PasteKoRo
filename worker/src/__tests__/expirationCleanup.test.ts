import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { runScheduledCleanup } from '../lib/cleanup'
import {
  calculateDropLifetime,
  clampSignedUrlTtlSeconds,
  isTimestampExpired,
  MS_PER_DAY,
} from '../lib/expiration'
import { hashAccessCode } from '../lib/security'
import type {
  ContentItemRow,
  DropRow,
  UploadSessionRow,
  WorkerEnv,
} from '../types'

interface RateLimitRow {
  key: string
  count: number
  window_start: number
  blocked_until: number
}

interface Phase6DbState {
  drops: Map<string, DropRow>
  items: Map<string, ContentItemRow>
  sessions: Map<string, UploadSessionRow>
  rateLimits: Map<string, RateLimitRow>
}

function createPhase6D1(): { db: D1Database; state: Phase6DbState } {
  const state: Phase6DbState = {
    drops: new Map(),
    items: new Map(),
    sessions: new Map(),
    rateLimits: new Map(),
  }

  const hasActiveSession = (dropId: string, nowIso: string): boolean => {
    for (const s of state.sessions.values()) {
      if (
        s.drop_id === dropId &&
        (s.status === 'pending' || s.status === 'uploading') &&
        s.expires_at > nowIso
      ) {
        return true
      }
    }
    return false
  }

  const hasAnySession = (dropId: string): boolean => {
    for (const s of state.sessions.values()) {
      if (s.drop_id === dropId) return true
    }
    return false
  }

  function buildStatement(query: string, params: unknown[] = []) {
    return {
      bind(...nextParams: unknown[]) {
        return buildStatement(query, nextParams)
      },
      async first<T>() {
        if (query.includes('FROM rate_limits WHERE key = ?')) {
          return (state.rateLimits.get(String(params[0])) ?? null) as T
        }
        if (query.includes('SELECT cleanup_attempts FROM drops WHERE id = ?')) {
          const drop = state.drops.get(String(params[0]))
          if (!drop || drop.cleanup_lease_owner !== String(params[1])) {
            return null as T
          }
          return { cleanup_attempts: drop.cleanup_attempts ?? 0 } as T
        }
        if (query.includes('FROM drops WHERE id = ?')) {
          return (state.drops.get(String(params[0])) ?? null) as T
        }
        if (query.includes('FROM drops WHERE access_code_hash = ?')) {
          const hash = String(params[0])
          const matches = Array.from(state.drops.values())
            .filter((d) => d.access_code_hash === hash)
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
          return (matches[0] ?? null) as T
        }
        if (
          query.includes(
            "FROM content_items WHERE id = ? AND upload_status = 'uploaded'",
          )
        ) {
          const item = state.items.get(String(params[0]))
          return (item && item.upload_status === 'uploaded' ? item : null) as T
        }
        return null
      },
      async all<T>() {
        // Phase A: discover expired & retryable drops
        if (
          query.includes('SELECT id') &&
          query.includes('FROM drops') &&
          query.includes("status IN ('active', 'expired')")
        ) {
          const [nowIso, , , , maxAttempts, limit] = params as [
            string,
            string,
            string,
            string,
            number,
            number,
          ]
          const results = Array.from(state.drops.values())
            .filter((d) => {
              const expiredOrDeleting =
                ((d.status === 'active' || d.status === 'expired') &&
                  d.expires_at <= nowIso) ||
                (d.status === 'deleting' &&
                  (!d.cleanup_lease_expires_at ||
                    d.cleanup_lease_expires_at <= nowIso))
              const leaseFree =
                !d.cleanup_lease_expires_at ||
                d.cleanup_lease_expires_at <= nowIso
              const retryReady =
                !d.cleanup_next_retry_at || d.cleanup_next_retry_at <= nowIso
              const withinMax = (d.cleanup_attempts ?? 0) < maxAttempts
              return expiredOrDeleting && leaseFree && retryReady && withinMax
            })
            .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
            .slice(0, limit)
            .map((d) => ({ id: d.id }))
          return { results: results as T[] }
        }

        // Phase B: discover abandoned pending drops
        if (
          query.includes('SELECT d.id') &&
          query.includes('FROM drops d') &&
          query.includes("d.status = 'pending'")
        ) {
          const [nowIso, , maxAttempts, , orphanCutoffIso, limit] = params as [
            string,
            string,
            number,
            string,
            string,
            number,
          ]
          const results = Array.from(state.drops.values())
            .filter((d) => {
              if (d.status !== 'pending') return false
              const leaseFree =
                !d.cleanup_lease_expires_at ||
                d.cleanup_lease_expires_at <= nowIso
              const retryReady =
                !d.cleanup_next_retry_at || d.cleanup_next_retry_at <= nowIso
              const withinMax = (d.cleanup_attempts ?? 0) < maxAttempts
              const noActive = !hasActiveSession(d.id, nowIso)
              const sessionOrOld =
                hasAnySession(d.id) || d.created_at <= orphanCutoffIso
              return (
                leaseFree &&
                retryReady &&
                withinMax &&
                noActive &&
                sessionOrOld
              )
            })
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
            .slice(0, limit)
            .map((d) => ({ id: d.id }))
          return { results: results as T[] }
        }

        if (
          query.includes('SELECT object_key FROM content_items WHERE drop_id = ?')
        ) {
          const dropId = String(params[0])
          const results = Array.from(state.items.values())
            .filter((i) => i.drop_id === dropId)
            .map((i) => ({ object_key: i.object_key }))
          return { results: results as T[] }
        }

        if (query.includes('FROM content_items WHERE drop_id = ?')) {
          const dropId = String(params[0])
          const results = Array.from(state.items.values())
            .filter((i) => {
              if (i.drop_id !== dropId) return false
              if (
                query.includes("upload_status = 'uploaded'") &&
                i.upload_status !== 'uploaded'
              ) {
                return false
              }
              if (
                query.includes("content_type != 'text'") &&
                i.content_type === 'text'
              ) {
                return false
              }
              return true
            })
            .sort(
              (a, b) =>
                a.block_order - b.block_order || a.item_order - b.item_order,
            )
          return { results: results as T[] }
        }

        return { results: [] as T[] }
      },
      async run() {
        let changes = 0

        // Rate limit insert/update/prune
        if (query.includes('INSERT INTO rate_limits')) {
          const [key, windowStart] = params as [string, number]
          state.rateLimits.set(key, {
            key,
            count: 1,
            window_start: windowStart,
            blocked_until: 0,
          })
          changes = 1
        } else if (
          query.includes('UPDATE rate_limits SET count = ? WHERE key = ?')
        ) {
          const [count, key] = params as [number, string]
          const row = state.rateLimits.get(key)
          if (row) {
            row.count = count
            changes = 1
          }
        } else if (
          query.includes(
            'DELETE FROM rate_limits WHERE window_start < ? AND blocked_until < ?',
          )
        ) {
          const [cutoffMs, nowMs] = params as [number, number]
          for (const [k, row] of state.rateLimits.entries()) {
            if (row.window_start < cutoffMs && row.blocked_until < nowMs) {
              state.rateLimits.delete(k)
              changes += 1
            }
          }
        } else if (query.includes("UPDATE drops SET status = 'expired'")) {
          const drop = state.drops.get(String(params[0]))
          if (drop && drop.status === 'active') {
            drop.status = 'expired'
            changes = 1
          }
        } else if (
          // Atomic claim for expired/deleting drop
          query.includes('UPDATE drops') &&
          query.includes("SET status = 'deleting'") &&
          query.includes("status IN ('active', 'expired')")
        ) {
          const [
            leaseOwner,
            leaseExpiresAt,
            dropId,
            nowIso,
            ,
            ,
            ,
            maxAttempts,
          ] = params as [
            string,
            string,
            string,
            string,
            string,
            string,
            string,
            number,
          ]
          const drop = state.drops.get(dropId)
          if (drop) {
            const expiredOrDeleting =
              ((drop.status === 'active' || drop.status === 'expired') &&
                drop.expires_at <= nowIso) ||
              (drop.status === 'deleting' &&
                (!drop.cleanup_lease_expires_at ||
                  drop.cleanup_lease_expires_at <= nowIso))
            const leaseFree =
              !drop.cleanup_lease_expires_at ||
              drop.cleanup_lease_expires_at <= nowIso
            const retryReady =
              !drop.cleanup_next_retry_at ||
              drop.cleanup_next_retry_at <= nowIso
            const withinMax = (drop.cleanup_attempts ?? 0) < maxAttempts
            if (expiredOrDeleting && leaseFree && retryReady && withinMax) {
              drop.status = 'deleting'
              drop.cleanup_lease_owner = leaseOwner
              drop.cleanup_lease_expires_at = leaseExpiresAt
              changes = 1
            }
          }
        } else if (
          // Atomic claim for abandoned pending drop
          query.includes('UPDATE drops') &&
          query.includes("SET status = 'deleting'") &&
          query.includes("AND status = 'pending'")
        ) {
          const [leaseOwner, leaseExpiresAt, dropId, nowIso] = params as [
            string,
            string,
            string,
            string,
          ]
          const drop = state.drops.get(dropId)
          if (
            drop &&
            drop.status === 'pending' &&
            (!drop.cleanup_lease_expires_at ||
              drop.cleanup_lease_expires_at <= nowIso) &&
            !hasActiveSession(dropId, nowIso)
          ) {
            drop.status = 'deleting'
            drop.cleanup_lease_owner = leaseOwner
            drop.cleanup_lease_expires_at = leaseExpiresAt
            changes = 1
          }
        } else if (
          // Release lease & record failure backoff
          query.includes('SET cleanup_lease_owner = NULL') &&
          query.includes('cleanup_last_error = ?')
        ) {
          const [attempts, nextRetryAt, errorCategory, dropId, leaseOwner] =
            params as [number, string, string, string, string]
          const drop = state.drops.get(dropId)
          if (drop && drop.cleanup_lease_owner === leaseOwner) {
            drop.cleanup_lease_owner = null
            drop.cleanup_lease_expires_at = null
            drop.cleanup_attempts = attempts
            drop.cleanup_next_retry_at = nextRetryAt
            drop.cleanup_last_error = errorCategory
            changes = 1
          }
        } else if (
          query.includes('DELETE FROM content_items') &&
          query.includes('cleanup_lease_owner = ?')
        ) {
          const [dropId, , leaseOwner] = params as [string, string, string]
          const drop = state.drops.get(dropId)
          if (drop && drop.cleanup_lease_owner === leaseOwner) {
            for (const [k, item] of state.items.entries()) {
              if (item.drop_id === dropId) {
                state.items.delete(k)
                changes += 1
              }
            }
          }
        } else if (
          query.includes('DELETE FROM upload_sessions') &&
          query.includes('cleanup_lease_owner = ?')
        ) {
          const [dropId, , leaseOwner] = params as [string, string, string]
          const drop = state.drops.get(dropId)
          if (drop && drop.cleanup_lease_owner === leaseOwner) {
            for (const [k, session] of state.sessions.entries()) {
              if (session.drop_id === dropId) {
                state.sessions.delete(k)
                changes += 1
              }
            }
          }
        } else if (
          query.includes(
            'DELETE FROM drops WHERE id = ? AND cleanup_lease_owner = ?',
          )
        ) {
          const [dropId, leaseOwner] = params as [string, string]
          const drop = state.drops.get(dropId)
          if (drop && drop.cleanup_lease_owner === leaseOwner) {
            state.drops.delete(dropId)
            changes = 1
          }
        }

        return { success: true, meta: { changes } }
      },
    }
  }

  const db = {
    prepare(query: string) {
      return buildStatement(query)
    },
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      const results = []
      for (const stmt of statements) {
        results.push(await stmt.run())
      }
      return results
    },
  } as unknown as D1Database

  return { db, state }
}

function createEnv(db: D1Database): WorkerEnv {
  return {
    DB: db,
    ENVIRONMENT: 'development',
    ALLOWED_ORIGINS: 'https://pastekoro.netlify.app',
    SUPABASE_URL: 'https://dmglhbwurtxmepzdlyvl.supabase.co',
    SUPABASE_STORAGE_BUCKET: 'pastekoro-storage',
    MAX_FILE_SIZE_BYTES: '52428800',
    MAX_DROP_SIZE_BYTES: '524288000',
    GLOBAL_STORAGE_QUOTA_BYTES: '943718400',
    DROP_EXPIRATION_DAYS: '7',
    ACCESS_CODE_HMAC_SECRET: 'test-hmac-secret-phase6',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key-phase6',
  } as unknown as WorkerEnv
}

describe('Phase 6: 7-Day UTC Expiration & Automatic Cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('1. calculates exact 7-day UTC lifetime and clamps signed URL TTLs to expires_at', () => {
    const fixedNow = Date.parse('2026-12-09T00:00:00.000Z')
    const { createdAt, expiresAt } = calculateDropLifetime(fixedNow, 7)

    expect(createdAt).toBe('2026-12-09T00:00:00.000Z')
    expect(expiresAt).toBe('2026-12-16T00:00:00.000Z')
    expect(Date.parse(expiresAt) - Date.parse(createdAt)).toBe(7 * MS_PER_DAY)

    // Non-expired 1 ms before boundary
    expect(isTimestampExpired(expiresAt, Date.parse(expiresAt) - 1)).toBe(false)
    // Expired at exact boundary (current_server_utc_time >= expires_at)
    expect(isTimestampExpired(expiresAt, Date.parse(expiresAt))).toBe(true)
    // Expired after boundary
    expect(isTimestampExpired(expiresAt, Date.parse(expiresAt) + 1000)).toBe(
      true,
    )

    // Signed URL TTL never exceeds remaining lifetime
    expect(
      clampSignedUrlTtlSeconds(300, expiresAt, Date.parse(expiresAt) - 42_000),
    ).toBe(42)
    expect(
      clampSignedUrlTtlSeconds(300, expiresAt, Date.parse(expiresAt) - 600_000),
    ).toBe(300)
  })

  it('2–3. keeps non-expired Drops accessible and immediately blocks at exact expires_at across lookup, preview, download, and download-all', async () => {
    vi.useFakeTimers()
    const createdMs = Date.parse('2026-12-09T10:00:00.000Z')
    const { createdAt, expiresAt } = calculateDropLifetime(createdMs, 7)
    const expiresMs = Date.parse(expiresAt)

    const { db, state } = createPhase6D1()
    const env = createEnv(db)
    const code = '482913'
    const codeHash = await hashAccessCode(code, env.ACCESS_CODE_HMAC_SECRET!)

    state.drops.set('drop-boundary', {
      id: 'drop-boundary',
      access_code_hash: codeHash,
      status: 'active',
      total_size_bytes: 120,
      item_count: 2,
      created_at: createdAt,
      expires_at: expiresAt,
    })
    state.items.set('item-text', {
      id: 'item-text',
      drop_id: 'drop-boundary',
      content_type: 'text',
      block_order: 0,
      item_order: 0,
      title: 'Note',
      object_key: 'drops/drop-boundary/text-1',
      original_filename: 'Note.txt',
      stored_filename: 'item-text',
      mime_type: 'text/plain; charset=utf-8',
      size_bytes: 20,
      upload_status: 'uploaded',
      created_at: createdAt,
    })
    state.items.set('item-pdf', {
      id: 'item-pdf',
      drop_id: 'drop-boundary',
      content_type: 'file',
      block_order: 1,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-boundary/pdf-1',
      original_filename: 'doc.pdf',
      stored_filename: 'item-pdf',
      mime_type: 'application/pdf',
      size_bytes: 100,
      upload_status: 'uploaded',
      created_at: createdAt,
    })

    const signedTtls: number[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = (init?.method ?? 'GET').toUpperCase()
        if (method === 'HEAD') {
          return new Response(null, {
            status: 200,
            headers: {
              'Content-Length': '100',
              'Content-Type': 'application/pdf',
            },
          })
        }
        if (url.includes('/object/authenticated/')) {
          return new Response('Hello PasteKoRo!', { status: 200 })
        }
        if (url.includes('/object/sign/')) {
          const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
            expiresIn?: number
          }
          signedTtls.push(parsedBody.expiresIn ?? 0)
          return new Response(
            JSON.stringify({
              signedURL: '/object/sign/pastekoro-storage/drops/drop-boundary/pdf-1?token=sig',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response('unexpected', { status: 500 })
      }),
    )

    // 45 seconds BEFORE expiration -> accessible, signed TTL clamped to 45s
    vi.setSystemTime(expiresMs - 45_000)
    const activeLookup = await worker.fetch(
      new Request(`https://api.test/api/drops/${code}`),
      env,
      {} as ExecutionContext,
    )
    expect(activeLookup.status).toBe(200)

    const activePreview = await worker.fetch(
      new Request('https://api.test/api/download/item-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: code, mode: 'preview' }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(activePreview.status).toBe(200)
    expect(signedTtls[0]).toBe(45)

    // At EXACT expiration boundary (now === expires_at) -> IMMEDIATELY blocked across ALL endpoints!
    vi.setSystemTime(expiresMs)

    const expiredLookup = await worker.fetch(
      new Request(`https://api.test/api/drops/${code}`),
      env,
      {} as ExecutionContext,
    )
    expect(expiredLookup.status).toBe(410)
    const expiredLookupJson = (await expiredLookup.json()) as {
      error: { code: string }
    }
    expect(expiredLookupJson.error.code).toBe('EXPIRED')
    expect(state.drops.get('drop-boundary')?.status).toBe('expired')

    const expiredPreview = await worker.fetch(
      new Request('https://api.test/api/download/item-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: code, mode: 'preview' }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(expiredPreview.status).toBe(410)

    const expiredDownload = await worker.fetch(
      new Request('https://api.test/api/download/item-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: code, mode: 'download' }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(expiredDownload.status).toBe(410)

    const expiredDownloadAll = await worker.fetch(
      new Request(`https://api.test/api/drops/${code}/download-all`, {
        method: 'POST',
      }),
      env,
      {} as ExecutionContext,
    )
    expect(expiredDownloadAll.status).toBe(410)
  })

  it('4–6. cleans expired Drops (multi-file, text, and already-missing objects) via scheduled handler while leaving non-expired Drops untouched', async () => {
    const nowMs = Date.parse('2026-12-20T01:00:00.000Z')
    const { db, state } = createPhase6D1()
    const env = createEnv(db)

    // Existing objects in mock private Supabase Storage
    const bucketObjects = new Set<string>([
      'drops/drop-expired-multi/file-a',
      'drops/drop-expired-multi/file-b',
      'drops/drop-expired-multi/text-1',
      'drops/drop-active-safe/keep-me',
      // Note: 'drops/drop-missing-obj/already-gone' is intentionally absent!
    ])

    // Expired Drop with multiple files + text block
    state.drops.set('drop-expired-multi', {
      id: 'drop-expired-multi',
      access_code_hash: 'hash-1',
      status: 'active',
      total_size_bytes: 500,
      item_count: 3,
      created_at: '2026-12-10T00:00:00.000Z',
      expires_at: '2026-12-17T00:00:00.000Z',
    })
    state.items.set('i1', {
      id: 'i1',
      drop_id: 'drop-expired-multi',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-expired-multi/file-a',
      original_filename: 'a.pdf',
      stored_filename: 'i1',
      mime_type: 'application/pdf',
      size_bytes: 200,
      upload_status: 'uploaded',
      created_at: '2026-12-10T00:00:00.000Z',
    })
    state.items.set('i2', {
      id: 'i2',
      drop_id: 'drop-expired-multi',
      content_type: 'image',
      block_order: 1,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-expired-multi/file-b',
      original_filename: 'b.png',
      stored_filename: 'i2',
      mime_type: 'image/png',
      size_bytes: 200,
      upload_status: 'uploaded',
      created_at: '2026-12-10T00:00:00.000Z',
    })
    state.items.set('i3', {
      id: 'i3',
      drop_id: 'drop-expired-multi',
      content_type: 'text',
      block_order: 2,
      item_order: 0,
      title: 'Summary',
      object_key: 'drops/drop-expired-multi/text-1',
      original_filename: 'Summary.txt',
      stored_filename: 'i3',
      mime_type: 'text/plain; charset=utf-8',
      size_bytes: 100,
      upload_status: 'uploaded',
      created_at: '2026-12-10T00:00:00.000Z',
    })

    // Expired Drop whose storage object is ALREADY missing
    state.drops.set('drop-missing-obj', {
      id: 'drop-missing-obj',
      access_code_hash: 'hash-2',
      status: 'expired',
      total_size_bytes: 50,
      item_count: 1,
      created_at: '2026-12-11T00:00:00.000Z',
      expires_at: '2026-12-18T00:00:00.000Z',
    })
    state.items.set('i4', {
      id: 'i4',
      drop_id: 'drop-missing-obj',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-missing-obj/already-gone',
      original_filename: 'gone.txt',
      stored_filename: 'i4',
      mime_type: 'text/plain',
      size_bytes: 50,
      upload_status: 'uploaded',
      created_at: '2026-12-11T00:00:00.000Z',
    })

    // Unrelated active unexpired Drop (must NEVER be touched!)
    state.drops.set('drop-active-safe', {
      id: 'drop-active-safe',
      access_code_hash: 'hash-3',
      status: 'active',
      total_size_bytes: 300,
      item_count: 1,
      created_at: '2026-12-18T00:00:00.000Z',
      expires_at: '2026-12-25T00:00:00.000Z',
    })
    state.items.set('i5', {
      id: 'i5',
      drop_id: 'drop-active-safe',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-active-safe/keep-me',
      original_filename: 'safe.pdf',
      stored_filename: 'i5',
      mime_type: 'application/pdf',
      size_bytes: 300,
      upload_status: 'uploaded',
      created_at: '2026-12-18T00:00:00.000Z',
    })

    // Stale rate-limit row older than 24h should be pruned
    state.rateLimits.set('old-rl', {
      key: 'old-rl',
      count: 5,
      window_start: nowMs - 48 * 60 * 60 * 1000,
      blocked_until: 0,
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          prefixes?: string[]
        }
        const deleted: Array<{ name: string }> = []
        for (const key of body.prefixes ?? []) {
          if (bucketObjects.has(key)) {
            bucketObjects.delete(key)
            deleted.push({ name: key })
          }
        }
        return new Response(JSON.stringify(deleted), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )

    const summary = await runScheduledCleanup(env, {
      trigger: '0 * * * *',
      nowMs,
    })

    expect(summary.expiredDiscovered).toBe(2)
    expect(summary.expiredCleaned).toBe(2)
    expect(summary.objectsDeleted).toBe(3)
    expect(summary.objectsAlreadyMissing).toBe(1)
    expect(summary.failedCount).toBe(0)
    expect(summary.rateLimitRowsPruned).toBe(1)

    // Expired Drops + items are gone; unrelated active Drop + object remain intact
    expect(state.drops.has('drop-expired-multi')).toBe(false)
    expect(state.drops.has('drop-missing-obj')).toBe(false)
    expect(state.items.has('i1')).toBe(false)
    expect(state.items.has('i4')).toBe(false)

    expect(state.drops.has('drop-active-safe')).toBe(true)
    expect(state.items.has('i5')).toBe(true)
    expect(bucketObjects.has('drops/drop-active-safe/keep-me')).toBe(true)
  })

  it('7–8. preserves D1 metadata on transient Supabase Storage failure and completes cleanup on retry', async () => {
    const t0 = Date.parse('2026-12-20T02:00:00.000Z')
    const { db, state } = createPhase6D1()
    const env = createEnv(db)

    state.drops.set('drop-flaky', {
      id: 'drop-flaky',
      access_code_hash: 'hash-flaky',
      status: 'active',
      total_size_bytes: 100,
      item_count: 1,
      created_at: '2026-12-10T00:00:00.000Z',
      expires_at: '2026-12-17T00:00:00.000Z',
    })
    state.items.set('i-flaky', {
      id: 'i-flaky',
      drop_id: 'drop-flaky',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-flaky/obj-1',
      original_filename: 'doc.pdf',
      stored_filename: 'i-flaky',
      mime_type: 'application/pdf',
      size_bytes: 100,
      upload_status: 'uploaded',
      created_at: '2026-12-10T00:00:00.000Z',
    })

    let shouldFailStorage = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (shouldFailStorage) {
          return new Response('Upstream Storage Unavailable', { status: 503 })
        }
        return new Response(
          JSON.stringify([{ name: 'drops/drop-flaky/obj-1' }]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }),
    )

    // Attempt 1: Storage returns 503 -> D1 metadata MUST be preserved for retry
    const run1 = await runScheduledCleanup(env, { nowMs: t0 })
    expect(run1.failedCount).toBe(1)
    expect(run1.expiredCleaned).toBe(0)
    expect(run1.failureCategories.STORAGE_DELETE_HTTP_503).toBe(1)

    const afterFail = state.drops.get('drop-flaky')
    expect(afterFail).toBeDefined()
    expect(afterFail?.status).toBe('deleting')
    expect(afterFail?.cleanup_attempts).toBe(1)
    expect(afterFail?.cleanup_last_error).toBe('STORAGE_DELETE_HTTP_503')
    expect(afterFail?.cleanup_lease_owner).toBeNull()
    expect(afterFail?.cleanup_next_retry_at).toBeTruthy()
    expect(state.items.has('i-flaky')).toBe(true)

    // Attempt 2 before backoff elapses (5 minutes later) -> skipped politely
    const runTooSoon = await runScheduledCleanup(env, {
      nowMs: t0 + 5 * 60 * 1000,
    })
    expect(runTooSoon.expiredDiscovered).toBe(0)

    // Attempt 3 after backoff elapses (20 minutes later) & Storage recovers -> fully cleaned!
    shouldFailStorage = false
    const runRetry = await runScheduledCleanup(env, {
      nowMs: t0 + 20 * 60 * 1000,
    })
    expect(runRetry.expiredDiscovered).toBe(1)
    expect(runRetry.expiredCleaned).toBe(1)
    expect(runRetry.objectsDeleted).toBe(1)
    expect(runRetry.failedCount).toBe(0)
    expect(state.drops.has('drop-flaky')).toBe(false)
    expect(state.items.has('i-flaky')).toBe(false)
  })

  it('9–11. cleans abandoned pending Drops, expired upload sessions, and interrupted TUS items while protecting active sessions', async () => {
    const nowMs = Date.parse('2026-12-20T05:00:00.000Z')
    const { db, state } = createPhase6D1()
    const env = createEnv(db)

    const bucketObjects = new Set<string>([
      'drops/pending-abandoned/uploaded-before-abandon',
      'drops/pending-active-session/live-upload',
      // 'drops/pending-tus-interrupted/uncommitted-tus' is never committed in storage.objects
    ])

    // 9 & 10. Abandoned pending Drop with expired upload session
    state.drops.set('pending-abandoned', {
      id: 'pending-abandoned',
      access_code_hash: 'pending:pending-abandoned',
      status: 'pending',
      total_size_bytes: 0,
      item_count: 0,
      created_at: '2026-12-20T01:00:00.000Z',
      expires_at: '2026-12-27T01:00:00.000Z',
    })
    state.sessions.set('sess-expired', {
      id: 'sess-expired',
      drop_id: 'pending-abandoned',
      status: 'uploading',
      created_at: '2026-12-20T01:00:00.000Z',
      expires_at: '2026-12-20T03:00:00.000Z', // expired 2 hours ago
    })
    state.items.set('item-abandoned', {
      id: 'item-abandoned',
      drop_id: 'pending-abandoned',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/pending-abandoned/uploaded-before-abandon',
      original_filename: 'half-done.pdf',
      stored_filename: 'item-abandoned',
      mime_type: 'application/pdf',
      size_bytes: 1024,
      upload_status: 'uploaded',
      created_at: '2026-12-20T01:05:00.000Z',
    })

    // 11. Pending Drop with an interrupted TUS upload whose session expired
    state.drops.set('pending-tus-interrupted', {
      id: 'pending-tus-interrupted',
      access_code_hash: 'pending:pending-tus-interrupted',
      status: 'pending',
      total_size_bytes: 0,
      item_count: 0,
      created_at: '2026-12-20T01:30:00.000Z',
      expires_at: '2026-12-27T01:30:00.000Z',
    })
    state.sessions.set('sess-tus-expired', {
      id: 'sess-tus-expired',
      drop_id: 'pending-tus-interrupted',
      status: 'uploading',
      created_at: '2026-12-20T01:30:00.000Z',
      expires_at: '2026-12-20T03:30:00.000Z',
    })
    state.items.set('item-tus-pending', {
      id: 'item-tus-pending',
      drop_id: 'pending-tus-interrupted',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/pending-tus-interrupted/uncommitted-tus',
      original_filename: 'large-15mb.pdf',
      stored_filename: 'item-tus-pending',
      mime_type: 'application/pdf',
      size_bytes: 15 * 1024 * 1024,
      upload_status: 'pending',
      created_at: '2026-12-20T01:31:00.000Z',
    })

    // Active valid upload session (MUST NOT be cleaned up!)
    state.drops.set('pending-active-session', {
      id: 'pending-active-session',
      access_code_hash: 'pending:pending-active-session',
      status: 'pending',
      total_size_bytes: 0,
      item_count: 0,
      created_at: '2026-12-20T04:30:00.000Z',
      expires_at: '2026-12-27T04:30:00.000Z',
    })
    state.sessions.set('sess-active', {
      id: 'sess-active',
      drop_id: 'pending-active-session',
      status: 'uploading',
      created_at: '2026-12-20T04:30:00.000Z',
      expires_at: '2026-12-20T06:30:00.000Z', // valid for another 1.5h
    })
    state.items.set('item-live', {
      id: 'item-live',
      drop_id: 'pending-active-session',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/pending-active-session/live-upload',
      original_filename: 'live.png',
      stored_filename: 'item-live',
      mime_type: 'image/png',
      size_bytes: 500,
      upload_status: 'uploaded',
      created_at: '2026-12-20T04:31:00.000Z',
    })

    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          prefixes?: string[]
        }
        const deleted: Array<{ name: string }> = []
        for (const key of body.prefixes ?? []) {
          if (bucketObjects.has(key)) {
            bucketObjects.delete(key)
            deleted.push({ name: key })
          }
        }
        return new Response(JSON.stringify(deleted), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )

    const summary = await runScheduledCleanup(env, { nowMs })

    expect(summary.abandonedDiscovered).toBe(2)
    expect(summary.abandonedCleaned).toBe(2)
    expect(summary.objectsDeleted).toBe(1)
    expect(summary.objectsAlreadyMissing).toBe(1) // uncommitted TUS object absent; Supabase auto-aborts parts after 24h
    expect(summary.failedCount).toBe(0)

    expect(state.drops.has('pending-abandoned')).toBe(false)
    expect(state.sessions.has('sess-expired')).toBe(false)
    expect(state.drops.has('pending-tus-interrupted')).toBe(false)
    expect(state.sessions.has('sess-tus-expired')).toBe(false)

    // Active valid upload session MUST remain untouched!
    expect(state.drops.has('pending-active-session')).toBe(true)
    expect(state.sessions.has('sess-active')).toBe(true)
    expect(bucketObjects.has('drops/pending-active-session/live-upload')).toBe(
      true,
    )
  })

  it('12. enforces atomic lease concurrency protection and reclaims abandoned leases after crash', async () => {
    const nowMs = Date.parse('2026-12-20T08:00:00.000Z')
    const { db, state } = createPhase6D1()
    const env = createEnv(db)

    state.drops.set('drop-race', {
      id: 'drop-race',
      access_code_hash: 'hash-race',
      status: 'active',
      total_size_bytes: 100,
      item_count: 1,
      created_at: '2026-12-10T00:00:00.000Z',
      expires_at: '2026-12-17T00:00:00.000Z',
    })
    state.items.set('i-race', {
      id: 'i-race',
      drop_id: 'drop-race',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-race/obj-1',
      original_filename: 'race.pdf',
      stored_filename: 'i-race',
      mime_type: 'application/pdf',
      size_bytes: 100,
      upload_status: 'uploaded',
      created_at: '2026-12-10T00:00:00.000Z',
    })

    // Also add a crashed-worker Drop whose lease already expired 1 minute ago
    state.drops.set('drop-crashed-lease', {
      id: 'drop-crashed-lease',
      access_code_hash: 'hash-crashed',
      status: 'deleting',
      total_size_bytes: 50,
      item_count: 1,
      created_at: '2026-12-10T00:00:00.000Z',
      expires_at: '2026-12-17T00:00:00.000Z',
      cleanup_lease_owner: 'dead-worker-run-id',
      cleanup_lease_expires_at: '2026-12-20T07:59:00.000Z',
    })

    let deleteCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        deleteCalls += 1
        // Yield briefly so concurrent execution overlaps
        await new Promise((r) => setTimeout(r, 15))
        return new Response(JSON.stringify([{ name: 'drops/drop-race/obj-1' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      }),
    )

    // Launch two concurrent cleanup executions simultaneously
    const [runA, runB] = await Promise.all([
      runScheduledCleanup(env, { nowMs }),
      runScheduledCleanup(env, { nowMs }),
    ])

    // Exactly 1 execution deletes each Drop; the second skips locked Drops cleanly
    expect(runA.expiredCleaned + runB.expiredCleaned).toBe(2)
    expect(runA.skippedDueToLock + runB.skippedDueToLock).toBeGreaterThanOrEqual(
      1,
    )
    expect(deleteCalls).toBe(1) // Only 1 storage delete call for drop-race (crashed-lease had 0 items)
    expect(state.drops.size).toBe(0)
  })

  it('invokes cleanup through Worker scheduled() handler and stops safely at subrequest budget', async () => {
    vi.useFakeTimers()
    const nowMs = Date.parse('2026-12-20T12:00:00.000Z')
    vi.setSystemTime(nowMs)
    const { db, state } = createPhase6D1()
    const env = createEnv(db)

    for (let i = 1; i <= 3; i += 1) {
      state.drops.set(`drop-batch-${i}`, {
        id: `drop-batch-${i}`,
        access_code_hash: `hash-${i}`,
        status: 'expired',
        total_size_bytes: 10,
        item_count: 1,
        created_at: '2026-12-10T00:00:00.000Z',
        expires_at: `2026-12-17T0${i}:00:00.000Z`,
      })
      state.items.set(`item-batch-${i}`, {
        id: `item-batch-${i}`,
        drop_id: `drop-batch-${i}`,
        content_type: 'file',
        block_order: 0,
        item_order: 0,
        title: null,
        object_key: `drops/drop-batch-${i}/file-1`,
        original_filename: 'f.txt',
        stored_filename: `item-batch-${i}`,
        mime_type: 'text/plain',
        size_bytes: 10,
        upload_status: 'uploaded',
        created_at: '2026-12-10T00:00:00.000Z',
      })
    }

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([{ name: 'ok' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    // Budget = 2 subrequests -> cleans 2 Drops and stops cleanly leaving 1 for next run
    const budgeted = await runScheduledCleanup(env, {
      nowMs,
      maxSubrequests: 2,
    })
    expect(budgeted.expiredCleaned).toBe(2)
    expect(budgeted.stoppedEarlyReason).toBe('subrequest_budget')
    expect(state.drops.size).toBe(1)

    // Worker scheduled() handler picks up and finishes the remaining Drop!
    await worker.scheduled(
      { cron: '0 * * * *', scheduledTime: nowMs, noRetry: () => {} } as ScheduledController,
      env,
      {} as ExecutionContext,
    )
    expect(state.drops.size).toBe(0)
  })
})
