# PasteKoRo

**Paste. Store. Share. Anywhere.**

PasteKoRo is an account-free, temporary file and content-sharing web application. Transfer text, photos, and files across devices using a unique 6-digit access code — with automatic expiration and deletion after exactly 7 days.

## Technology Stack

- **Frontend:** React, Vite, TypeScript, Tailwind CSS, Lucide React, React Router
- **Testing & Quality:** Vitest, ESLint, strict TypeScript
- **Frontend Hosting:** Netlify (Free Plan)
- **Backend & Storage (Upcoming Phases):** Cloudflare Workers, Cloudflare D1, Cloudflare R2, Cloudflare Cron Triggers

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
