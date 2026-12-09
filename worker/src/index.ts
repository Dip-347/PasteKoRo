import { runScheduledCleanup } from './lib/cleanup'
import { handleCorsPreflight, resolveAllowedOrigin } from './lib/cors'
import { logEvent } from './lib/logger'
import { errorJsonResponse } from './lib/response'
import { routeRequest } from './routes/router'
import type { WorkerEnv } from './types'

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    _ctx: ExecutionContext,
  ): Promise<Response> {
    void _ctx

    if (request.method.toUpperCase() === 'OPTIONS') {
      return handleCorsPreflight(request, env)
    }

    const origin = request.headers.get('Origin')
    const allowedOrigin = resolveAllowedOrigin(request, env)

    if (origin && !allowedOrigin) {
      return errorJsonResponse(
        'CORS_FORBIDDEN',
        'Origin is not permitted by PasteKoRo API policy.',
        403,
        null,
      )
    }

    try {
      return await routeRequest(request, env, allowedOrigin)
    } catch (error) {
      logEvent('error', 'worker.unhandled_exception', {
        method: request.method,
        message: error instanceof Error ? error.message : 'unknown_error',
      })
      return errorJsonResponse(
        'INTERNAL_ERROR',
        'Something went wrong. Try again',
        500,
        allowedOrigin,
      )
    }
  },

  async scheduled(
    controller: ScheduledController,
    env: WorkerEnv,
    _ctx: ExecutionContext,
  ): Promise<void> {
    void _ctx
    try {
      await runScheduledCleanup(env, {
        trigger: controller.cron || 'scheduled',
      })
    } catch (error) {
      logEvent('error', 'cleanup.scheduled_unhandled_exception', {
        cron: controller.cron || 'scheduled',
        message: error instanceof Error ? error.message : 'unknown_error',
      })
    }
  },
} satisfies ExportedHandler<WorkerEnv>
