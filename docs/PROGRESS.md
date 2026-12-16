# Clew — Progress & Architecture Log

Comprehensive record of everything built, verified, and merged on `facelessbwoy/clew`.

---

## 1. Repository Overview

| Path | Role |
|---|---|
| `clew-code/` | Claude Code engine source (`src/`), build pipeline (`build.mjs`), stubs (`stubs/`), bundled `dist/main.js` (built on deploy/local build). |
| `cli-web/server.js` | Node HTTP + WebSocket server (`0.0.0.0:3000`): serves `/` (raw xterm CLI), `/gui/` (modular Chat GUI), `/healthz`, `/api/*`, `/ws/pty`, `/ws/stdio`. |
| `cli-web/pty_bridge.py` | PTY bridge with `128 KB` drain buffer and resize deduplication for the raw terminal view. |
| `cli-web/proxy/` | In-process loopback-only provider proxy (e.g., NVIDIA NIM) with RAM-only API key store (`key-store.js`). |
| `cli-web/public/gui/` | Zero-build ES-module Chat GUI with separated shared, `mobile/`, and `desktop/` stylesheets. |
| `Dockerfile`, `render.yaml` | Multi-stage Docker / Render Blueprint (`clew-code`, Node 22 + `python3` + `git`, `/healthz`). |

---

## 2. Pull Request Timeline

| PR | Summary |
|---|---|
| **#1** | Initial `clew-code` build, `cli-web/` (`pty_bridge.py`, `server.js`, NIM proxy, local fonts, mobile UI), Docker/Render config. |
| **#2** | Fixed `color-diff-napi` `.render()` stub and `highlight.js` `_emitter` mismatch in `clew-code/build.mjs`. |
| **#3** | Restored `/buddy` companion (`Pip`) stubs and unimported `fireCompanionObserver` hook in `build.mjs`. |
| **#4** | Anti-freeze fixes (`128 KB` PTY drain, resize dedupe, idle pause `< 100` cols) and `clew-code/README.md`. |
| **#5** | Built modular zero-build Chat GUI (`/gui/`) over `/ws/stdio` with `/api/buddy`, top-left sidebar toggle, and Settings custom-select `z-index` fix. |
| **#6** | Refactored `/gui/` layout: full-height slide-over drawer with `localStorage` chat history, 3-slot minimal header, Folder/Tools inspector modal, editorial transcript, floating rounded composer, and exact Anthropic **Dark (`#141413`) / Milk White Light (`#faf9f5`) / System** themes. |
| **#7** | Extracted all **187 exact Claude Code spinner verbs** and 12-frame ping-pong glyph sequence (`· ✢ ✳ ✶ ✻ ✽`) from `clew-code/src/constants/spinnerVerbs.ts` & `Spinner/utils.ts` with terracotta shimmer animation. |
| **#8** | Accurate LLM-only work timer (starts on real streaming/tool activity, not spawn wait), trailing chevrons (`Thought for 3s >`), chronological interleaving of prose and tool groups, and bottom-rail spinner placement. |
| **#9** | Present-tense verbs for pending/running tools (`Writing…` → `Wrote`, `Running…` → `Ran`, etc.) + immediate dismissal of permission cards after Allow/Deny. |
| **#10** | Full dynamic `can_use_tool` permission card (zero hardcoding): workspace-scoped `POST /api/tool/file-raw` for live `Write` diffs, instant `Edit`/`MultiEdit` LCS diffs, dynamic numbered options generated straight from `permission_suggestions[]` (`updatedPermissions` verified persisting to `.claude/settings.local.json`), inline `Amend input` (`updatedInput`), `Deny with note…`, and `Deny & stop turn` (`interrupt`). |
| **#11** | Zero-dependency XSS-safe syntax highlighter (`syntax.js`), 10-line capped internally scrollable code blocks with line count badge, and WebSocket `15s` JSON heartbeat + `ping`/`pong` + exponential-backoff auto-reconnect + tab-wake revival. |
| **#12** | Removed `.asst-brand` (`✳ Claude Code`) header row; placed initial thinking verb cleanly in that top slot without a vertical thread line. |
| **#13** | Moved live thinking verb spinner directly **below** the vertical thread line (outside `.worked-body`) during multi-step tool runs. |
| **#14** | Deduplicated repeated file-tool calls (`Read`/`Write`/`Edit`/`NotebookEdit`) targeting the same path with an `N×` pill and unique-file counts; rounded all four corners of the user message bubble (`border-radius: 18px`). |
| **#15** | Separated viewport CSS into `styles/mobile/` (`<= 860px`) and `styles/desktop/` (`>= 861px`), implemented full interactive `AskUserQuestion` card (`js/components/ask-user-card.js`) matching `clew-code`'s exact schema, and added this progress log. |

---

