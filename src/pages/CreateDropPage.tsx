import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  FileText,
  FolderArchive,
  Image,
  Loader2,
  Sparkles,
} from 'lucide-react'
import { AddMoreMenu } from '../components/create/AddMoreMenu'
import { FileBlockCard } from '../components/create/FileBlockCard'
import { PhotoBlockCard } from '../components/create/PhotoBlockCard'
import { TextBlockCard } from '../components/create/TextBlockCard'
import { PageLayout } from '../components/layout/PageLayout'
import { DROP_LIMITS } from '../constants/appConfig'
import { dropApiService, uploadFileToSignedUrl } from '../services/dropApi'
import type {
  ContentBlockType,
  DraftContentBlock,
  DraftFileItem,
} from '../types/drop'
import {
  createBlockId,
  createEmptyBlock,
  moveBlock,
  removeBlockById,
} from '../utils/blockOrdering'
import {
  calculateDraftTotalBytes,
  validateDropDraft,
  validateIncomingFile,
} from '../utils/dropValidation'
import { formatBytes } from '../utils/formatters'

const INITIAL_OPTIONS: Array<{
  type: ContentBlockType
  title: string
  description: string
  hint: string
  icon: typeof FileText
  iconBg: string
  hoverBorder: string
}> = [
  {
    type: 'text',
    title: 'Paste Text',
    description: 'Add notes, code snippets, or links with preserved line breaks.',
    hint: 'Optional block title included',
    icon: FileText,
    iconBg: 'bg-indigo-50 text-indigo-600',
    hoverBorder: 'hover:border-indigo-300',
  },
  {
    type: 'image',
    title: 'Upload Photos',
    description: 'Select multiple photos with live previews before generating.',
    hint: `Max ${DROP_LIMITS.maxFileSizeMB} MB per photo`,
    icon: Image,
    iconBg: 'bg-violet-50 text-violet-600',
    hoverBorder: 'hover:border-violet-300',
  },
  {
    type: 'file',
    title: 'Upload Files',
    description: 'Drag and drop documents, PDFs, archives, or source files.',
    hint: `Max ${DROP_LIMITS.maxFileSizeMB} MB per file`,
    icon: FolderArchive,
    iconBg: 'bg-blue-50 text-blue-600',
    hoverBorder: 'hover:border-blue-300',
  },
]

