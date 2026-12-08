import { logEvent } from '../lib/logger'
import { jsonResponse } from '../lib/response'
import type { WorkerEnv } from '../types'

interface TableRow {
  name: string
}

const REQUIRED_TABLES = ['drops', 'content_items', 'upload_sessions'] as const

export async function handleHealthCheck(
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  let d1Status: 'ok' | 'error' = 'error'
  let migratedTables: string[] = []

  try {
    const ping = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>()
    const tablesResult = await env.DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('drops', 'content_items', 'upload_sessions') ORDER BY name",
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

  let r2Status: 'ok' | 'pending_activation' | 'error' = 'pending_activation'
  if (env.STORAGE) {
    try {
      await env.STORAGE.list({ limit: 1 })
      r2Status = 'ok'
    } catch (error) {
      r2Status = 'error'
      logEvent('error', 'health.r2_check_failed', {
        message: error instanceof Error ? error.message : 'unknown_error',
      })
    }
  }

  const schemaReady = REQUIRED_TABLES.every((table) =>
    migratedTables.includes(table),
  )

  const overallOk = d1Status === 'ok' && schemaReady && r2Status !== 'error'

  return jsonResponse(
    {
      ok: overallOk,
      service: 'pastekoro-api',
      environment: env.ENVIRONMENT ?? 'unknown',
      timestampUtc: new Date().toISOString(),
      bindings: {
        d1: {
          status: d1Status,
          schemaReady,
          tables: migratedTables,
        },
        r2: {
          status: r2Status,
          bucketName: env.R2_BUCKET_NAME ?? 'pastekoro-storage',
        },
      },
      secretsConfigured: {
        accessCodeHmacSecret: Boolean(env.ACCESS_CODE_HMAC_SECRET),
        r2S3Credentials: Boolean(
          env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY,
        ),
      },
    },
    overallOk ? 200 : 503,
    allowedOrigin,
  )
}
