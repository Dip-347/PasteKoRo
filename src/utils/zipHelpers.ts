/**
 * Ensures every entry inside a generated ZIP archive has a unique, clean filename
 * without mutating or losing meaningful original filenames.
 */
export function makeUniqueZipEntryName(
  desiredName: string,
  usedNames: Set<string>,
): string {
  const safeBase =
    desiredName
      .trim()
      .replace(/[\\/]/g, '_')
      .replace(/["<>|:*?]/g, '') || 'file'

  let candidate = safeBase
  let counter = 1
  const lowerUsed = new Set(Array.from(usedNames).map((n) => n.toLowerCase()))

  while (lowerUsed.has(candidate.toLowerCase())) {
    const dot = safeBase.lastIndexOf('.')
    candidate =
      dot > 0
        ? `${safeBase.slice(0, dot)} (${counter})${safeBase.slice(dot)}`
        : `${safeBase} (${counter})`
    counter += 1
  }

  usedNames.add(candidate)
  return candidate
}

/**
 * Generates a readable UTF-8 .txt filename for a Text block when included in ZIP.
 */
export function makeTextBlockFilename(
  blockOrder: number,
  title?: string,
): string {
  const prefix = String(blockOrder + 1).padStart(2, '0')
  const cleanedTitle = (title ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 60)

  if (cleanedTitle.length > 0) {
    return `${prefix}-${cleanedTitle}.txt`
  }
  return `${prefix}-text-note.txt`
}
