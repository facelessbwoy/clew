# Skye Chat GUI (`/gui/`)

Modular, zero-build ES-module web interface for `skye-backend` over `/ws/stdio`.
For full project history (**PR #1–#53**), see [`CHANGELOG.md`](../../../CHANGELOG.md) and [`docs/PROGRESS.md`](../../../docs/PROGRESS.md).

## Directory Structure

```text
skye-frontend/public/gui/
├── README.md                    # Architecture & module overview
├── index.html                   # Shell, flash-free theme boot, media-split CSS links
├── assets/
│   └── clue-corey.svg           # Mascot SVG used in sub-agent cards
├── vendor/
│   ├── markdown-it.min.mjs      # Vendored markdown-it 15.1.0 ESM build (MIT, no CDN)
│   └── markdown-it.LICENSE.txt  # markdown-it license text
├── styles/
│   ├── tokens.css               # Dark (#0e1a2f) & Light (#fbf8f3) tokens + syntax colors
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
│       └── settings-panel.js    # Skye-style sheet: Appearance/Model/Notifications/API, instant apply
└── modules/
    ├── fileUploads/             # Strict validator, canvas image prep, resilient multipart/fetch
    │                            # API (buffer + retry + fallback), chips, camera/file/drop/paste
    ├── workspaceDesktop/        # Windows 11 style workspace desktop (replaces the old viewer overlay)
    │   ├── index.js             #   mountWorkspaceDesktop(root, {getState,onClose}) → setOpen/refresh/openFile/openUpload/openBrowser
    │   ├── core/                #   registry, windowManager (drag/resize/snap), desktopIcons, taskbar, startMenu, bus, dom, icons
    │   ├── services/            #   shared by apps and shell: api.js (/api/workspace/*), fileIcons.js, touchedFiles.js
    │   └── apps/                #   one folder per app; an app is mount(body, ctx) + one registerApp line in index.js
    │       ├── files/           #     index.js, toolbar (address + command bar), list (details/grid), previewPane, fileTree (nav pane), fileTabs, editor, preview, uploadsFolder, previews/ (image, pdf, notebook, document)
    │       └── browser/         #     index.js (app), miniBrowser.js, tabStrip, bookmarks, bookmarkBar, tabs, history, addressBar, toolbar, viewport (new-tab page), tabOverview, engines/ (iframe, scramjet)
    ├── pluginsManager/          # Plugins, Marketplaces & MCP Connectors UI
    ├── notifications/           # Browser notification manager — one file per category
    │                            # (finished.js, permission.js) + fire-time gating/index
    ├── memory/                  # Memory dialog (import/export) + codex.js AGENTS.md ↔ SKYE.md
    └── buddy/                   # Living companion state, rename, sprites
```

## Theme Tokens

- **Dark (`data-theme="dark"`):** `--bg: #0e1a2f`, `--sidebar-bg: #101c33`, `--surface: #14233d`, `--fg: #f6efe3`, `--accent: #4c9aff`.
- **Light (`data-theme="light"`, cream):** `--bg: #fbf8f3`, `--sidebar-bg: #f6efe3`, `--surface: #ffffff`, `--user-bubble: #e3eeff`, `--fg: #0e1a2f`, `--accent: #1a63c7`.
- **System:** Follows `prefers-color-scheme` live.

## Key Server Endpoints

- `GET /api/buddy` — Buddy companion state.
- `GET /api/providers`, `POST/DELETE /api/providers/key`, `POST /api/providers/test` — Provider config & RAM-only keys.
- `GET /api/plugins/catalog` (+ `/api/plugins/*`) — Plugins, marketplaces, `installedCount`, and MCP auth.
- `GET /api/uploads/policy`, `GET /api/uploads`, `POST /api/uploads` (multipart & raw binary), `GET/DELETE /api/uploads/:id` — File uploads (`10 MB`/file, `10` files, `4h` TTL).
- `GET /vendor/pdfjs/pdf.min.mjs`, `GET /vendor/pdfjs/pdf.worker.min.mjs` — Locally vendored `pdfjs-dist` ESM assets.
- `POST /api/tool/file-raw` — Workspace-scoped raw file reader (`200 KB` cap) for live `Write` diffs.
- `WS /ws/stdio` — Structured `stream-json` bridge with keepalive and upload enrichment (`attachmentIds` → native blocks / `@<absPath>`).
