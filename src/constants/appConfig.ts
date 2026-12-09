export const APP_META = {
  name: 'PasteKoRo',
  tagline: 'Paste. Store. Share. Anywhere.',
  heroHeading: 'Your files, anywhere you need them.',
  heroDescription:
    'Transfer text, photos, and files between devices without creating an account. Just create a Drop, share the code, and access your content anywhere.',
  privacyWarning:
    'Drops are temporary and accessible to anyone holding the 6-digit access code. Do not upload sensitive documents or passwords.',
} as const

export const DROP_LIMITS = {
  // Enforced per-file cap matching Supabase Storage Free plan hard limit (50 MB).
  // 100 MB single-file uploads require a provider-plan or infrastructure upgrade.
  maxFileSizeMB: 50,
  maxFileSizeBytes: 50 * 1024 * 1024,
  // Per-Drop application cap (500 MB), bounded by backend's 900 MB global safety quota.
  maxDropSizeMB: 500,
  maxDropSizeBytes: 500 * 1024 * 1024,
  // Existing structural limits matching Worker backend validation.
  maxBlocksPerDrop: 50,
  maxItemsPerDrop: 100,
  maxTextBlockBytes: 5 * 1024 * 1024,
  // Files >= 6 MB use Supabase TUS resumable uploads with 6 MB chunks.
  resumableThresholdBytes: 6 * 1024 * 1024,
  tusChunkSizeBytes: 6 * 1024 * 1024,
  expirationDays: 7,
  accessCodeLength: 6,
  videoSupported: false,
} as const

export const BLOCKED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.avi',
  '.mkv',
  '.webm',
  '.flv',
  '.wmv',
  '.m4v',
  '.3gp',
  '.mpeg',
  '.mpg',
  '.ogv',
] as const

export const COMPRESSIBLE_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export const PREVIEWABLE_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export const PREVIEWABLE_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'text/plain',
] as const
