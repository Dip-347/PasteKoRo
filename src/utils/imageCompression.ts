import imageCompression from 'browser-image-compression'
import { COMPRESSIBLE_IMAGE_MIME_TYPES } from '../constants/appConfig'
import { formatBytes } from './formatters'

export type ImageCompressionStatus =
  | 'compressed'
  | 'kept-original'
  | 'skipped'
  | 'fallback'

export interface ImageCompressionOutcome {
  file: File
  originalSizeBytes: number
  finalSizeBytes: number
  status: ImageCompressionStatus
  note: string
}

const MIN_BYTES_WORTH_COMPRESSING = 40 * 1024 // Skip tiny icons/thumbnails (< 40 KB)

async function hasValidImageSignature(blob: Blob): Promise<boolean> {
  if (blob.size < 12) return false
  try {
    const buf = await blob.slice(0, 12).arrayBuffer()
    const bytes = new Uint8Array(buf)

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    ) {
      return true
    }

    // JPEG: FF D8 FF
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
      return true
    }

    // WebP: RIFF....WEBP
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return true
    }

    return false
  } catch {
    return false
  }
}

export function isCompressibleImage(file: Pick<File, 'type' | 'name'>): boolean {
  const mime = (file.type || '').toLowerCase()
  return (COMPRESSIBLE_IMAGE_MIME_TYPES as readonly string[]).includes(mime)
}

/**
 * Compresses supported raster images (JPG, PNG, WebP) in the browser using
 * `browser-image-compression`, preserving aspect ratio and transparency while
 * verifying the compressed output before replacing the original file.
 * Never compresses non-image files and always falls back safely on errors.
 */
export async function compressImageSafely(
  originalFile: File,
  compressor: typeof imageCompression = imageCompression,
): Promise<ImageCompressionOutcome> {
  const originalSizeBytes = originalFile.size

  if (!isCompressibleImage(originalFile)) {
    return {
      file: originalFile,
      originalSizeBytes,
      finalSizeBytes: originalSizeBytes,
      status: 'skipped',
      note: 'Format kept as original (safe fallback for non-compressible format).',
    }
  }

  if (originalSizeBytes < MIN_BYTES_WORTH_COMPRESSING) {
    return {
      file: originalFile,
      originalSizeBytes,
      finalSizeBytes: originalSizeBytes,
      status: 'kept-original',
      note: 'Already compact — kept original quality.',
    }
  }

  try {
    const compressedBlob = await compressor(originalFile, {
      maxSizeMB: Math.max(0.5, Math.min(8, (originalSizeBytes / (1024 * 1024)) * 0.7)),
      // Avoid unnecessary resolution downscaling on normal photos; only cap huge dimensions
      maxWidthOrHeight: 4096,
      useWebWorker: true,
      initialQuality: 0.82,
      // Keep original MIME type so PNG/WebP transparency is preserved
      fileType: originalFile.type,
      preserveExif: false,
    })

    if (
      !compressedBlob ||
      compressedBlob.size <= 0 ||
      !(await hasValidImageSignature(compressedBlob))
    ) {
      return {
        file: originalFile,
        originalSizeBytes,
        finalSizeBytes: originalSizeBytes,
        status: 'fallback',
        note: 'Compression verification failed — safely kept original image.',
      }
    }

    // Never replace with a larger file
    if (compressedBlob.size >= originalSizeBytes) {
      return {
        file: originalFile,
        originalSizeBytes,
        finalSizeBytes: originalSizeBytes,
        status: 'kept-original',
        note: 'Already optimized — kept original image.',
      }
    }

    const compressedFile = new File([compressedBlob], originalFile.name, {
      type: compressedBlob.type || originalFile.type,
      lastModified: originalFile.lastModified,
    })

    const savedPercent = Math.round(
      ((originalSizeBytes - compressedFile.size) / originalSizeBytes) * 100,
    )

    return {
      file: compressedFile,
      originalSizeBytes,
      finalSizeBytes: compressedFile.size,
      status: 'compressed',
      note: `Compressed ${formatBytes(originalSizeBytes)} → ${formatBytes(compressedFile.size)} (-${savedPercent}%)`,
    }
  } catch {
    return {
      file: originalFile,
      originalSizeBytes,
      finalSizeBytes: originalSizeBytes,
      status: 'fallback',
      note: 'Image compression unavailable for this file — safely kept original.',
    }
  }
}
