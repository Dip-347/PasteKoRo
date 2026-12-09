export interface WorkerEnv extends Env {
  ACCESS_CODE_HMAC_SECRET?: string
  SUPABASE_SERVICE_ROLE_KEY?: string
}

export interface DropRow {
  id: string
  access_code_hash: string
  status: 'pending' | 'active' | 'expired' | 'deleting'
  total_size_bytes: number
  item_count: number
  created_at: string
  expires_at: string
  cleanup_lease_owner?: string | null
  cleanup_lease_expires_at?: string | null
  cleanup_attempts?: number
  cleanup_next_retry_at?: string | null
  cleanup_last_error?: string | null
}

export interface ContentItemRow {
  id: string
  drop_id: string
  content_type: 'text' | 'image' | 'file'
  block_order: number
  item_order: number
  title: string | null
  object_key: string
  original_filename: string
  stored_filename: string
  mime_type: string
  size_bytes: number
  upload_status: 'pending' | 'uploaded' | 'failed'
  created_at: string
}

export interface UploadSessionRow {
  id: string
  drop_id: string
  status: 'pending' | 'uploading' | 'completed' | 'failed'
  created_at: string
  expires_at: string
}
