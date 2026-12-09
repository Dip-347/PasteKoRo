const BLOCKED_VIDEO_EXTENSIONS = new Set([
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
])

const PREVIEWABLE_INLINE_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp',
])

export function isValid6DigitCode(code: string): boolean {
  return /^\d{6}$/.test(code)
}

/**
 * Cryptographically secure uniform random 6-digit numeric string (000000 - 999999).
 * Uses rejection sampling to eliminate modulo bias.
 */
export function generateSecure6DigitCode(): string {
  const max = 1_000_000
  const limit = Math.floor(0x1_0000_0000 / max) * max
  const buf = new Uint32Array(1)

  while (true) {
    crypto.getRandomValues(buf)
    if (buf[0] < limit) {
      return String(buf[0] % max).padStart(6, '0')
    }
  }
}

export function buildRandomObjectKey(dropId: string): string {
  return `drops/${dropId}/${crypto.randomUUID()}`
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null
  }
  const bytes = new Uint8Array(hex.length / 2)
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return bytes
}

export async function computeHmacHex(
  value: string,
  secret: string,
): Promise<string> {
  const key = await importHmacKey(secret)
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(value),
  )
  return bytesToHex(new Uint8Array(signature))
}

export async function verifyHmacHex(
  value: string,
  expectedHex: string,
  secret: string,
): Promise<boolean> {
  const signatureBytes = hexToBytes(expectedHex)
  if (!signatureBytes) return false
  const key = await importHmacKey(secret)
  return crypto.subtle.verify(
    'HMAC',
    key,
    signatureBytes,
    new TextEncoder().encode(value),
  )
}

export async function hashAccessCode(
  code: string,
  secret: string,
): Promise<string> {
  return computeHmacHex(`pastekoro:access-code:${code}`, secret)
}

/**
 * Constant-time comparison for equal-length hex digests (e.g., HMAC hashes).
 */
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false
  }
  let diff = 0
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

export async function createUploadSessionToken(
  dropId: string,
  sessionId: string,
  secret: string,
): Promise<string> {
  return computeHmacHex(`pastekoro:upload-session:${dropId}:${sessionId}`, secret)
}

export async function verifyUploadSessionToken(
  dropId: string,
  sessionId: string,
  token: string,
  secret: string,
): Promise<boolean> {
  return verifyHmacHex(
    `pastekoro:upload-session:${dropId}:${sessionId}`,
    token,
    secret,
  )
}

export function isBlockedVideoFile(filename: string, mimeType: string): boolean {
  if (mimeType.toLowerCase().startsWith('video/')) {
    return true
  }
  const dotIndex = filename.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === filename.length - 1) {
    return false
  }
  return BLOCKED_VIDEO_EXTENSIONS.has(filename.slice(dotIndex).toLowerCase())
}

export function sanitizeFilename(raw: string, fallback = 'file'): string {
  const withoutControlChars = Array.from(raw.trim())
    .filter((ch) => {
      const code = ch.charCodeAt(0)
      return code >= 32 && code !== 127
    })
    .join('')
  const cleaned = withoutControlChars
    .replace(/[\\/]/g, '_')
    .replace(/["<>|:*?]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 180)
  return cleaned.length > 0 ? cleaned : fallback
}

export function isSafePreviewMimeType(mimeType: string): boolean {
  return PREVIEWABLE_INLINE_MIME_TYPES.has(mimeType.toLowerCase())
}

export function sanitizeContentType(
  raw: string | undefined,
  contentType: 'text' | 'image' | 'file',
): string {
  if (contentType === 'text') return 'text/plain; charset=utf-8'
  const normalized = (raw ?? '').split(';')[0].trim().toLowerCase()
  if (!normalized || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(normalized)) {
    return 'application/octet-stream'
  }
  // Never serve active HTML/JS/SVG as executable inline types
  if (
    normalized === 'text/html' ||
    normalized === 'application/javascript' ||
    normalized === 'text/javascript' ||
    normalized === 'image/svg+xml' ||
    normalized === 'application/xhtml+xml'
  ) {
    return 'application/octet-stream'
  }
  return normalized
}
