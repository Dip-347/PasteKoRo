export type ContentBlockType = 'text' | 'image' | 'file'

export type DropStatus = 'pending' | 'active' | 'expired' | 'deleting'

export interface ContentItemMetadata {
  id: string
  dropId: string
  contentType: ContentBlockType
  blockOrder: number
  itemOrder: number
  originalFilename: string
  mimeType: string
  sizeBytes: number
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

export type PlannedFeatureAction = 'create-drop' | 'find-drop'
