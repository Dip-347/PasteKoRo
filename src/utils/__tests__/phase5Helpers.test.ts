import { describe, expect, it } from 'vitest'
import { compressImageSafely, isCompressibleImage } from '../imageCompression'
import { makeTextBlockFilename, makeUniqueZipEntryName } from '../zipHelpers'

function makePngBuffer(sizeBytes: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(sizeBytes))
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return bytes
}

describe('Phase 5 imageCompression & safe fallbacks', () => {
  it('identifies compressible raster formats and skips non-images / SVG', () => {
    expect(isCompressibleImage({ name: 'a.jpg', type: 'image/jpeg' })).toBe(true)
    expect(isCompressibleImage({ name: 'b.png', type: 'image/png' })).toBe(true)
    expect(isCompressibleImage({ name: 'c.webp', type: 'image/webp' })).toBe(true)
    expect(isCompressibleImage({ name: 'd.pdf', type: 'application/pdf' })).toBe(false)
    expect(isCompressibleImage({ name: 'e.svg', type: 'image/svg+xml' })).toBe(false)
  })

  it('compresses valid PNG when smaller and preserves filename/MIME', async () => {
    const original = new File([makePngBuffer(120_000)], 'diagram.png', {
      type: 'image/png',
    })
    const fakeCompressor = async () =>
      new File([makePngBuffer(45_000)], 'diagram.png', { type: 'image/png' })

    const outcome = await compressImageSafely(
      original,
      fakeCompressor as unknown as Parameters<typeof compressImageSafely>[1],
    )
    expect(outcome.status).toBe('compressed')
    expect(outcome.finalSizeBytes).toBe(45_000)
    expect(outcome.file.name).toBe('diagram.png')
    expect(outcome.file.type).toBe('image/png')
  })

  it('falls back safely to original when compressor outputs corrupt/invalid bytes', async () => {
    const original = new File([makePngBuffer(100_000)], 'photo.png', {
      type: 'image/png',
    })
    const corruptCompressor = async () =>
      new File([new TextEncoder().encode('NOT A VALID IMAGE')], 'photo.png', {
        type: 'image/png',
      })

    const outcome = await compressImageSafely(
      original,
      corruptCompressor as unknown as Parameters<typeof compressImageSafely>[1],
    )
    expect(outcome.status).toBe('fallback')
    expect(outcome.file).toBe(original)
    expect(outcome.finalSizeBytes).toBe(100_000)
  })

  it('falls back safely to original when compressor throws an error or output is larger', async () => {
    const original = new File([makePngBuffer(90_000)], 'photo.png', {
      type: 'image/png',
    })

    const throwingCompressor = async () => {
      throw new Error('Canvas decode failed')
    }
    const errOutcome = await compressImageSafely(
      original,
      throwingCompressor as unknown as Parameters<typeof compressImageSafely>[1],
    )
    expect(errOutcome.status).toBe('fallback')
    expect(errOutcome.file).toBe(original)

    const largerCompressor = async () =>
      new File([makePngBuffer(110_000)], 'photo.png', { type: 'image/png' })
    const largerOutcome = await compressImageSafely(
      original,
      largerCompressor as unknown as Parameters<typeof compressImageSafely>[1],
    )
    expect(largerOutcome.status).toBe('kept-original')
    expect(largerOutcome.file).toBe(original)
  })

  it('skips non-image files without touching them', async () => {
    const pdf = new File([new TextEncoder().encode('%PDF-1.4')], 'doc.pdf', {
      type: 'application/pdf',
    })
    const outcome = await compressImageSafely(pdf)
    expect(outcome.status).toBe('skipped')
    expect(outcome.file).toBe(pdf)
  })
})

describe('Phase 5 ZIP filename deduplication & text block naming', () => {
  it('generates deterministic unique names for duplicate filenames (case-insensitive)', () => {
    const used = new Set<string>()
    expect(makeUniqueZipEntryName('report.pdf', used)).toBe('report.pdf')
    expect(makeUniqueZipEntryName('report.pdf', used)).toBe('report (1).pdf')
    expect(makeUniqueZipEntryName('REPORT.PDF', used)).toBe('REPORT (2).PDF')
    expect(makeUniqueZipEntryName('README', used)).toBe('README')
    expect(makeUniqueZipEntryName('README', used)).toBe('README (1)')
  })

  it('creates ordered UTF-8 .txt filenames for text blocks', () => {
    expect(makeTextBlockFilename(0, 'Lab Notes')).toBe('01-Lab-Notes.txt')
    expect(makeTextBlockFilename(2, '')).toBe('03-text-note.txt')
  })
})
