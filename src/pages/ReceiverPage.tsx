import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  Clock,
  Download,
  Info,
  Loader2,
  Package,
  ShieldCheck,
} from 'lucide-react'
import { ErrorStateCard } from '../components/common/ErrorStateCard'
import { PageLayout } from '../components/layout/PageLayout'
import { ImageLightboxModal } from '../components/receiver/ImageLightboxModal'
import { ReceiverBlocks } from '../components/receiver/ReceiverBlocks'
import { PREVIEW_SAMPLE_DROP } from '../dev/mockDropData'
import { dropApiService } from '../services/dropApi'
import type {
  ContentItemMetadata,
  DropApiError,
  RetrievedDrop,
} from '../types/drop'
import { isValidAccessCode } from '../utils/dropValidation'
import {
  formatBytes,
  formatRemainingLifetime,
  formatUtcTimestamp,
} from '../utils/formatters'

type ReceiverState =
  | { status: 'loading' }
  | { status: 'loaded'; data: RetrievedDrop }
  | { status: 'error'; error: DropApiError }

export function ReceiverPage() {
  const { code = '' } = useParams()
  const [searchParams] = useSearchParams()
  const previewMode = searchParams.get('preview')

  const [state, setState] = useState<ReceiverState>({ status: 'loading' })
  const [activeImage, setActiveImage] = useState<ContentItemMetadata | null>(
    null,
  )
  const [actionNotice, setActionNotice] = useState<string | null>(null)

  const loadDrop = useCallback(async () => {
    setActionNotice(null)

    if (previewMode === 'demo') {
      setState({
        status: 'loaded',
        data: {
          ...PREVIEW_SAMPLE_DROP,
          accessCode: isValidAccessCode(code)
            ? code
            : PREVIEW_SAMPLE_DROP.accessCode,
        },
      })
      return
    }

    if (previewMode === 'not-found') {
      setState({
        status: 'error',
        error: { code: 'NOT_FOUND', message: 'Drop not found' },
      })
      return
    }

    if (previewMode === 'expired') {
      setState({
        status: 'error',
        error: { code: 'EXPIRED', message: 'This Drop has expired' },
      })
      return
    }

    if (previewMode === 'error') {
      setState({
        status: 'error',
        error: { code: 'SERVER_ERROR', message: 'Something went wrong. Try again' },
      })
      return
    }

    if (!isValidAccessCode(code)) {
      setState({
        status: 'error',
        error: { code: 'INVALID_CODE', message: 'Drop not found' },
      })
      return
    }

    setState({ status: 'loading' })
    const result = await dropApiService.getDropByCode(code)
    if (result.ok) {
      setState({ status: 'loaded', data: result.data })
    } else {
      setState({ status: 'error', error: result.error })
    }
  }, [code, previewMode])

  useEffect(() => {
    void loadDrop()
  }, [loadDrop])

  const handleDownloadItem = async (item: ContentItemMetadata) => {
    if (state.status === 'loaded' && state.data.isPreviewOnly) {
      setActionNotice(
        `Preview mode: "${item.originalFilename}" is sample UI data. Real direct-from-R2 downloads will be enabled in Phase 5.`,
      )
      return
    }

    const res = await dropApiService.requestItemDownload(item.id)
    if (!res.ok) {
      setActionNotice(res.error.message)
      return
    }
    window.open(res.data.downloadUrl, '_blank', 'noopener,noreferrer')
  }

  const handlePreviewDocument = (item: ContentItemMetadata) => {
    if (state.status === 'loaded' && state.data.isPreviewOnly) {
      setActionNotice(
        `Preview mode: Document preview for "${item.originalFilename}" (${item.mimeType}) will stream from R2 in Phase 5.`,
      )
      return
    }
    setActionNotice(
      `Document preview for "${item.originalFilename}" requires active backend streaming (Phase 5).`,
    )
  }

  const handleDownloadAllZip = async () => {
    if (state.status === 'loaded' && state.data.isPreviewOnly) {
      setActionNotice(
        'Preview mode: Download All (ZIP) will fetch real files from R2 and package them efficiently with zip.js in Phase 5.',
      )
      return
    }

    const res = await dropApiService.prepareDownloadAll(code)
    if (!res.ok) {
      setActionNotice(res.error.message)
    }
  }

  const renderContent = () => {
    if (state.status === 'loading') {
      return (
        <div
          role="status"
          aria-live="polite"
          className="mx-auto max-w-2xl rounded-3xl border border-slate-200/90 bg-white p-10 text-center shadow-xs"
        >
          <Loader2
            className="mx-auto h-9 w-9 animate-spin text-indigo-600"
            aria-hidden="true"
          />
          <h1 className="mt-4 text-xl font-bold text-slate-900">
            Checking access code {code}...
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Verifying Drop status and loading content metadata.
          </p>
        </div>
      )
    }

    if (state.status === 'error') {
      const { error } = state

      if (error.code === 'EXPIRED') {
        return (
          <ErrorStateCard
            variant="expired"
            title="This Drop has expired"
            description="Every PasteKoRo Drop automatically expires after 7 days and its stored content is removed."
          />
        )
      }

      if (error.code === 'INVALID_CODE' || error.code === 'NOT_FOUND') {
        return (
          <ErrorStateCard
            variant={error.code === 'INVALID_CODE' ? 'invalid-code' : 'not-found'}
            title="Drop not found"
            description="We could not find an active Drop matching that 6-digit access code. Double-check the code with the Creator."
          />
        )
      }

      if (error.code === 'MISSING_FILE') {
        return (
          <ErrorStateCard
            variant="missing-file"
            title="This content is no longer available"
            description="One or more files associated with this Drop are no longer available in storage."
          />
        )
      }

      if (error.code === 'BACKEND_NOT_CONFIGURED') {
        return (
          <ErrorStateCard
            variant="backend-pending"
            title="Backend verification not connected yet"
            description={`Access code ${code} passed format validation, but live verification requires the Cloudflare Workers + D1 API (Phases 3–4).`}
            detail="No code lookup was faked. Once the Worker API is connected, valid codes will load their stored Drops here."
            extraActions={
              <Link
                to={`/drop/${code}?preview=demo`}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <span>Open Receiver UI Preview</span>
              </Link>
            }
          />
        )
      }

      return (
        <ErrorStateCard
          variant="server-error"
          title="Something went wrong. Try again"
          description={error.message}
          onRetry={() => void loadDrop()}
        />
      )
    }

    const { data } = state
    const downloadableCount = data.items.filter(
      (item) => item.contentType !== 'text',
    ).length

    return (
      <div className="space-y-6">
        {data.isPreviewOnly && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-950 sm:text-sm"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p>
              <strong>UI Preview Mode (Sample Data):</strong> This page shows
              how a retrieved Drop renders in its original Creator block order.
              Real code verification, R2 downloads, and ZIP packaging activate in
              Phases 3–5.
            </p>
          </div>
        )}

        {/* Drop Header Summary */}
        <section className="rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-7">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Read-only Drop</span>
                </span>
                <span className="rounded-full bg-indigo-50 px-3 py-1 font-mono text-xs font-bold tracking-widest text-indigo-700">
                  CODE {data.accessCode}
                </span>
              </div>

              <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                Shared Drop Content
              </h1>

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 sm:text-sm">
                <span className="inline-flex items-center gap-1.5">
                  <Package className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                  {data.drop.itemCount} items ·{' '}
                  {formatBytes(data.drop.totalSizeBytes)}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-indigo-500" aria-hidden="true" />
                  Expires {formatUtcTimestamp(data.drop.expiresAt)} (
                  {formatRemainingLifetime(data.drop.expiresAt)})
                </span>
              </div>
            </div>

            {downloadableCount > 0 && (
              <button
                type="button"
                onClick={handleDownloadAllZip}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                <span>Download All (ZIP)</span>
              </button>
            )}
          </div>
        </section>

        {actionNotice && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-xs font-medium text-indigo-900 sm:text-sm"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
            <span>{actionNotice}</span>
          </div>
        )}

        {/* Ordered Content Blocks */}
        <ReceiverBlocks
          items={data.items}
          onInspectImage={setActiveImage}
          onDownloadItem={(item) => void handleDownloadItem(item)}
          onPreviewDocument={handlePreviewDocument}
        />
      </div>
    )
  }

  return (
    <PageLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="mb-6 flex items-center justify-between gap-4">
          <Link
            to="/find"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-indigo-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Find a Drop</span>
          </Link>
        </div>

        {renderContent()}
      </div>

      <ImageLightboxModal
        item={activeImage}
        onClose={() => setActiveImage(null)}
        onDownload={(item) => void handleDownloadItem(item)}
      />
    </PageLayout>
  )
}
