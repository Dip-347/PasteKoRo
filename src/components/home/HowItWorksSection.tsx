import { Download, Hash, Layers } from 'lucide-react'
import { DROP_LIMITS } from '../../constants/appConfig'

const STEPS = [
  {
    number: '01',
    icon: Layers,
    title: 'Add Your Content Blocks',
    description:
      'Combine pasted text, auto-compressed photos, and files into one ordered Drop — reorder or remove items before generating.',
  },
  {
    number: '02',
    icon: Hash,
    title: 'Get a 6-Digit Access Code',
    description:
      'Click Generate Access Code to save your Drop and receive a unique, random 6-digit numeric code with zero sign-up.',
  },
  {
    number: '03',
    icon: Download,
    title: 'Access Anywhere for 7 Days',
    description: `Enter the code on another device to copy text, preview supported files, or download everything as a ZIP. After ${DROP_LIMITS.expirationDays} days, it deletes automatically.`,
  },
] as const

export function HowItWorksSection() {
  return (
    <section
      id="how-it-works"
      className="border-t border-slate-200/80 bg-white py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-indigo-600">
            How It Works
          </p>
          <h2 className="mt-2.5 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Three simple steps across any device
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base">
            Move assignments, notes, images, and documents between your personal
            device and any lab or shared computer without logging into personal
            accounts.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map(({ number, icon: Icon, title, description }) => (
            <div
              key={number}
              className="relative rounded-2xl border border-slate-200/80 bg-slate-50/70 p-6 transition-colors hover:border-indigo-200 hover:bg-white sm:p-7"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600/10 text-indigo-600">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <span className="font-mono text-sm font-semibold text-slate-400">
                  {number}
                </span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {description}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
