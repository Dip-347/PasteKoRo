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
  contentType: Exclude<ContentBlockType, 'text'>
  blockOrder: number
  itemOrder: number
  filename: string
  mimeType: string
  sizeBytes: number
}

export interface UploadAuthorizationResponse {
  itemId: string
  uploadUrl: string
  contentType: string
  expiresAt: string
}

export interface CompleteUploadRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
  itemId: string
}

export interface FinalizeDropRequest {
  dropId: string
  uploadSessionId: string
  sessionToken: string
}

export interface DownloadAuthorizationResponse {
  itemId: string
  downloadUrl: string
  filename: string
  mimeType: string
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

export function uploadFileToSignedUrl(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress?: (percent: number) => void,
): Promise<ApiResult<{ uploaded: true }>> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', uploadUrl, true)
    xhr.setRequestHeader('Content-Type', contentType || 'application/octet-stream')
    xhr.setRequestHeader('x-upsert', 'false')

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
        resolve({ ok: true, data: { uploaded: true } })
      } else {
        resolve({
          ok: false,
          error: {
            code: 'SERVER_ERROR',
            message: `Direct storage upload failed (HTTP ${xhr.status}). Please retry.`,
          },
        })
      }
    }

    xhr.onerror = () => {
      resolve({
        ok: false,
        error: {
          code: 'NETWORK_ERROR',
          message: 'Network error while uploading file. Please retry.',
        },
      })
    }

    xhr.send(file)
  })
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
  ): Promise<ApiResult<{ verified: boolean; itemId: string; sizeBytes: number }>> {
    return requestJson<{ verified: boolean; itemId: string; sizeBytes: number }>(
      '/api/uploads/complete',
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
