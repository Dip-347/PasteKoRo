import { Clock, ShieldCheck, Sparkles, UserX } from 'lucide-react'
import { APP_META, DROP_LIMITS } from '../../constants/appConfig'

const TRUST_HIGHLIGHTS = [
  { icon: UserX, label: 'No registration required' },
  { icon: ShieldCheck, label: 'No login required' },
  { icon: Sparkles, label: 'Temporary content storage' },
  {
    icon: Clock,
    label: `Automatic deletion after ${DROP_LIMITS.expirationDays} days`,
  },
] as const

export function HeroSection() {
  return (
    <section
      id="top"
      className="relative overflow-hidden pb-8 pt-14 sm:pb-12 sm:pt-20"
    >
      <div
        className="pointer-events-none absolute inset-x-0 -top-24 -z-10 mx-auto h-80 max-w-4xl rounded-full bg-gradient-to-r from-indigo-200/45 via-violet-200/35 to-blue-200/45 blur-3xl"
        aria-hidden="true"
      />

      <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
        <div className="animate-fade-in-up inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/90 px-3.5 py-1.5 text-xs font-semibold tracking-wide text-indigo-700 shadow-xs">
          <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" aria-hidden="true" />
          {APP_META.tagline}
        </div>

        <h1 className="animate-fade-in-up-delay-1 mt-6 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-6xl">
          {APP_META.heroHeading}
        </h1>

        <p className="animate-fade-in-up-delay-2 mx-auto mt-5 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
          {APP_META.heroDescription}
        </p>

        <ul
          className="animate-fade-in-up-delay-2 mt-8 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3"
          aria-label="Key PasteKoRo guarantees"
        >
          {TRUST_HIGHLIGHTS.map(({ icon: Icon, label }) => (
            <li
              key={label}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs sm:text-sm"
            >
              <Icon className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <span>{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}
