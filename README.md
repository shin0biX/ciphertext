# CipherPad (`ciphertext`)

A zero-knowledge, client-side encrypted workspace modeled after ProtectedText, built with React, Vite, Tailwind CSS, Express, and SQLite (`node:sqlite`).

## Features

- **Zero-knowledge encryption:** Keys are derived locally in the browser using `PBKDF2-HMAC-SHA256` (310,000 iterations) and payloads are encrypted with `AES-256-GCM`, bound to the workspace slug via Additional Authenticated Data (`cipherpad:v1:<slug>`).
- **Write protection & versioning:** Server updates and deletions are guarded by a separate SHA-256-hashed write verifier and optimistic concurrency (`expectedVersion`).
- **Multi-note workspace:** Resizable/collapsible sidebar, instant note search, context menus (rename, duplicate, delete with undo), `Cmd/Ctrl+K` command palette, `Cmd/Ctrl+F` find in note, and mobile drawer.
- **Obsidian & KaTeX formatting:** Frontmatter properties, callouts (`> [!note]`), `==highlights==`, clickable `[[wikilinks]]`, `#tags`, task checklists, inline/block LaTeX math (`$...$` / `$$...$$`), contextual selection toolbar, and auto-format on paste.

## Requirements

- Node.js 22.5+ (uses built-in `node:sqlite`)

## Local Development

```bash
npm install
npm run dev     # Starts API (:3001) and Vite (:5173)
```

## Production

```bash
npm run build
PORT=3001 NODE_ENV=production npm start
```

Environment variables:
- `PORT` (default `3001`)
- `DB_PATH` (default `./data/cipherpad.db`)
- `NODE_ENV=production` (enables API rate limiting)
- `TRUST_PROXY=1` (trust `X-Forwarded-For`; enable only behind a reverse proxy)

## Tests

```bash
npx tsc --noEmit
npm test
```
