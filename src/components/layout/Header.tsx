import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import { BrandLogo } from '../common/BrandLogo'

export function Header() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const { pathname } = useLocation()

  const closeMenu = () => setMobileMenuOpen(false)

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <BrandLogo />

        <nav className="hidden items-center gap-8 md:flex" aria-label="Primary">
          <Link
            to="/"
            className={`text-sm font-medium transition-colors hover:text-indigo-600 ${
              pathname === '/' ? 'text-indigo-600' : 'text-slate-600'
            }`}
          >
            Home
          </Link>
          <Link
            to="/#how-it-works"
            className="text-sm font-medium text-slate-600 transition-colors hover:text-indigo-600"
          >
            How It Works
          </Link>
          <Link
            to="/#about"
            className="text-sm font-medium text-slate-600 transition-colors hover:text-indigo-600"
          >
            About
          </Link>
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <Link
            to="/find"
            className={`rounded-xl border px-4 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              pathname === '/find'
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50 hover:text-indigo-700'
            }`}
          >
            Find a Drop
          </Link>
          <Link
            to="/create"
            className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            Create a Drop
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="inline-flex items-center justify-center rounded-xl p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 md:hidden"
          aria-expanded={mobileMenuOpen}
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileMenuOpen && (
        <div className="border-t border-slate-200/80 bg-white px-4 pb-5 pt-3 shadow-lg md:hidden">
          <nav className="flex flex-col space-y-1" aria-label="Mobile navigation">
            <Link
              to="/"
              onClick={closeMenu}
              className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-indigo-600"
            >
              Home
            </Link>
            <Link
              to="/#how-it-works"
              onClick={closeMenu}
              className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-indigo-600"
            >
              How It Works
            </Link>
            <Link
              to="/#about"
              onClick={closeMenu}
              className="rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-indigo-600"
            >
              About
            </Link>
          </nav>
          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4">
            <Link
              to="/find"
              onClick={closeMenu}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-center text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              Find a Drop
            </Link>
            <Link
              to="/create"
              onClick={closeMenu}
              className="rounded-xl bg-indigo-600 px-3 py-2.5 text-center text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700"
            >
              Create a Drop
            </Link>
          </div>
        </div>
      )}
    </header>
  )
}