export function CreateDropPage() {
  const navigate = useNavigate()
  const [blocks, setBlocks] = useState<DraftContentBlock[]>([])
  const [showValidation, setShowValidation] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitProgressText, setSubmitProgressText] = useState('')
  const [submitError, setSubmitError] = useState<string | null>(null)

  const previewUrlsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const urls = previewUrlsRef.current
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url))
      urls.clear()
    }
  }, [])

  const validation = validateDropDraft(blocks)
  const totalBytes = validation.totalSizeBytes
  const sizePercent = Math.min(
    100,
    Math.round((totalBytes / DROP_LIMITS.maxDropSizeBytes) * 100),
  )

  const handleAddBlock = (type: ContentBlockType) => {
    setBlocks((prev) => [...prev, createEmptyBlock(type)])
    setSubmitError(null)
  }

  const handleMoveBlock = (index: number, direction: 'up' | 'down') => {
    setBlocks((prev) => moveBlock(prev, index, direction))
  }

  const handleRemoveBlock = (blockId: string) => {
    setBlocks((prev) => {
      const target = prev.find((b) => b.id === blockId)
      if (target && target.type === 'image') {
        target.items.forEach((item) => {
          if (item.previewUrl) {
            URL.revokeObjectURL(item.previewUrl)
            previewUrlsRef.current.delete(item.previewUrl)
          }
        })
      }
      return removeBlockById(prev, blockId)
    })
    setSubmitError(null)
  }

  const handleUpdateTextBlock = (
    blockId: string,
    updates: { title?: string; content?: string },
  ) => {
    setBlocks((prev) =>
      prev.map((block) =>
        block.id === blockId && block.type === 'text'
          ? { ...block, ...updates }
          : block,
      ),
    )
    setSubmitError(null)
  }

  const updateItemState = (
    blockId: string,
    itemId: string,
    updates: Partial<DraftFileItem>,
  ) => {
    setBlocks((prev) =>
      prev.map((block) => {
        if (block.id !== blockId || block.type === 'text') return block
        return {
          ...block,
          items: block.items.map((item) =>
            item.id === itemId ? { ...item, ...updates } : item,
          ),
        }
      }),
    )
  }

  const handleAddFilesToBlock = (
    blockId: string,
    incoming: FileList | File[],
    imagesOnly: boolean,
  ): string[] => {
    const filesArray = Array.from(incoming)
    const errors: string[] = []
    const accepted: DraftFileItem[] = []
    let runningBytes = calculateDraftTotalBytes(blocks)

    for (const file of filesArray) {
      const error = validateIncomingFile(file, runningBytes, { imagesOnly })
      if (error) {
        errors.push(error)
        continue
      }

      runningBytes += file.size
      let previewUrl: string | undefined
      if (imagesOnly) {
        previewUrl = URL.createObjectURL(file)
        previewUrlsRef.current.add(previewUrl)
      }

      accepted.push({
        id: createBlockId(imagesOnly ? 'image' : 'file'),
        file,
        name: file.name,
        sizeBytes: file.size,
        mimeType: file.type || 'application/octet-stream',
        previewUrl,
        status: 'ready',
        progressPercent: 0,
      })
    }

    if (accepted.length > 0) {
      setBlocks((prev) =>
        prev.map((block) =>
          block.id === blockId && block.type !== 'text'
            ? { ...block, items: [...block.items, ...accepted] }
            : block,
        ),
      )
      setSubmitError(null)
    }

    return errors
  }

  const handleRemoveFileItem = (blockId: string, itemId: string) => {
    setBlocks((prev) =>
      prev.map((block) => {
        if (block.id !== blockId || block.type === 'text') return block
        const target = block.items.find((i) => i.id === itemId)
        if (target?.previewUrl) {
          URL.revokeObjectURL(target.previewUrl)
          previewUrlsRef.current.delete(target.previewUrl)
        }
        return {
          ...block,
          items: block.items.filter((i) => i.id !== itemId),
        }
      }),
    )
    setSubmitError(null)
  }

  const handleRetryFileItem = (blockId: string, itemId: string) => {
    updateItemState(blockId, itemId, {
      status: 'ready',
      progressPercent: 0,
      errorMessage: undefined,
    })
    setSubmitError(null)
  }

  const handleGenerateAccessCode = async () => {
    setShowValidation(true)
    setSubmitError(null)

    const currentValidation = validateDropDraft(blocks)
    if (!currentValidation.isValid) {
      return
    }

    setIsSubmitting(true)
    setSubmitProgressText('Initializing Drop...')

    const initResult = await dropApiService.initDrop()
    if (!initResult.ok) {
      setIsSubmitting(false)
      setSubmitProgressText('')
      setSubmitError(initResult.error.message)
      return
    }

    const session = {
      dropId: initResult.data.dropId,
      uploadSessionId: initResult.data.uploadSessionId,
      sessionToken: initResult.data.sessionToken,
    }

    const abortAndFail = async (message: string) => {
      await dropApiService.abortPendingDrop(session)
      setIsSubmitting(false)
      setSubmitProgressText('')
      setSubmitError(message)
    }

    try {
      for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
        const block = blocks[blockIndex]

        if (block.type === 'text') {
          setSubmitProgressText(`Saving text block #${blockIndex + 1}...`)
          const textRes = await dropApiService.uploadTextBlock({
            ...session,
            blockOrder: blockIndex,
            itemOrder: 0,
            title: block.title.trim() || undefined,
            textContent: block.content,
          })

          if (!textRes.ok) {
            await abortAndFail(textRes.error.message)
            return
          }
          continue
        }

        for (let itemIndex = 0; itemIndex < block.items.length; itemIndex += 1) {
          const item = block.items[itemIndex]
          setSubmitProgressText(`Uploading "${item.name}"...`)
          updateItemState(block.id, item.id, {
            status: 'uploading',
            progressPercent: 5,
            errorMessage: undefined,
          })

          const authRes = await dropApiService.createUploadAuthorization({
            ...session,
            contentType: block.type,
            blockOrder: blockIndex,
            itemOrder: itemIndex,
            filename: item.name,
            mimeType: item.mimeType,
            sizeBytes: item.sizeBytes,
          })

          if (!authRes.ok) {
            updateItemState(block.id, item.id, {
              status: 'error',
              errorMessage: authRes.error.message,
            })
            await abortAndFail(authRes.error.message)
            return
          }

          const uploadRes = await uploadFileToSignedUrl(
            authRes.data.uploadUrl,
            item.file,
            authRes.data.contentType,
            (percent) => {
              updateItemState(block.id, item.id, {
                status: 'uploading',
                progressPercent: percent,
              })
            },
          )

          if (!uploadRes.ok) {
            updateItemState(block.id, item.id, {
              status: 'error',
              errorMessage: uploadRes.error.message,
            })
            await abortAndFail(uploadRes.error.message)
            return
          }

          const completeRes = await dropApiService.completeUpload({
            ...session,
            itemId: authRes.data.itemId,
          })

          if (!completeRes.ok) {
            updateItemState(block.id, item.id, {
              status: 'error',
              errorMessage: completeRes.error.message,
            })
            await abortAndFail(completeRes.error.message)
            return
          }

          updateItemState(block.id, item.id, {
            status: 'uploaded',
            progressPercent: 100,
          })
        }
      }

      setSubmitProgressText('Generating 6-digit access code...')
      const finalizeResult = await dropApiService.finalizeDrop(session)

      if (!finalizeResult.ok) {
        await abortAndFail(finalizeResult.error.message)
        return
      }

      setIsSubmitting(false)
      setSubmitProgressText('')
      navigate('/success', { state: { createdDrop: finalizeResult.data } })
    } catch {
      await abortAndFail('Something went wrong while creating your Drop. Please retry.')
    }
  }

  return (
    <PageLayout>
      <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 transition-colors hover:text-indigo-600"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Home</span>
            </Link>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              Create a Drop
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 sm:text-base">
              Add text, photos, and files in the exact order you want the Receiver
              to see them.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-2xs">
            <Clock className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            <span>Auto-deletes after {DROP_LIMITS.expirationDays} days</span>
          </div>
        </div>

        {/* Step 1: Initial 3 content options when empty */}
        {blocks.length === 0 ? (
          <section
            aria-label="Choose your first content block"
            className="mt-8 rounded-3xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8"
          >
            <div className="max-w-xl">
              <h2 className="text-lg font-bold text-slate-900">
                Choose what to add first
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                You can mix multiple text, photo, and file blocks in one Drop and
                reorder them before generating your 6-digit code.
              </p>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {INITIAL_OPTIONS.map(
                ({
                  type,
                  title,
                  description,
                  hint,
                  icon: Icon,
                  iconBg,
                  hoverBorder,
                }) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => handleAddBlock(type)}
                    className={`group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-slate-50/60 p-5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:bg-white hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${hoverBorder}`}
                  >
                    <div>
                      <div
                        className={`flex h-11 w-11 items-center justify-center rounded-xl ${iconBg}`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <h3 className="mt-4 text-base font-bold text-slate-900">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {description}
                      </p>
                    </div>
                    <span className="mt-4 inline-block text-[11px] font-semibold text-indigo-600">
                      {hint} →
                    </span>
                  </button>
                ),
              )}
            </div>
          </section>
        ) : (
          <div className="mt-8 space-y-5">
            {/* Drop Size & Status Summary */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-600">
                <span>
                  <strong className="text-slate-900">{blocks.length}</strong>{' '}
                  {blocks.length === 1 ? 'block' : 'blocks'} ·{' '}
                  <strong className="text-slate-900">
                    {validation.validItemCount}
                  </strong>{' '}
                  valid {validation.validItemCount === 1 ? 'item' : 'items'}
                </span>
                <span
                  className={
                    totalBytes > DROP_LIMITS.maxDropSizeBytes
                      ? 'font-semibold text-rose-600'
                      : 'font-mono text-slate-700'
                  }
                >
                  {formatBytes(totalBytes)} / {DROP_LIMITS.maxDropSizeMB} MB
                </span>
              </div>
              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    totalBytes > DROP_LIMITS.maxDropSizeBytes
                      ? 'bg-rose-500'
                      : 'bg-gradient-to-r from-indigo-600 to-violet-600'
                  }`}
                  style={{ width: `${sizePercent}%` }}
                />
              </div>
            </div>

            {/* Ordered Content Blocks */}
            <div className="space-y-4">
              {blocks.map((block, index) => {
                const blockError = showValidation
                  ? validation.blockErrors[block.id]
                  : undefined

                if (block.type === 'text') {
                  return (
                    <TextBlockCard
                      key={block.id}
                      block={block}
                      index={index}
                      totalBlocks={blocks.length}
                      errorMessage={blockError}
                      onChange={(updates) => handleUpdateTextBlock(block.id, updates)}
                      onMoveUp={() => handleMoveBlock(index, 'up')}
                      onMoveDown={() => handleMoveBlock(index, 'down')}
                      onRemove={() => handleRemoveBlock(block.id)}
                    />
                  )
                }

                if (block.type === 'image') {
                  return (
                    <PhotoBlockCard
                      key={block.id}
                      block={block}
                      index={index}
                      totalBlocks={blocks.length}
                      errorMessage={blockError}
                      onAddFiles={(files) =>
                        handleAddFilesToBlock(block.id, files, true)
                      }
                      onRemoveItem={(itemId) =>
                        handleRemoveFileItem(block.id, itemId)
                      }
                      onMoveUp={() => handleMoveBlock(index, 'up')}
                      onMoveDown={() => handleMoveBlock(index, 'down')}
                      onRemove={() => handleRemoveBlock(block.id)}
                    />
                  )
                }

                return (
                  <FileBlockCard
                    key={block.id}
                    block={block}
                    index={index}
                    totalBlocks={blocks.length}
                    errorMessage={blockError}
                    onAddFiles={(files) =>
                      handleAddFilesToBlock(block.id, files, false)
                    }
                    onRemoveItem={(itemId) =>
                      handleRemoveFileItem(block.id, itemId)
                    }
                    onRetryItem={(itemId) => handleRetryFileItem(block.id, itemId)}
                    onMoveUp={() => handleMoveBlock(index, 'up')}
                    onMoveDown={() => handleMoveBlock(index, 'down')}
                    onRemove={() => handleRemoveBlock(block.id)}
                  />
                )
              })}
            </div>

            {/* Add More Block Control */}
            <AddMoreMenu onAddBlock={handleAddBlock} />

            {/* Validation Errors */}
            {showValidation && validation.errors.length > 0 && (
              <div
                role="alert"
                className="space-y-1.5 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
              >
                <p className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Please fix the following before generating your Drop:</span>
                </p>
                <ul className="list-disc space-y-1 pl-6 text-xs sm:text-sm">
                  {validation.errors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* API / Upload Error Banner */}
            {submitError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-900"
              >
                <div className="flex items-start gap-3">
                  <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
                  <div className="space-y-1">
                    <p className="font-semibold">Unable to create Drop</p>
                    <p className="text-xs leading-relaxed sm:text-sm">
                      {submitError}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Generate Access Code Action */}
            <div className="flex flex-col items-stretch justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs sm:flex-row sm:items-center">
              <div className="text-xs leading-relaxed text-slate-600">
                <p className="font-semibold text-slate-900">
                  Ready to finalize this Drop?
                </p>
                <p className="mt-0.5">
                  After generation, Drops cannot be edited, deleted manually, or
                  extended past {DROP_LIMITS.expirationDays} days.
                </p>
              </div>

              <button
                type="button"
                onClick={handleGenerateAccessCode}
                disabled={isSubmitting}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-sm shadow-indigo-600/25 transition-colors hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>{submitProgressText || 'Saving Drop...'}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Generate Access Code</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  )
}
