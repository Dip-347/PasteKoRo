import { errorJsonResponse } from '../lib/response'
import type { WorkerEnv } from '../types'
import { handleHealthCheck } from './health'

const PHASE_4_ENDPOINTS = [
  'POST /api/drops/init',
  'POST /api/uploads/create',
  'POST /api/uploads/complete',
  'POST /api/drops/finalize',
  'GET /api/drops/:code',
  'POST /api/download/:itemId',
  'POST /api/drops/:code/download-all',
] as const

function isPlannedApiPath(pathname: string): boolean {
  return (
    pathname === '/api/drops/init' ||
    pathname === '/api/uploads/create' ||
    pathname === '/api/uploads/complete' ||
    pathname === '/api/drops/finalize' ||
    /^\/api\/drops\/[^/]+$/.test(pathname) ||
    /^\/api\/drops\/[^/]+\/download-all$/.test(pathname) ||
    /^\/api\/download\/[^/]+$/.test(pathname)
  )
}

export async function routeRequest(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const url = new URL(request.url)
  const { pathname } = url
  const method = request.method.toUpperCase()

  if (method === 'GET' && (pathname === '/api/health' || pathname === '/health')) {
    return handleHealthCheck(env, allowedOrigin)
  }

  if (isPlannedApiPath(pathname)) {
    return errorJsonResponse(
      'NOT_IMPLEMENTED',
      `Endpoint reserved for PasteKoRo Phase 4–5 backend implementation (${PHASE_4_ENDPOINTS.length} planned API routes).`,
      501,
      allowedOrigin,
    )
  }

  return errorJsonResponse('NOT_FOUND', 'Route not found', 404, allowedOrigin)
}
