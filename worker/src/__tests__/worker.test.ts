import { describe, expect, it } from 'vitest'
import worker from '../index'
import type { WorkerEnv } from '../types'

function createMockEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
  const mockDb = {
    prepare(query: string) {
      return {
        async first<T>() {
          if (query.includes('SELECT 1')) {
            return { ok: 1 } as T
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
          return { results: [] as T[] }
        },
      }
    },
  } as unknown as D1Database

  return {
    DB: mockDb,
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'https://pastekoro.netlify.app,http://localhost:5173',
    MAX_FILE_SIZE_BYTES: '104857600',
    MAX_DROP_SIZE_BYTES: '524288000',
    DROP_EXPIRATION_DAYS: '7',
    R2_BUCKET_NAME: 'pastekoro-storage',
    ...overrides,
  } as WorkerEnv
}

const mockCtx = {
  waitUntil: () => {},
  passThroughOnException: () => {},
  props: {},
} as unknown as ExecutionContext

describe('pastekoro-api Worker (Phase 3)', () => {
  it('returns 200 on GET /api/health with verified D1 tables and honest R2 status', async () => {
    const env = createMockEnv({ ACCESS_CODE_HMAC_SECRET: 'test-secret' })
    const req = new Request('https://pastekoro-api.example/api/health', {
      headers: { Origin: 'https://pastekoro.netlify.app' },
    })

    const res = await worker.fetch(req, env, mockCtx)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://pastekoro.netlify.app',
    )
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')

    const body = (await res.json()) as {
      ok: boolean
      service: string
      bindings: {
        d1: { status: string; schemaReady: boolean; tables: string[] }
        r2: { status: string }
      }
      secretsConfigured: {
        accessCodeHmacSecret: boolean
        r2S3Credentials: boolean
      }
    }

    expect(body.ok).toBe(true)
    expect(body.service).toBe('pastekoro-api')
    expect(body.bindings.d1.status).toBe('ok')
    expect(body.bindings.d1.schemaReady).toBe(true)
    expect(body.bindings.d1.tables).toEqual([
      'content_items',
      'drops',
      'upload_sessions',
    ])
    expect(body.bindings.r2.status).toBe('pending_activation')
    expect(body.secretsConfigured.accessCodeHmacSecret).toBe(true)
    expect(body.secretsConfigured.r2S3Credentials).toBe(false)
  })

  it('blocks unauthorized CORS origins instead of returning wildcard *', async () => {
    const env = createMockEnv()
    const req = new Request('https://pastekoro-api.example/api/health', {
      headers: { Origin: 'https://evil.example' },
    })

    const res = await worker.fetch(req, env, mockCtx)
    expect(res.status).toBe(403)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('handles valid OPTIONS preflight for allowed origins', async () => {
    const env = createMockEnv()
    const req = new Request('https://pastekoro-api.example/api/health', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    })

    const res = await worker.fetch(req, env, mockCtx)
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(
      'http://localhost:5173',
    )
  })

  it('returns 501 for reserved Phase 4 API routes and 404 for unknown paths', async () => {
    const env = createMockEnv()

    const reservedRes = await worker.fetch(
      new Request('https://pastekoro-api.example/api/drops/init', {
        method: 'POST',
      }),
      env,
      mockCtx,
    )
    expect(reservedRes.status).toBe(501)

    const unknownRes = await worker.fetch(
      new Request('https://pastekoro-api.example/unknown'),
      env,
      mockCtx,
    )
    expect(unknownRes.status).toBe(404)
  })
})
