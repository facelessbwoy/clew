# Clew — Progress & Architecture Log

Comprehensive record of everything built, verified, and merged on `facelessbwoy/clew` (**PR #1–#40**).
For the chronological release-note log, see [`CHANGELOG.md`](../CHANGELOG.md).

---

## 1. Repository Overview

| Path | Role |
|---|---|
| `clew-code/` | Claude Code engine source (`src/`), build pipeline (`build.mjs`), stubs (`stubs/`), bundled `dist/main.js` (built during Docker deploy or locally). |
| `cli-web/server.js` | Node HTTP + WebSocket server (`0.0.0.0:3000`): serves `/` (raw xterm CLI), `/gui/` (modular Chat GUI), `/vendor/pdfjs/*`, `/healthz`, `/oauth/*`, `/api/*`, `/ws/pty`, `/ws/stdio`. |
| `cli-web/server-modules/uploads/` | Modular file-upload backend: `policy.js`, `multipart.js`, `store.js`, `routes.js`, `message-builder.js`, `index.js`. |
| `cli-web/plugins-api.js` | Plugins, Marketplaces & MCP Connectors backend API (`/api/plugins/*`). |
| `cli-web/proxy/` | In-process loopback-only provider proxy (e.g., NVIDIA NIM) with RAM-only API key store (`key-store.js`). |
| `cli-web/pty_bridge.py` | PTY bridge with `128 KB` drain buffer and resize deduplication for the raw terminal view. |
| `cli-web/public/gui/` | Zero-build ES-module Chat GUI with separated shared, `mobile/`, and `desktop/` stylesheets and feature modules (`fileUploads/`, `workspaceManager/`, `pluginsManager/`). |
| `Dockerfile`, `render.yaml` | Multi-stage Docker / Render Blueprint (`clew-code`, Node 22 + `python3` + `git`, `npm ci --omit=dev` bundling `pdfjs-dist`, `/healthz`). |
| `CHANGELOG.md` | Release-style changelog for PR `#1`–`#40`. |

---

## 2. Pull Request Timeline

| PR | Merge SHA | Summary |
|---|---|---|
| **#1** | `fad868e` | Rename `claude-code-main` to `clew-code`, add `cli-web/`, NIM proxy bridge, local fonts, and Docker/Render deploy. |
| **#2** | `687d0d9` | Fix `color-diff-napi` `.render()` stub and `highlight.js` `_emitter` mismatch in `build.mjs`. |
| **#3** | `8d876bd` | Bring back `/buddy` companion (`Pip`) stubs and `fireCompanionObserver` hook. |
| **#4** | `75c1527` | Anti-freeze fixes (`128 KB` PTY drain, resize dedupe, idle pause `< 100` cols) and `clew-code/README.md`. |
| **#5** | `39d36eb` | Add modular zero-build Chat GUI (`/gui/`) over `/ws/stdio` with sidebar toggle and provider switching fix. |
| **#6** | `986247e` | Refactor `/gui/` layout, tool mapping, chat history drawer, and Anthropic Dark (`#141413`) / Milk White Light (`#faf9f5`) themes. |
| **#7** | `0438423` | Extract all 187 exact Claude Code spinner verbs and 12-frame ping-pong glyph sequence. |
| **#8** | `f88bc0f` | Fix LLM-only work timer, trailing chevrons, chronological tool order, and bottom spinner rail. |
| **#9** | `2793879` | Present-tense verbs for pending tools and immediate permission card dismissal. |
| **#10** | `5a987f4` | Dynamic `can_use_tool` permission cards with `Write`/`Edit` diffs, `permission_suggestions[]`, amend, and deny feedback. |
| **#11** | `8ef31e4` | Syntax highlighting, 10-line scrollable code blocks, and WebSocket `15s` keepalive + reconnect. |
| **#12** | `9ce703a` | Remove assistant brand header and show unthreaded thinking verb at top. |
| **#13** | `52f002e` | Place active thinking verb spinner directly below vertical thread line. |
| **#14** | `d0b5a01` | Deduplicate repeated file actions with `N×` badge and round all four corners of user bubble. |
| **#15** | `5a639ba` | Split `styles/mobile/` & `styles/desktop/` CSS, add interactive `AskUserQuestion` card, and create `docs/PROGRESS.md`. |
| **#16** | `91aed42` | Remove red border box around failed tool rows. |
| **#17** | `1511ec5` | Add Workspace Viewer & modular Mini Browser preview (`workspaceManager/`). |
| **#18** | `b9e2921` | Add multi-file pill tabs and Chrome-style Mini Browser tabs. |
| **#19** | `8bad5f6` | Add priority FIFO message queuing while the agent is working (`messageQueue.js`). |
| **#20** | `faf6ec6` | Style queued messages as boxless monospace ghost lines with `+N` collapse. |
| **#21** | `56f49d6` | Frontend user message truncation and compact UI scale. |
| **#22** | `93e1791` | Wire `Auto mode` / manual orchestrator pill in composer. |
| **#23** | `e1c438b` | Reduce send and stop button sizes to `26px`. |
| **#24** | `908d1bf` | Clean `Bash`/`Write`/`Edit` tool input rendering with diff counters. |
| **#25** | `c759097` | Grok-style nested chat interface for sub-agent cards (`agent-card.js`). |
| **#26** | `215219f` | Stream live sub-agent text, thinking, and tool calls into `Agent` cards. |
| **#27** | `5d21f9d` | Preserve sub-agent card scroll position and fix live timers. |
| **#28** | `74ec8a5` | Replace sub-agent working dot with Clue Corey mascot SVG (`assets/clue-corey.svg`). |
| **#29** | `f3c78ea` | Plugins, Marketplaces & MCP Connectors manager (`plugins-api.js`, `pluginsManager/`) with persistent header. |
| **#30** | `016df93` | Support command/url-path marketplace sources and wire native MCP OAuth + env key auth. |
| **#31** | `8bcd27e` | Hybrid automatic MCP OAuth callback flow (`/oauth/client-metadata.json`, `/oauth/callback`). |
| **#32** | `19bb484` | Fix plugin detail overflow, `Finish setup` action, and stale MCP `needs-auth` cache. |
| **#33** | `9d996aa` | Avoid GitHub API rate limits when loading plugin catalog. |
| **#34** | `6db40f4` | Fix `"Server not found"` error when authenticating dynamically loaded plugin MCP servers. |
| **#35** | `86f1f14` | Remove `"Tools & map"` item from sidebar. |
| **#36** | `90e8870` | Modular file uploads system (`10 MB`/file, up to `10` files, strict validation, client canvas resize, hybrid delivery). |
| **#37** | `04ae694` | Auto-collapse errored tool cards and remove redundant composer paperclip button. |
| **#38** | `cb49dea` | Composer `+` menu (`Skills` + count, divider, `Camera`, `Local files`), `GET /api/uploads`, virtual `Uploads/` folder & preview modules. |
| **#39** | `8071158` | Local `pdfjs-dist` in-app PDF `<canvas>` viewer (no mobile fallback card), `.ipynb` notebook viewer, and untouched `.docx`/`.xlsx`/`.pptx`/`.epub`/`.odt`/`.ods`/`.odp`/`.zip` uploads via `@<absPath>`. |
| **#40** | _this PR_ | Fix upload network errors on mobile/Render (`FormData` + buffered bytes + retry + raw `fetch` fallback, `multipart.js`, drained error responses, `keepAliveTimeout = 65s`, `Content-Length` in `sendJson`), plus `CHANGELOG.md` and full documentation refresh. |

---

## 3. Chat GUI Architecture (`cli-web/public/gui/`)

### Stylesheet Separation
- **Shared base (`styles/`):** `tokens.css`, `layout.css`, `sidebar.css`, `messages.css`, `cards.css`, `controls.css`, `workspace.css`, `workspace-previews.css`, `mini-browser.css`, `plugins.css`, `uploads.css`.
- **Mobile (`styles/mobile/`, `<= 860px`):** `base.css`, `sidebar.css`, `cards.css`, `workspace.css`, `workspace-previews.css`, `plugins.css`, `uploads.css`.
- **Desktop (`styles/desktop/`, `>= 861px`):** `base.css`, `sidebar.css`, `cards.css`, `workspace.css`, `workspace-previews.css`, `plugins.css`, `uploads.css`.

### Core JS (`js/`)
- **State (`js/state/`):** `prefs.js`, `sessions.js` (`localStorage`, up to 40 chats), `store.js`, `messageQueue.js` (priority FIFO queue).
- **Protocol (`js/protocol/`):** `transport.js` (`15s` JSON keepalive, `ping`/`pong`, backoff reconnect, tab-wake revival), `mapper.js` (`stream-json` → store, LLM work timer, auto-collapsed errored tool cards, live sub-agent streaming, full `can_use_tool`).
- **Components (`js/components/`):** `icons.js`, `spinner-verbs.js`, `header.js`, `sidebar.js`, `inspector.js`, `transcript.js`, `markdown.js`, `syntax.js`, `thinking-card.js`, `tool-card.js`, `agent-card.js`, `diff-view.js`, `permission-card.js`, `ask-user-card.js`, `composer.js` (`+` menu with `Skills`/divider/`Camera`/`Local files` + `Auto mode` pill), `buddy-badge.js`, `custom-select.js`.
- **Views (`js/views/`):** `settings-panel.js`.

### Feature Modules (`modules/`)
- **`fileUploads/`:**
  - `validator.js` — mirrors server upload policy (`10 MB`, `10` files, `shortKindBadge()`).
  - `imagePrep.js` — client-side `<canvas>` resizing for large images (`<= 3.75 MB` raw / `5 MB` base64).
  - `api.js` — buffers `File` bytes once, uploads via `multipart/form-data` XHR (`withCredentials`, `90s` timeout, `?name=` + `X-File-Name`), auto-retries transient failures with backoff, falls back to raw binary `fetch()`.
  - `chips.js`, `inputs.js` (picker, `capture="environment"` camera, drag-and-drop, paste), `messageDisplay.js`, `index.js` (throttled progress updates).
- **`workspaceManager/`:**
  - `fileTree.js`, `fileTabs.js` (multi-file pill tabs), `editor.js`, `toolbar.js`, `preview.js`, `index.js`.
  - `helpers/uploadsFolder.js` — virtual `Uploads/` folder backed by `GET /api/uploads` (never leaks server temp paths).
  - `helpers/pdfPreview.js` — high-DPI multi-page `<canvas>` PDF renderer powered by locally vendored `pdfjs-dist` (`/vendor/pdfjs/pdf.{,worker.}min.mjs`) on both mobile and desktop.
  - `helpers/notebookPreview.js` — `.ipynb` viewer (markdown, syntax-highlighted code with `In [N]:` & copy, stdout/stderr streams, raster/SVG images, sandboxed HTML iframe, JSON, plain text, ANSI-stripped errors, `Preview`/`Source` toggle).
  - `helpers/documentCard.js` — info & download card for untouched `.docx`, `.xlsx`, `.pptx`, `.epub`, `.odt`, `.ods`, `.odp`, and `.zip` files.
  - `helpers/imagePreview.js`, `helpers/fileIcons.js`, `helpers/api.js`, `helpers/touchedFiles.js`, `helpers/miniBrowser/`.
- **`pluginsManager/`:**
  - `index.js`, `components/{addMenu,marketplacesSheet,pluginDetail,pluginRow}.js`, `helpers/{api,format}.js`.

---

## 4. File Upload Policy & Pipeline (`cli-web/server-modules/uploads/`)

- **Limits:** `10 MB` per file, `10` files per message, `4h` temporary storage TTL (`15m` sweep interval, mode `0700` dir / `0600` files).
- **Accepted formats:**
  - **Images** (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`) — magic-byte verified; sent as native base64 `image` blocks if `<= 3.75 MB`, else `@<absPath>`.
  - **PDF** (`.pdf`) — `%PDF-` magic-byte verified; native base64 `document` block on Anthropic if `<= 3 MB`, else `@<absPath>`; rendered in-app via `pdfjs-dist` `<canvas>`.
  - **Jupyter Notebooks** (`.ipynb`) — JSON with `cells[]` verified; served inline as `application/json`; rendered in-app via `notebookPreview.js`; passed via `@<absPath>`.
  - **Office / ebook / archive containers** (`.docx`, `.xlsx`, `.pptx`, `.epub`, `.odt`, `.ods`, `.odp`, `.zip`) — ZIP `PK` magic-byte verified; **never extracted on upload**; stored untouched and passed via `@<absPath>` so `clew-code` works on them directly with CLI tools.
  - **Plain text & code** — any extension not in remaining `BINARY_EXTENSIONS` that passes the `8 KB` binary buffer check; passed via `@<absPath>`.
- **Blocked legacy/binary formats:** unsupported images (`.bmp`, `.ico`, `.tiff`), audio/video, non-ZIP archives (`.tar`, `.gz`, `.7z`, `.rar`, etc.), executables/bytecode, legacy Office (`.doc`, `.xls`, `.ppt`), fonts, databases, and design/3D binaries.
- **Endpoints:**
  - `GET /api/uploads/policy` — authoritative client policy & `acceptAttr`.
  - `GET /api/uploads` — active uploads for Workspace `Uploads/`.
  - `POST /api/uploads` — accepts both `multipart/form-data` (`multipart.js`) and raw `application/octet-stream`; drains bodies cleanly before `400`/`413`/`415` JSON errors.
  - `GET /api/uploads/:id` — sandboxed serving with `X-Content-Type-Options: nosniff`.
  - `DELETE /api/uploads/:id` — remove upload immediately.

---

## 5. HTTP & WebSocket Endpoints Summary (`cli-web/server.js`)

| Endpoint | Purpose |
|---|---|
| `GET /healthz` | Render health check endpoint. |
| `GET /`, `GET /gui/` | Raw xterm terminal UI and modular Chat GUI. |
| `GET /vendor/pdfjs/pdf.{,worker.}min.mjs` | Locally vendored `pdfjs-dist` ESM modules (`application/javascript`). |
| `GET /oauth/client-metadata.json`, `GET /oauth/callback` | Hybrid automatic MCP OAuth callback flow. |
| `GET /api/buddy` | Buddy companion state and mute flag. |
| `GET /api/providers`, `POST/DELETE /api/providers/key`, `POST /api/providers/test` | Provider config and RAM-only API keys. |
| `/api/plugins/*` | Plugin catalog (`installedCount`), marketplaces, install/toggle, and MCP auth (`plugins-api.js`). |
| `/api/uploads/*` | File upload policy, list, multipart/raw upload, sandboxed preview/download, delete. |
| `POST /api/tool/file-raw`, `/api/tool/{read,grep,glob,bash,write}` | Workspace-scoped file/tool helpers (symlink-safe). |
| `GET /api/workspace/*`, `/api/preview/*` | File tree, raw file preview, and port preview proxy. |
| `WS /ws/pty`, `WS /ws/stdio` | Live interactive PTY and `stream-json` NDJSON bridges (with `buildUserMessageLine` upload enrichment on `/ws/stdio`). |

---

## 6. Deployment & Known Caveats

- **Node HTTP timeouts (`cli-web/server.js`):** `keepAliveTimeout = 65000`, `headersTimeout = 66000`, `requestTimeout = 300000` prevent Render upstream proxy keep-alive races on `POST` requests.
- **Render ephemeral filesystem:** runtime-installed plugins, skills, and temporary uploads (`4h` TTL) do not persist across container restarts or redeploys.
- **`pdftoppm` not installed in `Dockerfile`:** `clew-code`'s CLI PDF image fallback expects `poppler-utils` if a model asks to rasterize PDFs via shell; adding `poppler-utils` to `Dockerfile` is a possible future enhancement. In-app GUI PDF preview uses client-side `pdfjs-dist` and does not need `pdftoppm`.
- **No headless browser in the sandbox:** visual mobile/desktop screenshots cannot be captured locally; changes are verified with syntax checks, module import/export checks, unit tests, and live HTTP roundtrips on `:3000`.
- **Core `clew-code` loop untouched for uploads:** file-format bridging (`@<absPath>`, native image/PDF blocks, in-app viewers) stays cleanly in the CLI↔frontend bridge (`cli-web/`).
