export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  )
  const value = bytes / Math.pow(1024, exponent)
  const decimals = exponent === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(decimals)} ${units[exponent]}`
}

export function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

export function formatUtcTimestamp(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    timeZoneName: 'short',
  }).format(date)
}

export function formatLocalTimestamp(isoString: string): string {
  const date = new Date(isoString)
  if (Number.isNaN(date.getTime())) return 'Unknown'
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date)
}

export function formatRemainingLifetime(
  expiresAtIso: string,
  nowMs: number = Date.now(),
): string {
  const expiresMs = new Date(expiresAtIso).getTime()
  if (Number.isNaN(expiresMs)) return 'Unknown'
  const diffMs = expiresMs - nowMs
  if (diffMs <= 0) return 'Expired'

  const totalSeconds = Math.floor(diffMs / 1000)
  const totalMinutes = Math.floor(totalSeconds / 60)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60
  const seconds = totalSeconds % 60

  if (days > 0) {
    return `${days}d ${hours}h remaining`
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m remaining`
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s remaining`
  }
  return `${Math.max(1, seconds)}s remaining`
}

export function getFileExtension(filename: string): string {
  const lastDot = filename.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === filename.length - 1) return ''
  return filename.slice(lastDot).toLowerCase()
}

export function getReadableFileType(filename: string, mimeType: string): string {
  const ext = getFileExtension(filename)
  if (ext) return ext.slice(1).toUpperCase()
  if (mimeType) {
    const slash = mimeType.indexOf('/')
    return slash >= 0 ? mimeType.slice(slash + 1).toUpperCase() : mimeType.toUpperCase()
  }
  return 'FILE'
}
