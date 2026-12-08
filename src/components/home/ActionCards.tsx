import {
  ArrowRight,
  FileText,
  FolderArchive,
  Image,
  KeyRound,
  UploadCloud,
} from 'lucide-react'
import { DROP_LIMITS } from '../../constants/appConfig'
import type { PlannedFeatureAction } from '../../types/drop'

interface ActionCardsProps {
  onSelectAction: (action: PlannedFeatureAction) => void
}

const CODE_SLOTS = ['4', '8', '2', '9', '1', '5'] as const

export function ActionCards({ onSelectAction }: ActionCardsProps) {
  return (
    <section
      aria-label="Primary PasteKoRo actions"
      className="mx-auto max-w-5xl px-4 pb-16 pt-2 sm:px-6 sm:pb-24 lg:px-8"
    >
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Create a Drop Card */}
        <article className="group relative flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-7 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-indigo-300 hover:shadow-xl hover:shadow-indigo-500/10 sm:p-8">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25">
                <UploadCloud className="h-6 w-6" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                Up to {DROP_LIMITS.maxDropSizeMB} MB
              </span>
            </div>

            <h2 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">
              Create a Drop
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              Add text, photos, and files to generate an access code.
            </p>

            <div className="mt-6 grid grid-cols-3 gap-2.5">
              <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-slate-100 bg-slate-50/90 px-2.5 py-3 text-center">
                <FileText className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-700">Paste Text</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-slate-100 bg-slate-50/90 px-2.5 py-3 text-center">
                <Image className="h-4 w-4 text-violet-600" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-700">Photos</span>
              </div>
              <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-slate-100 bg-slate-50/90 px-2.5 py-3 text-center">
                <FolderArchive className="h-4 w-4 text-blue-600" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-700">Files</span>
              </div>
            </div>
          </div>

          <div className="mt-7">
            <button
              type="button"
              onClick={() => onSelectAction('create-drop')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition-all hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              <span>Create a Drop</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
            <p className="mt-3 text-center text-xs text-slate-500">
              Max {DROP_LIMITS.maxFileSizeMB} MB per file · Auto-deletes in{' '}
              {DROP_LIMITS.expirationDays} days
            </p>
          </div>
        </article>

        {/* Find a Drop Card */}
        <article className="group relative flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-7 shadow-sm transition-all duration-200 hover:-translate-y-1 hover:border-blue-300 hover:shadow-xl hover:shadow-blue-500/10 sm:p-8">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-600/25">
                <KeyRound className="h-6 w-6" aria-hidden="true" />
              </div>
              <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                {DROP_LIMITS.accessCodeLength}-Digit Code
              </span>
            </div>

            <h2 className="mt-6 text-2xl font-bold tracking-tight text-slate-900">
              Find a Drop
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
              Enter a 6-digit access code to retrieve shared content.
            </p>

            <div
              className="mt-6 rounded-2xl border border-slate-100 bg-slate-50/90 p-3.5"
              aria-hidden="true"
            >
              <div className="grid grid-cols-6 gap-2">
                {CODE_SLOTS.map((digit, index) => (
                  <div
                    key={`${digit}-${index}`}
                    className="flex h-11 items-center justify-center rounded-xl border border-slate-200/90 bg-white font-mono text-base font-semibold text-slate-400 shadow-2xs"
                  >
                    {digit}
                  </div>
                ))}
              </div>
              <p className="mt-2 text-center text-[11px] font-medium text-slate-400">
                Example 6-digit numeric access code format
              </p>
            </div>
          </div>

          <div className="mt-7">
            <button
              type="button"
              onClick={() => onSelectAction('find-drop')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50/70 px-5 py-3.5 text-sm font-semibold text-indigo-700 transition-all hover:border-indigo-300 hover:bg-indigo-100/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              <span>Find a Drop</span>
              <ArrowRight
                className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </button>
            <p className="mt-3 text-center text-xs text-slate-500">
              View text, preview supported files, or download all as ZIP
            </p>
          </div>
        </article>
      </div>
    </section>
  )
}
