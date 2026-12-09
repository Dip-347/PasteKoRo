import { deleteDropAndStorageObjects } from '../lib/cleanup'
import {
  calculateDropLifetime,
  clampSignedUrlTtlSeconds,
  isTimestampExpired,
} from '../lib/expiration'
import { inspectMagicBytes } from '../lib/fileInspector'
import { logEvent } from '../lib/logger'
import {
  checkFailedLookupLockout,
  enforceRateLimit,
  recordFailedLookup,
} from '../lib/rateLimit'
import { errorJsonResponse, jsonResponse } from '../lib/response'
import {
  buildRandomObjectKey,
  createUploadSessionToken,
  generateSecure6DigitCode,
  hashAccessCode,
  isBlockedVideoFile,
  isSafePreviewMimeType,
  isValid6DigitCode,
  sanitizeContentType,
  sanitizeFilename,
  timingSafeEqualHex,
  verifyUploadSessionToken,
} from '../lib/security'
import {
  createSignedDownloadUrl,
  createSignedUploadUrl,
  deleteObjects,
  downloadObjectText,
  getResumableUploadEndpoint,
  headObject,
  isSupabaseStorageConfigured,
  readObjectHeaderBytes,
  uploadObjectDirect,
} from '../lib/supabaseStorage'
import type {
  ContentItemRow,
  DropRow,
  UploadSessionRow,
  WorkerEnv,
} from '../types'

const UPLOAD_SESSION_TTL_MS = 2 * 60 * 60 * 1000 // 2 hours
const IMAGE_PREVIEW_SIGNED_TTL_SECONDS = 300 // 5 minutes
const DOWNLOAD_SIGNED_TTL_SECONDS = 120 // 2 minutes
const MAX_CODE_COLLISION_RETRIES = 10
const MAX_BLOCKS_PER_DROP = 50
const MAX_ITEMS_PER_DROP = 100
const MAX_TEXT_BLOCK_BYTES = 5 * 1024 * 1024 // 5 MB UTF-8 per text block
const RESUMABLE_THRESHOLD_BYTES = 6 * 1024 * 1024 // 6 MB (Supabase TUS chunk size)
const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024

function getLimits(env: WorkerEnv) {
  return {
    maxFileSizeBytes: Number(env.MAX_FILE_SIZE_BYTES ?? '52428800'), // 50 MB (Supabase Free cap)
    maxDropSizeBytes: Number(env.MAX_DROP_SIZE_BYTES ?? '524288000'), // 500 MB
    globalStorageQuotaBytes: Number(
      env.GLOBAL_STORAGE_QUOTA_BYTES ?? '943718400',
    ), // 900 MB safety cap
    expirationDays: Number(env.DROP_EXPIRATION_DAYS ?? '7'),
  }
}

async function getGlobalUsedBytes(
  env: WorkerEnv,
  excludeItemId?: string,
): Promise<number> {
  const activeDropsRow = await env.DB.prepare(
    "SELECT COALESCE(SUM(total_size_bytes), 0) AS total FROM drops WHERE status IN ('active', 'expired', 'deleting')",
  ).first<{ total: number }>()

  const pendingItemsRow = excludeItemId
    ? await env.DB.prepare(
        `SELECT COALESCE(SUM(ci.size_bytes), 0) AS total
         FROM content_items ci
         JOIN drops d ON d.id = ci.drop_id
         WHERE d.status = 'pending' AND ci.upload_status != 'failed' AND ci.id != ?`,
      )
        .bind(excludeItemId)
        .first<{ total: number }>()
    : await env.DB.prepare(
        `SELECT COALESCE(SUM(ci.size_bytes), 0) AS total
         FROM content_items ci
         JOIN drops d ON d.id = ci.drop_id
         WHERE d.status = 'pending' AND ci.upload_status != 'failed'`,
      ).first<{ total: number }>()

  return (activeDropsRow?.total ?? 0) + (pendingItemsRow?.total ?? 0)
}

const MAX_STANDARD_JSON_BODY_BYTES = 256 * 1024 // 256 KB cap for metadata JSON bodies
const MAX_UPLOAD_CREATE_JSON_BODY_BYTES = 6 * 1024 * 1024 // 6 MB cap (supports 5 MB UTF-8 text + JSON escaping)

type ParsedJsonResult<T> =
  | { ok: true; data: T }
  | { ok: false; tooLarge: boolean }

async function parseJsonBody<T>(
  request: Request,
  maxBytes: number = MAX_STANDARD_JSON_BODY_BYTES,
): Promise<ParsedJsonResult<T>> {
  const declaredLen = Number(request.headers.get('Content-Length') ?? '0')
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    return { ok: false, tooLarge: true }
  }

  try {
    const raw = await request.text()
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      return { ok: false, tooLarge: true }
    }
    if (!raw.trim()) {
      return { ok: false, tooLarge: false }
    }
    return { ok: true, data: JSON.parse(raw) as T }
  } catch {
    return { ok: false, tooLarge: false }
  }
}

function requireBackendSecrets(
  env: WorkerEnv,
  allowedOrigin: string | null,
): Response | null {
  if (!env.ACCESS_CODE_HMAC_SECRET) {
    return errorJsonResponse(
      'SERVICE_UNAVAILABLE',
      'Service security configuration is incomplete. Try again later.',
      503,
      allowedOrigin,
    )
  }
  if (!isSupabaseStorageConfigured(env)) {
    return errorJsonResponse(
      'STORAGE_UNAVAILABLE',
      'File storage service is not configured yet. Try again later.',
      503,
      allowedOrigin,
    )
  }
  return null
}

async function verifyActiveUploadSession(
  env: WorkerEnv,
  dropId: string,
  uploadSessionId: string,
  sessionToken: string,
): Promise<
  | { ok: true; drop: DropRow; session: UploadSessionRow }
  | { ok: false; status: number; code: string; message: string }
