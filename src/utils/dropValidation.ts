import {
  BLOCKED_VIDEO_EXTENSIONS,
  DROP_LIMITS,
  PREVIEWABLE_DOCUMENT_MIME_TYPES,
  PREVIEWABLE_IMAGE_MIME_TYPES,
} from '../constants/appConfig'
import type { DraftContentBlock } from '../types/drop'
import { formatBytes, getFileExtension, getUtf8ByteLength } from './formatters'

export interface DropValidationResult {
  isValid: boolean
  errors: string[]
  blockErrors: Record<string, string>
  totalSizeBytes: number
  validItemCount: number
}

export function isVideoFile(file: { name: string; type: string }): boolean {
  if (file.type.toLowerCase().startsWith('video/')) {
    return true
  }
  const ext = getFileExtension(file.name)
  return (BLOCKED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)
}

export function isImageFile(file: { name: string; type: string }): boolean {
  const mime = file.type.toLowerCase()
  const ext = getFileExtension(file.name)
  // Never treat SVG as a raster previewable photo (security: active XML/script vector)
  if (mime === 'image/svg+xml' || ext === '.svg') {
    return false
  }
  if (mime.startsWith('image/')) {
    return true
  }
  return ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif'].includes(ext)
}

export function isPreviewableFile(mimeType: string, filename: string): boolean {
  const normalized = mimeType.split(';')[0].trim().toLowerCase()
  if (
    normalized === 'image/svg+xml' ||
    normalized === 'text/html' ||
    normalized === 'application/xhtml+xml'
  ) {
    return false
  }
  if ((PREVIEWABLE_IMAGE_MIME_TYPES as readonly string[]).includes(normalized)) {
    return true
  }
  if ((PREVIEWABLE_DOCUMENT_MIME_TYPES as readonly string[]).includes(normalized)) {
    return true
  }
  // Never preview server-neutralized application/octet-stream content inline
  if (normalized) {
    return false
  }
  const ext = getFileExtension(filename)
  return ['.pdf', '.txt', '.jpg', '.jpeg', '.png', '.webp'].includes(ext)
}

export function validateIncomingFile(
  file: { name: string; size: number; type: string },
  currentTotalBytes: number,
  options: { imagesOnly?: boolean } = {},
): string | null {
  if (isVideoFile(file)) {
    return `"${file.name}" was rejected — video uploads are not supported by PasteKoRo.`
  }

  if (options.imagesOnly && !isImageFile(file)) {
    return `"${file.name}" is not a supported image file. Use the Upload Files block for non-image files.`
  }

  if (file.size > DROP_LIMITS.maxFileSizeBytes) {
    return `"${file.name}" (${formatBytes(file.size)}) exceeds the ${DROP_LIMITS.maxFileSizeMB} MB individual file limit.`
  }

  if (currentTotalBytes + file.size > DROP_LIMITS.maxDropSizeBytes) {
    return `Adding "${file.name}" (${formatBytes(file.size)}) would exceed the ${DROP_LIMITS.maxDropSizeMB} MB total Drop size limit.`
  }

  return null
}

export function calculateDraftTotalBytes(blocks: DraftContentBlock[]): number {
  return blocks.reduce((sum, block) => {
    if (block.type === 'text') {
      const titleBytes = block.title.trim() ? getUtf8ByteLength(block.title) : 0
      const contentBytes = block.content ? getUtf8ByteLength(block.content) : 0
      return sum + titleBytes + contentBytes
    }
    const itemsSize = block.items.reduce((acc, item) => acc + item.sizeBytes, 0)
    return sum + itemsSize
  }, 0)
}

export function validateDropDraft(blocks: DraftContentBlock[]): DropValidationResult {
  const errors: string[] = []
  const blockErrors: Record<string, string> = {}
  let validItemCount = 0

  if (blocks.length === 0) {
    errors.push('Add at least one text, photo, or file block before generating an access code.')
  }

  if (blocks.length > DROP_LIMITS.maxBlocksPerDrop) {
    errors.push(`A Drop can contain at most ${DROP_LIMITS.maxBlocksPerDrop} content blocks.`)
  }

  for (const block of blocks) {
    if (block.type === 'text') {
      if (block.content.trim().length === 0) {
        blockErrors[block.id] = 'This text block is empty. Enter text or remove the block.'
      } else if (getUtf8ByteLength(block.content) > DROP_LIMITS.maxTextBlockBytes) {
        blockErrors[block.id] = 'This text block exceeds the maximum 5 MB text limit.'
      } else {
        validItemCount += 1
      }
      continue
    }

    if (block.items.length === 0) {
      blockErrors[block.id] =
        block.type === 'image'
          ? 'This photo block has no images yet. Add at least one photo or remove the block.'
          : 'This file block has no files yet. Add at least one file or remove the block.'
      continue
    }

    let blockHasInvalidItem = false
    for (const item of block.items) {
      if (isVideoFile({ name: item.name, type: item.mimeType })) {
        blockErrors[block.id] = `Remove "${item.name}" — video files are not supported.`
        blockHasInvalidItem = true
        break
      }
      if (item.sizeBytes > DROP_LIMITS.maxFileSizeBytes) {
        blockErrors[block.id] = `"${item.name}" exceeds the ${DROP_LIMITS.maxFileSizeMB} MB per-file limit.`
        blockHasInvalidItem = true
        break
      }
      if (item.status === 'error') {
        blockErrors[block.id] = `Resolve or retry failed upload "${item.name}" before generating.`
        blockHasInvalidItem = true
        break
      }
    }

    if (!blockHasInvalidItem) {
      validItemCount += block.items.length
    }
  }

  if (validItemCount > DROP_LIMITS.maxItemsPerDrop) {
    errors.push(`A Drop can contain at most ${DROP_LIMITS.maxItemsPerDrop} total items.`)
  }

  const totalSizeBytes = calculateDraftTotalBytes(blocks)

  if (totalSizeBytes > DROP_LIMITS.maxDropSizeBytes) {
    errors.push(
      `Total Drop size (${formatBytes(totalSizeBytes)}) exceeds the ${DROP_LIMITS.maxDropSizeMB} MB limit. Remove some content to continue.`,
    )
  }

  const emptyBlockCount = Object.keys(blockErrors).length
  if (emptyBlockCount > 0) {
    errors.push(
      emptyBlockCount === 1
        ? 'One content block needs attention before generating your Drop.'
        : `${emptyBlockCount} content blocks need attention before generating your Drop.`,
    )
  }

  if (blocks.length > 0 && validItemCount === 0 && errors.length === 0) {
    errors.push('Add at least one valid content item before generating an access code.')
  }

  return {
    isValid: errors.length === 0 && emptyBlockCount === 0 && validItemCount > 0,
    errors,
    blockErrors,
    totalSizeBytes,
    validItemCount,
  }
}

export function sanitizeAccessCodeInput(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, DROP_LIMITS.accessCodeLength)
}

export function isValidAccessCode(code: string): boolean {
  return new RegExp(`^\\d{${DROP_LIMITS.accessCodeLength}}$`).test(code)
}
