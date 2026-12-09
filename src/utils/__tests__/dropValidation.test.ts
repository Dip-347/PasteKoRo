import { describe, expect, it } from 'vitest'
import { DROP_LIMITS } from '../../constants/appConfig'
import type { DraftContentBlock } from '../../types/drop'
import {
  calculateDraftTotalBytes,
  isImageFile,
  isPreviewableFile,
  isValidAccessCode,
  isVideoFile,
  sanitizeAccessCodeInput,
  validateDropDraft,
  validateIncomingFile,
} from '../dropValidation'
import { formatBytes, formatRemainingLifetime } from '../formatters'

describe('dropValidation', () => {
  it('enforces 6-digit numeric-only access code rules', () => {
    expect(sanitizeAccessCodeInput('48a2-91 599')).toBe('482915')
    expect(isValidAccessCode('482915')).toBe(true)
    expect(isValidAccessCode('48291')).toBe(false)
    expect(isValidAccessCode('48291a')).toBe(false)
    expect(isValidAccessCode('')).toBe(false)
  })

  it('rejects video files by MIME type or extension', () => {
    expect(isVideoFile({ name: 'clip.mp4', type: 'video/mp4' })).toBe(true)
    expect(isVideoFile({ name: 'lecture.MOV', type: '' })).toBe(true)
    expect(isVideoFile({ name: 'report.pdf', type: 'application/pdf' })).toBe(false)

    const videoErr = validateIncomingFile(
      { name: 'demo.mp4', size: 1024, type: 'video/mp4' },
      0,
    )
    expect(videoErr).toContain('video uploads are not supported')
  })

  it('enforces 50 MB per-file and 500 MB per-Drop limits', () => {
    const overIndividual = validateIncomingFile(
      {
        name: 'huge.zip',
        size: DROP_LIMITS.maxFileSizeBytes + 1,
        type: 'application/zip',
      },
      0,
    )
    expect(overIndividual).toContain('50 MB')

    const overTotal = validateIncomingFile(
      {
        name: 'extra.pdf',
        size: 40 * 1024 * 1024,
        type: 'application/pdf',
      },
      470 * 1024 * 1024,
    )
    expect(overTotal).toContain('500 MB')

    const valid = validateIncomingFile(
      { name: 'assignment.pdf', size: 5 * 1024 * 1024, type: 'application/pdf' },
      0,
    )
    expect(valid).toBeNull()
  })

  it('rejects non-images when imagesOnly is enabled', () => {
    expect(isImageFile({ name: 'photo.webp', type: 'image/webp' })).toBe(true)
    const err = validateIncomingFile(
      { name: 'notes.pdf', size: 1024, type: 'application/pdf' },
      0,
      { imagesOnly: true },
    )
    expect(err).toContain('not a supported image')
  })

  it('detects empty blocks and includes text UTF-8 bytes in total Drop size', () => {
    const emptyBlocks: DraftContentBlock[] = [
      { id: 'text-1', type: 'text', title: '', content: '   \n  ' },
      { id: 'file-1', type: 'file', items: [] },
    ]
    const emptyResult = validateDropDraft(emptyBlocks)
    expect(emptyResult.isValid).toBe(false)
    expect(Object.keys(emptyResult.blockErrors)).toHaveLength(2)

    const validBlocks: DraftContentBlock[] = [
      { id: 'text-1', type: 'text', title: 'Notes', content: 'Hello PasteKoRo!' },
    ]
    const validResult = validateDropDraft(validBlocks)
    expect(validResult.isValid).toBe(true)
    expect(validResult.validItemCount).toBe(1)
    expect(calculateDraftTotalBytes(validBlocks)).toBe(21)
  })

  it('identifies safely previewable formats vs download-by-default (never SVG/HTML/DOCX/neutralized octet-stream)', () => {
    expect(isPreviewableFile('application/pdf', 'doc.pdf')).toBe(true)
    expect(isPreviewableFile('image/png', 'pic.png')).toBe(true)
    expect(isPreviewableFile('text/plain', 'readme.txt')).toBe(true)
    expect(isPreviewableFile('image/svg+xml', 'vector.svg')).toBe(false)
    expect(isPreviewableFile('text/html', 'index.html')).toBe(false)
    expect(isPreviewableFile('application/octet-stream', 'disguised.txt')).toBe(
      false,
    )
    expect(isPreviewableFile('application/octet-stream', 'disguised.pdf')).toBe(
      false,
    )
    expect(
      isPreviewableFile(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'paper.docx',
      ),
    ).toBe(false)
  })

  it('enforces structural 50-block and 5 MB text limits matching backend validation', () => {
    const fiftyOneBlocks: DraftContentBlock[] = Array.from(
      { length: 51 },
      (_, idx) => ({
        id: `t-${idx}`,
        type: 'text',
        title: '',
        content: 'ok',
      }),
    )
    const tooManyRes = validateDropDraft(fiftyOneBlocks)
    expect(tooManyRes.isValid).toBe(false)
    expect(tooManyRes.errors.some((e) => e.includes('50'))).toBe(true)

    const oversizedText: DraftContentBlock[] = [
      {
        id: 't-big',
        type: 'text',
        title: '',
        content: 'a'.repeat(5 * 1024 * 1024 + 10),
      },
    ]
    const bigTextRes = validateDropDraft(oversizedText)
    expect(bigTextRes.isValid).toBe(false)
    expect(bigTextRes.blockErrors['t-big']).toContain('5 MB')
  })

  it('formats byte sizes and remaining lifetimes accurately', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB')
    const now = Date.UTC(2026, 11, 8, 10, 0, 0)
    const sevenDaysLater = new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString()
    expect(formatRemainingLifetime(sevenDaysLater, now)).toBe('7d 0h remaining')
    expect(formatRemainingLifetime(new Date(now - 1000).toISOString(), now)).toBe(
      'Expired',
    )
  })
})