> {
  if (!dropId || !uploadSessionId || !sessionToken) {
    return {
      ok: false,
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Missing upload session authorization.',
    }
  }

  const secret = env.ACCESS_CODE_HMAC_SECRET ?? ''
  const validToken = await verifyUploadSessionToken(
    dropId,
    uploadSessionId,
    sessionToken,
    secret,
  )
  if (!validToken) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      message: 'Invalid upload session authorization.',
    }
  }

  const session = await env.DB.prepare(
    'SELECT id, drop_id, status, created_at, expires_at FROM upload_sessions WHERE id = ? AND drop_id = ?',
  )
    .bind(uploadSessionId, dropId)
    .first<UploadSessionRow>()

  if (!session) {
    return {
      ok: false,
      status: 404,
      code: 'SESSION_NOT_FOUND',
      message: 'Upload session not found.',
    }
  }

  if (
    session.status === 'completed' ||
    session.status === 'failed' ||
    isTimestampExpired(session.expires_at)
  ) {
    return {
      ok: false,
      status: 410,
      code: 'SESSION_EXPIRED',
      message: 'Upload session is no longer active. Please start a new Drop.',
    }
  }

  const drop = await env.DB.prepare(
    'SELECT id, access_code_hash, status, total_size_bytes, item_count, created_at, expires_at FROM drops WHERE id = ?',
  )
    .bind(dropId)
    .first<DropRow>()

  if (!drop || drop.status !== 'pending') {
    return {
      ok: false,
      status: 409,
      code: 'DROP_NOT_PENDING',
      message: 'This Drop can no longer be modified.',
    }
  }

  return { ok: true, drop, session }
}

/**
 * POST /api/drops/init
 */
export async function handleInitDrop(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'init', {
    limit: 20,
    windowMs: 10 * 60 * 1000,
    cooldownMs: 5 * 60 * 1000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many Drop creation attempts. Please wait a few minutes and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const limits = getLimits(env)
  const globalUsed = await getGlobalUsedBytes(env)
  if (globalUsed >= limits.globalStorageQuotaBytes) {
    return errorJsonResponse(
      'STORAGE_QUOTA_REACHED',
      'Temporary storage capacity is currently full. Please try again later.',
      503,
      allowedOrigin,
    )
  }

  const dropId = crypto.randomUUID()
  const uploadSessionId = crypto.randomUUID()
  const nowMs = Date.now()
  const { createdAt, expiresAt: placeholderDropExpiresAt } =
    calculateDropLifetime(nowMs, limits.expirationDays)
  const sessionExpiresAt = new Date(nowMs + UPLOAD_SESSION_TTL_MS).toISOString()
  const pendingHash = `pending:${dropId}`

  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO drops (id, access_code_hash, status, total_size_bytes, item_count, created_at, expires_at) VALUES (?, ?, ?, 0, 0, ?, ?)',
    ).bind(dropId, pendingHash, 'pending', createdAt, placeholderDropExpiresAt),
    env.DB.prepare(
      'INSERT INTO upload_sessions (id, drop_id, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).bind(uploadSessionId, dropId, 'pending', createdAt, sessionExpiresAt),
  ])

  const sessionToken = await createUploadSessionToken(
    dropId,
    uploadSessionId,
    env.ACCESS_CODE_HMAC_SECRET!,
  )

  logEvent('info', 'drop.initialized', { dropId })

  return jsonResponse(
    {
      dropId,
      uploadSessionId,
      sessionToken,
      expiresAt: sessionExpiresAt,
      limits: {
        maxFileSizeBytes: limits.maxFileSizeBytes,
        maxDropSizeBytes: limits.maxDropSizeBytes,
        availableGlobalBytes: Math.max(
          0,
          limits.globalStorageQuotaBytes - globalUsed,
        ),
        resumableThresholdBytes: RESUMABLE_THRESHOLD_BYTES,
      },
    },
    201,
    allowedOrigin,
  )
}

interface CreateUploadBody {
  dropId?: string
  uploadSessionId?: string
  sessionToken?: string
  retryItemId?: string
  contentType?: 'text' | 'image' | 'file'
  blockOrder?: number
  itemOrder?: number
  title?: string
  textContent?: string
  filename?: string
  mimeType?: string
  sizeBytes?: number
}

/**
 * POST /api/uploads/create
 * - Supports idempotent retries via `retryItemId` (reuses the same D1 item row
 *   so retrying a failed upload never creates duplicate D1 records or items).
 * - For text blocks: stores UTF-8 content directly in private Supabase Storage.
 * - For image/file items: validates 50 MB per-file, 500 MB per-Drop, and 900 MB
 *   global safety quota, and returns restricted signed upload authorization
 *   (ordinary signed PUT for < 6 MB, TUS resumable signed token for >= 6 MB).
 */
