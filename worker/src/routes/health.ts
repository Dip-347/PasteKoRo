import { logEvent } from '../lib/logger'
import { jsonResponse } from '../lib/response'
import {
  checkBucketHealth,
  isSupabaseStorageConfigured,
} from '../lib/supabaseStorage'
import type { WorkerEnv } from '../types'

interface TableRow {
  name: string
}

const REQUIRED_TABLES = [
  'drops',
  'content_items',
  'upload_sessions',
  'rate_limits',
] as const

export async function handleHealthCheck(
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  let d1Status: 'ok' | 'error' = 'error'
  let migratedTables: string[] = []

  try {
    const ping = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>()
    const tablesResult = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('drops', 'content_items', 'upload_sessions', 'rate_limits') ORDER BY name",
    ).all<TableRow>()

    migratedTables = (tablesResult.results ?? []).map((row) => row.name)
    if (ping?.ok === 1) {
      d1Status = 'ok'
    }
  } catch (error) {
    logEvent('error', 'health.d1_check_failed', {
      message: error instanceof Error ? error.message : 'unknown_error',
    })
  }

  let storageStatus: 'ok' | 'pending_secret' | 'error' = 'pending_secret'
  let bucketPrivate: boolean | null = null

  if (isSupabaseStorageConfigured(env)) {
    try {
      const bucketCheck = await checkBucketHealth(env)
      if (bucketCheck.ok) {
        bucketPrivate = bucketCheck.bucket.public === false
        storageStatus = bucketPrivate ? 'ok' : 'error'
      } else {
        storageStatus = 'error'
        logEvent('error', 'health.supabase_storage_check_failed', {
          status: bucketCheck.status,
        })
      }
    } catch (error) {
      storageStatus = 'error'
      logEvent('error', 'health.supabase_storage_exception', {
        message: error instanceof Error ? error.message : 'unknown_error',
      })
    }
  }

  const schemaReady = REQUIRED_TABLES.every((table) =>
    migratedTables.includes(table),
  )

  const overallOk =
    d1Status === 'ok' &&
    schemaReady &&
    storageStatus !== 'error' &&
    Boolean(env.ACCESS_CODE_HMAC_SECRET)

  return jsonResponse(
    {
      ok: overallOk,
      service: 'pastekoro-api',
      environment: env.ENVIRONMENT ?? 'unknown',
      timestampUtc: new Date().toISOString(),
      limits: {
        maxFileSizeBytes: Number(env.MAX_FILE_SIZE_BYTES ?? '52428800'),
        maxDropSizeBytes: Number(env.MAX_DROP_SIZE_BYTES ?? '524288000'),
        globalStorageQuotaBytes: Number(
          env.GLOBAL_STORAGE_QUOTA_BYTES ?? '943718400',
        ),
        expirationDays: Number(env.DROP_EXPIRATION_DAYS ?? '7'),
      },
      bindings: {
        d1: {
          status: d1Status,
          schemaReady,
          tables: migratedTables,
        },
        storage: {
          provider: 'supabase-storage',
          status: storageStatus,
          bucketName: env.SUPABASE_STORAGE_BUCKET ?? 'pastekoro-storage',
          private: bucketPrivate,
        },
      },
      secretsConfigured: {
        accessCodeHmacSecret: Boolean(env.ACCESS_CODE_HMAC_SECRET),
        supabaseServiceRoleKey: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
      },
    },
    overallOk ? 200 : 503,
    allowedOrigin,
  )
}
