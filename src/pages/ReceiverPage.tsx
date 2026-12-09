import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { BlobWriter, HttpReader, TextReader, ZipWriter } from '@zip.js/zip.js'
import {
  ArrowLeft,
  Clock,
  Download,
  Info,
  Loader2,
  Package,
  PlusCircle,
  ShieldCheck,
} from 'lucide-react'
import { ErrorStateCard } from '../components/common/ErrorStateCard'
import { PageLayout } from '../components/layout/PageLayout'
import { DocumentPreviewModal } from '../components/receiver/DocumentPreviewModal'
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
import {
  makeTextBlockFilename,
  makeUniqueZipEntryName,
} from '../utils/zipHelpers'

type ReceiverState =
  | { status: 'loading' }
  | { status: 'loaded'; data: RetrievedDrop }
  | { status: 'error'; error: DropApiError }

interface ActiveDocumentPreview {
  item: ContentItemMetadata
  url: string | null
  isLoading: boolean
  errorMessage: string | null
}

export function ReceiverPage() {
  const { code = '' } = useParams()
  const [searchParams] = useSearchParams()
  const previewMode = import.meta.env.DEV ? searchParams.get('preview') : null

  const [state, setState] = useState<ReceiverState>({ status: 'loading' })
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [activeImage, setActiveImage] = useState<ContentItemMetadata | null>(
    null,
  )
  const [activeDoc, setActiveDoc] = useState<ActiveDocumentPreview | null>(null)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [zipProgress, setZipProgress] = useState<{
    active: boolean
    completed: number
    total: number
    currentFilename: string
  }>({ active: false, completed: 0, total: 0, currentFilename: '' })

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

  useEffect(() => {
    if (state.status !== 'loaded') return
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(timer)
  }, [state.status])

  const transitionToExpired = useCallback((message?: string) => {
    setActiveImage(null)
    setActiveDoc(null)
    setActionNotice(null)
    setState({
      status: 'error',
      error: {
        code: 'EXPIRED',
        message: message || 'This Drop has expired',
      },
    })
  }, [])

  const handleDownloadItem = async (item: ContentItemMetadata) => {
    setActionNotice(null)
    if (state.status !== 'loaded') return

    if (state.data.isPreviewOnly) {
      setActionNotice(
        `Preview mode: "${item.originalFilename}" is sample UI data. Enter a real Drop code to download from private Supabase Storage.`,
      )
      return
    }

    const res = await dropApiService.requestItemDownload(
      item.id,
      state.data.accessCode,
      'download',
    )
    if (!res.ok) {
      if (res.error.code === 'EXPIRED') {
        transitionToExpired(res.error.message)
        return
      }
      setActionNotice(res.error.message)
      return
    }

    const link = document.createElement('a')
    link.href = res.data.downloadUrl
    link.download = res.data.filename
    link.rel = 'noopener noreferrer'
    document.body.appendChild(link)
    link.click()
    link.remove()
  }

  const handlePreviewDocument = async (item: ContentItemMetadata) => {
    setActionNotice(null)
    if (state.status !== 'loaded') return

    if (state.data.isPreviewOnly) {
      setActionNotice(
        `Preview mode: Document preview for "${item.originalFilename}" (${item.mimeType}) works on live Drops stored in Supabase Storage.`,
      )
      return
    }

    setActiveDoc({
      item,
      url: null,
      isLoading: true,
      errorMessage: null,
    })

    const res = await dropApiService.requestItemDownload(
      item.id,
      state.data.accessCode,
      'preview',
    )

    if (!res.ok) {
      if (res.error.code === 'EXPIRED') {
        transitionToExpired(res.error.message)
        return
      }
      setActiveDoc({
        item,
        url: null,
        isLoading: false,
        errorMessage: res.error.message,
      })
      return
    }

    if (res.data.previewable === false) {
      setActiveDoc({
        item,
        url: null,
        isLoading: false,
        errorMessage:
          'This file type cannot be safely previewed in the browser. Click Download instead.',
      })
      return
    }

    setActiveDoc({
      item: { ...item, mimeType: res.data.mimeType || item.mimeType },
      url: res.data.downloadUrl,
      isLoading: false,
      errorMessage: null,
    })
  }

  const handleDownloadAllZip = async () => {
    setActionNotice(null)
    if (state.status !== 'loaded') return

    if (state.data.isPreviewOnly) {
      setActionNotice(
        'Preview mode: Download All (ZIP) packages real files on live Drops.',
      )
      return
    }

    const textItems = state.data.items.filter(
      (i) => i.contentType === 'text' && typeof i.textContent === 'string',
    )
    const downloadableItemsCount = state.data.items.filter(
      (i) => i.contentType !== 'text',
    ).length
    const totalEntries = downloadableItemsCount + textItems.length

    if (totalEntries === 0) {
      setActionNotice('No downloadable content found in this Drop.')
      return
    }

    setZipProgress({
      active: true,
      completed: 0,
      total: totalEntries,
      currentFilename: 'Requesting secure download links...',
    })

    try {
      const manifestRes =
        downloadableItemsCount > 0
          ? await dropApiService.prepareDownloadAll(state.data.accessCode)
          : { ok: true as const, data: { dropId: state.data.drop.id, items: [] } }

      if (!manifestRes.ok) {
        if (manifestRes.error.code === 'EXPIRED') {
          transitionToExpired(manifestRes.error.message)
          return
        }
        setActionNotice(manifestRes.error.message)
        return
      }

      const zipWriter = new ZipWriter(new BlobWriter('application/zip'), {
        bufferedWrite: true,
      })
      const usedNames = new Set<string>()
      let completedCount = 0

      // 1. Add Text blocks in original order as UTF-8 .txt files
      for (const textItem of textItems) {
        const entryName = makeUniqueZipEntryName(
          makeTextBlockFilename(textItem.blockOrder, textItem.title),
          usedNames,
        )
        setZipProgress({
          active: true,
          completed: completedCount,
          total: totalEntries,
          currentFilename: entryName,
        })
        await zipWriter.add(entryName, new TextReader(textItem.textContent ?? ''))
        completedCount += 1
      }

      // 2. Stream uploaded files/images from short-lived signed URLs via HttpReader
      for (const fileItem of manifestRes.data.items) {
        const entryName = makeUniqueZipEntryName(fileItem.filename, usedNames)
        setZipProgress({
          active: true,
          completed: completedCount,
          total: totalEntries,
          currentFilename: entryName,
        })
        await zipWriter.add(entryName, new HttpReader(fileItem.downloadUrl))
        completedCount += 1
      }

      setZipProgress({
        active: true,
        completed: totalEntries,
        total: totalEntries,
        currentFilename: 'Finalizing ZIP archive...',
      })

      const zipBlob = await zipWriter.close()
      const objectUrl = URL.createObjectURL(zipBlob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = `PasteKoRo-${state.data.accessCode}.zip`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000)
    } catch {
      setActionNotice(
        'Failed to generate ZIP archive. Please try downloading files individually.',
      )
    } finally {
      setZipProgress({
        active: false,
        completed: 0,
        total: 0,
        currentFilename: '',
      })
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
            description="Every PasteKoRo Drop automatically expires after 7 days. Once expired, the access code stops working immediately and all stored content is permanently removed."
            extraActions={
              <Link
                to="/create"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-600/20 transition-colors hover:bg-indigo-700"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Create a New Drop</span>
              </Link>
            }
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
            title="API connection not configured"
            description="This frontend build does not have VITE_API_BASE_URL configured yet."
            onRetry={() => void loadDrop()}
          />
        )
      }

      if (error.code === 'RATE_LIMITED') {
        return (
          <ErrorStateCard
            variant="server-error"
            title="Too many attempts"
            description={error.message}
            onRetry={() => void loadDrop()}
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
    const zipPercent =
      zipProgress.total > 0
        ? Math.round((zipProgress.completed / zipProgress.total) * 100)
        : 0

    return (
      <div className="space-y-6">
        {data.isPreviewOnly && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-xs text-amber-950 sm:text-sm"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <p>
              <strong>UI Preview Mode (Sample Data):</strong> Showing sample
              receiver layout. Create a live Drop to test real Supabase Storage
              downloads and previews.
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
                  {formatRemainingLifetime(data.drop.expiresAt, nowMs)})
                </span>
              </div>
            </div>

            {data.items.length > 0 && (
              <button
                type="button"
                onClick={() => void handleDownloadAllZip()}
                disabled={zipProgress.active}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {zipProgress.active ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>
                      Preparing ZIP ({zipProgress.completed}/{zipProgress.total})
                    </span>
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Download All (ZIP)</span>
                  </>
                )}
              </button>
            )}
          </div>

          {zipProgress.active && (
            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="truncate font-medium">
                  Packaging: {zipProgress.currentFilename}
                </span>
                <span className="ml-3 shrink-0 font-mono font-semibold text-indigo-700">
                  {zipPercent}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-200"
                  style={{ width: `${zipPercent}%` }}
                />
              </div>
            </div>
          )}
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
          onPreviewDocument={(item) => void handlePreviewDocument(item)}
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

      <DocumentPreviewModal
        item={activeDoc?.item ?? null}
        previewUrl={activeDoc?.url ?? null}
        isLoading={activeDoc?.isLoading ?? false}
        errorMessage={activeDoc?.errorMessage ?? null}
        onClose={() => setActiveDoc(null)}
        onDownload={(item) => void handleDownloadItem(item)}
      />
    </PageLayout>
  )
}
