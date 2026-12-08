import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Clock,
  FileX2,
  Home,
  RefreshCw,
  SearchX,
  ServerOff,
} from 'lucide-react'

export type ErrorStateVariant =
  | 'not-found'
  | 'invalid-code'
  | 'expired'
  | 'missing-file'
  | 'backend-pending'
  | 'server-error'

interface ErrorStateCardProps {
  variant: ErrorStateVariant
  title: string
  description: string
  detail?: string
  onRetry?: () => void
  extraActions?: ReactNode
}

const VARIANT_META: Record<
  ErrorStateVariant,
  { icon: typeof SearchX; iconBg: string; badge: string }
> = {
  'not-found': {
    icon: SearchX,
    iconBg: 'bg-slate-100 text-slate-700',
    badge: '404 · Not Found',
  },
  'invalid-code': {
    icon: SearchX,
    iconBg: 'bg-rose-50 text-rose-600',
    badge: 'Invalid Access Code',
  },
  expired: {
    icon: Clock,
    iconBg: 'bg-amber-50 text-amber-600',
    badge: 'Drop Expired',
  },
  'missing-file': {
    icon: FileX2,
    iconBg: 'bg-amber-50 text-amber-600',
    badge: 'Unavailable Content',
  },
  'backend-pending': {
    icon: ServerOff,
    iconBg: 'bg-indigo-50 text-indigo-600',
    badge: 'Backend Not Connected Yet',
  },
  'server-error': {
    icon: AlertTriangle,
    iconBg: 'bg-rose-50 text-rose-600',
    badge: 'Temporary Error',
  },
}

export function ErrorStateCard({
  variant,
  title,
  description,
  detail,
  onRetry,
  extraActions,
}: ErrorStateCardProps) {
  const meta = VARIANT_META[variant]
  const Icon = meta.icon

  return (
    <div className="mx-auto max-w-xl rounded-3xl border border-slate-200/90 bg-white p-8 text-center shadow-xs sm:p-10">
      <div
        className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl ${meta.iconBg}`}
      >
        <Icon className="h-7 w-7" aria-hidden="true" />
      </div>

      <span className="mt-5 inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
        {meta.badge}
      </span>

      <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
        {title}
      </h1>

      <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
        {description}
      </p>

      {detail && (
        <p className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
          {detail}
        </p>
      )}

      <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Try Again</span>
          </button>
        )}

        <Link
          to="/find"
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-5 py-2.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <span>Try Another Code</span>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Home className="h-4 w-4" aria-hidden="true" />
          <span>Home</span>
        </Link>

        {extraActions}
      </div>
    </div>
  )
}
