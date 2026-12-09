import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../index'
import { inspectMagicBytes } from '../lib/fileInspector'
import {
  createUploadSessionToken,
  hashAccessCode,
  timingSafeEqualHex,
} from '../lib/security'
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

function createSecurityMockDb() {
  const drops = new Map<string, DropRow>()
  const items = new Map<string, ContentItemRow>()
  const sessions = new Map<string, UploadSessionRow>()
  const rateLimits = new Map<string, RateLimitRow>()

  function buildStatement(query: string, params: unknown[] = []) {
    return {
      bind(...nextParams: unknown[]) {
        return buildStatement(query, nextParams)
      },
      async first<T>() {
        if (query.includes('FROM rate_limits WHERE key = ?')) {
          return (rateLimits.get(String(params[0])) ?? null) as T
        }
        if (query.includes('FROM upload_sessions WHERE id = ? AND drop_id = ?')) {
          const s = sessions.get(String(params[0]))
          return (s && s.drop_id === String(params[1]) ? s : null) as T
        }
        if (query.includes('FROM drops WHERE id = ?')) {
          return (drops.get(String(params[0])) ?? null) as T
        }
        if (query.includes('FROM drops WHERE access_code_hash = ?')) {
          const hash = String(params[0])
          for (const d of drops.values()) {
            if (d.access_code_hash === hash) return d as T
          }
          return null
        }
        if (
          query.includes(
            "FROM content_items WHERE id = ? AND upload_status = 'uploaded'",
          )
        ) {
          const item = items.get(String(params[0]))
          return (item && item.upload_status === 'uploaded' ? item : null) as T
        }
        return null
      },
      async all<T>() {
        return { results: [] as T[] }
      },
      async run() {
        if (query.includes('INSERT INTO rate_limits')) {
          const [key, windowStart] = params as [string, number]
          rateLimits.set(key, {
            key,
            count: 1,
            window_start: windowStart,
            blocked_until: 0,
          })
        } else if (
          query.includes('UPDATE rate_limits SET count = ?, blocked_until = ?')
        ) {
          const [count, blockedUntil, key] = params as [number, number, string]
          const row = rateLimits.get(key)
          if (row) {
            row.count = count
            row.blocked_until = blockedUntil
          }
        } else if (
          query.includes('UPDATE rate_limits SET count = ? WHERE key = ?')
        ) {
          const [count, key] = params as [number, string]
          const row = rateLimits.get(key)
          if (row) row.count = count
        }
        return { success: true, meta: { changes: 1 } }
      },
    }
  }

  return {
    db: {
      prepare: (query: string) => buildStatement(query),
      batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
        const out = []
        for (const s of stmts) out.push(await s.run())
        return out
      },
    } as unknown as D1Database,
    drops,
    items,
    sessions,
    rateLimits,
  }
}

function createEnv(db: D1Database): WorkerEnv {
  return {
    DB: db,
    ENVIRONMENT: 'production',
    ALLOWED_ORIGINS: 'https://pastekoro.netlify.app',
    SUPABASE_URL: 'https://dmglhbwurtxmepzdlyvl.supabase.co',
    SUPABASE_STORAGE_BUCKET: 'pastekoro-storage',
    MAX_FILE_SIZE_BYTES: '52428800',
    MAX_DROP_SIZE_BYTES: '524288000',
    GLOBAL_STORAGE_QUOTA_BYTES: '943718400',
    DROP_EXPIRATION_DAYS: '7',
    ACCESS_CODE_HMAC_SECRET: 'phase7-security-test-secret',
    SUPABASE_SERVICE_ROLE_KEY: 'phase7-test-service-key',
  } as unknown as WorkerEnv
}

