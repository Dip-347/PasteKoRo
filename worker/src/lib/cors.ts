import type { WorkerEnv } from '../types'

const ALLOWED_METHODS = 'GET, POST, OPTIONS'
const ALLOWED_HEADERS = 'Content-Type'

export function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0 && origin !== '*')
}

export function resolveAllowedOrigin(
  request: Request,
  env: Pick<WorkerEnv, 'ALLOWED_ORIGINS'>,
): string | null {
  const origin = request.headers.get('Origin')
  if (!origin) return null

  const allowed = parseAllowedOrigins(env.ALLOWED_ORIGINS)
  return allowed.includes(origin) ? origin : null
}

export function buildCorsHeaders(allowedOrigin: string | null): Headers {
  const headers = new Headers()
  headers.set('Vary', 'Origin')

  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin)
    headers.set('Access-Control-Allow-Methods', ALLOWED_METHODS)
    headers.set('Access-Control-Allow-Headers', ALLOWED_HEADERS)
    headers.set('Access-Control-Max-Age', '3600')
  }

  return headers
}

export function handleCorsPreflight(
  request: Request,
  env: Pick<WorkerEnv, 'ALLOWED_ORIGINS'>,
): Response {
  const origin = request.headers.get('Origin')
  const allowedOrigin = resolveAllowedOrigin(request, env)

  if (origin && !allowedOrigin) {
    return new Response(null, {
      status: 403,
      headers: {
        Vary: 'Origin',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  }

  const headers = buildCorsHeaders(allowedOrigin)
  headers.set('X-Content-Type-Options', 'nosniff')
  return new Response(null, { status: 204, headers })
}