export async function handleCreateUpload(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'upload_create', {
    limit: 120,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many upload authorization requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<CreateUploadBody>(
    request,
    MAX_UPLOAD_CREATE_JSON_BODY_BYTES,
  )
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data

  const sessionCheck = await verifyActiveUploadSession(
    env,
    body.dropId ?? '',
    body.uploadSessionId ?? '',
    body.sessionToken ?? '',
  )
  if (!sessionCheck.ok) {
    return errorJsonResponse(
      sessionCheck.code,
      sessionCheck.message,
      sessionCheck.status,
      allowedOrigin,
    )
  }

  const contentType = body.contentType
  if (contentType !== 'text' && contentType !== 'image' && contentType !== 'file') {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'contentType must be text, image, or file.',
      400,
      allowedOrigin,
    )
  }

  const blockOrder = Number(body.blockOrder)
  const itemOrder = Number(body.itemOrder)
  if (
    !Number.isInteger(blockOrder) ||
    blockOrder < 0 ||
    blockOrder >= MAX_BLOCKS_PER_DROP ||
    !Number.isInteger(itemOrder) ||
    itemOrder < 0 ||
    itemOrder >= MAX_ITEMS_PER_DROP
  ) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      `blockOrder must be 0–${MAX_BLOCKS_PER_DROP - 1} and itemOrder must be 0–${MAX_ITEMS_PER_DROP - 1}.`,
      400,
      allowedOrigin,
    )
  }

  // If retrying an existing pending/failed item, verify ownership and clean up old partial object
  let existingRetryItem: ContentItemRow | null = null
  if (typeof body.retryItemId === 'string' && body.retryItemId.trim().length > 0) {
    existingRetryItem = await env.DB.prepare(
      'SELECT * FROM content_items WHERE id = ? AND drop_id = ?',
    )
      .bind(body.retryItemId.trim(), sessionCheck.drop.id)
      .first<ContentItemRow>()

    if (!existingRetryItem) {
      return errorJsonResponse(
        'NOT_FOUND',
        'Retry target item does not belong to this Drop.',
        404,
        allowedOrigin,
      )
    }

    if (existingRetryItem.upload_status === 'uploaded') {
      return jsonResponse(
        {
          itemId: existingRetryItem.id,
          uploaded: true,
          sizeBytes: existingRetryItem.size_bytes,
          expiresAt: sessionCheck.session.expires_at,
        },
        200,
        allowedOrigin,
      )
    }
  }

  const limits = getLimits(env)
  const dropStatsRow = existingRetryItem
    ? await env.DB.prepare(
        "SELECT COALESCE(SUM(size_bytes), 0) AS total, COUNT(*) AS cnt FROM content_items WHERE drop_id = ? AND upload_status != 'failed' AND id != ?",
      )
        .bind(sessionCheck.drop.id, existingRetryItem.id)
        .first<{ total: number; cnt: number }>()
    : await env.DB.prepare(
        "SELECT COALESCE(SUM(size_bytes), 0) AS total, COUNT(*) AS cnt FROM content_items WHERE drop_id = ? AND upload_status != 'failed'",
      )
        .bind(sessionCheck.drop.id)
        .first<{ total: number; cnt: number }>()

  const currentDropTotal = dropStatsRow?.total ?? 0
  const currentItemCount = dropStatsRow?.cnt ?? 0

  if (!existingRetryItem && currentItemCount >= MAX_ITEMS_PER_DROP) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      `A Drop may contain at most ${MAX_ITEMS_PER_DROP} content items.`,
      400,
      allowedOrigin,
    )
  }

  const globalUsed = await getGlobalUsedBytes(env, existingRetryItem?.id)
  const itemId = existingRetryItem ? existingRetryItem.id : crypto.randomUUID()
  const objectKey = buildRandomObjectKey(sessionCheck.drop.id)
  const createdAt = new Date().toISOString()

  if (contentType === 'text') {
    const rawText = typeof body.textContent === 'string' ? body.textContent : ''
    if (rawText.trim().length === 0) {
      return errorJsonResponse(
        'VALIDATION_ERROR',
        'Text content cannot be empty.',
        400,
        allowedOrigin,
      )
    }

    const encodedBytes = new TextEncoder().encode(rawText)
    const sizeBytes = encodedBytes.byteLength
    if (sizeBytes > Math.min(MAX_TEXT_BLOCK_BYTES, limits.maxFileSizeBytes)) {
      return errorJsonResponse(
        'FILE_TOO_LARGE',
        'Text block exceeds the maximum allowed 5 MB size.',
        413,
        allowedOrigin,
      )
    }
    if (currentDropTotal + sizeBytes > limits.maxDropSizeBytes) {
      return errorJsonResponse(
        'DROP_TOO_LARGE',
        'Adding this text block exceeds the maximum total Drop size limit.',
        413,
        allowedOrigin,
      )
    }
    if (globalUsed + sizeBytes > limits.globalStorageQuotaBytes) {
      return errorJsonResponse(
        'STORAGE_QUOTA_REACHED',
        'Temporary storage capacity is currently full. Please try again later.',
        503,
        allowedOrigin,
      )
    }

    const safeTitle =
      typeof body.title === 'string' && body.title.trim().length > 0
        ? body.title.trim().slice(0, 120)
        : null
    const originalFilename = sanitizeFilename(
      body.filename ?? (safeTitle ? `${safeTitle}.txt` : `text-${blockOrder + 1}.txt`),
      'text.txt',
    )

    if (existingRetryItem) {
      await deleteObjects(env, [existingRetryItem.object_key])
    }

    try {
      await uploadObjectDirect(
        env,
        objectKey,
        encodedBytes,
        'text/plain; charset=utf-8',
      )
    } catch (error) {
      logEvent('error', 'upload.text_storage_failed', {
        dropId: sessionCheck.drop.id,
        message: error instanceof Error ? error.message : 'unknown_error',
      })
      return errorJsonResponse(
        'STORAGE_ERROR',
        'Unable to store text content right now. Please try again.',
        502,
        allowedOrigin,
      )
    }

    const itemStmt = existingRetryItem
      ? env.DB.prepare(
          `UPDATE content_items
             SET block_order = ?, item_order = ?, title = ?, object_key = ?,
                 original_filename = ?, mime_type = 'text/plain; charset=utf-8',
                 size_bytes = ?, upload_status = 'uploaded'
           WHERE id = ? AND drop_id = ?`,
        ).bind(
          blockOrder,
          itemOrder,
          safeTitle,
          objectKey,
          originalFilename,
          sizeBytes,
          itemId,
          sessionCheck.drop.id,
        )
      : env.DB.prepare(
          `INSERT INTO content_items
            (id, drop_id, content_type, block_order, item_order, title, object_key, original_filename, stored_filename, mime_type, size_bytes, upload_status, created_at)
           VALUES (?, ?, 'text', ?, ?, ?, ?, ?, ?, 'text/plain; charset=utf-8', ?, 'uploaded', ?)`,
        ).bind(
          itemId,
          sessionCheck.drop.id,
          blockOrder,
          itemOrder,
          safeTitle,
          objectKey,
          originalFilename,
          itemId,
          sizeBytes,
          createdAt,
        )

    await env.DB.batch([
      itemStmt,
      env.DB.prepare(
        "UPDATE upload_sessions SET status = 'uploading' WHERE id = ? AND status = 'pending'",
      ).bind(sessionCheck.session.id),
    ])

    return jsonResponse(
      {
        itemId,
        uploaded: true,
        sizeBytes,
        expiresAt: sessionCheck.session.expires_at,
      },
      201,
      allowedOrigin,
    )
  }

  // Image or general file upload authorization
  const originalFilename = sanitizeFilename(body.filename ?? 'file', 'file')
  const rawMimeType = typeof body.mimeType === 'string' ? body.mimeType : ''
  const sizeBytes = Number(body.sizeBytes)

  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'File size must be a positive number of bytes.',
      400,
      allowedOrigin,
    )
  }

  if (isBlockedVideoFile(originalFilename, rawMimeType)) {
    return errorJsonResponse(
      'UNSUPPORTED_FILE_TYPE',
      'Video uploads are not supported by PasteKoRo.',
      400,
      allowedOrigin,
    )
  }

  if (sizeBytes > limits.maxFileSizeBytes) {
    return errorJsonResponse(
      'FILE_TOO_LARGE',
      `Individual file exceeds the ${Math.floor(limits.maxFileSizeBytes / (1024 * 1024))} MB limit.`,
      413,
      allowedOrigin,
    )
  }

  if (currentDropTotal + sizeBytes > limits.maxDropSizeBytes) {
    return errorJsonResponse(
      'DROP_TOO_LARGE',
      `Combined Drop size exceeds the ${Math.floor(limits.maxDropSizeBytes / (1024 * 1024))} MB limit.`,
      413,
      allowedOrigin,
    )
  }

  if (globalUsed + sizeBytes > limits.globalStorageQuotaBytes) {
    return errorJsonResponse(
      'STORAGE_QUOTA_REACHED',
      'Temporary storage capacity is currently full. Please try again later.',
      503,
      allowedOrigin,
    )
  }

  const safeMimeType = sanitizeContentType(rawMimeType, contentType)

  if (existingRetryItem) {
    await deleteObjects(env, [existingRetryItem.object_key])
  }

  let signedUpload: { uploadUrl: string; token: string; path: string }
  try {
    signedUpload = await createSignedUploadUrl(env, objectKey)
  } catch (error) {
    logEvent('error', 'upload.sign_url_failed', {
      dropId: sessionCheck.drop.id,
      message: error instanceof Error ? error.message : 'unknown_error',
    })
    return errorJsonResponse(
      'STORAGE_ERROR',
      'Unable to prepare file upload right now. Please try again.',
      502,
      allowedOrigin,
    )
  }

  const itemStmt = existingRetryItem
    ? env.DB.prepare(
        `UPDATE content_items
           SET content_type = ?, block_order = ?, item_order = ?, object_key = ?,
               original_filename = ?, mime_type = ?, size_bytes = ?, upload_status = 'pending'
         WHERE id = ? AND drop_id = ?`,
      ).bind(
        contentType,
        blockOrder,
        itemOrder,
        objectKey,
        originalFilename,
        safeMimeType,
        sizeBytes,
        itemId,
        sessionCheck.drop.id,
      )
    : env.DB.prepare(
        `INSERT INTO content_items
          (id, drop_id, content_type, block_order, item_order, title, object_key, original_filename, stored_filename, mime_type, size_bytes, upload_status, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'pending', ?)`,
      ).bind(
        itemId,
        sessionCheck.drop.id,
        contentType,
        blockOrder,
        itemOrder,
        objectKey,
        originalFilename,
        itemId,
        safeMimeType,
        sizeBytes,
        createdAt,
      )

  await env.DB.batch([
    itemStmt,
    env.DB.prepare(
      "UPDATE upload_sessions SET status = 'uploading' WHERE id = ? AND status = 'pending'",
    ).bind(sessionCheck.session.id),
  ])

  const useTus = sizeBytes >= RESUMABLE_THRESHOLD_BYTES && Boolean(signedUpload.token)

  return jsonResponse(
    {
      itemId,
      uploadMethod: useTus ? 'tus' : 'signed-put',
      uploadUrl: signedUpload.uploadUrl,
      contentType: safeMimeType,
      expiresAt: sessionCheck.session.expires_at,
      ...(useTus
        ? {
            resumable: {
              endpoint: getResumableUploadEndpoint(env),
              token: signedUpload.token,
              bucketName: env.SUPABASE_STORAGE_BUCKET ?? 'pastekoro-storage',
              objectName: objectKey,
              chunkSizeBytes: TUS_CHUNK_SIZE_BYTES,
            },
          }
        : {}),
    },
    201,
    allowedOrigin,
  )
}

