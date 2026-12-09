import * as tus from 'tus-js-client'
import type {
  ApiResult,
  ContentBlockType,
  CreatedDropResult,
  DropApiErrorCode,
  RetrievedDrop,
} from '../types/drop'
import { isValidAccessCode } from '../utils/dropValidation'

export interface InitDropResponse {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  expiresAt: string
}

export interface TextUploadRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  retryItemId?: string
  blockOrder: number
  itemOrder: number
  title?: string
  textContent: string
  filename?: string
}

export interface TextUploadResponse {
  itemId: string
  uploaded: boolean
  sizeBytes: number
  expiresAt: string
}

export interface UploadAuthorizationRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  retryItemId?: string
  contentType: Exclude<ContentBlockType, 'text'>
  blockOrder: number
  itemOrder: number
  filename: string
  mimeType: string
  sizeBytes: number
}

export interface ResumableUploadConfig {
  endpoint: string
  token: string
  bucketName: string
  objectName: string
  chunkSizeBytes: number
}

export interface UploadAuthorizationResponse {
  itemId: string
  uploaded?: boolean
  uploadMethod?: 'tus' | 'signed-put'
  uploadUrl: string
  contentType: string
  expiresAt: string
  resumable?: ResumableUploadConfig
}

export interface CompleteUploadRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  itemId: string
}

export interface RemovePendingItemRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  itemId: string
}

export interface FinalizeDropRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  itemOrders?: Array<{ itemId: string; blockOrder: number; itemOrder: number }>
}

export interface DownloadAuthorizationResponse {
  itemId: string
  downloadUrl: string
  filename: string
  mimeType: string
  previewable?: boolean
  expiresAt: string
}

export interface BulkDownloadManifestItem {
  itemId: string
  filename: string
  sizeBytes: number
  downloadUrl: string
}

export interface BulkDownloadResponse {
  dropId: string
  items: BulkDownloadManifestItem[]
}

const BACKEND_PENDING_MESSAGE =
  'PasteKoRo API endpoint is not configured in this environment. Set VITE_API_BASE_URL to connect.'

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  return typeof configured === 'string' ? configured.trim().replace(/\/+$/, '') : ''
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl().length > 0
}

function mapStatusToErrorCode(
  status: number,
  serverCode?: string,
): DropApiErrorCode {
  if (serverCode === 'MISSING_FILE') return 'MISSING_FILE'
  if (serverCode === 'EXPIRED' || status === 410) return 'EXPIRED'
  if (serverCode === 'NOT_FOUND' || status === 404) return 'NOT_FOUND'
  if (serverCode === 'RATE_LIMITED' || status === 429) return 'RATE_LIMITED'
  if (status === 400 || status === 413) return 'VALIDATION_ERROR'
  return 'SERVER_ERROR'
}

async function requestJson<T>(
  path: string,
  init: RequestInit,
): Promise<ApiResult<T>> {
  const baseUrl = getApiBaseUrl()
  if (!baseUrl) {
    return {
      ok: false,
      error: {
        code: 'BACKEND_NOT_CONFIGURED',
        message: BACKEND_PENDING_MESSAGE,
      },
    }
  }

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    })

    const rawText = await response.text()
    let parsed: Record<string, unknown> | null = null
    if (rawText) {
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      const errObj = parsed?.error as
        | { code?: string; message?: string }
        | undefined
      const code = mapStatusToErrorCode(response.status, errObj?.code)
      const fallbackMessage =
        code === 'NOT_FOUND'
          ? 'Drop not found'
          : code === 'EXPIRED'
            ? 'This Drop has expired'
            : code === 'MISSING_FILE'
              ? 'This content is no longer available'
              : 'Something went wrong. Try again'

      return {
        ok: false,
        error: {
          code,
          message: errObj?.message ?? fallbackMessage,
        },
      }
    }

    return { ok: true, data: parsed as T }
  } catch {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message:
          'Unable to reach the PasteKoRo server. Check your connection and try again.',
      },
    }
  }
}

export interface ActiveUploadHandle {
  abort: () => void
}

export function uploadFileToSignedUrl(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
  onHandle?: (handle: ActiveUploadHandle) => void,
): Promise<ApiResult<{ uploaded: true; method: 'signed-put' }>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', uploadUrl, true)
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream')
    xhr.setRequestHeader('x-upsert', 'false')

    onHandle?.({
      abort: () => {
        xhr.abort()
      },
    })

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        const percent = Math.min(
          100,
          Math.round((event.loaded / event.total) * 100),
        )
        onProgress(percent)
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100)
        resolve({ ok: true, data: { uploaded: true, method: 'signed-put' } })
      } else {
        resolve({
          ok: false,
          error: {
            code: 'SERVER_ERROR',
            message: `Direct storage upload failed (HTTP ${xhr.status}). Click Retry to try again.`,
          },
        })
      }
    }

    xhr.onabort = () => {
      resolve({
        ok: false,
        error: {
          code: 'ABORTED',
          message: 'Upload was cancelled before completion.',
        },
      })
    }

    xhr.onerror = () => {
      resolve({
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Network error while uploading file. Click Retry to resume.',
        },
      })
    }

    xhr.send(file)
  })
}

