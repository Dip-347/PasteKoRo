import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { APP_META, DROP_LIMITS } from '../../constants/appConfig'
import { BrandLogo } from '../common/BrandLogo'

export function Footer() {
  return (
    <footer className="border-t border-slate-200/80 bg-white">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-8 md:flex-row md:items-start">
          <div className="max-w-sm">
            <BrandLogo showTagline />
            <p className="mt-3 text-sm leading-relaxed text-slate-500">
              Account-free temporary sharing for text, photos, and files across
              devices. Every Drop automatically expires after{' '}
              {DROP_LIMITS.expirationDays} days.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-8 gap-y-3 text-sm font-medium text-slate-600">
            <Link to="/" className="transition-colors hover:text-indigo-600">
              Home
            </Link>
            <Link to="/create" className="transition-colors hover:text-indigo-600">
              Create a Drop
            </Link>
            <Link to="/find" className="transition-colors hover:text-indigo-600">
              Find a Drop
            </Link>
            <Link to="/#how-it-works" className="transition-colors hover:text-indigo-600">
              How It Works
            </Link>
            <Link to="/#about" className="transition-colors hover:text-indigo-600">
              About
            </Link>
          </div>
        </div>

        <div className="mt-8 flex items-start gap-2.5 rounded-xl border border-amber-200/70 bg-amber-50/70 px-4 py-3 text-xs leading-relaxed text-amber-900">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <p>{APP_META.privacyWarning}</p>
        </div>

        <div className="mt-6 flex flex-col items-start justify-between gap-2 border-t border-slate-100 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p>
            © {new Date().getFullYear()} {APP_META.name}. {APP_META.tagline}
          </p>
          <p>No account. No login. Temporary {DROP_LIMITS.expirationDays}-day Drops.</p>
        </div>
      </div>
    </footer>
  )
}
