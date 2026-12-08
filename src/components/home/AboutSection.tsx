import { Clock, FileCheck2, HardDrive, Lock } from 'lucide-react'
import { APP_META, DROP_LIMITS } from '../../constants/appConfig'

const SPECS = [
  {
    icon: HardDrive,
    label: 'File & Drop Limits',
    value: `${DROP_LIMITS.maxFileSizeMB} MB / file · ${DROP_LIMITS.maxDropSizeMB} MB / Drop`,
    note: 'Supports documents, archives, code, text, and images (videos excluded).',
  },
  {
    icon: Clock,
    label: 'Fixed Lifetime',
    value: `Exactly ${DROP_LIMITS.expirationDays} Days`,
    note: 'Server-side UTC expiry makes Drops inaccessible on time and removes stored data.',
  },
  {
    icon: FileCheck2,
    label: 'Smart Image Handling',
    value: 'Automatic Compression',
    note: 'Supported images are compressed client-side to keep transfers fast and lightweight.',
  },
  {
    icon: Lock,
    label: 'Account-Free Privacy',
    value: 'Zero Sign-Up Needed',
    note: 'No personal accounts, no login screens on public PCs, and no public file listings.',
  },
] as const

export function AboutSection() {
  return (
    <section
      id="about"
      className="border-t border-slate-200/80 bg-slate-50 py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 items-start gap-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
              About {APP_META.name}
            </p>
            <h2 className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
              Built for fast, temporary transfers
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-slate-600 sm:text-base">
              Logging into personal messaging apps or cloud drives on a
              university lab PC or shared computer creates unnecessary privacy
              risks. {APP_META.name} keeps things minimal: bundle what you need,
              grab a 6-digit code, retrieve it where you need it, and let it
              disappear after {DROP_LIMITS.expirationDays} days.
            </p>
            <p className="mt-4 text-sm font-medium text-indigo-700">
              No account. No login. No unnecessary complications.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            {SPECS.map(({ icon: Icon, label, value, note }) => (
              <div
                key={label}
                className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs"
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    {label}
                  </span>
                </div>
                <p className="mt-3 font-display text-base font-bold text-slate-900">
                  {value}
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {note}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
