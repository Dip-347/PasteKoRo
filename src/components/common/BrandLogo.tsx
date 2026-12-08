import { Link } from 'react-router-dom'
import { APP_META } from '../../constants/appConfig'

interface BrandLogoProps {
  showTagline?: boolean
}

export function BrandLogo({ showTagline = false }: BrandLogoProps) {
  return (
    <Link
      to="/"
      className="group inline-flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
      aria-label={`${APP_META.name} — ${APP_META.tagline}`}
    >
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-600/25 transition-transform duration-200 group-hover:scale-105">
        <svg
          className="h-5 w-5"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13h6" />
          <path d="M9 17h4" />
        </svg>
      </span>
      <span className="flex flex-col leading-tight">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          Paste<span className="text-indigo-600">KoRo</span>
        </span>
        {showTagline && (
          <span className="text-[11px] font-medium text-slate-500">
            {APP_META.tagline}
          </span>
        )}
      </span>
    </Link>
  )
}
