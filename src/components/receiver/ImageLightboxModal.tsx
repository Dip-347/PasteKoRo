import { useEffect } from 'react'
import { Download, X } from 'lucide-react'
import type { ContentItemMetadata } from '../../types/drop'
import { formatBytes } from '../../utils/formatters'

interface ImageLightboxModalProps {
  item: ContentItemMetadata | null
  onClose: () => void
  onDownload: (item: ContentItemMetadata) => void
}

export function ImageLightboxModal({
  item,
  onClose,
  onDownload,
}: ImageLightboxModalProps) {
  useEffect(() => {
    if (!item) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [item, onClose])

  if (!item) return null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`Image preview: ${item.originalFilename}`}
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3 text-white">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">
              {item.originalFilename}
            </p>
            <p className="font-mono text-xs text-slate-400">
              {formatBytes(item.sizeBytes)} · {item.mimeType}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onDownload(item)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Close image preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-950 p-4">
          {item.previewUrl ? (
            <img
              src={item.previewUrl}
              alt={item.originalFilename}
              className="max-h-[68vh] w-auto rounded-lg object-contain"
            />
          ) : (
            <p className="py-12 text-sm text-slate-400">
              Image preview is unavailable until backend R2 streaming is connected.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
