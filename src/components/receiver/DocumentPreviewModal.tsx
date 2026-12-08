import { useEffect, useState } from 'react'
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  X,
} from 'lucide-react'
import type { ContentItemMetadata } from '../../types/drop'
import { formatBytes } from '../../utils/formatters'

interface DocumentPreviewModalProps {
  item: ContentItemMetadata | null
  previewUrl: string | null
  isLoading: boolean
  errorMessage: string | null
  onClose: () => void
  onDownload: (item: ContentItemMetadata) => void
}

const MAX_INLINE_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024 // 2 MB safe browser text preview cap

export function DocumentPreviewModal({
  item,
  previewUrl,
  isLoading,
  errorMessage,
  onClose,
  onDownload,
}: DocumentPreviewModalProps) {
  const [textBody, setTextBody] = useState<string | null>(null)
  const [textLoading, setTextLoading] = useState(false)
  const [textError, setTextError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const isText = item?.mimeType.toLowerCase().startsWith('text/plain') ?? false
  const isPdf = item?.mimeType.toLowerCase() === 'application/pdf'

  useEffect(() => {
    if (!item) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [item, onClose])

  useEffect(() => {
    if (!item || !previewUrl || !isText) {
      setTextBody(null)
      setTextError(null)
      setTextLoading(false)
      return
    }

    if (item.sizeBytes > MAX_INLINE_TEXT_PREVIEW_BYTES) {
      setTextBody(null)
      setTextError(
        'This text file is larger than 2 MB. Download it to view the full contents smoothly.',
      )
      return
    }

    let cancelled = false
    setTextLoading(true)
    setTextError(null)

    fetch(previewUrl)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.text()
      })
      .then((content) => {
        if (!cancelled) {
          setTextBody(content)
          setTextLoading(false)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTextError('Unable to load text preview. Try downloading the file instead.')
          setTextLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [item, previewUrl, isText])

  if (!item) return null

  const handleCopyText = async () => {
    if (!textBody) return
    try {
      await navigator.clipboard.writeText(textBody)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Document preview: ${item.originalFilename}`}
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900">
              {item.originalFilename}
            </h2>
            <p className="font-mono text-xs text-slate-500">
              {formatBytes(item.sizeBytes)} · {item.mimeType}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isText && textBody !== null && (
              <button
                type="button"
                onClick={() => void handleCopyText()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}

            {isPdf && previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open PDF</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onDownload(item)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-700"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label="Close document preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-slate-50">
          {isLoading || textLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
              <Loader2 className="h-7 w-7 animate-spin text-indigo-600" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium">Loading safe preview...</p>
            </div>
          ) : errorMessage || textError ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <AlertCircle className="h-8 w-8 text-amber-600" aria-hidden="true" />
              <p className="mt-3 max-w-md text-sm text-slate-700">
                {errorMessage ?? textError}
              </p>
            </div>
          ) : isText && textBody !== null ? (
            <pre className="whitespace-pre-wrap break-words p-5 font-mono text-xs leading-relaxed text-slate-800 sm:text-sm">
              {textBody}
            </pre>
          ) : isPdf && previewUrl ? (
            <iframe
              title={`PDF preview of ${item.originalFilename}`}
              src={previewUrl}
              className="h-[72vh] w-full border-0 bg-white"
            />
          ) : (
            <div className="py-16 text-center text-sm text-slate-500">
              Preview is unavailable for this format. Use Download instead.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