interface RemovePendingItemBody {
  dropId?: string
  uploadSessionId?: string
  sessionToken?: string
  itemId?: string
}

/**
 * POST /api/uploads/remove
 * Removes a single pending/uploaded item from an active PENDING Drop (before finalization)
 * and deletes its Supabase Storage object so removed items never become orphans.
 */
export async function handleRemovePendingItem(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'upload_remove', {
    limit: 120,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many item removal requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<RemovePendingItemBody>(request)
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data
  if (!body.itemId) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'dropId, uploadSessionId, sessionToken, and itemId are required.',
      400,
      allowedOrigin,
    )
  }

  const sessionCheck = await verifyActiveUploadSession(
    env,
    body.dropId ?? '',
    body.uploadSessionId ?? '',
    body.sessionToken ?? '',
  )
  if (!sessionCheck.ok) {
    return errorJsonResponse(
      sessionCheck.code,
      sessionCheck.message,
      sessionCheck.status,
      allowedOrigin,
    )
  }

  const item = await env.DB.prepare(
    'SELECT * FROM content_items WHERE id = ? AND drop_id = ?',
  )
    .bind(body.itemId, sessionCheck.drop.id)
    .first<ContentItemRow>()

  if (!item) {
    return jsonResponse({ removed: true, itemId: body.itemId }, 200, allowedOrigin)
  }

  await deleteObjects(env, [item.object_key])
  await env.DB.prepare(
    'DELETE FROM content_items WHERE id = ? AND drop_id = ?',
  )
    .bind(item.id, sessionCheck.drop.id)
    .run()

  return jsonResponse({ removed: true, itemId: item.id }, 200, allowedOrigin)
}

interface CompleteUploadBody {
  dropId?: string
  uploadSessionId?: string
  sessionToken?: string
  itemId?: string
}

/**
 * POST /api/uploads/complete
 * Verifies the uploaded object exists in private Supabase Storage, checks its real
 * stored byte size against per-file, per-Drop, and global quota limits, and inspects
 * leading magic bytes so user-provided MIME types or renamed video/active-web files
 * are never blindly trusted.
 */
