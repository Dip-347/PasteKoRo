import type {
  ApiResult,
  ContentBlockType,
  CreatedDropResult,
  DraftContentBlock,
  RetrievedDrop,
} from '../types/drop'
import { isValidAccessCode } from '../utils/dropValidation'

export interface InitDropResponse {
  dropId: string
  uploadSessionId: string
  expiresAt: string
}

export interface UploadAuthorizationRequest {
  dropId: string
  uploadSessionId: string
  contentType: ContentBlockType
  blockOrder: number
  itemOrder: number
  filename: string
  mimeType: string
  sizeBytes: number
}

export interface UploadAuthorizationResponse {
  itemId: string
  objectKey: string
  uploadUrl: string
  expiresAt: string
}

export interface CompleteUploadRequest {
  dropId: string
  itemId: string
  etag?: string
}

export interface DownloadAuthorizationResponse {
  itemId: string
  downloadUrl: string
  filename: string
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
  'Cloudflare Workers API is not connected yet (planned for Phases 3–4). No data was uploaded or saved.'

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL
  return typeof configured === 'string' ? configured.trim().replace(/\/+$/, '') : ''
}

export function isBackendConfigured(): boolean {
  return getApiBaseUrl().length > 0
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

    if (response.status === 404) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Drop not found' },
      }
    }

    if (response.status === 410) {
      return {
        ok: false,
        error: { code: 'EXPIRED', message: 'This Drop has expired' },
      }
    }

    if (response.status === 429) {
      return {
        ok: false,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many attempts. Please wait a moment and try again.',
        },
      }
    }

    if (!response.ok) {
      return {
        ok: false,
        error: {
          code: 'SERVER_ERROR',
          message: 'Something went wrong. Try again',
        },
      }
    }

    const data = (await response.json()) as T
    return { ok: true, data }
  } catch {
    return {
      ok: false,
      error: {
        code: 'NETWORK_ERROR',
        message: 'Unable to reach the PasteKoRo server. Check your connection and try again.',
      },
    }
  }
}

export const dropApiService = {
  initDrop(): Promise<ApiResult<InitDropResponse>> {
    return requestJson<InitDropResponse>('/api/drops/init', {
      method: 'POST',
      body: JSON.stringify({}),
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
  ): Promise<ApiResult<{ verified: boolean }>> {
    return requestJson<{ verified: boolean }>('/api/uploads/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },

  finalizeDrop(
    dropId: string,
    blocks: DraftContentBlock[],
  ): Promise<ApiResult<CreatedDropResult>> {
    return requestJson<CreatedDropResult>('/api/drops/finalize', {
      method: 'POST',
      body: JSON.stringify({
        dropId,
        blockCount: blocks.length,
      }),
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
  ): Promise<ApiResult<DownloadAuthorizationResponse>> {
    return requestJson<DownloadAuthorizationResponse>(
      `/api/download/${encodeURIComponent(itemId)}`,
      {
        method: 'POST',
        body: JSON.stringify({}),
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
