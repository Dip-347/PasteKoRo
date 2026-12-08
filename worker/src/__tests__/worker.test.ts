import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { deleteDropAndStorageObjects } from '../lib/cleanup'
import { hashAccessCode } from '../lib/security'
import type { ContentItemRow, DropRow, UploadSessionRow, WorkerEnv } from '../types'

interface InMemoryDbState {
  drops: Map<string, DropRow>
  items: Map<string, ContentItemRow>
  sessions: Map<string, UploadSessionRow>
}

function createInMemoryD1(): { db: D1Database; state: InMemoryDbState } {
  const state: InMemoryDbState = {
    drops: new Map(),
    items: new Map(),
    sessions: new Map(),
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
        if (query.includes('SUM(total_size_bytes)')) {
          let total = 0
          for (const d of state.drops.values()) {
            if (d.status === 'active' || d.status === 'pending') {
              total += d.total_size_bytes
            }
          }
          return { total } as T
        }
        if (query.includes('SUM(size_bytes)')) {
          const dropId = String(params[0])
          let total = 0
          for (const item of state.items.values()) {
            if (item.drop_id !== dropId) continue
            if (query.includes('id != ?') && item.id === String(params[1])) continue
            if (query.includes("upload_status = 'uploaded'") && item.upload_status !== 'uploaded') continue
            if (query.includes("upload_status != 'failed'") && item.upload_status === 'failed') continue
            total += item.size_bytes
          }
          return { total } as T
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
        if (query.startsWith('INSERT INTO drops')) {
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
        } else if (query.includes("UPDATE content_items SET upload_status = 'uploaded'")) {
          const [sizeBytes, id] = params as [number, string]
          const item = state.items.get(id)
          if (item) {
            item.upload_status = 'uploaded'
            item.size_bytes = sizeBytes
          }
        } else if (query.includes("UPDATE content_items SET upload_status = 'failed'")) {
          const item = state.items.get(String(params[0]))
          if (item) item.upload_status = 'failed'
        } else if (query.includes('UPDATE drops') && query.includes("status = 'active'")) {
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
          if (drop) drop.status = 'expired'
        } else if (query.includes("UPDATE drops SET status = 'deleting'")) {
          const drop = state.drops.get(String(params[0]))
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
    MAX_DROP_SIZE_BYTES: '209715200',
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

describe('pastekoro-api Worker with Supabase Storage + D1', () => {
  it('verifies D1 + private Supabase Storage bucket on GET /api/health', async () => {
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
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://pastekoro.netlify.app',
    )

    const body = (await res.json()) as {
      ok: boolean
      bindings: {
        d1: { status: string; schemaReady: boolean }
        storage: { provider: string; status: string; private: boolean }
      }
    }
    expect(body.ok).toBe(true)
    expect(body.bindings.d1.status).toBe('ok')
    expect(body.bindings.storage.provider).toBe('supabase-storage')
    expect(body.bindings.storage.status).toBe('ok')
    expect(body.bindings.storage.private).toBe(true)
  })

  it('rejects unauthorized CORS origins with 403', async () => {
    const { db } = createInMemoryD1()
    const env = createEnv(db)

    const res = await worker.fetch(
      new Request('https://pastekoro-api.example/api/health', {
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      mockCtx,
    )
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('executes full Drop lifecycle (text + file), blocks cross-drop access, enforces expiry, and deletes cleanly', async () => {
    const { db, state } = createInMemoryD1()
    const env = createEnv(db)
    const storageObjects = new Map<string, { body: string; contentType: string }>()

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
          const bodyText =
            typeof init?.body === 'string'
              ? init.body
              : new TextDecoder().decode(init?.body as Uint8Array)
          storageObjects.set(objectPath, {
            body: bodyText,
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
              'Content-Length': String(new TextEncoder().encode(found.body).byteLength),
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

    // 1. Init Drop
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

    // 2. Upload text block
    const textRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...initData,
          contentType: 'text',
          blockOrder: 0,
          itemOrder: 0,
          title: 'Lab Notes',
          textContent: 'Hello Supabase Storage!',
        }),
      }),
      env,
      mockCtx,
    )
    expect(textRes.status).toBe(201)

    // 3. Reject unauthorized session token trying to upload to this Drop
    const unauthRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dropId: initData.dropId,
          uploadSessionId: initData.uploadSessionId,
          sessionToken: 'deadbeef',
          contentType: 'file',
          blockOrder: 1,
          itemOrder: 0,
          filename: 'hack.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 100,
        }),
      }),
      env,
      mockCtx,
    )
    expect(unauthRes.status).toBe(403)

    // 4. Reject video file & >50MB file
    const videoRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...initData,
          contentType: 'file',
          blockOrder: 1,
          itemOrder: 0,
          filename: 'movie.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 1024,
        }),
      }),
      env,
      mockCtx,
    )
    expect(videoRes.status).toBe(400)

    const hugeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...initData,
          contentType: 'file',
          blockOrder: 1,
          itemOrder: 0,
          filename: 'huge.zip',
          mimeType: 'application/zip',
          sizeBytes: 60 * 1024 * 1024,
        }),
      }),
      env,
      mockCtx,
    )
    expect(hugeRes.status).toBe(413)

    // 5. Authorize regular file upload, simulate direct browser PUT, and complete upload
    const fileAuthRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...initData,
          contentType: 'file',
          blockOrder: 1,
          itemOrder: 0,
          filename: 'assignment.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 12,
        }),
      }),
      env,
      mockCtx,
    )
    expect(fileAuthRes.status).toBe(201)
    const fileAuth = (await fileAuthRes.json()) as { itemId: string; uploadUrl: string }
    expect(fileAuth.uploadUrl).toContain('signed-up-tok')

    const createdItem = state.items.get(fileAuth.itemId)!
    storageObjects.set(createdItem.object_key, {
      body: '%PDF-1.4-ok!',
      contentType: 'application/pdf',
    })

    const completeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/uploads/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...initData, itemId: fileAuth.itemId }),
      }),
      env,
      mockCtx,
    )
    expect(completeRes.status).toBe(200)

    // 6. Finalize Drop -> receives 6-digit code & stores HMAC (never plaintext!)
    const finalizeRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/finalize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(initData),
      }),
      env,
      mockCtx,
    )
    expect(finalizeRes.status).toBe(200)
    const finalized = (await finalizeRes.json()) as {
      dropId: string
      accessCode: string
      itemCount: number
    }
    expect(finalized.accessCode).toMatch(/^\d{6}$/)
    expect(finalized.itemCount).toBe(2)

    const storedDrop = state.drops.get(finalized.dropId)!
    expect(storedDrop.access_code_hash).not.toBe(finalized.accessCode)
    expect(storedDrop.access_code_hash).toBe(
      await hashAccessCode(finalized.accessCode, env.ACCESS_CODE_HMAC_SECRET!),
    )

    // 7. Retrieve Drop by 6-digit code
    const getRes = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/drops/${finalized.accessCode}`),
      env,
      mockCtx,
    )
    expect(getRes.status).toBe(200)
    const retrieved = (await getRes.json()) as {
      items: Array<{ id: string; contentType: string; textContent?: string }>
    }
    expect(retrieved.items).toHaveLength(2)
    expect(retrieved.items[0].textContent).toBe('Hello Supabase Storage!')
    expect(retrieved.items[1].id).toBe(fileAuth.itemId)

    // 8. Download authorization requires matching access code
    const wrongCodeDl = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/download/${fileAuth.itemId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: '000000' }),
      }),
      env,
      mockCtx,
    )
    expect(wrongCodeDl.status).toBe(403)

    const validDl = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/download/${fileAuth.itemId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accessCode: finalized.accessCode }),
      }),
      env,
      mockCtx,
    )
    expect(validDl.status).toBe(200)
    const dlData = (await validDl.json()) as { downloadUrl: string }
    expect(dlData.downloadUrl).toContain('signed-dl-tok')
    expect(dlData.downloadUrl).toContain('download=assignment.pdf')

    // 9. Expired Drop returns 410 immediately
    storedDrop.expires_at = new Date(Date.now() - 5000).toISOString()
    const expiredRes = await worker.fetch(
      new Request(`https://pastekoro-api.example/api/drops/${finalized.accessCode}`),
      env,
      mockCtx,
    )
    expect(expiredRes.status).toBe(410)

    // 10. Deletion cleans up Supabase Storage objects AND D1 rows
    expect(storageObjects.size).toBe(2)
    const cleanup = await deleteDropAndStorageObjects(env, finalized.dropId)
    expect(cleanup.dbDeleted).toBe(true)
    expect(cleanup.deletedObjects).toBe(2)
    expect(storageObjects.size).toBe(0)
    expect(state.drops.size).toBe(0)
    expect(state.items.size).toBe(0)
  })
})
