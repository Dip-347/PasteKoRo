import type { CreatedDropResult, RetrievedDrop } from '../types/drop'

/**
 * UI-PREVIEW-ONLY SAMPLE DATA (Phase 2).
 *
 * Strictly separated from live backend behavior. Never returned by dropApiService
 * and never shown as a real saved Drop or real download.
 * Used only when a user explicitly opens a `?preview=demo` UI preview route.
 */

const SAMPLE_CREATED_AT = '2026-12-08T10:00:00.000Z'
const SAMPLE_EXPIRES_AT = '2026-12-15T10:00:00.000Z'

const SAMPLE_SVG_BOARD = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#EEF2FF"/>
        <stop offset="100%" stop-color="#E0E7FF"/>
      </linearGradient>
    </defs>
    <rect width="960" height="600" fill="url(#bg)"/>
    <rect x="64" y="64" width="832" height="472" rx="28" fill="#FFFFFF" stroke="#C7D2FE" stroke-width="3"/>
    <text x="112" y="148" font-family="system-ui, sans-serif" font-size="34" font-weight="700" fill="#312E81">CS Lab Architecture Diagram (Sample Preview)</text>
    <rect x="112" y="210" width="210" height="110" rx="18" fill="#4F46E5"/>
    <text x="217" y="274" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="#FFFFFF">React + Vite</text>
    <rect x="375" y="210" width="210" height="110" rx="18" fill="#6366F1"/>
    <text x="480" y="274" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="#FFFFFF">Workers API</text>
    <rect x="638" y="210" width="210" height="110" rx="18" fill="#7C3AED"/>
    <text x="743" y="274" text-anchor="middle" font-family="system-ui, sans-serif" font-size="22" font-weight="600" fill="#FFFFFF">D1 + R2 Storage</text>
    <line x1="322" y1="265" x2="375" y2="265" stroke="#4F46E5" stroke-width="6"/>
    <line x1="585" y1="265" x2="638" y2="265" stroke="#6366F1" stroke-width="6"/>
    <text x="112" y="458" font-family="system-ui, sans-serif" font-size="20" fill="#64748B">UI Preview Placeholder Image — Real uploads connect in Phases 3–5</text>
  </svg>`,
)}`

const SAMPLE_SVG_SLIDE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 960 600">
    <rect width="960" height="600" fill="#F8FAFC"/>
    <rect x="72" y="72" width="816" height="456" rx="28" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="3"/>
    <circle cx="150" cy="150" r="32" fill="#4F46E5" opacity="0.15"/>
    <text x="200" y="160" font-family="system-ui, sans-serif" font-size="30" font-weight="700" fill="#0F172A">Whiteboard Notes — Lecture 07</text>
    <rect x="118" y="220" width="724" height="22" rx="11" fill="#E2E8F0"/>
    <rect x="118" y="268" width="610" height="22" rx="11" fill="#E2E8F0"/>
    <rect x="118" y="316" width="680" height="22" rx="11" fill="#E2E8F0"/>
    <rect x="118" y="364" width="490" height="22" rx="11" fill="#C7D2FE"/>
    <text x="118" y="468" font-family="system-ui, sans-serif" font-size="20" fill="#64748B">UI Preview Placeholder Image — PasteKoRo Phase 2</text>
  </svg>`,
)}`

export const PREVIEW_SAMPLE_SUCCESS: CreatedDropResult = {
  dropId: 'preview-drop-demo',
  accessCode: '482915',
  itemCount: 6,
  totalSizeBytes: 5_432_810,
  createdAt: SAMPLE_CREATED_AT,
  expiresAt: SAMPLE_EXPIRES_AT,
  isPreviewOnly: true,
}

export const PREVIEW_SAMPLE_DROP: RetrievedDrop = {
  accessCode: '482915',
  isPreviewOnly: true,
  drop: {
    id: 'preview-drop-demo',
    status: 'active',
    totalSizeBytes: 5_432_810,
    itemCount: 6,
    createdAt: SAMPLE_CREATED_AT,
    expiresAt: SAMPLE_EXPIRES_AT,
  },
  items: [
    {
      id: 'preview-item-1',
      dropId: 'preview-drop-demo',
      contentType: 'text',
      blockOrder: 0,
      itemOrder: 0,
      title: 'Lab Submission Checklist',
      textContent:
        '1. Open the final PDF report on the lab PC.\n2. Copy the SQL schema snippet from the notes below.\n3. Upload the zipped project archive to the course portal before 4:00 PM.\n\nNote: This is sample UI preview text for Phase 2.',
      originalFilename: 'lab-submission-checklist.txt',
      mimeType: 'text/plain',
      sizeBytes: 224,
      createdAt: SAMPLE_CREATED_AT,
    },
    {
      id: 'preview-item-2',
      dropId: 'preview-drop-demo',
      contentType: 'image',
      blockOrder: 1,
      itemOrder: 0,
      originalFilename: 'architecture-diagram.png',
      mimeType: 'image/png',
      sizeBytes: 342_500,
      previewUrl: SAMPLE_SVG_BOARD,
      createdAt: SAMPLE_CREATED_AT,
    },
    {
      id: 'preview-item-3',
      dropId: 'preview-drop-demo',
      contentType: 'image',
      blockOrder: 1,
      itemOrder: 1,
      originalFilename: 'lecture-07-whiteboard.webp',
      mimeType: 'image/webp',
      sizeBytes: 218_900,
      previewUrl: SAMPLE_SVG_SLIDE,
      createdAt: SAMPLE_CREATED_AT,
    },
    {
      id: 'preview-item-4',
      dropId: 'preview-drop-demo',
      contentType: 'file',
      blockOrder: 2,
      itemOrder: 0,
      originalFilename: 'DBMS_Assignment_Final.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2_148_200,
      createdAt: SAMPLE_CREATED_AT,
    },
    {
      id: 'preview-item-5',
      dropId: 'preview-drop-demo',
      contentType: 'file',
      blockOrder: 2,
      itemOrder: 1,
      originalFilename: 'Project_Presentation.docx',
      mimeType:
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: 1_890_400,
      createdAt: SAMPLE_CREATED_AT,
    },
    {
      id: 'preview-item-6',
      dropId: 'preview-drop-demo',
      contentType: 'file',
      blockOrder: 2,
      itemOrder: 2,
      originalFilename: 'notes_readme.txt',
      mimeType: 'text/plain',
      sizeBytes: 832_586,
      createdAt: SAMPLE_CREATED_AT,
    },
  ],
}
