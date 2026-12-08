import { useEffect } from 'react'
import { Clock, KeyRound, Layers, UploadCloud, X } from 'lucide-react'
import { APP_META, DROP_LIMITS } from '../../constants/appConfig'
import type { PlannedFeatureAction } from '../../types/drop'

interface PhaseNoticeModalProps {
  action: PlannedFeatureAction | null
  onClose: () => void
}

const ACTION_DETAILS: Record<
  PlannedFeatureAction,
  {
    title: string
    badge: string
    summary: string
    roadmapNote: string
    highlights: string[]
  }
> = {
  'create-drop': {
    title: 'Create a Drop',
    badge: 'Foundation Ready — Interactive UI in Phase 2',
    summary:
      'You are viewing the Phase 1 foundation of PasteKoRo. Drop creation is not yet connected to storage so nothing is simulated or faked.',
    roadmapNote:
      'In Phase 2, this opens the multi-block Drop builder (Paste Text, Upload Photos, Upload Files, Add More, Reorder). Live 6-digit code generation and direct-to-R2 uploads connect in Phases 3–5.',
    highlights: [
      `Up to ${DROP_LIMITS.maxFileSizeMB} MB per individual file`,
      `Up to ${DROP_LIMITS.maxDropSizeMB} MB total per Drop`,
      'Automatic client-side image compression before upload',
      `Exact ${DROP_LIMITS.expirationDays}-day UTC expiration and automatic deletion`,
    ],
  },
  'find-drop': {
    title: 'Find a Drop',
    badge: 'Foundation Ready — Retrieval Flow in Phase 2',
    summary:
      'You are viewing the Phase 1 foundation of PasteKoRo. Access code lookup is not yet connected to the Cloudflare Workers + D1 backend.',
    roadmapNote:
      'In Phase 2, this opens the 6-digit numeric code entry and Receiver preview/download interface. Real backend verification, previews, and ZIP downloads connect in Phases 3–5.',
    highlights: [
      `${DROP_LIMITS.accessCodeLength}-digit numeric-only access code verification`,
      'Preserves the exact content block order set by the Creator',
      'Copy text, preview supported images/PDFs/TXT, or download individually',
      'Download All (ZIP) support without modifying stored content',
    ],
  },
}

export function PhaseNoticeModal({ action, onClose }: PhaseNoticeModalProps) {
  useEffect(() => {
    if (!action) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [action, onClose])

  if (!action) return null

  const details = ACTION_DETAILS[action]
  const Icon = action === 'create-drop' ? UploadCloud : KeyRound

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="phase-notice-title"
      onClick={onClose}
    >
      <div
        className="animate-fade-in-up w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-7"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                <Layers className="h-3 w-3" aria-hidden="true" />
                {details.badge}
              </span>
              <h3
                id="phase-notice-title"
                className="mt-1 text-xl font-bold text-slate-900"
              >
                {details.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            aria-label="Close dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          {details.summary}
        </p>

        <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Planned {APP_META.name} Capabilities
          </p>
          <ul className="mt-2.5 space-y-2 text-sm text-slate-700">
            {details.highlights.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500"
                  aria-hidden="true"
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-slate-500">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" aria-hidden="true" />
          <span>{details.roadmapNote}</span>
        </p>

        <div className="mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}
