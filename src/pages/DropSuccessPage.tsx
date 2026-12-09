import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Info,
  PlusCircle,
  Search,
} from 'lucide-react'
import { ErrorStateCard } from '../components/common/ErrorStateCard'
import { PageLayout } from '../components/layout/PageLayout'
import { DROP_LIMITS } from '../constants/appConfig'
import { PREVIEW_SAMPLE_SUCCESS } from '../dev/mockDropData'
import type { CreatedDropResult } from '../types/drop'
import {
  formatBytes,
  formatLocalTimestamp,
  formatRemainingLifetime,
  formatUtcTimestamp,
} from '../utils/formatters'

interface SuccessLocationState {
  createdDrop?: CreatedDropResult
}

export function DropSuccessPage() {
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [copied, setCopied] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const state = (location.state as SuccessLocationState | null) ?? null
  const isPreview = import.meta.env.DEV && searchParams.get('preview') === 'demo'

  const dropResult: CreatedDropResult | null = state?.createdDrop
    ? state.createdDrop
    : isPreview
      ? PREVIEW_SAMPLE_SUCCESS
      : null

  useEffect(() => {
    if (!dropResult) return
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [dropResult])

  const handleCopyCode = async () => {
    if (!dropResult) return
    try {
      await navigator.clipboard.writeText(dropResult.accessCode)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <PageLayout>
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8">
        {!dropResult ? (
          <ErrorStateCard
            variant="not-found"
            title="No recently generated Drop"
            description="Access codes are shown only once right after a Drop is created. Create a new Drop or enter an existing 6-digit code."
            extraActions={
              <Link
                to="/create"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-indigo-700"
              >
                <span>Create a Drop</span>
              </Link>
            }
          />
        ) : (
          <div className="space-y-5">
            {dropResult.isPreviewOnly && (
              <div
                role="status"
                className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-950 sm:text-sm"
              >
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <p>
                  <strong>UI Design Preview Only:</strong> No real Drop was
                  created or saved. This sample view previews the Phase 2
                  success screen before Cloudflare Workers & D1 connect in
                  Phases 3–4.
                </p>
              </div>
            )}

            <section className="rounded-3xl border border-slate-200/90 bg-white p-7 text-center shadow-sm sm:p-10">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
              </div>

              <h1 className="mt-5 text-3xl font-extrabold tracking-tight text-slate-900">
                Your Drop is Ready!
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 sm:text-base">
                Your content has been successfully saved. Use the access code to
                retrieve it from another device.
              </p>

              {/* Six-digit code display */}
              <div className="mt-7 rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5 sm:p-6">
                <p className="text-xs font-semibold uppercase tracking-widest text-indigo-700">
                  6-Digit Access Code
                </p>

                <div
                  className="mx-auto mt-3 grid max-w-sm grid-cols-6 gap-2"
                  aria-label={`Access code ${dropResult.accessCode}`}
                >
                  {dropResult.accessCode.split('').map((digit, index) => (
                    <span
                      key={`${digit}-${index}`}
                      className="flex h-14 items-center justify-center rounded-xl border border-indigo-200/80 bg-white font-mono text-2xl font-bold text-slate-900 shadow-2xs sm:h-16 sm:text-3xl"
                    >
                      {digit}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>Code Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>

              {/* Expiration & Lifetime Details */}
              <div className="mt-6 grid grid-cols-1 gap-3 text-left sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <Clock className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                    <span>Expires At (Server UTC)</span>
                  </p>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">
                    {formatUtcTimestamp(dropResult.expiresAt)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Local: {formatLocalTimestamp(dropResult.expiresAt)}
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Remaining Lifetime & Size
                  </p>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">
                    {formatRemainingLifetime(dropResult.expiresAt, nowMs)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {dropResult.itemCount}{' '}
                    {dropResult.itemCount === 1 ? 'item' : 'items'} ·{' '}
                    {formatBytes(dropResult.totalSizeBytes)} · Fixed{' '}
                    {DROP_LIMITS.expirationDays}-day lifetime
                  </p>
                </div>
              </div>

              {/* Important Creator Restriction Warning */}
              <div className="mt-6 flex items-start gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/80 p-4 text-left text-xs leading-relaxed text-amber-900">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <p>
                  <strong>Important:</strong> Save this 6-digit code now. Once
                  you leave this page, there is no Creator account or management
                  facility to recover, edit, extend, or manually delete this
                  Drop. It will automatically expire after{' '}
                  {DROP_LIMITS.expirationDays} days.
                </p>
              </div>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to={
                    dropResult.isPreviewOnly
                      ? `/drop/${dropResult.accessCode}?preview=demo`
                      : `/drop/${dropResult.accessCode}`
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-5 py-2.5 text-sm font-semibold text-indigo-700 transition-colors hover:bg-indigo-100"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Open Receiver View</span>
                </Link>

                <Link
                  to="/create"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Create Another Drop</span>
                </Link>
              </div>
            </section>
          </div>
        )}
      </div>
    </PageLayout>
  )
}