function uploadFileViaTus(
  resumable: ResumableUploadConfig,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
  onHandle?: (handle: ActiveUploadHandle) => void,
): Promise<ApiResult<{ uploaded: true; method: 'tus' }>> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (result: ApiResult<{ uploaded: true; method: 'tus' }>) => {
      if (!settled) {
        settled = true
        resolve(result)
      }
    }

    const upload = new tus.Upload(file, {
      endpoint: resumable.endpoint,
      retryDelays: [0, 2000, 5000],
      headers: {
        'x-signature': resumable.token,
        'x-upsert': 'false',
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: resumable.chunkSizeBytes,
      metadata: {
        bucketName: resumable.bucketName,
        objectName: resumable.objectName,
        contentType: contentType || 'application/octet-stream',
        cacheControl: '3600',
      },
      onProgress(bytesUploaded, bytesTotal) {
        if (bytesTotal > 0 && onProgress) {
          onProgress(Math.min(100, Math.round((bytesUploaded / bytesTotal) * 100)))
        }
      },
      onSuccess() {
        onProgress?.(100)
        finish({ ok: true, data: { uploaded: true, method: 'tus' } })
      },
      onError(error) {
        finish({
          ok: false,
          error: {
            code: 'NETWORK_ERROR',
            message:
              error instanceof Error && error.message
                ? `Resumable upload interrupted: ${error.message}`
                : 'Resumable upload failed. Click Retry to try again.',
          },
        })
      },
    })

    onHandle?.({
      abort: () => {
        void upload.abort(true).catch(() => {
          void upload.abort(false)
        })
        finish({
          ok: false,
          error: {
            code: 'ABORTED',
            message: 'Resumable upload was cancelled.',
          },
        })
      },
    })

    upload.start()
  })
}

/**
 * Uploads directly from the browser to private Supabase Storage:
 * - Files >= 6 MB use TUS resumable chunked upload (`x-signature` signed token),
 *   falling back cleanly to single-request signed PUT if TUS cannot initialize.
 * - Files < 6 MB use single-request signed PUT with live progress.
 */
export async function uploadAuthorizedFile(
  auth: UploadAuthorizationResponse,
  file: File,
  onProgress?: (percent: number) => void,
  onHandle?: (handle: ActiveUploadHandle) => void,
): Promise<ApiResult<{ uploaded: true; method: 'tus' | 'signed-put' }>> {
  if (auth.uploadMethod === 'tus' && auth.resumable) {
    const tusResult = await uploadFileViaTus(
      auth.resumable,
      file,
      auth.contentType,
      onProgress,
      onHandle,
    )
    if (tusResult.ok || tusResult.error.code === 'ABORTED') {
      return tusResult
    }
    // Safe fallback to single-request signed PUT when TUS endpoint rejects
    onProgress?.(0)
  }

  return uploadFileToSignedUrl(
    auth.uploadUrl,
    file,
    auth.contentType,
    onProgress,
    onHandle,
  )
}

export const dropApiService = {
  initDrop(): Promise<ApiResult<InitDropResponse>> {
    return requestJson<InitDropResponse>('/api/drops/init', {
      method: 'POST',
      body: JSON.stringify({}),
    })
  },

  uploadTextBlock(
    payload: TextUploadRequest,
  ): Promise<ApiResult<TextUploadResponse>> {
    return requestJson<TextUploadResponse>('/api/uploads/create', {
      method: 'POST',
      body: JSON.stringify({
        ...payload,
        contentType: 'text',
      }),
    })
  },

  createUploadAuthorization(
    payload: UploadAuthorizationRequest,
  ): Promise<ApiResult<UploadAuthorizationResponse>> {
    return requestJson<UploadAuthorizationResponse>('/api/uploads/create', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  completeUpload(
    payload: CompleteUploadRequest,
  ): Promise<
    ApiResult<{ verified: boolean; itemId: string; sizeBytes: number; mimeType?: string }>
  > {
    return requestJson<{
      verified: boolean
      itemId: string
      sizeBytes: number
      mimeType?: string
    }>('/api/uploads/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  removePendingItem(
    payload: RemovePendingItemRequest,
  ): Promise<ApiResult<{ removed: boolean; itemId: string }>> {
    return requestJson<{ removed: boolean; itemId: string }>(
      '/api/uploads/remove',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    )
  },

  finalizeDrop(
    payload: FinalizeDropRequest,
  ): Promise<ApiResult<CreatedDropResult>> {
    return requestJson<CreatedDropResult>('/api/drops/finalize', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  abortPendingDrop(
    payload: FinalizeDropRequest,
  ): Promise<ApiResult<{ aborted: boolean }>> {
    return requestJson<{ aborted: boolean }>('/api/drops/abort', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  async getDropByCode(code: string): Promise<ApiResult<RetrievedDrop>> {
    if (!isValidAccessCode(code)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_CODE',
          message: 'Drop not found',
        },
      }
    }

    return requestJson<RetrievedDrop>(`/api/drops/${encodeURIComponent(code)}`, {
      method: 'GET',
    })
  },

  requestItemDownload(
    itemId: string,
    accessCode: string,
    mode: 'download' | 'preview' = 'download',
  ): Promise<ApiResult<DownloadAuthorizationResponse>> {
    return requestJson<DownloadAuthorizationResponse>(
      `/api/download/${encodeURIComponent(itemId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ accessCode, mode }),
      },
    )
  },

  prepareDownloadAll(code: string): Promise<ApiResult<BulkDownloadResponse>> {
    return requestJson<BulkDownloadResponse>(
      `/api/drops/${encodeURIComponent(code)}/download-all`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    )
  },
}