describe('Phase 7: Security Hardening & Abuse Protection', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('compares HMAC digests in constant time', () => {
    expect(timingSafeEqualHex('abcdef01', 'abcdef01')).toBe(true)
    expect(timingSafeEqualHex('abcdef01', 'abcdef02')).toBe(false)
    expect(timingSafeEqualHex('abcdef', 'abcdef01')).toBe(false)
    expect(timingSafeEqualHex('', '')).toBe(false)
  })

  it('blocks untrusted CORS origins on both preflight and API requests while allowing production origin', async () => {
    const { db } = createSecurityMockDb()
    const env = createEnv(db)

    const badPreflight = await worker.fetch(
      new Request('https://api.test/api/health', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      {} as ExecutionContext,
    )
    expect(badPreflight.status).toBe(403)
    expect(badPreflight.headers.get('Access-Control-Allow-Origin')).toBeNull()

    const badGet = await worker.fetch(
      new Request('https://api.test/api/drops/123456', {
        headers: { Origin: 'https://evil.example' },
      }),
      env,
      {} as ExecutionContext,
    )
    expect(badGet.status).toBe(403)

    const goodPreflight = await worker.fetch(
      new Request('https://api.test/api/drops/init', {
        method: 'OPTIONS',
        headers: { Origin: 'https://pastekoro.netlify.app' },
      }),
      env,
      {} as ExecutionContext,
    )
    expect(goodPreflight.status).toBe(204)
    expect(goodPreflight.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://pastekoro.netlify.app',
    )
    expect(goodPreflight.headers.get('X-Content-Type-Options')).toBe('nosniff')
  })

  it('enforces shared brute-force lockout across lookup, download-all, and item download endpoints', async () => {
    const { db, drops, items } = createSecurityMockDb()
    const env = createEnv(db)
    const ip = '198.51.100.42'

    const validHash = await hashAccessCode('654321', env.ACCESS_CODE_HMAC_SECRET!)
    drops.set('drop-1', {
      id: 'drop-1',
      access_code_hash: validHash,
      status: 'active',
      total_size_bytes: 50,
      item_count: 1,
      created_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 86400_000).toISOString(),
    })
    items.set('item-1', {
      id: 'item-1',
      drop_id: 'drop-1',
      content_type: 'file',
      block_order: 0,
      item_order: 0,
      title: null,
      object_key: 'drops/drop-1/file-1',
      original_filename: 'doc.pdf',
      stored_filename: 'item-1',
      mime_type: 'application/pdf',
      size_bytes: 50,
      upload_status: 'uploaded',
      created_at: new Date().toISOString(),
    })

    // Trigger 11 invalid guesses on /download-all (exceeding 10-guess lockout threshold)
    for (let i = 0; i < 11; i += 1) {
      await worker.fetch(
        new Request(`https://api.test/api/drops/00000${i % 9}/download-all`, {
          method: 'POST',
          headers: { 'CF-Connecting-IP': ip },
        }),
        env,
        {} as ExecutionContext,
      )
    }

    // Now ALL three access-code endpoints must return 429 RATE_LIMITED with Retry-After!
    const lockedLookup = await worker.fetch(
      new Request('https://api.test/api/drops/654321', {
        headers: { 'CF-Connecting-IP': ip },
      }),
      env,
      {} as ExecutionContext,
    )
    expect(lockedLookup.status).toBe(429)
    expect(lockedLookup.headers.get('Retry-After')).toBeTruthy()

    const lockedDownloadAll = await worker.fetch(
      new Request('https://api.test/api/drops/654321/download-all', {
        method: 'POST',
        headers: { 'CF-Connecting-IP': ip },
      }),
      env,
      {} as ExecutionContext,
    )
    expect(lockedDownloadAll.status).toBe(429)

    const lockedItemDownload = await worker.fetch(
      new Request('https://api.test/api/download/item-1', {
        method: 'POST',
        headers: {
          'CF-Connecting-IP': ip,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ accessCode: '654321', mode: 'download' }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(lockedItemDownload.status).toBe(429)
  })

  it('rejects oversized JSON request payloads, cross-Drop tokens, expired sessions, and aborting finalized Drops', async () => {
    const { db, drops, sessions } = createSecurityMockDb()
    const env = createEnv(db)
    const now = Date.now()

    // 1. Oversized metadata JSON body (> 256 KB) -> 413 PAYLOAD_TOO_LARGE
    const hugeBody = JSON.stringify({ padding: 'x'.repeat(300_000) })
    const hugeRes = await worker.fetch(
      new Request('https://api.test/api/drops/finalize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: hugeBody,
      }),
      env,
      {} as ExecutionContext,
    )
    expect(hugeRes.status).toBe(413)

    // 2. Cross-Drop token misuse -> 403 FORBIDDEN
    const dropAToken = await createUploadSessionToken(
      'drop-A',
      'sess-A',
      env.ACCESS_CODE_HMAC_SECRET!,
    )
    const crossDropRes = await worker.fetch(
      new Request('https://api.test/api/uploads/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({
          dropId: 'drop-B',
          uploadSessionId: 'sess-A',
          sessionToken: dropAToken,
          contentType: 'text',
          blockOrder: 0,
          itemOrder: 0,
          textContent: 'stolen session attempt',
        }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(crossDropRes.status).toBe(403)

    // 3. Expired upload session -> 410 SESSION_EXPIRED
    drops.set('drop-exp-sess', {
      id: 'drop-exp-sess',
      access_code_hash: 'pending:drop-exp-sess',
      status: 'pending',
      total_size_bytes: 0,
      item_count: 0,
      created_at: new Date(now - 3 * 3600_000).toISOString(),
      expires_at: new Date(now + 7 * 86400_000).toISOString(),
    })
    sessions.set('sess-old', {
      id: 'sess-old',
      drop_id: 'drop-exp-sess',
      status: 'uploading',
      created_at: new Date(now - 3 * 3600_000).toISOString(),
      expires_at: new Date(now - 3600_000).toISOString(),
    })
    const expiredSessToken = await createUploadSessionToken(
      'drop-exp-sess',
      'sess-old',
      env.ACCESS_CODE_HMAC_SECRET!,
    )
    const expSessRes = await worker.fetch(
      new Request('https://api.test/api/uploads/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({
          dropId: 'drop-exp-sess',
          uploadSessionId: 'sess-old',
          sessionToken: expiredSessToken,
          contentType: 'text',
          blockOrder: 0,
          itemOrder: 0,
          textContent: 'late upload',
        }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(expSessRes.status).toBe(410)

    // 4. Attempting to abort an already finalized (active) Drop -> 409/410 rejected
    drops.set('drop-active', {
      id: 'drop-active',
      access_code_hash: 'some-hash',
      status: 'active',
      total_size_bytes: 100,
      item_count: 1,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 7 * 86400_000).toISOString(),
    })
    sessions.set('sess-active-drop', {
      id: 'sess-active-drop',
      drop_id: 'drop-active',
      status: 'uploading',
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 3600_000).toISOString(),
    })
    const activeToken = await createUploadSessionToken(
      'drop-active',
      'sess-active-drop',
      env.ACCESS_CODE_HMAC_SECRET!,
    )
    const abortActiveRes = await worker.fetch(
      new Request('https://api.test/api/drops/abort', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.77',
        },
        body: JSON.stringify({
          dropId: 'drop-active',
          uploadSessionId: 'sess-active-drop',
          sessionToken: activeToken,
        }),
      }),
      env,
      {} as ExecutionContext,
    )
    expect(abortActiveRes.status).toBe(409)
  })

  it('neutralizes BOM-prefixed HTML/SVG payloads and rejects binary NUL bytes disguised as text/plain', () => {
    // UTF-8 BOM + <script> disguised as notes.txt
    const bomScript = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode('<script>alert(1)</script>'),
    ])
    const resScript = inspectMagicBytes(bomScript, 'notes.txt', 'text/plain')
    expect(resScript.isActiveWebContent).toBe(true)
    expect(resScript.detectedMimeType).toBe('application/octet-stream')

    // Comment-padded SVG disguised as picture.txt
    const paddedSvg = new TextEncoder().encode(
      '<!-- harmless comment padding -->\n<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
    )
    const resSvg = inspectMagicBytes(paddedSvg, 'picture.txt', 'text/plain')
    expect(resSvg.isActiveWebContent).toBe(true)
    expect(resSvg.detectedMimeType).toBe('application/octet-stream')

    // Binary bytes containing NUL disguised as .txt
    const binaryAsTxt = new Uint8Array([0x48, 0x65, 0x00, 0x6c, 0x6f])
    const resBinary = inspectMagicBytes(binaryAsTxt, 'fake.txt', 'text/plain')
    expect(resBinary.detectedMimeType).toBeNull()
  })
})