## 3. Chat GUI Architecture (`cli-web/public/gui/`)

### Stylesheet Separation
- **Shared base (`styles/`):** `tokens.css`, `layout.css`, `sidebar.css`, `messages.css`, `cards.css`, `controls.css` — theme tokens, typography, syntax colors, and component appearance.
- **Mobile (`styles/mobile/`, `media="(max-width: 860px)"`):** `base.css`, `sidebar.css` (full-height transform slide-over drawer), `cards.css` (touch-sized targets, single-column option stack, compact diffs).
- **Desktop (`styles/desktop/`, `media="(min-width: 861px)"`):** `base.css` (hidden scrim, wider padding), `sidebar.css` (inline collapsible rail), `cards.css` (2-column `AskUserQuestion` option grid, taller diff pane).

### JS Modules (`js/`)
- **State (`js/state/`):** `prefs.js` (shared `claude-cli-web-prefs-v1` + `applyTheme()`), `sessions.js` (`claude-cli-web-sessions-v1`, up to 40 chats, `Today`/`Yesterday`/`Earlier`), `store.js`.
- **Protocol (`js/protocol/`):** `transport.js` (`15s` JSON keepalive, backoff reconnect, `visibilitychange`/`online` wake, send queue), `mapper.js` (`stream-json` → store, full `can_use_tool` fields, accurate LLM work timer, ignores `pong`/`heartbeat`).
- **Components (`js/components/`):** `icons.js`, `spinner-verbs.js` (187 exact verbs), `header.js`, `sidebar.js`, `inspector.js`, `transcript.js` (interleaved segments, `dedupeWorkBlocks` with `N×`, trailing chevrons, bottom spinner below rail), `markdown.js` (10-line scrollable blocks + copy), `syntax.js` (single-pass XSS-safe tokenizer), `thinking-card.js`, `tool-card.js` (tense-aware verbs + `N×`), `diff-view.js` (LCS unified diff), `permission-card.js` (dynamic `permission_suggestions[]`, amend, deny note/interrupt), `ask-user-card.js` (1–4 questions, tabs, single/multi-select, auto `Other`, preview, notes/annotations), `composer.js`, `buddy-badge.js`, `custom-select.js`.
- **Views (`js/views/`):** `settings-panel.js` (Light/Dark/System instant theme picker, provider/effort/permission mode selects, RAM-only API key test/save/clear).

---

## 4. Engine Capabilities (`clew-code/src/`)

- **Live protocol:** `/ws/stdio` spawns `clew-code/dist/main.js` with `-p --verbose --no-session-persistence --input-format stream-json --output-format stream-json --include-partial-messages --permission-prompt-tool stdio`.
- **Permissions (`can_use_tool`):** Both standard tool approvals and `AskUserQuestion` arrive over `control_request` and respond via `control_response` (`PermissionResultSchema`).
- **`AskUserQuestion` schema (`src/tools/AskUserQuestionTool/AskUserQuestionTool.tsx`):**
  - Input: `{ questions: [{ question, header, options: [{ label, description, preview? }], multiSelect }] }` (1–4 questions, 2–4 options each; `"Other"` is added automatically by the UI).
  - Allow output: `updatedInput: { questions, answers, annotations? }` (`answers` maps `question` → chosen label, comma-separated labels for `multiSelect`, or custom `"Other"` text; `annotations` stores optional `preview` and `notes`).
  - Skip/Cancel output: `{ behavior: 'deny', message, decisionClassification: 'user_reject' }`.
- **Built-in Skills & Plugins:**
  - Bundled skills compiled into `dist/main.js` (`src/skills/bundled/`): `batch`, `claudeApi`, `claudeInChrome`, `debug`, `keybindings`, `loop`, `remember`, `scheduleRemoteAgents`, `simplify`, `skillify`, `stuck`, `updateConfig`, `verify`, etc.
  - Custom skills load from `.claude/skills/<name>/SKILL.md` (folders only, plus legacy `/commands/*.md`).
  - Official plugin marketplace (`src/utils/plugins/officialMarketplace.ts`) targets `anthropics/claude-plugins-official` (`git` is installed in `Dockerfile`).

---

## 5. Known Caveats & Next Steps

- **Render Free tier filesystem is ephemeral:** runtime-installed plugins/skills vanish on redeploy; commit custom skills under `.claude/skills/` to persist them.
- **`--no-session-persistence` on `/ws/stdio`:** keepalive prevents idle drops, and reconnect restores a live socket cleanly, but a hard container restart starts a fresh CLI context.
- **Full transcript re-render on streaming deltas:** fine for typical turns; virtualizing or patching individual blocks is an easy future performance upgrade.
- **Future ideas:** dedicated Skills & Plugins UI drawer, partial-filename preview while `Write` JSON args are still streaming, and persistent session resume option (off Render ephemeral disk or via external store).
