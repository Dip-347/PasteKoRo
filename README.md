# PasteKoRo

**Paste. Store. Share. Anywhere.**

PasteKoRo is an account-free, temporary file and content-sharing web application. Transfer text, photos, and files across devices using a unique 6-digit access code — with automatic expiration and deletion after exactly 7 days.

## Technology Stack

- **Frontend:** React, Vite, TypeScript, Tailwind CSS, Lucide React, React Router
- **Testing & Quality:** Vitest, ESLint, strict TypeScript
- **Frontend Hosting:** Netlify (Free Plan)
- **Backend & Storage:** Cloudflare Workers (`pastekoro-api`), Cloudflare D1 (`pastekoro-db`), Supabase Storage (private `pastekoro-storage` bucket), Cloudflare Cron Triggers (planned)

## Development

```bash
npm install
npm run dev
npm test
npm run lint
npm run build
```

## Frontend Routes

- `/` — Homepage (Hero, Create/Find cards, How It Works, About)
- `/create` — Create a Drop workspace (Paste Text, Upload Photos, Upload Files, Add More, Reorder, Validation)
- `/find` — Find a Drop (6-digit numeric access code input)
- `/drop/:code` — Receiver content display (ordered blocks, copy text, image lightbox, download actions, error/expired states)
- `/success` — Drop creation success screen (6-digit code display, copy action, UTC expiration details)
- `/expired` — Expired Drop page

## Project Status

- **Phase 1:** Project Foundation & Initial Deployment (completed)
- **Phase 2:** Complete Frontend Development & Production Deployment (completed)
- **Phase 3:** Cloudflare Infrastructure Setup — Worker (`pastekoro-api`), D1 (`pastekoro-db` + migrations), Supabase Storage (`pastekoro-storage` private bucket) (completed)
- **Phase 4:** Backend API & Drop Management — Full Drop lifecycle, CSPRNG + HMAC-SHA256 6-digit codes, D1-backed hashed-IP rate limiting (`0002_rate_limits.sql`), magic-byte content verification, direct signed uploads/downloads, and live frontend integration (completed)
- **Phase 5:** File Management, Uploads & Downloads — Client-side image compression (`browser-image-compression`) with magic-byte verification & fallback, TUS resumable uploads (`tus-js-client`, 6 MB chunks for ≥ 6 MB files) + idempotent retry, safe TXT/PDF/Image previews, individual downloads, and streaming ZIP downloads (`@zip.js/zip.js`) with progress and duplicate-name deduplication (completed)

## Backend Worker (`worker/`)

```bash
cd worker
npm install
npm run types
npm run typecheck
npm test
npm run migrate:local
npm run deploy
```
