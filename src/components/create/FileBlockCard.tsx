import { useRef, useState } from 'react'
import {
  AlertCircle,
  File as FileIcon,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react'
import { DROP_LIMITS } from '../../constants/appConfig'
import type { FileDraftBlock } from '../../types/drop'
import { formatBytes, getReadableFileType } from '../../utils/formatters'
import { BlockShell } from './BlockShell'

interface FileBlockCardProps {
  block: FileDraftBlock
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

export function FileBlockCard({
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
}: FileBlockCardProps) {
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
      type="file"
      index={index}
      totalBlocks={totalBlocks}
      subtitle={
        block.items.length > 0
          ? `${block.items.length} ${block.items.length === 1 ? 'file' : 'files'} · ${formatBytes(totalSize)}`
          : `Documents, archives, code · Max ${DROP_LIMITS.maxFileSizeMB} MB each`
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
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isDragging
              ? 'border-blue-500 bg-blue-50/70'
              : 'border-slate-200 bg-slate-50/60 hover:border-blue-300 hover:bg-blue-50/40'
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              handleIncoming(event.target.files)
              event.target.value = ''
            }}
          />
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-semibold text-slate-800">
            Click to browse files or drag and drop here
          </p>
          <p className="mt-1 text-xs text-slate-500">
            PDF, DOCX, PPTX, XLSX, TXT, ZIP, RAR, CSV, code & more · Max{' '}
            {DROP_LIMITS.maxFileSizeMB} MB per file · Videos not supported
          </p>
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
          <ul className="space-y-2.5" aria-label="Selected files">
            {block.items.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600 ring-1 ring-slate-200/80">
                      <FileIcon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className="truncate text-sm font-medium text-slate-800"
                        title={item.name}
                      >
                        {item.name}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          {getReadableFileType(item.name, item.mimeType)}
                        </span>
                        <span className="font-mono">{formatBytes(item.sizeBytes)}</span>
                        <span className="text-slate-400">·</span>
                        <span
                          className={
                            item.status === 'error'
                              ? 'font-medium text-rose-600'
                              : 'text-slate-500'
                          }
                        >
                          {item.status === 'ready' && 'Ready for upload'}
                          {item.status === 'uploading' &&
                            `Uploading ${item.progressPercent}%`}
                          {item.status === 'uploaded' && 'Uploaded'}
                          {item.status === 'error' &&
                            (item.errorMessage ?? 'Upload failed')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.status === 'error' && (
                      <button
                        type="button"
                        onClick={() => onRetryItem(item.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                      aria-label={`Remove file ${item.name}`}
                      title="Remove file"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {item.status === 'uploading' && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-200"
                      style={{ width: `${item.progressPercent}%` }}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </BlockShell>
  )
}
