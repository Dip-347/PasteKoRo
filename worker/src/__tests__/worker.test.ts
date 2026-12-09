import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { deleteDropAndStorageObjects } from '../lib/cleanup'
import { inspectMagicBytes } from '../lib/fileInspector'
import { hashAccessCode } from '../lib/security'
import type { ContentItemRow, DropRow, UploadSessionRow, WorkerEnv } from '../types'

interface RateLimitRow {
  key: string
  count: number
  window_start: number
  blocked_until: number
}

interface InMemoryDbState {
  drops: Map<string, DropRow>
  items: Map<string, ContentItemRow>
  sessions: Map<string, UploadSessionRow>
  rateLimits: Map<string, RateLimitRow>
}

function createInMemoryD1(): { db: D1Database; state: InMemoryDbState } {
  const state: InMemoryDbState = {
    drops: new Map(),
    items: new Map(),
    sessions: new Map(),
    rateLimits: new Map(),
  }

  function buildStatement(query: string, params: unknown[] = []) {
    return {
      bind(...nextParams: unknown[]) {
        return buildStatement(query, nextParams)
      },
      async first<T>() {
        if (query.includes('SELECT 1 AS ok')) {
          return { ok: 1 } as T
        }
        if (query.includes('FROM rate_limits WHERE key = ?')) {
          return (state.rateLimits.get(String(params[0])) ?? null) as T
        }
        if (query.includes('SUM(total_size_bytes)')) {
          let total = 0
          for (const d of state.drops.values()) {
            if (d.status === 'active') {
              total += d.total_size_bytes
            }
          }
          return { total } as T
        }
        if (query.includes('JOIN drops d ON d.id = ci.drop_id')) {
          const excludeId = query.includes('ci.id != ?') ? String(params[0]) : null
          let total = 0
          for (const item of state.items.values()) {
            const parent = state.drops.get(item.drop_id)
            if (!parent || parent.status !== 'pending') continue
            if (item.upload_status === 'failed') continue
            if (excludeId && item.id === excludeId) continue
            total += item.size_bytes
          }
          return { total } as T
        }
        if (query.includes('SUM(size_bytes)')) {
          const dropId = String(params[0])
          let total = 0
          let cnt = 0
          for (const item of state.items.values()) {
            if (item.drop_id !== dropId) continue
            if (query.includes('id != ?') && item.id === String(params[1])) continue
            if (query.includes("upload_status = 'uploaded'") && item.upload_status !== 'uploaded') continue
            if (query.includes("upload_status != 'failed'") && item.upload_status === 'failed') continue
            total += item.size_bytes
            cnt += 1
          }
          return { total, cnt } as T
        }
        if (query.includes('FROM upload_sessions WHERE id = ? AND drop_id = ?')) {
          const s = state.sessions.get(String(params[0]))
          return (s && s.drop_id === String(params[1]) ? s : null) as T
        }
        if (query.includes('FROM drops WHERE id = ?')) {
          return (state.drops.get(String(params[0])) ?? null) as T
        }
        if (query.includes('FROM drops WHERE access_code_hash = ?')) {
          const hash = String(params[0])
          const matches = Array.from(state.drops.values()).filter(
            (d) => d.access_code_hash === hash,
          )
          return (matches[0] ?? null) as T
        }
        if (query.includes('FROM content_items WHERE id = ? AND drop_id = ?')) {
          const item = state.items.get(String(params[0]))
          return (item && item.drop_id === String(params[1]) ? item : null) as T
        }
        if (query.includes("FROM content_items WHERE id = ? AND upload_status = 'uploaded'")) {
          const item = state.items.get(String(params[0]))
          return (item && item.upload_status === 'uploaded' ? item : null) as T
        }
        return null
      },
      async all<T>() {
        if (query.includes('sqlite_master')) {
          return {
            results: [
              { name: 'content_items' },
              { name: 'drops' },
              { name: 'rate_limits' },
              { name: 'upload_sessions' },
            ] as T[],
          }
        }
        if (query.includes('SELECT object_key FROM content_items WHERE drop_id = ?')) {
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
              if (query.includes("upload_status = 'uploaded'") && i.upload_status !== 'uploaded') {
                return false
              }
              if (query.includes("content_type != 'text'") && i.content_type === 'text') {
                return false
              }
              return true
            })
            .sort((a, b) => a.block_order - b.block_order || a.item_order - b.item_order)
          return { results: results as T[] }
        }
        return { results: [] as T[] }
      },
      async run() {
        if (query.includes('INSERT INTO rate_limits')) {
          const [key, windowStart] = params as [string, number]
          state.rateLimits.set(key, {
            key,
            count: 1,
            window_start: windowStart,
            blocked_until: 0,
          })
        } else if (query.includes('UPDATE rate_limits SET count = ?, blocked_until = ?')) {
          const [count, blockedUntil, key] = params as [number, number, string]
          const row = state.rateLimits.get(key)
          if (row) {
            row.count = count
            row.blocked_until = blockedUntil
          }
        } else if (query.includes('UPDATE rate_limits SET count = ? WHERE key = ?')) {
          const [count, key] = params as [number, string]
          const row = state.rateLimits.get(key)
          if (row) row.count = count
        } else if (query.startsWith('INSERT INTO drops')) {
          const [id, hash, status, createdAt, expiresAt] = params as string[]
          state.drops.set(id, {
            id,
            access_code_hash: hash,
            status: status as DropRow['status'],
            total_size_bytes: 0,
            item_count: 0,
            created_at: createdAt,
            expires_at: expiresAt,
          })
        } else if (query.startsWith('INSERT INTO upload_sessions')) {
          const [id, dropId, status, createdAt, expiresAt] = params as string[]
          state.sessions.set(id, {
            id,
            drop_id: dropId,
            status: status as UploadSessionRow['status'],
            created_at: createdAt,
            expires_at: expiresAt,
          })
        } else if (query.includes('INSERT INTO content_items') && query.includes("'text'")) {
          const [
            id,
            dropId,
            blockOrder,
            itemOrder,
            title,
            objectKey,
            originalFilename,
            storedFilename,
            sizeBytes,
            createdAt,
          ] = params as [string, string, number, number, string | null, string, string, string, number, string]
          state.items.set(id, {
            id,
            drop_id: dropId,
            content_type: 'text',
            block_order: blockOrder,
            item_order: itemOrder,
            title,
            object_key: objectKey,
            original_filename: originalFilename,
            stored_filename: storedFilename,
            mime_type: 'text/plain; charset=utf-8',
            size_bytes: sizeBytes,
            upload_status: 'uploaded',
            created_at: createdAt,
          })
        } else if (query.includes('INSERT INTO content_items')) {
          const [
            id,
            dropId,
            contentType,
            blockOrder,
            itemOrder,
            objectKey,
            originalFilename,
            storedFilename,
            mimeType,
            sizeBytes,
            createdAt,
          ] = params as [string, string, 'image' | 'file', number, number, string, string, string, string, number, string]
          state.items.set(id, {
            id,
            drop_id: dropId,
            content_type: contentType,
            block_order: blockOrder,
            item_order: itemOrder,
            title: null,
            object_key: objectKey,
            original_filename: originalFilename,
            stored_filename: storedFilename,
            mime_type: mimeType,
            size_bytes: sizeBytes,
            upload_status: 'pending',
            created_at: createdAt,
          })
        } else if (query.includes("UPDATE content_items SET block_order = ?, item_order = ?")) {
          const [blockOrder, itemOrder, id] = params as [number, number, string]
          const item = state.items.get(id)
          if (item) {
            item.block_order = blockOrder
            item.item_order = itemOrder
          }
        } else if (query.includes('UPDATE content_items') && query.includes("upload_status = 'pending'")) {
          const [contentType, blockOrder, itemOrder, objectKey, originalFilename, mimeType, sizeBytes, id] = params as [
            'image' | 'file',
            number,
            number,
            string,
            string,
            string,
            number,
            string,
          ]
          const item = state.items.get(id)
          if (item) {
            item.content_type = contentType
            item.block_order = blockOrder
            item.item_order = itemOrder
            item.object_key = objectKey
            item.original_filename = originalFilename
            item.mime_type = mimeType
            item.size_bytes = sizeBytes
            item.upload_status = 'pending'
          }
        } else if (query.startsWith('DELETE FROM content_items WHERE id = ? AND drop_id = ?')) {
          state.items.delete(String(params[0]))
        } else if (query.includes("UPDATE content_items SET upload_status = 'uploaded'")) {
          const [sizeBytes, mimeType, id] = params as [number, string, string]
          const item = state.items.get(id)
          if (item) {
            item.upload_status = 'uploaded'
            item.size_bytes = sizeBytes
            item.mime_type = mimeType
          }
        } else if (query.includes("UPDATE content_items SET upload_status = 'failed'")) {
          const item = state.items.get(String(params[0]))
          if (item) item.upload_status = 'failed'
        } else if (query.includes('UPDATE drops') && query.includes('access_code_hash = ?')) {
          const [codeHash, totalSize, itemCount, createdAt, expiresAt, id] = params as [
            string,
            number,
            number,
            string,
            string,
            string,
          ]
          const drop = state.drops.get(id)
          if (drop) {
            drop.access_code_hash = codeHash
            drop.status = 'active'
            drop.total_size_bytes = totalSize
            drop.item_count = itemCount
            drop.created_at = createdAt
            drop.expires_at = expiresAt
          }
        } else if (query.includes("UPDATE drops SET status = 'expired'")) {
          const drop = state.drops.get(String(params[0]))
          if (drop && drop.status === 'active') drop.status = 'expired'
        } else if (query.includes('UPDATE drops') && query.includes("status = 'deleting'")) {
          const id = String(params[params.length - 1])
          const drop = state.drops.get(id)
          if (drop) drop.status = 'deleting'
        } else if (query.includes("UPDATE upload_sessions SET status = 'uploading'")) {
          const s = state.sessions.get(String(params[0]))
          if (s && s.status === 'pending') s.status = 'uploading'
        } else if (query.includes("UPDATE upload_sessions SET status = 'completed'")) {
          const s = state.sessions.get(String(params[0]))
          if (s) s.status = 'completed'
        } else if (query.startsWith('DELETE FROM content_items WHERE drop_id = ?')) {
          const dropId = String(params[0])
          for (const [k, v] of state.items.entries()) {
            if (v.drop_id === dropId) state.items.delete(k)
          }
        } else if (query.startsWith('DELETE FROM upload_sessions WHERE drop_id = ?')) {
          const dropId = String(params[0])
          for (const [k, v] of state.sessions.entries()) {
            if (v.drop_id === dropId) state.sessions.delete(k)
          }
        } else if (query.startsWith('DELETE FROM drops WHERE id = ?')) {
          state.drops.delete(String(params[0]))
        }
        return { success: true }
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

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext

function createEnv(db: D1Database, overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  return {
    DB: db,
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'https://pastekoro.netlify.app,http://localhost:5173',
    SUPABASE_URL: 'https://dmglhbwurtxmepzdlyvl.supabase.co',
    SUPABASE_STORAGE_BUCKET: 'pastekoro-storage',
    MAX_FILE_SIZE_BYTES: '52428800',
    MAX_DROP_SIZE_BYTES: '524288000',
    GLOBAL_STORAGE_QUOTA_BYTES: '943718400',
    DROP_EXPIRATION_DAYS: '7',
    ACCESS_CODE_HMAC_SECRET: 'test-hmac-secret-for-unit-tests',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key',
    ...overrides,
  } as WorkerEnv
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('fileInspector magic-byte verification', () => {
  it('detects disguised MP4/WebM videos, active HTML/SVG, and valid PDF/PNG signatures', () => {
    const mp4Bytes = Uint8Array.from([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ])
    expect(inspectMagicBytes(mp4Bytes, 'fake.pdf', 'application/pdf').isDisguisedVideo).toBe(true)

    const webmBytes = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f])
    expect(inspectMagicBytes(webmBytes, 'fake.bin', 'application/octet-stream').isDisguisedVideo).toBe(true)

    const htmlBytes = new TextEncoder().encode('<!DOCTYPE html><script>alert(1)</script>')
    const htmlResult = inspectMagicBytes(htmlBytes, 'evil.png', 'image/png')
    expect(htmlResult.isActiveWebContent).toBe(true)
    expect(htmlResult.detectedMimeType).toBe('application/octet-stream')
    expect(htmlResult.isConfirmedImage).toBe(false)

    const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const pngResult = inspectMagicBytes(pngBytes, 'photo.png', 'application/octet-stream')
    expect(pngResult.isConfirmedImage).toBe(true)
    expect(pngResult.detectedMimeType).toBe('image/png')

    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n')
    expect(inspectMagicBytes(pdfBytes, 'doc.pdf', 'application/octet-stream').detectedMimeType).toBe(
      'application/pdf',
    )
  })
})

describe('pastekoro-api Worker with Supabase Storage + D1', () => {
  it('verifies D1 (all 4 tables) + private Supabase Storage bucket on GET /api/health', async () => {
    const { db } = createInMemoryD1()
    const env = createEnv(db)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ id: 'pastekoro-storage', name: 'pastekoro-storage', public: false }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const req = new Request('https://pastekoro-api.example/api/health', {
      headers: { Origin: 'https://pastekoro.netlify.app' },
    })

    const res = await worker.fetch(req, env, mockCtx)
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      ok: boolean
      bindings: {
        d1: { status: string; schemaReady: boolean; tables: string[] }
        storage: { provider: string; status: string; private: boolean }
      }
    }
    expect(body.ok).toBe(true)
    expect(body.bindings.d1.schemaReady).toBe(true)
    expect(body.bindings.d1.tables).toContain('rate_limits')
    expect(body.bindings.storage.status).toBe('ok')
    expect(body.bindings.storage.private).toBe(true)
  })

  it('locks out brute-force invalid access code guesses via D1 rate_limits using hashed IPs', async () => {
    const { db, state } = createInMemoryD1()
    const env = createEnv(db)

    for (let i = 0; i < 11; i += 1) {
      const res = await worker.fetch(
        new Request(`https://pastekoro-api.example/api/drops/${String(100000 + i)}`, {
          headers: { 'CF-Connecting-IP': '203.0.113.42' },
        }),
        env,
        mockCtx,
      )
      expect(res.status).toBe(404)
    }

    // 12th attempt is locked out with 429 + Retry-After
    const lockedRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/999999', {
        headers: { 'CF-Connecting-IP': '203.0.113.42' },
      }),
      env,
      mockCtx,
    )
    expect(lockedRes.status).toBe(429)
    expect(Number(lockedRes.headers.get('Retry-After'))).toBeGreaterThan(0)

    // Verify raw IP is NEVER stored in D1 rate_limits keys
    for (const key of state.rateLimits.keys()) {
      expect(key).not.toContain('203.0.113.42')
    }
  })

  it('rejects disguised MP4 video on upload completion and deletes it from Supabase Storage', async () => {
    const { db, state } = createInMemoryD1()
    const env = createEnv(db)
    const storageObjects = new Map<string, Uint8Array>()

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        const method = (init?.method ?? 'GET').toUpperCase()

        if (method === 'POST' && url.includes('/storage/v1/object/upload/sign/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          return new Response(
            JSON.stringify({ url: `/object/upload/sign/pastekoro-storage/${objectPath}?token=tok` }),
            { status: 200 },
          )
        }
        if (method === 'HEAD' && url.includes('/storage/v1/object/authenticated/pastekoro-storage/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          const data = storageObjects.get(objectPath)
          if (!data) return new Response(null, { status: 404 })
          return new Response(null, {
            status: 200,
            headers: { 'Content-Length': String(data.byteLength), 'Content-Type': 'application/pdf' },
          })
        }
        if (method === 'GET' && url.includes('/storage/v1/object/authenticated/pastekoro-storage/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          const data = storageObjects.get(objectPath)
          if (!data) return new Response(null, { status: 404 })
          return new Response(data, { status: 206 })
        }
        if (method === 'DELETE' && url.endsWith('/storage/v1/object/pastekoro-storage')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { prefixes?: string[] }
          for (const key of parsed.prefixes ?? []) storageObjects.delete(key)
          return new Response('[]', { status: 200 })
        }
        return new Response('Unhandled', { status: 500 })
      }),
    )

    const initRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/init', { method: 'POST', body: '{}' }),
      env,
      mockCtx,
    )
    const session = (await initRes.json()) as {
      dropId: string
      uploadSessionId: string
      sessionToken: string
    }

    const authRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        body: JSON.stringify({
          ...session,
          contentType: 'file',
          blockOrder: 0,
          itemOrder: 0,
          filename: 'totally-a-pdf.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 16,
        }),
      }),
      env,
      mockCtx,
    )
    const { itemId } = (await authRes.json()) as { itemId: string }
    const item = state.items.get(itemId)!

    // Upload disguised MP4 bytes!
    storageObjects.set(
      item.object_key,
      Uint8Array.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]),
    )

    const completeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/complete', {
        method: 'POST',
        body: JSON.stringify({ ...session, itemId }),
      }),
      env,
      mockCtx,
    )
    expect(completeRes.status).toBe(400)
    expect(storageObjects.size).toBe(0) // Deleted immediately from Supabase Storage!
  })

  it('executes full Drop lifecycle (text + file), blocks cross-drop access, enforces expiry, and deletes cleanly', async () => {
    const { db, state } = createInMemoryD1()
    const env = createEnv(db)
    const storageObjects = new Map<string, { body: Uint8Array; contentType: string }>()

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        const method = (init?.method ?? 'GET').toUpperCase()

        if (method === 'POST' && url.includes('/storage/v1/object/upload/sign/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          return new Response(
            JSON.stringify({
              url: `/object/upload/sign/pastekoro-storage/${objectPath}?token=signed-up-tok`,
              token: 'signed-up-tok',
            }),
            { status: 200 },
          )
        }
        if (method === 'POST' && url.includes('/storage/v1/object/sign/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          return new Response(
            JSON.stringify({
              signedURL: `/object/sign/pastekoro-storage/${objectPath}?token=signed-dl-tok`,
            }),
            { status: 200 },
          )
        }
        if (method === 'POST' && url.includes('/storage/v1/object/pastekoro-storage/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          const bodyBytes =
            typeof init?.body === 'string'
              ? new TextEncoder().encode(init.body)
              : (init?.body as Uint8Array)
          storageObjects.set(objectPath, {
            body: bodyBytes,
            contentType: 'text/plain; charset=utf-8',
          })
          return new Response(JSON.stringify({ Key: objectPath }), { status: 200 })
        }
        if (method === 'HEAD' && url.includes('/storage/v1/object/authenticated/pastekoro-storage/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          const found = storageObjects.get(objectPath)
          if (!found) return new Response(null, { status: 404 })
          return new Response(null, {
            status: 200,
            headers: {
              'Content-Length': String(found.body.byteLength),
              'Content-Type': found.contentType,
            },
          })
        }
        if (method === 'GET' && url.includes('/storage/v1/object/authenticated/pastekoro-storage/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          const found = storageObjects.get(objectPath)
          if (!found) return new Response(null, { status: 404 })
          return new Response(found.body, { status: 200 })
        }
        if (method === 'DELETE' && url.endsWith('/storage/v1/object/pastekoro-storage')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { prefixes?: string[] }
          for (const key of parsed.prefixes ?? []) {
            storageObjects.delete(key)
          }
          return new Response(JSON.stringify([]), { status: 200 })
        }

        return new Response('Unhandled mock URL', { status: 500 })
      }),
    )

    const initRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      env,
      mockCtx,
    )
    expect(initRes.status).toBe(201)
    const initData = (await initRes.json()) as {
      dropId: string
      uploadSessionId: string
      sessionToken: string
    }

    const textRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        body: JSON.stringify({
          ...initData,
          contentType: 'text',
          blockOrder: 0,
          itemOrder: 0,
          title: 'Lab Notes',
          textContent: 'Hello Phase 4!',
        }),
      }),
      env,
      mockCtx,
    )
    expect(textRes.status).toBe(201)

    const fileAuthRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        body: JSON.stringify({
          ...initData,
          contentType: 'file',
          blockOrder: 1,
          itemOrder: 0,
          filename: 'assignment.pdf',
          mimeType: 'application/octet-stream',
          sizeBytes: 12,
        }),
      }),
      env,
      mockCtx,
    )
    const fileAuth = (await fileAuthRes.json()) as { itemId: string }
    const createdItem = state.items.get(fileAuth.itemId)!
    storageObjects.set(createdItem.object_key, {
      body: new TextEncoder().encode('%PDF-1.4-ok!'),
      contentType: 'application/octet-stream',
    })

    const completeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/complete', {
        method: 'POST',
        body: JSON.stringify({ ...initData, itemId: fileAuth.itemId }),
      }),
      env,
      mockCtx,
    )
    expect(completeRes.status).toBe(200)
    const compBody = (await completeRes.json()) as { mimeType: string }
    // Server verified PDF magic bytes and upgraded MIME type!
    expect(compBody.mimeType).toBe('application/pdf')

    const finalizeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/finalize', {
        method: 'POST',
        body: JSON.stringify(initData),
      }),
      env,
      mockCtx,
    )
    expect(finalizeRes.status).toBe(200)
    const finalized = (await finalizeRes.json()) as {
      dropId: string
      accessCode: string
    }
    const storedDrop = state.drops.get(finalized.dropId)!
    expect(storedDrop.access_code_hash).toBe(
      await hashAccessCode(finalized.accessCode, env.ACCESS_CODE_HMAC_SECRET!),
    )

    const getRes = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/drops/${finalized.accessCode}`),
      env,
      mockCtx,
    )
    expect(getRes.status).toBe(200)

    const wrongDl = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/download/${fileAuth.itemId}`, {
        method: 'POST',
        body: JSON.stringify({ accessCode: '000000' }),
      }),
      env,
      mockCtx,
    )
    expect(wrongDl.status).toBe(403)

    // Missing text object returns 404 MISSING_FILE instead of empty string
    const textItem = Array.from(state.items.values()).find((i) => i.content_type === 'text')!
    storageObjects.delete(textItem.object_key)
    const missingRes = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/drops/${finalized.accessCode}`),
      env,
      mockCtx,
    )
    expect(missingRes.status).toBe(404)

    // Expired drop returns 410
    storedDrop.expires_at = new Date(Date.now() - 5000).toISOString()
    const expiredRes = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/drops/${finalized.accessCode}`),
      env,
      mockCtx,
    )
    expect(expiredRes.status).toBe(410)

    const cleanup = await deleteDropAndStorageObjects(env, finalized.dropId)
    expect(cleanup.dbDeleted).toBe(true)
    expect(state.drops.size).toBe(0)
  })

  it('supports idempotent retryItemId without duplicate D1 rows, TUS metadata for >=6MB files, and single-item removal', async () => {
    const { db, state } = createInMemoryD1()
    const env = createEnv(db)
    const deletedKeys: string[] = []

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
        const method = (init?.method ?? 'GET').toUpperCase()
        if (method === 'POST' && url.includes('/storage/v1/object/upload/sign/')) {
          const objectPath = decodeURIComponent(url.split('/pastekoro-storage/')[1])
          return new Response(
            JSON.stringify({
              url: `/object/upload/sign/pastekoro-storage/${objectPath}?token=tus-sig-token`,
              token: 'tus-sig-token',
            }),
            { status: 200 },
          )
        }
        if (method === 'DELETE' && url.endsWith('/storage/v1/object/pastekoro-storage')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { prefixes?: string[] }
          deletedKeys.push(...(parsed.prefixes ?? []))
          return new Response('[]', { status: 200 })
        }
        return new Response('Unhandled', { status: 500 })
      }),
    )

    const initRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/init', { method: 'POST', body: '{}' }),
      env,
      mockCtx,
    )
    const session = (await initRes.json()) as {
      dropId: string
      uploadSessionId: string
      sessionToken: string
    }

    // 1. 8 MB file should receive TUS resumable metadata
    const bigAuthRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        body: JSON.stringify({
          ...session,
          contentType: 'file',
          blockOrder: 0,
          itemOrder: 0,
          filename: 'slides.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 8 * 1024 * 1024,
        }),
      }),
      env,
      mockCtx,
    )
    expect(bigAuthRes.status).toBe(201)
    const firstAuth = (await bigAuthRes.json()) as {
      itemId: string
      uploadMethod: string
      resumable?: { endpoint: string; token: string; chunkSizeBytes: number }
    }
    expect(firstAuth.uploadMethod).toBe('tus')
    expect(firstAuth.resumable?.endpoint).toBe(
      'https://dmglhbwurtxmepzdlyvl.storage.supabase.co/storage/v1/upload/resumable/sign',
    )
    expect(firstAuth.resumable?.token).toBe('tus-sig-token')
    expect(firstAuth.resumable?.chunkSizeBytes).toBe(6 * 1024 * 1024)
    expect(state.items.size).toBe(1)

    // 2. Retry same item via retryItemId -> reuses exact same D1 row (no duplicate!)
    const retryRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        body: JSON.stringify({
          ...session,
          retryItemId: firstAuth.itemId,
          contentType: 'file',
          blockOrder: 0,
          itemOrder: 0,
          filename: 'slides.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 8 * 1024 * 1024,
        }),
      }),
      env,
      mockCtx,
    )
    expect(retryRes.status).toBe(201)
    const retryAuth = (await retryRes.json()) as { itemId: string }
    expect(retryAuth.itemId).toBe(firstAuth.itemId)
    expect(state.items.size).toBe(1) // Zero duplicate D1 rows!
    expect(deletedKeys).toHaveLength(1) // Old partial object cleaned up!

    // 3. Remove pending item cleanly via /api/uploads/remove
    const removeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/remove', {
        method: 'POST',
        body: JSON.stringify({ ...session, itemId: firstAuth.itemId }),
      }),
      env,
      mockCtx,
    )
    expect(removeRes.status).toBe(200)
    expect(state.items.size).toBe(0)
    expect(deletedKeys).toHaveLength(2)
  })
})
