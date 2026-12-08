import { useState } from 'react'
import { FileText, FolderArchive, Image, Plus } from 'lucide-react'
import type { ContentBlockType } from '../../types/drop'

interface AddMoreMenuProps {
  onAddBlock: (type: ContentBlockType) => void
}

const OPTIONS: Array<{
  type: ContentBlockType
  label: string
  description: string
  icon: typeof FileText
  colorClass: string
}> = [
  {
    type: 'text',
    label: 'Paste Text',
    description: 'Notes, links, or code snippets',
    icon: FileText,
    colorClass: 'bg-indigo-50 text-indigo-600',
  },
  {
    type: 'image',
    label: 'Upload Photos',
    description: 'Multiple images with previews',
    icon: Image,
    colorClass: 'bg-violet-50 text-violet-600',
  },
  {
    type: 'file',
    label: 'Upload Files',
    description: 'PDF, DOCX, ZIP, and more',
    icon: FolderArchive,
    colorClass: 'bg-blue-50 text-blue-600',
  },
]

export function AddMoreMenu({ onAddBlock }: AddMoreMenuProps) {
  const [open, setOpen] = useState(false)

  const handleChoose = (type: ContentBlockType) => {
    onAddBlock(type)
    setOpen(false)
  }

  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/80 p-4">
      <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
        <div>
          <p className="text-sm font-semibold text-slate-800">
            Want to include more content in this Drop?
          </p>
          <p className="text-xs text-slate-500">
            Add another text, photo, or file block in any order.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-semibold text-indigo-700 transition-colors hover:border-indigo-300 hover:bg-indigo-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          <Plus
            className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-45' : ''}`}
            aria-hidden="true"
          />
          <span>Add More</span>
        </button>
      </div>

      {open && (
        <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-3">
          {OPTIONS.map(({ type, label, description, icon: Icon, colorClass }) => (
            <button
              key={type}
              type="button"
              onClick={() => handleChoose(type)}
              className="flex items-center gap-3 rounded-xl border border-slate-200/90 bg-white p-3 text-left transition-all hover:border-indigo-300 hover:bg-indigo-50/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${colorClass}`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900">{label}</p>
                <p className="truncate text-xs text-slate-500">{description}</p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
