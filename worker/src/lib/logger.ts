type LogLevel = 'info' | 'warn' | 'error'

interface LogEntry {
  level: LogLevel
  event: string
  timestamp: string
  meta?: Record<string, string | number | boolean | null>
}

/**
 * Structured JSON logger for Workers Observability.
 * Never pass access codes, tokens, or secrets into meta.
 */
export function logEvent(
  level: LogLevel,
  event: string,
  meta?: Record<string, string | number | boolean | null>,
): void {
  const entry: LogEntry = {
    level,
    event,
    timestamp: new Date().toISOString(),
    ...(meta ? { meta } : {}),
  }

  const serialized = JSON.stringify(entry)
  if (level === 'error') {
    console.error(serialized)
  } else if (level === 'warn') {
    console.warn(serialized)
  } else {
    console.log(serialized)
  }
}
