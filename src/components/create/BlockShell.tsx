import type { ReactNode } from 'react'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  FileText,
  FolderArchive,
  Image,
  Trash2,
} from 'lucide-react'
import type { ContentBlockType } from '../../types/drop'

interface BlockShellProps {
  type: ContentBlockType
  index: number
  totalBlocks: number
  subtitle: string
  errorMessage?: string
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
  children: ReactNode
}

const BLOCK_STYLES: Record<
  ContentBlockType,
  {
    label: string
    icon: typeof FileText
    badgeClass: string
    accentBorderClass: string
  }
> = {
  text: {
    label: 'Text Block',
    icon: FileText,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200/70',
    accentBorderClass: 'border-l-indigo-500',
  },
  image: {
    label: 'Photos Block',
    icon: Image,
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200/70',
    accentBorderClass: 'border-l-violet-500',
  },
  file: {
    label: 'Files Block',
    icon: FolderArchive,
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200/70',
    accentBorderClass: 'border-l-blue-500',
  },
}

export function BlockShell({
  type,
  index,
  totalBlocks,
  subtitle,
  errorMessage,
  onMoveUp,
  onMoveDown,
  onRemove,
  children,
}: BlockShellProps) {
  const meta = BLOCK_STYLES[type]
  const Icon = meta.icon

  return (
    <section
      aria-label={`${meta.label} #${index + 1}`}
      className={`animate-fade-in-up rounded-2xl border border-l-4 bg-white shadow-2xs transition-colors ${
        errorMessage
          ? 'border-rose-300 border-l-rose-500'
          : `border-slate-200/90 ${meta.accentBorderClass}`
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold ${meta.badgeClass}`}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{meta.label}</span>
          </span>
          <span className="font-mono text-xs font-semibold text-slate-400">
            #{index + 1}
          </span>
          <span className="hidden text-xs text-slate-500 sm:inline">
            · {subtitle}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onMoveUp}
            disabled={index === 0}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/80 text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200/80 disabled:hover:bg-transparent disabled:hover:text-slate-600"
            aria-label={`Move ${meta.label} #${index + 1} up`}
            title="Move block up"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={index === totalBlocks - 1}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/80 text-slate-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-200/80 disabled:hover:bg-transparent disabled:hover:text-slate-600"
            aria-label={`Move ${meta.label} #${index + 1} down`}
            title="Move block down"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="ml-1 inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200/80 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            aria-label={`Remove ${meta.label} #${index + 1}`}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Remove</span>
          </button>
        </div>
      </div>

      <div className="p-5">{children}</div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-b-2xl border-t border-rose-100 bg-rose-50/80 px-5 py-3 text-xs font-medium text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}
    </section>
  )
}
