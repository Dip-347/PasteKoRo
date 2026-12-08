export type ContentBlockType = 'text' | 'image' | 'file'

export type DropStatus = 'pending' | 'active' | 'expired' | 'deleting'

export type UploadItemStatus = 'ready' | 'uploading' | 'uploaded' | 'error'

export type DraftCompressionStatus =
  | 'compressing'
  | 'compressed'
  | 'kept-original'
  | 'skipped'
  | 'fallback'

export interface DraftFileItem {
  id: string
  remoteItemId?: string
  file: File
  name: string
  originalSizeBytes: number
  sizeBytes: number
  mimeType: string
  previewUrl?: string
  status: UploadItemStatus
  progressPercent: number
  errorMessage?: string
  compressionStatus?: DraftCompressionStatus
  compressionNote?: string
}

export interface TextDraftBlock {
  id: string
  remoteItemId?: string
  type: 'text'
  title: string
  content: string
}

export interface PhotoDraftBlock {
  id: string
  type: 'image'
  items: DraftFileItem[]
}

export interface FileDraftBlock {
  id: string
  type: 'file'
  items: DraftFileItem[]
}

export type DraftContentBlock =
  | TextDraftBlock
  | PhotoDraftBlock
  | FileDraftBlock

export interface ContentItemMetadata {
  id: string
  dropId: string
  contentType: ContentBlockType
  blockOrder: number
  itemOrder: number
  title?: string
  textContent?: string
  originalFilename: string
  mimeType: string
  sizeBytes: number
  previewUrl?: string
  createdAt: string
}

export interface DropSummary {
  id: string
  status: DropStatus
  totalSizeBytes: number
  itemCount: number
  createdAt: string
  expiresAt: string
}

export interface RetrievedDrop {
  drop: DropSummary
  accessCode: string
  items: ContentItemMetadata[]
  isPreviewOnly?: boolean
}

export interface CreatedDropResult {
  dropId: string
  accessCode: string
  itemCount: number
  totalSizeBytes: number
  createdAt: string
  expiresAt: string
  isPreviewOnly?: boolean
}

export type DropApiErrorCode =
  | 'BACKEND_NOT_CONFIGURED'
  | 'INVALID_CODE'
  | 'NOT_FOUND'
  | 'EXPIRED'
  | 'MISSING_FILE'
  | 'RATE_LIMITED'
  | 'VALIDATION_ERROR'
  | 'ABORTED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'

export interface DropApiError {
  code: DropApiErrorCode
  message: string
}

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: DropApiError }
