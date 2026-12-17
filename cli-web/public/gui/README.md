# Claude Code Chat GUI (`/gui/`)

Modular, zero-build ES-module web interface for `clew-code` over `/ws/stdio`.
For full project history (**PR #1–#53**), see [`CHANGELOG.md`](../../../CHANGELOG.md) and [`docs/PROGRESS.md`](../../../docs/PROGRESS.md).

## Directory Structure

```text
cli-web/public/gui/
├── README.md                    # Architecture & module overview
├── index.html                   # Shell, flash-free theme boot, media-split CSS links
├── assets/
│   └── clue-corey.svg           # Mascot SVG used in sub-agent cards
├── vendor/
│   ├── markdown-it.min.mjs      # Vendored markdown-it 15.1.0 ESM build (MIT, no CDN)
│   └── markdown-it.LICENSE.txt  # markdown-it license text
├── styles/
│   ├── tokens.css               # Dark (#141413) & Light (#faf9f5) tokens + syntax colors
│   ├── layout.css               # Shared header, title popover, shell, transcript container
│   ├── sidebar.css              # Shared drawer visuals
│   ├── messages.css             # Shared bubbles, rails, thinking verbs, 10-line code blocks
│   ├── cards.css                # Shared tool rows, diffs, permission, AskUser, agent cards
│   ├── controls.css             # Shared floating composer, + popover, Settings modal
│   ├── workspace.css            # Shared Workspace Manager layout & tabs
│   ├── workspace-previews.css   # Shared image, PDF canvas, .ipynb notebook & doc card styles
│   ├── mini-browser.css         # Shared Mini Browser styles
│   ├── plugins.css              # Shared Plugins & MCP manager styles
│   ├── uploads.css              # Shared upload chips, badges (NB/DOC/XLS/PPT/EPUB/ZIP) & errors
│   ├── mobile/                  # Viewport <= 860px (media="(max-width: 860px)")
│   │   └── {base,sidebar,cards,workspace,workspace-previews,plugins,uploads}.css
│   └── desktop/                 # Viewport >= 861px (media="(min-width: 861px)")
│       └── {base,sidebar,cards,workspace,workspace-previews,plugins,uploads}.css
├── js/
│   ├── main.js                  # Entry point: theme, sessions, skills count, modules & transport
│   ├── state/                   # prefs.js, sessions.js, store.js, messageQueue.js
│   ├── protocol/                # mapper.js (stream-json), transport.js (keepalive/reconnect)
│   ├── components/              # header, sidebar, composer, transcript, tool/agent/permission/
│   │                            # ask-user/thinking cards, markdown (vendored markdown-it),
│   │                            # search-results (favicon link list), syntax, diff-view, icons,
│   │                            # spinner-verbs, buddy-badge, custom-select, inspector
│   └── views/
│       └── settings-panel.js    # Claude.ai-style sheet: Appearance/Model/Notifications/API, instant apply
└── modules/
    ├── fileUploads/             # Strict validator, canvas image prep, resilient multipart/fetch
    │                            # API (buffer + retry + fallback), chips, camera/file/drop/paste
    ├── workspaceManager/        # File tree, pill tabs, editor, toolbar, preview router,
    │   └── helpers/             # uploadsFolder, imagePreview, pdfPreview (local pdfjs-dist),
    │                            # notebookPreview (.ipynb), documentCard, fileIcons, api,
    │                            # touchedFiles, miniBrowser/
    ├── pluginsManager/          # Plugins, Marketplaces & MCP Connectors UI
    ├── notifications/           # Browser notification manager — one file per category
    │                            # (finished.js, permission.js) + fire-time gating/index
    ├── memory/                  # Memory dialog (import/export) + codex.js AGENTS.md ↔ CLAUDE.md
    └── buddy/                   # Living companion state, rename, sprites
```

## Theme Tokens

- **Dark (`data-theme="dark"`):** `--bg: #141413`, `--sidebar-bg: #181817`, `--surface: #1f1e1d`, `--fg: #faf9f5`, `--accent: #d97757`.
- **Light (`data-theme="light"`, milk white):** `--bg: #faf9f5`, `--sidebar-bg: #f3f2ec`, `--surface: #ffffff`, `--user-bubble: #eeece3`, `--fg: #141413`, `--accent: #c6613f`.
- **System:** Follows `prefers-color-scheme` live.

## Key Server Endpoints

- `GET /api/buddy` — Buddy companion state.
- `GET /api/providers`, `POST/DELETE /api/providers/key`, `POST /api/providers/test` — Provider config & RAM-only keys.
- `GET /api/plugins/catalog` (+ `/api/plugins/*`) — Plugins, marketplaces, `installedCount`, and MCP auth.
- `GET /api/uploads/policy`, `GET /api/uploads`, `POST /api/uploads` (multipart & raw binary), `GET/DELETE /api/uploads/:id` — File uploads (`10 MB`/file, `10` files, `4h` TTL).
- `GET /vendor/pdfjs/pdf.min.mjs`, `GET /vendor/pdfjs/pdf.worker.min.mjs` — Locally vendored `pdfjs-dist` ESM assets.
- `POST /api/tool/file-raw` — Workspace-scoped raw file reader (`200 KB` cap) for live `Write` diffs.
- `WS /ws/stdio` — Structured `stream-json` bridge with keepalive and upload enrichment (`attachmentIds` → native blocks / `@<absPath>`).
