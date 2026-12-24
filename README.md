# Clew

Web and mobile interface for **Skye** (`skye-backend/`), powered by a lean Node + Python bridge (`skye-frontend/`) with a zero-build ES-module Chat GUI (`/gui/`), raw terminal view (`/`), Plugins & MCP manager, Workspace Manager with in-app PDF & Jupyter notebook previews, and modular file uploads.

## Documentation

- **[`CHANGELOG.md`](CHANGELOG.md)** — Full chronological log of PRs `#1`–`#40`.
- **[`docs/PROGRESS.md`](docs/PROGRESS.md)** — Architecture overview, PR table, module map, upload policy, endpoints, and deployment notes.
- **[`skye-frontend/public/gui/README.md`](skye-frontend/public/gui/README.md)** — Chat GUI module layout, split mobile/desktop CSS, and theme tokens.
- **[`skye-backend/README.md`](skye-backend/README.md)** — Engine source and build notes.

## Repository Layout

- `skye-backend/` — Skye Agent engine source, `build.mjs`, stubs, and bundled `dist/main.js`.
- `skye-frontend/` — Node HTTP/WebSocket server (`server.js`), `server-modules/uploads/`, `plugins-api.js`, in-process provider proxy (`proxy/`), `pty_bridge.py`, and `public/gui/`.
- `Dockerfile`, `render.yaml` — Multi-stage Docker build and Render Blueprint (`skye-backend`, `/healthz`).

## Running Locally

```bash
cd skye-frontend
npm ci
node server.js
```

Open `http://localhost:3000/gui/` for the Chat GUI or `http://localhost:3000/` for the terminal view.

### Common Environment Variables

| Variable | Purpose |
|---|---|
| `PORT` | HTTP listen port (default `3000`). |
| `CLEW_ACCESS_PASSWORD` | Optional HTTP Basic Auth password protecting the app and WebSockets. |
| `ANTHROPIC_API_KEY` | Anthropic API key (or configure runtime keys in Settings; stored in RAM only). |
| `NVIDIA_API_KEY` | Optional NVIDIA NIM provider key. |
| `NIM_DEFAULT_MODEL` | Default model for the NIM proxy provider. |
| `CLEW_UPLOADS_DIR` | Optional temp directory override for uploaded files (default: OS tmp `skye-uploads`). |
| `MCP_OAUTH_PUBLIC_URL` / `RENDER_EXTERNAL_URL` | Public HTTPS origin for automatic MCP OAuth callbacks. |

## Supported File Uploads (`10 MB`/file, up to `10` files)

- **Images:** `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp` (client canvas resize; native image blocks `<= 3.75 MB`).
- **PDFs:** `.pdf` (rendered directly in Workspace Manager via local `pdfjs-dist` `<canvas>`; native document block on Anthropic `<= 3 MB`).
- **Notebooks:** `.ipynb` (JSON validated; full in-app notebook viewer with code, markdown, outputs, and `Preview`/`Source` toggle).
- **Office / ebook / archive containers:** `.docx`, `.xlsx`, `.pptx`, `.epub`, `.odt`, `.ods`, `.odp`, `.zip` (ZIP `PK` magic-byte verified; stored untouched with no extraction and passed via `@<absPath>` for CLI tools).
- **Plain text & code:** non-binary text files passing the `8 KB` buffer check.

---

Copyright © 2026 Cactus.
