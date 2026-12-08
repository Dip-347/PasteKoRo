import { useState } from 'react'
import {
  Check,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  FolderArchive,
  Image as ImageIcon,
  Maximize2,
} from 'lucide-react'
import type { ContentItemMetadata } from '../../types/drop'
import { groupItemsByBlockOrder } from '../../utils/blockOrdering'
import { isPreviewableFile } from '../../utils/dropValidation'
import { formatBytes, getReadableFileType } from '../../utils/formatters'

interface ReceiverBlocksProps {
  items: ContentItemMetadata[]
  onInspectImage: (item: ContentItemMetadata) => void
  onDownloadItem: (item: ContentItemMetadata) => void
  onPreviewDocument: (item: ContentItemMetadata) => void
}

export function ReceiverBlocks({
  items,
  onInspectImage,
  onDownloadItem,
  onPreviewDocument,
}: ReceiverBlocksProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const orderedBlocks = groupItemsByBlockOrder(items)

  const handleCopyText = async (item: ContentItemMetadata) => {
    const content = item.textContent ?? ''
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(item.id)
      window.setTimeout(() => {
        setCopiedId((current) => (current === item.id ? null : current))
      }, 2000)
    } catch {
      setCopiedId(null)
    }
  }

  return (
    <div className="space-y-5">
      {orderedBlocks.map((group, blockDisplayIndex) => {
        if (group.contentType === 'text') {
          return group.items.map((item) => (
            <article
              key={item.id}
              className="rounded-2xl border border-slate-200/90 border-l-4 border-l-indigo-500 bg-white shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/70 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Text</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    #{blockDisplayIndex + 1}
                  </span>
                  {item.title && (
                    <h2 className="text-sm font-bold text-slate-900">
                      {item.title}
                    </h2>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleCopyText(item)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {copiedId === item.id ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy Text</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-5">
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-slate-800">
                  {item.textContent ?? ''}
                </pre>
              </div>
            </article>
          ))
        }

        if (group.contentType === 'image') {
          return (
            <section
              key={`image-block-${group.blockOrder}`}
              className="rounded-2xl border border-slate-200/90 border-l-4 border-l-violet-500 bg-white shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200/70 bg-violet-50 px-2.5 py-1 text-xs font-semibold text-violet-700">
                    <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Photos</span>
                  </span>
                  <span className="font-mono text-xs text-slate-400">
                    #{blockDisplayIndex + 1}
                  </span>
                  <span className="text-xs text-slate-500">
                    · {group.items.length}{' '}
                    {group.items.length === 1 ? 'image' : 'images'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                {group.items.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50"
                  >
                    <button
                      type="button"
                      onClick={() => onInspectImage(item)}
                      className="group relative block aspect-video w-full overflow-hidden bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500"
                      aria-label={`Open larger view of ${item.originalFilename}`}
                    >
                      {item.previewUrl ? (
                        <img
                          src={item.previewUrl}
                          alt={item.originalFilename}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-103"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-xs text-slate-400">
                          Image preview pending backend
                        </div>
                      )}
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/75 px-2.5 py-1 text-[11px] font-medium text-white opacity-90 transition-opacity group-hover:opacity-100">
                        <Maximize2 className="h-3 w-3" aria-hidden="true" />
                        <span>View larger</span>
                      </span>
                    </button>

                    <div className="flex items-center justify-between gap-2 bg-white px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p
                          className="truncate text-xs font-semibold text-slate-800"
                          title={item.originalFilename}
                        >
                          {item.originalFilename}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {formatBytes(item.sizeBytes)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDownloadItem(item)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )
        }

        return (
          <section
            key={`file-block-${group.blockOrder}`}
            className="rounded-2xl border border-slate-200/90 border-l-4 border-l-blue-500 bg-white shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/70 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">
                  <FolderArchive className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Files</span>
                </span>
                <span className="font-mono text-xs text-slate-400">
                  #{blockDisplayIndex + 1}
                </span>
                <span className="text-xs text-slate-500">
                  · {group.items.length}{' '}
                  {group.items.length === 1 ? 'file' : 'files'}
                </span>
              </div>
            </div>

            <ul className="divide-y divide-slate-100 p-2 sm:p-3">
              {group.items.map((item) => {
                const canPreview = isPreviewableFile(
                  item.mimeType,
                  item.originalFilename,
                )

                return (
                  <li
                    key={item.id}
                    className="flex flex-col justify-between gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-slate-50 sm:flex-row sm:items-center"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                        <FileIcon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <p
                          className="truncate text-sm font-semibold text-slate-900"
                          title={item.originalFilename}
                        >
                          {item.originalFilename}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {getReadableFileType(
                              item.originalFilename,
                              item.mimeType,
                            )}
                          </span>
                          <span className="font-mono">
                            {formatBytes(item.sizeBytes)}
                          </span>
                          {!canPreview && (
                            <span className="text-[11px] text-slate-400">
                              · Download to open
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {canPreview && (
                        <button
                          type="button"
                          onClick={() => onPreviewDocument(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Preview</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDownloadItem(item)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