export async function handleCompleteUpload(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'upload_complete', {
    limit: 120,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many upload completion requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<CompleteUploadBody>(request)
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data
  if (!body.itemId) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'dropId, uploadSessionId, sessionToken, and itemId are required.',
      400,
      allowedOrigin,
    )
  }

  const sessionCheck = await verifyActiveUploadSession(
    env,
    body.dropId ?? '',
    body.uploadSessionId ?? '',
    body.sessionToken ?? '',
  )
  if (!sessionCheck.ok) {
    return errorJsonResponse(
      sessionCheck.code,
      sessionCheck.message,
      sessionCheck.status,
      allowedOrigin,
    )
  }

  const item = await env.DB.prepare(
    'SELECT * FROM content_items WHERE id = ? AND drop_id = ?',
  )
    .bind(body.itemId, sessionCheck.drop.id)
    .first<ContentItemRow>()

  if (!item) {
    return errorJsonResponse(
      'NOT_FOUND',
      'Content item not found for this Drop.',
      404,
      allowedOrigin,
    )
  }

  let objectHead: { exists: boolean; sizeBytes: number; contentType: string }
  try {
    objectHead = await headObject(env, item.object_key)
  } catch (error) {
    logEvent('error', 'upload.head_failed', {
      dropId: sessionCheck.drop.id,
      itemId: item.id,
      message: error instanceof Error ? error.message : 'unknown_error',
    })
    return errorJsonResponse(
      'STORAGE_ERROR',
      'Unable to verify uploaded file right now. Please retry.',
      502,
      allowedOrigin,
    )
  }

  if (!objectHead.exists) {
    await env.DB.prepare(
      "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
    )
      .bind(item.id)
      .run()
    return errorJsonResponse(
      'UPLOAD_NOT_FOUND',
      'Uploaded file was not found in storage. Please retry the upload.',
      400,
      allowedOrigin,
    )
  }

  const limits = getLimits(env)
  const verifiedSize =
    objectHead.sizeBytes > 0 ? objectHead.sizeBytes : item.size_bytes

  if (verifiedSize <= 0) {
    await deleteObjects(env, [item.object_key])
    await env.DB.prepare(
      "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
    )
      .bind(item.id)
      .run()
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'Uploaded file is empty and was rejected.',
      400,
      allowedOrigin,
    )
  }

  if (verifiedSize > limits.maxFileSizeBytes) {
    await deleteObjects(env, [item.object_key])
    await env.DB.prepare(
      "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
    )
      .bind(item.id)
      .run()
    return errorJsonResponse(
      'FILE_TOO_LARGE',
      `Uploaded file exceeds the ${Math.floor(limits.maxFileSizeBytes / (1024 * 1024))} MB limit and was rejected.`,
      413,
      allowedOrigin,
    )
  }

  const otherUploadedRow = await env.DB.prepare(
    "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM content_items WHERE drop_id = ? AND id != ? AND upload_status = 'uploaded'",
  )
    .bind(sessionCheck.drop.id, item.id)
    .first<{ total: number }>()

  if ((otherUploadedRow?.total ?? 0) + verifiedSize > limits.maxDropSizeBytes) {
    await deleteObjects(env, [item.object_key])
    await env.DB.prepare(
      "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
    )
      .bind(item.id)
      .run()
    return errorJsonResponse(
      'DROP_TOO_LARGE',
      `Total Drop size exceeds the ${Math.floor(limits.maxDropSizeBytes / (1024 * 1024))} MB limit.`,
      413,
      allowedOrigin,
    )
  }

  const globalUsedExcludingItem = await getGlobalUsedBytes(env, item.id)
  if (globalUsedExcludingItem + verifiedSize > limits.globalStorageQuotaBytes) {
    await deleteObjects(env, [item.object_key])
    await env.DB.prepare(
      "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
    )
      .bind(item.id)
      .run()
    return errorJsonResponse(
      'STORAGE_QUOTA_REACHED',
      'Temporary storage capacity is currently full. Please try again later.',
      503,
      allowedOrigin,
    )
  }

  // Magic-byte content inspection (do not blindly trust client MIME types)
  let verifiedMimeType = item.mime_type
  try {
    const headerBytes = await readObjectHeaderBytes(env, item.object_key, 256)
    if (headerBytes && headerBytes.length > 0) {
      const inspection = inspectMagicBytes(
        headerBytes,
        item.original_filename,
        item.mime_type,
      )

      if (inspection.isDisguisedVideo) {
        await deleteObjects(env, [item.object_key])
        await env.DB.prepare(
          "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
        )
          .bind(item.id)
          .run()
        logEvent('warn', 'upload.disguised_video_rejected', {
          dropId: sessionCheck.drop.id,
          itemId: item.id,
        })
        return errorJsonResponse(
          'UNSUPPORTED_FILE_TYPE',
          'Video files are not supported by PasteKoRo, even if renamed.',
          400,
          allowedOrigin,
        )
      }

      if (item.content_type === 'image' && !inspection.isConfirmedImage) {
        await deleteObjects(env, [item.object_key])
        await env.DB.prepare(
          "UPDATE content_items SET upload_status = 'failed' WHERE id = ?",
        )
          .bind(item.id)
          .run()
        return errorJsonResponse(
          'UNSUPPORTED_FILE_TYPE',
          'Uploaded photo did not match a valid image format.',
          400,
          allowedOrigin,
        )
      }

      if (inspection.isActiveWebContent) {
        verifiedMimeType = 'application/octet-stream'
      } else if (inspection.detectedMimeType) {
        verifiedMimeType = inspection.detectedMimeType
      }
    }
  } catch (error) {
    logEvent('warn', 'upload.magic_byte_read_skipped', {
      dropId: sessionCheck.drop.id,
      itemId: item.id,
      message: error instanceof Error ? error.message : 'unknown_error',
    })
  }

  await env.DB.prepare(
    "UPDATE content_items SET upload_status = 'uploaded', size_bytes = ?, mime_type = ? WHERE id = ?",
  )
    .bind(verifiedSize, verifiedMimeType, item.id)
    .run()

  return jsonResponse(
    {
      verified: true,
      itemId: item.id,
      sizeBytes: verifiedSize,
      mimeType: verifiedMimeType,
    },
    200,
    allowedOrigin,
  )
}

