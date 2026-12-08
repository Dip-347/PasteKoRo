import { useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { DROP_LIMITS } from '../../constants/appConfig'
import type { PhotoDraftBlock } from '../../types/drop'
import { formatBytes } from '../../utils/formatters'
import { BlockShell } from './BlockShell'

interface PhotoBlockCardProps {
  block: PhotoDraftBlock
  index: number
  totalBlocks: number
  errorMessage?: string
  onAddFiles: (files: FileList | File[]) => string[]
  onRemoveItem: (itemId: string) => void
  onRetryItem: (itemId: string) => void
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
}

export function PhotoBlockCard({
  block,
  index,
  totalBlocks,
  errorMessage,
  onAddFiles,
  onRemoveItem,
  onRetryItem,
  onMoveUp,
  onMoveDown,
  onRemove,
}: PhotoBlockCardProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [selectionErrors, setSelectionErrors] = useState<string[]>([])

  const totalSize = block.items.reduce((acc, item) => acc + item.sizeBytes, 0)

  const handleIncoming = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    const errors = onAddFiles(files)
    setSelectionErrors(errors)
  }

  return (
    <BlockShell
      type="image"
      index={index}
      totalBlocks={totalBlocks}
      subtitle={
        block.items.length > 0
          ? `${block.items.length} ${block.items.length === 1 ? 'photo' : 'photos'} · ${formatBytes(totalSize)}`
          : 'Auto-compressed before upload'
      }
      errorMessage={errorMessage}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onRemove={onRemove}
    >
      <div className="space-y-4">
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              inputRef.current?.click()
            }
          }}
          onDragOver={(event) => {
            event.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault()
            setIsDragging(false)
            handleIncoming(event.dataTransfer.files)
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
            isDragging
              ? 'border-violet-500 bg-violet-50/70'
              : 'border-slate-200 bg-slate-50/60 hover:border-violet-300 hover:bg-violet-50/40'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif"
            multiple
            className="hidden"
            onChange={(event) => {
              handleIncoming(event.target.files)
              event.target.value = ''
            }}
          />
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-600">
            <ImagePlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            Click to choose photos or drag and drop here
          </p>
          <p className="mt-1 text-xs text-slate-500">
            JPG, PNG, WebP · Multiple selection supported · Max{' '}
            {DROP_LIMITS.maxFileSizeMB} MB per image
          </p>
          <span className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-violet-200/80">
            <Sparkles className="h-3 w-3" aria-hidden="true" />
            Automatic client-side compression with safe fallback
          </span>
        </div>

        {selectionErrors.length > 0 && (
          <div
            role="alert"
            className="space-y-1 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
          >
            {selectionErrors.map((err) => (
              <p key={err} className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{err}</span>
              </p>
            ))}
          </div>
        )}

        {block.items.length > 0 && (
          <ul
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
            aria-label="Selected photos"
          >
            {block.items.map((item) => (
              <li
                key={item.id}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-slate-100">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-103"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center text-xs text-slate-400">
                      Preview unavailable
                    </div>
                  )}

                  {item.compressionStatus === 'compressing' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50 text-white">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900/80 px-2.5 py-1 text-[11px] font-semibold">
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        <span>Compressing...</span>
                      </span>
                    </div>
                  )}

                  {item.status === 'uploaded' && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-emerald-600/90 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>Uploaded</span>
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-900/75 text-white shadow-sm transition-colors hover:bg-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  aria-label={`Remove image ${item.name}`}
                  title="Remove photo"
                >
                  <X className="h-3.5 w-3.5" />
                </button>

                <div className="flex flex-1 flex-col justify-between gap-1.5 bg-white px-3 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="truncate text-xs font-medium text-slate-800"
                      title={item.name}
                    >
                      {item.name}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">
                      {formatBytes(item.sizeBytes)}
                    </span>
                  </div>

                  {item.compressionNote && (
                    <p
                      className={`text-[11px] leading-snug ${
                        item.compressionStatus === 'compressed'
                          ? 'font-medium text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.compressionNote}
                    </p>
                  )}

                  {item.status === 'uploading' && (
                    <div className="space-y-1 pt-0.5">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-indigo-700">
                        <span>Uploading</span>
                        <span>{item.progressPercent}%</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-indigo-600 transition-all duration-150"
                          style={{ width: `${item.progressPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {item.status === 'error' && (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="truncate text-[11px] font-medium text-rose-600">
                        {item.errorMessage ?? 'Upload failed'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRetryItem(item.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </BlockShell>
  )
}
