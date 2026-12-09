import type { WorkerEnv } from '../types'

export interface SupabaseBucketInfo {
  id: string
  name: string
  public: boolean
  file_size_limit?: number | null
}

export interface SignedUploadResult {
  uploadUrl: string
  token: string
  path: string
}

export interface StorageObjectHead {
  exists: boolean
  sizeBytes: number
  contentType: string
}

function getStorageBase(env: WorkerEnv): {
  baseUrl: string
  bucket: string
  serviceKey: string
} {
  const baseUrl = (env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
  const bucket = (env.SUPABASE_STORAGE_BUCKET ?? 'pastekoro-storage').trim()
  const serviceKey = (env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()

  if (!baseUrl || !serviceKey) {
    throw new Error('SUPABASE_STORAGE_NOT_CONFIGURED')
  }

  return { baseUrl, bucket, serviceKey }
}

function encodeObjectPath(objectKey: string): string {
  return objectKey
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
}

function buildAuthHeaders(
  serviceKey: string,
  extra: Record<string, string> = {},
): Headers {
  const headers = new Headers(extra)
  headers.set('apikey', serviceKey)
  headers.set('Authorization', `Bearer ${serviceKey}`)
  return headers
}

function normalizeStorageUrl(baseUrl: string, relativeOrAbsolute: string): string {
  if (/^https?:\/\//i.test(relativeOrAbsolute)) {
    return relativeOrAbsolute
  }
  if (relativeOrAbsolute.startsWith('/storage/v1/')) {
    return `${baseUrl}${relativeOrAbsolute}`
  }
  const suffix = relativeOrAbsolute.startsWith('/')
    ? relativeOrAbsolute
    : `/${relativeOrAbsolute}`
  return `${baseUrl}/storage/v1${suffix}`
}

export function isSupabaseStorageConfigured(env: WorkerEnv): boolean {
  return Boolean(
    env.SUPABASE_URL?.trim() &&
      env.SUPABASE_STORAGE_BUCKET?.trim() &&
      env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  )
}

/**
 * Returns Supabase's direct storage hostname TUS resumable upload endpoint
 * (`https://<ref>.storage.supabase.co/storage/v1/upload/resumable`) per official docs.
 */
export function getResumableUploadEndpoint(env: WorkerEnv): string {
  const { baseUrl } = getStorageBase(env)
  const parsed = new URL(baseUrl)
  if (
    parsed.hostname.endsWith('.supabase.co') &&
    !parsed.hostname.endsWith('.storage.supabase.co')
  ) {
    parsed.hostname = parsed.hostname.replace(
      /\.supabase\.co$/,
      '.storage.supabase.co',
    )
  }
  return `${parsed.origin}/storage/v1/upload/resumable/sign`
}

export async function checkBucketHealth(
  env: WorkerEnv,
): Promise<
  | { ok: true; bucket: SupabaseBucketInfo }
  | { ok: false; status: number; message: string }
> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const response = await fetch(
    `${baseUrl}/storage/v1/bucket/${encodeURIComponent(bucket)}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(serviceKey),
    },
  )

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: `Supabase Storage bucket check failed (HTTP ${response.status})`,
    }
  }

  const info = (await response.json()) as SupabaseBucketInfo
  return { ok: true, bucket: info }
}

export async function createSignedUploadUrl(
  env: WorkerEnv,
  objectKey: string,
): Promise<SignedUploadResult> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'POST',
      headers: buildAuthHeaders(serviceKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({}),
    },
  )

  if (!response.ok) {
    throw new Error(`SUPABASE_SIGN_UPLOAD_FAILED_${response.status}`)
  }

  const data = (await response.json()) as { url?: string; token?: string }
  if (!data.url) {
    throw new Error('SUPABASE_SIGN_UPLOAD_INVALID_RESPONSE')
  }

  const uploadUrl = normalizeStorageUrl(baseUrl, data.url)
  const token =
    data.token ?? new URL(uploadUrl).searchParams.get('token') ?? ''

  return {
    uploadUrl,
    token,
    path: objectKey,
  }
}

export async function uploadObjectDirect(
  env: WorkerEnv,
  objectKey: string,
  body: ArrayBuffer | Uint8Array | string,
  contentType: string,
): Promise<void> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'POST',
      headers: buildAuthHeaders(serviceKey, {
        'Content-Type': contentType,
        'x-upsert': 'false',
      }),
      body,
    },
  )

  if (!response.ok) {
    throw new Error(`SUPABASE_UPLOAD_DIRECT_FAILED_${response.status}`)
  }
}

export async function headObject(
  env: WorkerEnv,
  objectKey: string,
): Promise<StorageObjectHead> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'HEAD',
      headers: buildAuthHeaders(serviceKey),
    },
  )

  if (response.status === 404 || response.status === 400) {
    return { exists: false, sizeBytes: 0, contentType: '' }
  }

  if (!response.ok) {
    throw new Error(`SUPABASE_HEAD_FAILED_${response.status}`)
  }

  const contentLength = Number(response.headers.get('Content-Length') ?? '0')
  const contentType =
    response.headers.get('Content-Type') ?? 'application/octet-stream'

  return {
    exists: true,
    sizeBytes: Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : 0,
    contentType,
  }
}

export async function readObjectHeaderBytes(
  env: WorkerEnv,
  objectKey: string,
  maxBytes = 64,
): Promise<Uint8Array | null> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(serviceKey, {
        Range: `bytes=0-${Math.max(1, maxBytes - 1)}`,
      }),
    },
  )

  if (response.status === 404 || response.status === 400) {
    return null
  }

  if (!response.ok && response.status !== 206) {
    throw new Error(`SUPABASE_HEADER_READ_FAILED_${response.status}`)
  }

  const buffer = await response.arrayBuffer()
  return new Uint8Array(buffer.slice(0, maxBytes))
}

export async function downloadObjectText(
  env: WorkerEnv,
  objectKey: string,
): Promise<string | null> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(serviceKey),
    },
  )

  if (response.status === 404 || response.status === 400) {
    return null
  }

  if (!response.ok) {
    throw new Error(`SUPABASE_DOWNLOAD_TEXT_FAILED_${response.status}`)
  }

  return response.text()
}

export async function createSignedDownloadUrl(
  env: WorkerEnv,
  objectKey: string,
  expiresInSeconds: number,
  downloadFilename?: string,
): Promise<string> {
  const { baseUrl, bucket, serviceKey } = getStorageBase(env)
  const encodedPath = encodeObjectPath(objectKey)

  const response = await fetch(
    `${baseUrl}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: 'POST',
      headers: buildAuthHeaders(serviceKey, {
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ expiresIn: expiresInSeconds }),
    },
  )

  if (!response.ok) {
    throw new Error(`SUPABASE_SIGN_DOWNLOAD_FAILED_${response.status}`)
  }

  const data = (await response.json()) as { signedURL?: string; signedUrl?: string }
  const signedPath = data.signedURL ?? data.signedUrl
  if (!signedPath) {
    throw new Error('SUPABASE_SIGN_DOWNLOAD_INVALID_RESPONSE')
  }

  const fullUrl = new URL(normalizeStorageUrl(baseUrl, signedPath))
  if (downloadFilename) {
    fullUrl.searchParams.set('download', downloadFilename)
  }

  return fullUrl.toString()
}