interface FinalizeDropBody {
  dropId?: string
  uploadSessionId?: string
  sessionToken?: string
  itemOrders?: Array<{ itemId: string; blockOrder: number; itemOrder: number }>
}

/**
 * POST /api/drops/finalize
 * Verifies all items uploaded cleanly, applies any final Creator block reordering,
 * generates collision-free 6-digit access code, stores HMAC hash in D1, sets exact
 * 7-day UTC expiry, and activates the Drop.
 */
export async function handleFinalizeDrop(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'finalize', {
    limit: 30,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many Drop finalization attempts. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<FinalizeDropBody>(request)
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data

  const sessionCheck = await verifyActiveUploadSession(
    env,
    body.dropId ?? '',
    body.uploadSessionId ?? '',
    body.sessionToken ?? '',
  )
  if (!sessionCheck.ok) {
    return errorJsonResponse(
      sessionCheck.code,
      sessionCheck.message,
      sessionCheck.status,
      allowedOrigin,
    )
  }

  // Apply final Creator block/item ordering if blocks were reordered during retries
  if (Array.isArray(body.itemOrders) && body.itemOrders.length > 0) {
    const orderStatements = body.itemOrders
      .filter(
        (entry) =>
          typeof entry.itemId === 'string' &&
          Number.isInteger(entry.blockOrder) &&
          entry.blockOrder >= 0 &&
          entry.blockOrder < MAX_BLOCKS_PER_DROP &&
          Number.isInteger(entry.itemOrder) &&
          entry.itemOrder >= 0 &&
          entry.itemOrder < MAX_ITEMS_PER_DROP,
      )
      .map((entry) =>
        env.DB.prepare(
          'UPDATE content_items SET block_order = ?, item_order = ? WHERE id = ? AND drop_id = ?',
        ).bind(
          entry.blockOrder,
          entry.itemOrder,
          entry.itemId,
          sessionCheck.drop.id,
        ),
      )

    if (orderStatements.length > 0) {
      await env.DB.batch(orderStatements)
    }
  }

  const itemsResult = await env.DB.prepare(
    'SELECT * FROM content_items WHERE drop_id = ? ORDER BY block_order ASC, item_order ASC',
  )
    .bind(sessionCheck.drop.id)
    .all<ContentItemRow>()
  const items = itemsResult.results ?? []

  const uploadedItems = items.filter((i) => i.upload_status === 'uploaded')
  const incompleteItems = items.filter((i) => i.upload_status !== 'uploaded')

  if (incompleteItems.length > 0) {
    return errorJsonResponse(
      'INCOMPLETE_UPLOADS',
      'Some items have not finished uploading. Retry or remove failed items before finalizing.',
      400,
      allowedOrigin,
    )
  }

  if (uploadedItems.length === 0) {
    return errorJsonResponse(
      'VALIDATION_ERROR',
      'At least one valid content item is required to create a Drop.',
      400,
      allowedOrigin,
    )
  }

  const limits = getLimits(env)
  const totalSizeBytes = uploadedItems.reduce(
    (sum, item) => sum + item.size_bytes,
    0,
  )
  if (totalSizeBytes > limits.maxDropSizeBytes) {
    return errorJsonResponse(
      'DROP_TOO_LARGE',
      `Total Drop size exceeds the ${Math.floor(limits.maxDropSizeBytes / (1024 * 1024))} MB limit.`,
      413,
      allowedOrigin,
    )
  }

  const { createdAt, expiresAt } = calculateDropLifetime(
    Date.now(),
    limits.expirationDays,
  )

  let generatedCode: string | null = null

  for (let attempt = 0; attempt < MAX_CODE_COLLISION_RETRIES; attempt += 1) {
    const candidate = generateSecure6DigitCode()
    const codeHash = await hashAccessCode(
      candidate,
      env.ACCESS_CODE_HMAC_SECRET!,
    )

    try {
      await env.DB.batch([
        env.DB.prepare(
          `UPDATE drops
             SET access_code_hash = ?,
                 status = 'active',
                 total_size_bytes = ?,
                 item_count = ?,
                 created_at = ?,
                 expires_at = ?
           WHERE id = ? AND status = 'pending'`,
        ).bind(
          codeHash,
          totalSizeBytes,
          uploadedItems.length,
          createdAt,
          expiresAt,
          sessionCheck.drop.id,
        ),
        env.DB.prepare(
          "UPDATE upload_sessions SET status = 'completed' WHERE id = ?",
        ).bind(sessionCheck.session.id),
      ])
      generatedCode = candidate
      break
    } catch (error) {
      const msg = error instanceof Error ? error.message : ''
      if (msg.includes('UNIQUE') || msg.includes('constraint')) {
        continue
      }
      throw error
    }
  }

  if (!generatedCode) {
    return errorJsonResponse(
      'CODE_GENERATION_FAILED',
      'Unable to allocate a unique access code right now. Please try again.',
      503,
      allowedOrigin,
    )
  }

  logEvent('info', 'drop.finalized', {
    dropId: sessionCheck.drop.id,
    itemCount: uploadedItems.length,
    totalSizeBytes,
  })

  return jsonResponse(
    {
      dropId: sessionCheck.drop.id,
      accessCode: generatedCode,
      itemCount: uploadedItems.length,
      totalSizeBytes,
      createdAt,
      expiresAt,
    },
    200,
    allowedOrigin,
  )
}

/**
 * POST /api/drops/abort
 * Cleans up a PENDING (never finalized) Drop if an upload fails or user aborts,
 * preventing orphaned files in Supabase Storage. Finalized Drops cannot be deleted.
 */
export async function handleAbortPendingDrop(
  request: Request,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const rate = await enforceRateLimit(request, env, 'abort', {
    limit: 30,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many abort requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<FinalizeDropBody>(request)
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data

  const sessionCheck = await verifyActiveUploadSession(
    env,
    body.dropId ?? '',
    body.uploadSessionId ?? '',
    body.sessionToken ?? '',
  )
  if (!sessionCheck.ok) {
    return errorJsonResponse(
      sessionCheck.code,
      sessionCheck.message,
      sessionCheck.status,
      allowedOrigin,
    )
  }

  const result = await deleteDropAndStorageObjects(env, sessionCheck.drop.id)
  return jsonResponse(
    {
      aborted: true,
      deletedObjects: result.deletedObjects,
      dbDeleted: result.dbDeleted,
    },
    200,
    allowedOrigin,
  )
}

/**
 * GET /api/drops/:code
 * Verifies 6-digit access code via keyed HMAC, enforces persistent D1-backed
 * brute-force lockout, checks exact server-side UTC expiration, and returns
 * ordered metadata + text content + short-lived signed image preview URLs.
 */
export async function handleGetDropByCode(
  request: Request,
  code: string,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const lockout = await checkFailedLookupLockout(request, env)
  if (!lockout.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many invalid code attempts. Please wait before trying again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(lockout.retryAfterSeconds) },
    )
  }

  const burst = await enforceRateLimit(request, env, 'lookup', {
    limit: 30,
    windowMs: 60_000,
  })
  if (!burst.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many lookup requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(burst.retryAfterSeconds) },
    )
  }

  if (!isValid6DigitCode(code)) {
    await recordFailedLookup(request, env)
    return errorJsonResponse('NOT_FOUND', 'Drop not found', 404, allowedOrigin)
  }

  const codeHash = await hashAccessCode(code, env.ACCESS_CODE_HMAC_SECRET!)

  const drop = await env.DB.prepare(
    'SELECT id, access_code_hash, status, total_size_bytes, item_count, created_at, expires_at FROM drops WHERE access_code_hash = ? ORDER BY created_at DESC LIMIT 1',
  )
    .bind(codeHash)
    .first<DropRow>()

  if (!drop || drop.status === 'pending') {
    await recordFailedLookup(request, env)
    return errorJsonResponse('NOT_FOUND', 'Drop not found', 404, allowedOrigin)
  }

  const nowMs = Date.now()
  if (
    drop.status !== 'active' ||
    isTimestampExpired(drop.expires_at, nowMs)
  ) {
    if (drop.status === 'active') {
      await env.DB.prepare(
        "UPDATE drops SET status = 'expired' WHERE id = ? AND status = 'active'",
      )
        .bind(drop.id)
        .run()
    }
    return errorJsonResponse(
      'EXPIRED',
      'This Drop has expired',
      410,
      allowedOrigin,
    )
  }

  const itemsResult = await env.DB.prepare(
    "SELECT * FROM content_items WHERE drop_id = ? AND upload_status = 'uploaded' ORDER BY block_order ASC, item_order ASC",
  )
    .bind(drop.id)
    .all<ContentItemRow>()
  const rows = itemsResult.results ?? []

  if (rows.length === 0) {
    return errorJsonResponse(
      'MISSING_FILE',
      'This content is no longer available',
      404,
      allowedOrigin,
    )
  }

  let hasMissingText = false
  const items = await Promise.all(
    rows.map(async (row) => {
      let textContent: string | undefined
      let previewUrl: string | undefined

      if (row.content_type === 'text') {
        const fetched = await downloadObjectText(env, row.object_key)
        if (fetched === null) {
          hasMissingText = true
        } else {
          textContent = fetched
        }
      } else if (
        row.content_type === 'image' &&
        isSafePreviewMimeType(row.mime_type)
      ) {
        try {
          previewUrl = await createSignedDownloadUrl(
            env,
            row.object_key,
            clampSignedUrlTtlSeconds(
              IMAGE_PREVIEW_SIGNED_TTL_SECONDS,
              drop.expires_at,
              nowMs,
            ),
          )
        } catch {
          previewUrl = undefined
        }
      }

      return {
        id: row.id,
        dropId: row.drop_id,
        contentType: row.content_type,
        blockOrder: row.block_order,
        itemOrder: row.item_order,
        ...(row.title ? { title: row.title } : {}),
        ...(textContent !== undefined ? { textContent } : {}),
        originalFilename: row.original_filename,
        mimeType: row.mime_type,
        sizeBytes: row.size_bytes,
        ...(previewUrl ? { previewUrl } : {}),
        createdAt: row.created_at,
      }
    }),
  )

  if (hasMissingText) {
    return errorJsonResponse(
      'MISSING_FILE',
      'This content is no longer available',
      404,
      allowedOrigin,
    )
  }

  return jsonResponse(
    {
      accessCode: code,
      drop: {
        id: drop.id,
        status: drop.status,
        totalSizeBytes: drop.total_size_bytes,
        itemCount: drop.item_count,
        createdAt: drop.created_at,
        expiresAt: drop.expires_at,
      },
      items,
    },
    200,
    allowedOrigin,
  )
}

