export interface InspectedFileResult {
  isDisguisedVideo: boolean
  isActiveWebContent: boolean
  detectedMimeType: string | null
  isConfirmedImage: boolean
}

const VIDEO_FTYP_BRANDS = new Set([
  'isom',
  'iso2',
  'mp41',
  'mp42',
  'qt  ',
  'M4V ',
  'm4v ',
  '3gp4',
  '3gp5',
  '3gp6',
  '3g2a',
  'avc1',
  'hev1',
  'hvc1',
  'dash',
  'msnv',
  'f4v ',
])

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const slice = bytes.subarray(start, Math.min(end, bytes.length))
  let out = ''
  for (let i = 0; i < slice.length; i += 1) {
    out += String.fromCharCode(slice[i])
  }
  return out
}

function startsWithBytes(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false
  for (let i = 0; i < prefix.length; i += 1) {
    if (bytes[i] !== prefix[i]) return false
  }
  return true
}

/**
 * Inspects leading file bytes (magic bytes) so the backend does not rely solely
 * on user-provided MIME types or filename extensions.
 */
export function inspectMagicBytes(
  bytes: Uint8Array,
  filename: string,
  declaredMimeType: string,
): InspectedFileResult {
  // 1. Disguised video container checks
  // MP4 / MOV / M4V / 3GP ISO Base Media File Format ("ftyp" at byte offset 4)
  if (bytes.length >= 12 && asciiSlice(bytes, 4, 8) === 'ftyp') {
    const majorBrand = asciiSlice(bytes, 8, 12)
    // Allow AVIF/HEIC images while blocking video brands
    if (majorBrand === 'avif' || majorBrand === 'avis' || majorBrand === 'mif1') {
      return {
        isDisguisedVideo: false,
        isActiveWebContent: false,
        detectedMimeType: 'image/avif',
        isConfirmedImage: true,
      }
    }
    if (VIDEO_FTYP_BRANDS.has(majorBrand) || majorBrand.startsWith('3gp')) {
      return {
        isDisguisedVideo: true,
        isActiveWebContent: false,
        detectedMimeType: 'video/mp4',
        isConfirmedImage: false,
      }
    }
  }

  // WebM / Matroska MKV (EBML header: 1A 45 DF A3)
  if (startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return {
      isDisguisedVideo: true,
      isActiveWebContent: false,
      detectedMimeType: 'video/webm',
      isConfirmedImage: false,
    }
  }

  // AVI (RIFF....AVI )
  if (
    bytes.length >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'AVI '
  ) {
    return {
      isDisguisedVideo: true,
      isActiveWebContent: false,
      detectedMimeType: 'video/x-msvideo',
      isConfirmedImage: false,
    }
  }

  // FLV (FLV\x01)
  if (startsWithBytes(bytes, [0x46, 0x4c, 0x56, 0x01])) {
    return {
      isDisguisedVideo: true,
      isActiveWebContent: false,
      detectedMimeType: 'video/x-flv',
      isConfirmedImage: false,
    }
  }

  // MPEG Program/Video Stream (00 00 01 BA / 00 00 01 B3)
  if (
    startsWithBytes(bytes, [0x00, 0x00, 0x01, 0xba]) ||
    startsWithBytes(bytes, [0x00, 0x00, 0x01, 0xb3])
  ) {
    return {
      isDisguisedVideo: true,
      isActiveWebContent: false,
      detectedMimeType: 'video/mpeg',
      isConfirmedImage: false,
    }
  }

  // 2. Confirmed safe image magic signatures
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'image/png',
      isConfirmedImage: true,
    }
  }

  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'image/jpeg',
      isConfirmedImage: true,
    }
  }

  const head6 = asciiSlice(bytes, 0, 6)
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'image/gif',
      isConfirmedImage: true,
    }
  }

  if (
    bytes.length >= 12 &&
    asciiSlice(bytes, 0, 4) === 'RIFF' &&
    asciiSlice(bytes, 8, 12) === 'WEBP'
  ) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'image/webp',
      isConfirmedImage: true,
    }
  }

  if (startsWithBytes(bytes, [0x42, 0x4d])) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'image/bmp',
      isConfirmedImage: true,
    }
  }

  // 3. Confirmed PDF signature
  if (asciiSlice(bytes, 0, 5) === '%PDF-') {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'application/pdf',
      isConfirmedImage: false,
    }
  }

  // 4. ZIP / Office Open XML signature
  if (
    startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWithBytes(bytes, [0x50, 0x4b, 0x05, 0x06])
  ) {
    const lowerName = filename.toLowerCase()
    if (lowerName.endsWith('.docx')) {
      return {
        isDisguisedVideo: false,
        isActiveWebContent: false,
        detectedMimeType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        isConfirmedImage: false,
      }
    }
    if (lowerName.endsWith('.xlsx')) {
      return {
        isDisguisedVideo: false,
        isActiveWebContent: false,
        detectedMimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        isConfirmedImage: false,
      }
    }
    if (lowerName.endsWith('.pptx')) {
      return {
        isDisguisedVideo: false,
        isActiveWebContent: false,
        detectedMimeType:
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        isConfirmedImage: false,
      }
    }
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'application/zip',
      isConfirmedImage: false,
    }
  }

  // 5. Active HTML / SVG / Script sniffing (neutralize to octet-stream)
  const bomOffset =
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
      ? 3
      : 0
  const leadingText = asciiSlice(bytes, bomOffset, 256)
    .trimStart()
    .toLowerCase()
  if (
    leadingText.startsWith('<!doctype html') ||
    leadingText.startsWith('<html') ||
    leadingText.startsWith('<script') ||
    leadingText.startsWith('<svg') ||
    leadingText.startsWith('<iframe') ||
    leadingText.includes('<script') ||
    leadingText.includes('<svg') ||
    (leadingText.startsWith('<?xml') && leadingText.includes('<svg'))
  ) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: true,
      detectedMimeType: 'application/octet-stream',
      isConfirmedImage: false,
    }
  }

  // 6. Plain text / CSV / source files fallback (reject binary NUL bytes)
  if (
    declaredMimeType.toLowerCase().startsWith('text/plain') &&
    filename.toLowerCase().endsWith('.txt') &&
    !bytes.includes(0x00)
  ) {
    return {
      isDisguisedVideo: false,
      isActiveWebContent: false,
      detectedMimeType: 'text/plain',
      isConfirmedImage: false,
    }
  }

  return {
    isDisguisedVideo: false,
    isActiveWebContent: false,
    detectedMimeType: null,
    isConfirmedImage: false,
  }
}
