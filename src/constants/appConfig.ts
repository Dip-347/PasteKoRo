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
  maxFileSizeMB: 100,
  maxFileSizeBytes: 100 * 1024 * 1024,
  maxDropSizeMB: 500,
  maxDropSizeBytes: 500 * 1024 * 1024,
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

export const PREVIEWABLE_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const

export const PREVIEWABLE_DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'text/plain',
] as const