export interface DeleteObjectsResult {
  deletedCount: number
  missingCount: number
  subrequestsUsed: number
  failed: boolean
  errorCategory?: string
}

const MAX_DELETE_BATCH_SIZE = 50

export function isValidDropObjectKey(objectKey: string): boolean {
  if (!objectKey || objectKey.includes('..') || objectKey.includes('\\')) {
    return false
  }
  const segments = objectKey.split('/')
  return (
    segments.length >= 3 &&
    segments[0] === 'drops' &&
    segments.every((seg) => seg.length > 0)
  )
}

export async function deleteObjects(
  env: WorkerEnv,
  objectKeys: string[],
): Promise<DeleteObjectsResult> {
  if (objectKeys.length === 0) {
    return {
      deletedCount: 0,
      missingCount: 0,
      subrequestsUsed: 0,
      failed: false,
    }
  }

  const uniqueKeys = Array.from(new Set(objectKeys))
  for (const key of uniqueKeys) {
    if (!isValidDropObjectKey(key)) {
      return {
        deletedCount: 0,
        missingCount: 0,
        subrequestsUsed: 0,
        failed: true,
        errorCategory: 'INVALID_OBJECT_KEY',
      }
    }
  }

  let baseUrl: string
  let bucket: string
  let serviceKey: string
  try {
    const config = getStorageBase(env)
    baseUrl = config.baseUrl
    bucket = config.bucket
    serviceKey = config.serviceKey
  } catch {
    return {
      deletedCount: 0,
      missingCount: 0,
      subrequestsUsed: 0,
      failed: true,
      errorCategory: 'STORAGE_NOT_CONFIGURED',
    }
  }

  let deletedCount = 0
  let missingCount = 0
  let subrequestsUsed = 0

  for (let i = 0; i < uniqueKeys.length; i += MAX_DELETE_BATCH_SIZE) {
    const batch = uniqueKeys.slice(i, i + MAX_DELETE_BATCH_SIZE)
    subrequestsUsed += 1

    let response: Response
    try {
      response = await fetch(
        `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`,
        {
          method: 'DELETE',
          headers: buildAuthHeaders(serviceKey, {
            'Content-Type': 'application/json',
          }),
          body: JSON.stringify({ prefixes: batch }),
        },
      )
    } catch {
      return {
        deletedCount,
        missingCount,
        subrequestsUsed,
        failed: true,
        errorCategory: 'STORAGE_NETWORK_ERROR',
      }
    }

    if (response.status === 404) {
      missingCount += batch.length
      continue
    }

    if (!response.ok) {
      return {
        deletedCount,
        missingCount,
        subrequestsUsed,
        failed: true,
        errorCategory: `STORAGE_DELETE_HTTP_${response.status}`,
      }
    }

    try {
      const text = await response.text()
      if (!text.trim()) {
        deletedCount += batch.length
      } else {
        const parsed: unknown = JSON.parse(text)
        if (Array.isArray(parsed)) {
          const batchDeleted = Math.min(batch.length, parsed.length)
          deletedCount += batchDeleted
          missingCount += Math.max(0, batch.length - batchDeleted)
        } else {
          deletedCount += batch.length
        }
      }
    } catch {
      deletedCount += batch.length
    }
  }

  return {
    deletedCount,
    missingCount,
    subrequestsUsed,
    failed: false,
  }
}
