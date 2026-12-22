# CipherPad (`ciphertext`)

A zero-knowledge, client-side encrypted workspace modeled after ProtectedText, built with React, Vite, Tailwind CSS, Express, and SQLite (`node:sqlite`).

🌐 **Live:** [vault.shin0bix.dev](https://vault.shin0bix.dev/)

## Features

- **Zero-knowledge encryption:** Keys are derived locally in the browser using `PBKDF2-HMAC-SHA256` (310,000 iterations) and payloads are encrypted with `AES-256-GCM`, bound to the workspace slug via Additional Authenticated Data (`cipherpad:v1:<slug>`).
- **Write protection & versioning:** Server updates and deletions are guarded by a separate SHA-256-hashed write verifier and optimistic concurrency (`expectedVersion`).
- **Multi-note workspace:** Resizable/collapsible sidebar, instant note search, context menus (rename, duplicate, delete with undo), `Cmd/Ctrl+K` command palette, `Cmd/Ctrl+F` find in note, and mobile drawer.
- **Obsidian & KaTeX formatting:** Frontmatter properties, callouts (`> [!note]`), `==highlights==`, clickable `[[wikilinks]]`, `#tags`, task checklists, inline/block LaTeX math (`$...$` / `$$...$$`), contextual selection toolbar, and auto-format on paste.
- **Mermaid diagrams:** Fenced `mermaid` blocks render locally in Read and Split view and are included in Print / Save as PDF.
- **LaTeX delimiters:** Inline math also accepts `\(...\)`. Display math also accepts `\[...\]` on its own line or a fenced `math` block.
- **Workspace PDF export:** Choose **More actions → Export Workspace as PDF** to print every note in sidebar order, with a new page for each note. Choose **Save as PDF** in the browser print dialog.
- **AI Assistant (`Cmd/Ctrl+J`):** Built-in conversational chatbot with selectable note context (**This note**, **All notes**, or **Chat only**), structured note edits/creation with one-click Undo, encrypted chat history saved inside the workspace, and hybrid server key + browser BYOK support.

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
- `OPENCODE_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` (optional shared server keys for the AI Assistant). CipherPad uses the system OpenCode Go credential as a fallback in local development. On a public deployment, configure a shared key only if visitors should be allowed to use it.
- `AI_PROVIDER` (`opencode`, `gemini`, `anthropic`, or `openai`), `OPENCODE_MODEL`, `OPENCODE_BASE_URL`, `GEMINI_MODEL`, `ANTHROPIC_MODEL`, `ANTHROPIC_BASE_URL`, `OPENAI_MODEL`, `OPENAI_BASE_URL` (optional AI defaults). `ALLOW_LOCAL_AI_URLS=1` enables loopback AI endpoints in local development.

In **Workspace Settings → AI Assistant**, enter a provider key, choose a provider or set a custom HTTPS endpoint, then use **Fetch models**. CipherPad sends your chat and the selected note context to that provider when you submit a message. Custom endpoints require their own API key.

## Deployment Notes

- **Reverse proxy:** Run the app behind a reverse proxy such as Nginx or Caddy and serve it over HTTPS. Set `TRUST_PROXY=1` only when the proxy is in front, so rate limiting sees real client IPs.
- **Headers:** The server sends a strict Content-Security-Policy and basic security headers. Make sure the proxy does not remove them.
- **Backup:** All data is in the SQLite file at `DB_PATH` (default `./data/cipherpad.db`). With WAL mode, copy the database with `sqlite3 data/cipherpad.db ".backup 'backup.db'"`, or stop the server and copy `cipherpad.db` with its `-wal` and `-shm` files.
- **Offline drafts:** Unsaved drafts stay in the browser's IndexedDB, encrypted with the workspace key. They are not stored on the server.

## Tests

```bash
npx tsc --noEmit
npm test
```