interface DownloadItemBody {
  accessCode?: string
  mode?: 'download' | 'preview'
}

/**
 * POST /api/download/:itemId
 * Requires valid accessCode belonging to the item's parent active Drop, preventing
 * cross-drop unauthorized access even if an itemId is guessed.
 * Uses server-verified MIME type to restrict inline previews strictly to JPG, PNG,
 * WebP, PDF, and TXT; all other types always receive Content-Disposition: attachment.
 */
export async function handleDownloadItem(
  request: Request,
  itemId: string,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const lockout = await checkFailedLookupLockout(request, env)
  if (!lockout.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many invalid code attempts. Please wait before trying again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(lockout.retryAfterSeconds) },
    )
  }

  const rate = await enforceRateLimit(request, env, 'download', {
    limit: 60,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many download requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  const parsed = await parseJsonBody<DownloadItemBody>(request)
  if (!parsed.ok) {
    return errorJsonResponse(
      parsed.tooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION_ERROR',
      parsed.tooLarge
        ? 'Request payload exceeds the allowed size limit.'
        : 'Invalid JSON request body.',
      parsed.tooLarge ? 413 : 400,
      allowedOrigin,
    )
  }
  const body = parsed.data
  const accessCode = body.accessCode ?? ''
  if (!isValid6DigitCode(accessCode)) {
    await recordFailedLookup(request, env)
    return errorJsonResponse(
      'UNAUTHORIZED',
      'Valid 6-digit access code is required to download this file.',
      403,
      allowedOrigin,
    )
  }

  const codeHash = await hashAccessCode(
    accessCode,
    env.ACCESS_CODE_HMAC_SECRET!,
  )

  const item = await env.DB.prepare(
    "SELECT * FROM content_items WHERE id = ? AND upload_status = 'uploaded'",
  )
    .bind(itemId)
    .first<ContentItemRow>()

  if (!item) {
    return errorJsonResponse(
      'MISSING_FILE',
      'This content is no longer available',
      404,
      allowedOrigin,
    )
  }

  const drop = await env.DB.prepare(
    'SELECT id, access_code_hash, status, total_size_bytes, item_count, created_at, expires_at FROM drops WHERE id = ?',
  )
    .bind(item.drop_id)
    .first<DropRow>()

  if (!drop || !timingSafeEqualHex(drop.access_code_hash, codeHash)) {
    await recordFailedLookup(request, env)
    return errorJsonResponse(
      'FORBIDDEN',
      'Access code does not authorize downloading this file.',
      403,
      allowedOrigin,
    )
  }

  const nowMs = Date.now()
  if (
    drop.status !== 'active' ||
    isTimestampExpired(drop.expires_at, nowMs)
  ) {
    if (drop.status === 'active') {
      await env.DB.prepare(
        "UPDATE drops SET status = 'expired' WHERE id = ? AND status = 'active'",
      )
        .bind(drop.id)
        .run()
    }
    return errorJsonResponse(
      'EXPIRED',
      'This Drop has expired',
      410,
      allowedOrigin,
    )
  }

  const objectCheck = await headObject(env, item.object_key)
  if (!objectCheck.exists) {
    return errorJsonResponse(
      'MISSING_FILE',
      'This content is no longer available',
      404,
      allowedOrigin,
    )
  }

  const wantInlinePreview =
    body?.mode === 'preview' && isSafePreviewMimeType(item.mime_type)

  const signedTtlSeconds = clampSignedUrlTtlSeconds(
    DOWNLOAD_SIGNED_TTL_SECONDS,
    drop.expires_at,
    nowMs,
  )

  const downloadUrl = await createSignedDownloadUrl(
    env,
    item.object_key,
    signedTtlSeconds,
    wantInlinePreview ? undefined : item.original_filename,
  )

  const expiresAt = new Date(nowMs + signedTtlSeconds * 1000).toISOString()

  return jsonResponse(
    {
      itemId: item.id,
      downloadUrl,
      filename: item.original_filename,
      mimeType: item.mime_type,
      previewable: isSafePreviewMimeType(item.mime_type),
      expiresAt,
    },
    200,
    allowedOrigin,
  )
}

/**
 * POST /api/drops/:code/download-all
 * Returns short-lived signed download URLs for all downloadable files/images in an active Drop.
 */
export async function handleDownloadAll(
  request: Request,
  code: string,
  env: WorkerEnv,
  allowedOrigin: string | null,
): Promise<Response> {
  const missingSecret = requireBackendSecrets(env, allowedOrigin)
  if (missingSecret) return missingSecret

  const lockout = await checkFailedLookupLockout(request, env)
  if (!lockout.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many invalid code attempts. Please wait before trying again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(lockout.retryAfterSeconds) },
    )
  }

  const rate = await enforceRateLimit(request, env, 'download_all', {
    limit: 20,
    windowMs: 60_000,
  })
  if (!rate.allowed) {
    return errorJsonResponse(
      'RATE_LIMITED',
      'Too many bulk download requests. Please wait a moment and try again.',
      429,
      allowedOrigin,
      { 'Retry-After': String(rate.retryAfterSeconds) },
    )
  }

  if (!isValid6DigitCode(code)) {
    await recordFailedLookup(request, env)
    return errorJsonResponse('NOT_FOUND', 'Drop not found', 404, allowedOrigin)
  }

  const codeHash = await hashAccessCode(code, env.ACCESS_CODE_HMAC_SECRET!)
  const drop = await env.DB.prepare(
    'SELECT id, access_code_hash, status, total_size_bytes, item_count, created_at, expires_at FROM drops WHERE access_code_hash = ? ORDER BY created_at DESC LIMIT 1',
  )
    .bind(codeHash)
    .first<DropRow>()

  if (!drop || drop.status === 'pending') {
    await recordFailedLookup(request, env)
    return errorJsonResponse('NOT_FOUND', 'Drop not found', 404, allowedOrigin)
  }

  const nowMs = Date.now()
  if (
    drop.status !== 'active' ||
    isTimestampExpired(drop.expires_at, nowMs)
  ) {
    if (drop.status === 'active') {
      await env.DB.prepare(
        "UPDATE drops SET status = 'expired' WHERE id = ? AND status = 'active'",
      )
        .bind(drop.id)
        .run()
    }
    return errorJsonResponse(
      'EXPIRED',
      'This Drop has expired',
      410,
      allowedOrigin,
    )
  }

  const itemsResult = await env.DB.prepare(
    "SELECT * FROM content_items WHERE drop_id = ? AND upload_status = 'uploaded' AND content_type != 'text' ORDER BY block_order ASC, item_order ASC",
  )
    .bind(drop.id)
    .all<ContentItemRow>()
  const rows = itemsResult.results ?? []

  const signedTtlSeconds = clampSignedUrlTtlSeconds(
    DOWNLOAD_SIGNED_TTL_SECONDS,
    drop.expires_at,
    nowMs,
  )

  const manifestItems = await Promise.all(
    rows.map(async (row) => ({
      itemId: row.id,
      filename: row.original_filename,
      sizeBytes: row.size_bytes,
      downloadUrl: await createSignedDownloadUrl(
        env,
        row.object_key,
        signedTtlSeconds,
        row.original_filename,
      ),
    })),
  )

  return jsonResponse(
    {
      dropId: drop.id,
      items: manifestItems,
    },
    200,
    allowedOrigin,
  )
}
