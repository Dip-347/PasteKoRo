import { errorJsonResponse } from '../lib/response'
import type { WorkerEnv } from '../types'
import {
  handleAbortPendingDrop,
  handleCompleteUpload,
  handleCreateUpload,
  handleDownloadAll,
  handleDownloadItem,
  handleFinalizeDrop,
  handleGetDropByCode,
  handleInitDrop,
  handleRemovePendingItem,
} from './drops'
import { handleHealthCheck } from './health'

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

  if (method === 'POST' && pathname === '/api/drops/init') {
    return handleInitDrop(request, env, allowedOrigin)
  }

  if (method === 'POST' && pathname === '/api/uploads/create') {
    return handleCreateUpload(request, env, allowedOrigin)
  }

  if (method === 'POST' && pathname === '/api/uploads/complete') {
    return handleCompleteUpload(request, env, allowedOrigin)
  }

  if (method === 'POST' && pathname === '/api/uploads/remove') {
    return handleRemovePendingItem(request, env, allowedOrigin)
  }

  if (method === 'POST' && pathname === '/api/drops/finalize') {
    return handleFinalizeDrop(request, env, allowedOrigin)
  }

  if (method === 'POST' && pathname === '/api/drops/abort') {
    return handleAbortPendingDrop(request, env, allowedOrigin)
  }

  const downloadAllMatch = pathname.match(/^\/api\/drops\/([^/]+)\/download-all$/)
  if (method === 'POST' && downloadAllMatch) {
    return handleDownloadAll(
      request,
      decodeURIComponent(downloadAllMatch[1]),
      env,
      allowedOrigin,
    )
  }

  const dropMatch = pathname.match(/^\/api\/drops\/([^/]+)$/)
  if (method === 'GET' && dropMatch) {
    return handleGetDropByCode(
      request,
      decodeURIComponent(dropMatch[1]),
      env,
      allowedOrigin,
    )
  }

  const itemDownloadMatch = pathname.match(/^\/api\/download\/([^/]+)$/)
  if (method === 'POST' && itemDownloadMatch) {
    return handleDownloadItem(
      request,
      decodeURIComponent(itemDownloadMatch[1]),
      env,
      allowedOrigin,
    )
  }

  return errorJsonResponse('NOT_FOUND', 'Route not found', 404, allowedOrigin)
}
