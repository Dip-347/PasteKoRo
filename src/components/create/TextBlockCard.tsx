import type { TextDraftBlock } from '../../types/drop'
import { formatBytes, getUtf8ByteLength } from '../../utils/formatters'
import { BlockShell } from './BlockShell'

interface TextBlockCardProps {
  block: TextDraftBlock
  index: number
  totalBlocks: number
  errorMessage?: string
  onChange: (updates: Partial<Pick<TextDraftBlock, 'title' | 'content'>>) => void
  onMoveUp: () => void
  onMoveDown: () => void
  onRemove: () => void
}

export function TextBlockCard({
  block,
  index,
  totalBlocks,
  errorMessage,
  onChange,
  onMoveUp,
  onMoveDown,
  onRemove,
}: TextBlockCardProps) {
  const bytes =
    getUtf8ByteLength(block.content) +
    (block.title.trim() ? getUtf8ByteLength(block.title) : 0)
  const lineCount = block.content ? block.content.split('\n').length : 0

  return (
    <BlockShell
      type="text"
      index={index}
      totalBlocks={totalBlocks}
      subtitle={
        block.content.trim()
          ? `${block.content.length} chars · ${formatBytes(bytes)}`
          : 'Plain text with preserved line breaks'
      }
      errorMessage={errorMessage}
      onMoveUp={onMoveUp}
      onMoveDown={onMoveDown}
      onRemove={onRemove}
    >
      <div className="space-y-3">
        <div>
          <label
            htmlFor={`${block.id}-title`}
            className="block text-xs font-semibold text-slate-600"
          >
            Block Title <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input
            id={`${block.id}-title`}
            type="text"
            value={block.title}
            onChange={(event) => onChange({ title: event.target.value })}
            placeholder="e.g., Lab instructions, SQL query, meeting links..."
            maxLength={120}
            className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <label
            htmlFor={`${block.id}-content`}
            className="block text-xs font-semibold text-slate-600"
          >
            Text Content
          </label>
          <textarea
            id={`${block.id}-content`}
            rows={5}
            value={block.content}
            onChange={(event) => onChange({ content: event.target.value })}
            placeholder="Type or paste your text here. Line breaks and spacing will be preserved for the Receiver."
            className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 transition-colors focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
          <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
            <span>Line breaks preserved</span>
            <span>
              {lineCount} {lineCount === 1 ? 'line' : 'lines'} · {formatBytes(bytes)}
            </span>
          </div>
        </div>
      </div>
    </BlockShell>
  )
}
