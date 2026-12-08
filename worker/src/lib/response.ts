import { buildCorsHeaders } from './cors'

export function jsonResponse(
  body: unknown,
  status: number,
  allowedOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = buildCorsHeaders(allowedOrigin)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Content-Type-Options', 'nosniff')

  if (extraHeaders) {
    for (const [key, value] of Object.entries(extraHeaders)) {
      headers.set(key, value)
    }
  }

  return new Response(JSON.stringify(body), {
    status,
    headers,
  })
}

export function errorJsonResponse(
  code: string,
  message: string,
  status: number,
  allowedOrigin: string | null,
  extraHeaders?: Record<string, string>,
): Response {
  return jsonResponse(
    {
      ok: false,
      error: { code, message },
    },
    status,
    allowedOrigin,
    extraHeaders,
  )
}
