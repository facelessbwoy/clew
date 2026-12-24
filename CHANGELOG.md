# Changelog

All notable changes to **Clew** (`facelessbwoy/clew`) are documented in this file.
Every entry maps to a merged pull request on `main` (PR `#1`–`#104`). Dates in UTC.

## [Unreleased] — 2026-12-23

### Fixed (Silent `[CLI exited: code=0]` with no reply — PR #111)

- **Root cause (reproduced with the real spawn args):** PR #110's cwd seed
  (`setCwdState('/home/user/skye')` in `cli.tsx`) reached `setup()` →
  `Shell setCwd()` → host `realpathSync` → `Path "/home/user/skye" does not
  exist` (the workspace exists only inside the sandbox) → the rejection was
  swallowed and the process drained to **exit 0 with zero output** — every
  message became an exit card with no answer. Repro: `E2B_API_KEY` present →
  instant silent exit 0; key absent → normal lifecycle.
- **Fix:** the seed is reverted. The three prompt surfaces stay on
  `toolCwd()` (Fix 2), which was proven with *unseeded* host state to render
  `/home/user/skye` on all three surfaces — and host bootstrap (hooks,
  config, git, skills, transcripts) keeps the host cwd exactly as before
  #110. Sandbox exec/uploads/PDF never needed the seed (zone logic, #106–#108).
- Also: a user message hitting a dead session now surfaces an explicit
  `Skye session ended… resend` error instead of being dropped silently.

### Changed (Memory diet, option 1 — PR #111)

- **Heap cap:** every CLI child spawns with `NODE_OPTIONS=
  --max-old-space-size=192`, bounding one session's runtime heap so it
  can't balloon the container (node baseline + 27MB bundle sit outside
  the cap).
- **Deferred spawn:** `/ws/stdio` no longer spawns a CLI on page connect —
  the socket stays pending (meta on connect, pong on keepalive) and the
  process materializes on the **first user message**. Page views cost zero;
  reconnects to a dead session re-materialize on demand. Idle reaping
  (15 min) unchanged.

### Fixed (Model told the host cwd `/app` on turn 1 — PR #110)

- **Why the LLM kept seeing `/app`**: three system-prompt surfaces
  (`CWD:`, `<env> Working directory:`, `Primary working directory:`) injected
  `getCwd()`, which at session start equals the host process cwd
  (`/app` on Render) — so the model's first command targeted a directory
  that doesn't exist in the box (reproduced: all three surfaces = host cwd,
  sandbox workspace never mentioned).
- **Fix 1**: `cli.tsx` seeds the tracked cwd to `manifest.workspaceRoot`
  (`/home/user/skye`) before the full CLI loads, when a real `E2B_API_KEY`
  is present (no key → local fallback keeps host cwd).
- **Fix 2**: the three prompt surfaces now render through `toolCwd()` —
  sandbox-aware even if the state is unseeded or stale. Skills discovery
  keeps host `getCwd()` intentionally (skills are host files).



### Changed (Uploads dir: `clew-uploads` → `skye-uploads` — PR #109)

- Default upload directory renamed to **`<tmp>/skye-uploads`** across all
  three readers (frontend store, backend path policy, sandbox push) so the
  identity model stays in sync. Env override `CLEW_UPLOADS_DIR` is
  unchanged — **no Render change needed**. Existing files in the old dir
  expire via the normal 4-hour sweep.



### Fixed (Sandbox cwd reset, upload paths, PDF poppler — PR #108)

- **`Shell cwd was reset to /app` + Glob(/app) cascade**: two host-cwd
  enforcement points (`Shell` realpath recovery, BashTool
  `resetCwdIfOutsideProject`) treated the sandbox path as a vanished host
  directory and reset tracked cwd to the host original — the model then
  globbed `/app` and hit the isolation error. Both now skip sandbox paths
  (workspace + upload zone) whenever remote mode is on (reproduced with
  real code: reset → true, cwd → host original).
- **Uploads**: pushed to their **host absolute path inside the box**
  (identity zone) instead of `workspace/uploads`, and `pathPolicy` returns
  upload paths unchanged — prompt `@<absPath>` references now work in
  **both bash and the file tools** (previously only FileRead mapped them;
  `ls /tmp/clew-uploads/...` failed and confused the model). Dead
  `uploadsSubdir` removed.
- **`pdftoppm is not installed`**: host containers have no poppler, but
  the `skye-data` template ships poppler-utils — PDF page rendering
  (`pdftoppm`) and page count (`pdfinfo`) now run **inside the sandbox**
  (`remotePdf.ts`) with rendered JPEGs fetched back to the host
  tool-results dir, unchanged downstream shape (reproduced: host error
  verbatim → fix renders in box).



### Fixed (Template provisioning: apt exit 100 + poisoned default tag — PR #107)

- **`[remoteSandbox:template] failed to run command: exit status 100`**: the
  embedded Dockerfile installed `libgdk-pixbuf2.0-0` — a transitional package
  **dropped in Debian trixie**, which `python:3.11-slim` now tracks → apt
  "Unable to locate package" → exit 100. Renamed to the current
  `libgdk-pixbuf-2.0-0` (valid on bookworm + trixie); test-guarded.
- **`[remoteSandbox:create] 404: tag 'default' does not exist for template
  '.../skye-data'`**: a failed build still registers the template name/alias,
  and the old `Template.exists()` gate then skipped rebuilding forever
  (reproduced with the real code: build calls = 0). The gate now checks
  `Template.getInfo().defaultBuild` (absent until a default-tagged build is
  ready), **deletes broken records**, and rebuilds; `Sandbox.create` also
  retries once after a forced rebuild if the tag is still missing. The
  account self-heals on the next chat — no manual E2B cleanup, **no new env
  var**.



### Changed (Blank Box: No Repo Sync, Data Template, Remote File Tools — PR #106)

- **Blank box**: the sandbox is now empty — `syncWorkspace` (and its walker,
  `EXCLUDE` list, `maxSync*` caps) is deleted. All commands run from
  `/home/user/skye`; the host project is never synced, so multiple users/chats
  never see each other's files.
- **Data template** `skye-data` (auto-built once from `templateSpec.ts` via the
  existing `E2B_API_KEY` — no new env var): python 3.11 + ripgrep, tesseract
  OCR, ghostscript, qpdf, poppler, pandoc, pandas/openpyxl/xlsxwriter, pymupdf/
  pypdf/pdfplumber, python-docx/pptx, matplotlib, weasyprint. Override with
  `SKYE_SANDBOX_TEMPLATE`. Failures tagged `[remoteSandbox:template]`.
- **File tools route to the sandbox**: Read/Write/Edit/Notebook/Glob/Grep
  resolve through `pathPolicy.ts` (relative→sandbox cwd, workspace-allowed,
  uploads mapped, host paths rejected with `SandboxIsolationError`); content
  IO uses the e2b Filesystem via `fs.ts` (`getToolFs`); Grep/Glob run `rg`
  inside the box; PDFs/notebooks materialize to a temp file for the existing
  pipelines. Async twins replace sync reads/writes; file-history/LSP/IDE
  hooks are skipped in remote mode.
- **Uploads** are pushed into `<workspaceRoot>/uploads/` (one-way, capped);
  writes mirror best-effort to git-ignored `skye-workspace/` for the user's
  Workspace Manager.
- Exec cwd: tracked sandbox `pwd()` when under the workspace (Shell
  `onCwdAfter` bypasses host realpath/session-env/hooks for sandbox paths).



### Fixed (E2B Egress Policy 400 — PR #104)
- **`[remoteSandbox:create] 400: When specifying allowed domains in allow
  out, you must include 'ALL_TRAFFIC' in deny out to block all other
  traffic.`** (user screenshot — first real E2B API response; the key and
  stage-tagged diagnostics from #103 pinpointed it immediately): the API
  requires an explicit deny-all next to any `allowOut` list. The error
  names the sentinel `'ALL_TRAFFIC'`, but only the CIDR **`0.0.0.0/0`**
  is actually accepted — literal `'ALL_TRAFFIC'`, `::/0` and `0.0.0.0/8`
  are rejected (verified against the live API by a third-party E2B driver;
  the e2b SDK exports the same value as `ALL_TRAFFIC`).
- `buildAllowOut()` → `buildEgressPolicy()`: allowlist mode now returns
  `{ allowOut: [...hosts], denyOut: ['0.0.0.0/0'] }`; `SKYE_SANDBOX_NETWORK=open`
  still returns undefined (no network key = allow all). Unit tests assert
  the deny-all pairing on both default and overridden lists.
  Gates: unit 10/10, codex 5/5, E2E pass, GUI 83/83, build clean,
  tsc-clean for touched files, residual 0.

### Fixed (Remote Sandbox Error Visibility + Hardening — PR #103)
- **Bare "Exit code 126" with no message (user report):** BashTool reads
  **only `result.stdout`** — local exec merges the stderr fd into stdout
  ("stderr is interleaved in stdout"), so `result.stderr` is discarded. The
  remote path returned failures in `result.stderr` only → every error (no
  key, create/sync/exec failure) rendered as a bare `Exit code 126` in the
  tool card AND in the model's context (Skye retried blind). `remoteExec`
  now honors the merged-fd contract: error text is always in `result.stdout`
  too (normal results, thrown errors, and the not-configured path), and
  failures are logged to the debug log.
- **Stage-tagged failures:** `[remoteSandbox:create]` / `[remoteSandbox:sync]`
  / `[remoteSandbox:exec]` prefixes on every thrown error, so the next
  failure names its stage (auth vs API 400 vs run) in the tool card.
- **No-key message now actionable:** says the key must be in the backend
  process environment (Render env vars — `.env` files are not loaded by the
  server) or `SKYE_REMOTE_SANDBOX=off` to force host execution.
- **Sync hardening:** a failed pre-install/sync destroys the just-created
  sandbox (no leak); sync batches 100 → 25 files to stay under API rate
  limits (~2k-file repos on first command); `::1` removed from the default
  egress allowlist (API `allowOut` validator documents CIDR / bare IPv4 /
  domain only — an IPv6 literal risks a 400 on create; `127.0.0.1` kept).
- **Sync root consistency:** `ensureSandbox(root)` now syncs the same
  absolute path later used as exec `cwd` (tracked `pwd()`, not raw
  `process.cwd()`), guaranteeing the remote working directory exists.
- **Reproduced & verified:** a bundled repro driving the real `remoteExec`
  proves both failure paths (no key / create error) now surface the full
  message in `result.stdout`. Gates: unit 10/10, codex 5/5, E2E pass, GUI
  green, build clean, tsc-clean for touched files, residual 0.

### Added (Remote Sandbox Execution — PR #102)
- **Skye stops executing code on the host machine:** new
  `skye-backend/src/remoteSandbox/` layer — when `E2B_API_KEY` is set (and
  `SKYE_REMOTE_SANDBOX` is not `off`), `Shell.exec()` branches to
  `remoteExec()` **before any local spawn**, so every bash command runs
  inside a real E2B sandbox (no mock provider). The returned `ShellCommand`
  keeps the local contract: `result` shape, progress streaming via
  `TaskOutput`, `kill()`/abort, and `$PWD` cwd tracking (the `onCwdAfter`
  hook mirrors the local post-spawn block — NFC compare, `setCwd`,
  session-env invalidation, cwd hooks).
- **Layer files:** `base.ts` (facade → `ShellCommand`), `provider.ts`
  (enable predicate + lazy provider registry), `manifest.ts` (template,
  login shell, 15-min idle, workspace-sync caps), `networkAllowedHosts.ts`
  (outbound allowlist — npm/PyPI/go/crates registries, GitHub + raw/CDN
  hosts, distro mirrors, loopback; `SKYE_SANDBOX_NETWORK=open` or
  `SKYE_SANDBOX_ALLOWED_HOSTS` to override), `preInstalledPackages.ts`
  (`SKYE_SANDBOX_PACKAGES="pip:x, npm:y, apt:z"` idempotent installs),
  `providers/base.ts` (provider contract), `providers/e2b/e2bSandbox.ts`
  (the real E2B provider).
- **E2B provider lifecycle:** one sandbox per backend process, lazy create
  from the manifest template (`SKYE_SANDBOX_TEMPLATE` override), one-way
  workspace sync to identical absolute paths (excludes `node_modules`,
  `.git`, build dirs, `.env*`, `*.pem`/`*.key`, `.npmrc`/`.netrc`/creds,
  logs; file/byte caps), streaming `commands.run` with timeout + `AbortSignal`,
  idle timer refreshed after every exec, one transparent rebuild if the
  sandbox expired mid-chat, best-effort kill on process exit.
- **Config surface:** no key → host execution byte-identical to before
  (warning-free local path); `SKYE_REMOTE_SANDBOX=off` forces host even with
  a key; `=on` forces remote (fails loudly if the key is missing — never
  silently local). Tests: `test/remoteSandbox.test.mjs` **10/10** (pure
  logic: manifest, allowlist matching + env parsing, package specs/commands,
  enable predicate — no network, no mocks); gates: codex 5/5, E2E pass,
  GUI suite green, `node build.mjs` clean, real `tsc --noEmit` zero errors
  in all touched files, residual brand scan 0.

### Fixed (LaTeX Rendering Correctness — PR #101)
- **Uniform math, no tofu (mobile screenshot):** backticked math like
  `` `$0$` `` leaked placeholder characters — the inline-code stash used NUL
  (\u0000) slots and markdown-it's CommonMark pass rewrites NUL → U+FFFD,
  which Android renders as tofu diamonds (the `◇0◇` in the report). Slots
  are now Private-Use-Area characters (\uE000/\uE001) that markdown-it
  passes through verbatim, and code is substituted back with `renderInline`
  (never a wrapping `<p>`).
- **Structure preserved:** prose is rendered by markdown-it exactly ONCE
  with math replaced by slots, so `- $\Delta > 0$: two distinct real roots`
  keeps its `<li>` (formula + text together) and a sentence with inline
  math stays a single flowing paragraph — no more detached bullets or
  split lines. Code slots inside a matched tex resolve to their literal
  content before KaTeX sees them.
- Tests: gui-markdown math suite extended with the three screenshot
  regressions (list structure, single-paragraph flow, backticked-math
  literal + zero placeholder leaks of any kind).

## [Unreleased] — 2026-12-23

### Added (Full Tool Icon Mappings + KaTeX LaTeX — PR #100)
- **Every backend tool now has a semantic icon** — 29 new `TOOL_MAP` entries
  (PowerShell/REPL, LSP, Skill, AskUserQuestion, the 6 background-task tools,
  Cron ×3, worktrees ×2, teams ×2, messaging ×2, ToolSearch, MCP resources,
  Sleep, Brief, Config, RemoteTrigger, SandboxNetworkAccess, StructuredOutput,
  classify_result) with tense-aware verbs, backed by 12 new uniform 14 px
  icons (code, sparkles, ask, list, plus, clock, git-branch, users, send,
  config, zap, box). MCP tools (`mcp__*`) fall back to the box icon instead
  of the generic wrench. tool-icons test now sweeps the whole map (required
  names + icon/verbs completeness + MCP fallback).
- **LaTeX rendering via vendored KaTeX 0.19.1** (no CDN): `katex.min.js` +
  20 woff2 fonts under `public/vendor/katex/` (568 KB), CSS vendored into
  `styles/vendor-katex.css` with font urls rewritten and loaded through the
  single base.css entry (`?v=2`). `renderMarkdown` segments code (fences +
  inline spans) away from math first, then renders `$…$`, `$$…$$`, `\(…\)`,
  `\[…\]` with KaTeX (`throwOnError: false` — invalid tex shows an error
  span, never crashes); display math scrolls horizontally in bubbles
  (messages.css `?v=18`). Prices (`$5 and $10`) and code stay literal.

## [Unreleased] — 2026-12-23

### Changed (Plan-Mode Tool Icons — PR #99)
- **Plan-mode tool icons redesigned:** `EnterPlanMode` and `ExitPlanMode` had no
  semantic mapping and rendered with the generic wrench. Both now use the
  researched **ClipboardList** icon (clipboard + list rows, Lucide-style, uniform
  14 px like every other tool icon) with tense-aware verbs — `Entering plan
  mode…` / `Entered plan mode` and `Exiting plan mode…` / `Exited plan mode`
  (fail: `Plan mode`). Covered by tool-icons contract test.

## [Unreleased] — 2026-12-23

### Fixed (Reload Transcript Integrity — PR #98)
- **Reload transcript integrity (mobile recovery):** restored chats re-seed the
  item-id counter above every restored id (`seedItemIdCounter` walks items,
  blocks and sub-blocks) — previously a fresh page restarted ids at 1, so new
  cards collided with restored ones: replayed blocks mutated the *first*
  matching card (task work rendering before the file bubble) and every
  colliding card rendered its own spinner row (duplicated `Cooking…`/`Working…`
  rows, one more per reload). The active assistant id and live stream positions
  now travel with the chat record so replay continues into the SAME card, and
  connect-meta clears a restored card whenever the turn is no longer live.
  Restored queue entries also seed the queue-id counter (no `q_N` collisions).
  Covered by session-rejoin tests (12 now): id re-seed, live-card resume,
  idle-meta clear, queue seeding, persist-source contract.

## [Unreleased] — 2026-12-23

### Added (Always-On Agent Sessions — Reload & Disconnect Proof — PR #97)
- **Phases 1–3 of the always-on plan.** The CLI process is now owned by a server-side **Session Manager** (`server-modules/session/`), not by the WebSocket: closing a tab, reloading the page, or losing internet only *detaches* the socket — the agent keeps working. Detached sessions with no turn in flight are reaped after a 15-minute idle TTL; explicit ends remain proc exit, supersede (same CLI session id respawned via `--resume` after a model/effort change), and shutdown.
- **Event replay:** every stdout/stderr envelope carries a monotonic `seq` and lands in a per-session ring buffer (5k events / 8 MB). Reconnecting with `?sessionId=…&lastSeq=…` gets `meta {sessionId, turnActive, lastSeq}` followed by exactly the missed events, then the live stream. `GET /api/sessions` exposes live sessions (pid, sockets, turn state). Multi-tab: all attached sockets fan out from one process; `eof` from a single socket no longer ends the shared stdin; OAuth completion notifies whatever sockets are attached now.
- **GUI rehydrate:** chat records now persist `cliSessionId` + `lastSeq` atomically with items (throttled ~1 s during a turn, flushed on `beforeunload`/tab-hide), and boot restores the last active chat, composer draft, and message queue from localStorage. Transport auto-reattaches (fresh spawn still forced for settings reconnects via `connect({attach:false})`), detects half-dead links (no server heartbeat for 45 s → force reconnect), and the mapper restores or clears the spinner from `meta.turnActive`. Header dot shows **Reconnecting…** mid-chat; switching chats reattaches to (or `--resume`s) that chat's CLI session.
- **Exact-page restore:** reload now returns to the *same page*, not a random recent chat — the open chat is resolved by its exact last-active id (never recency), and the open overlay (**settings / plugins / workspace desktop / inspector**) plus sidebar state persist in localStorage (`view` key), reconciled from the DOM on unload so module-internal closes are never stale. `main.js?v=60`.
- **Verification:** new `session-rejoin.test.js` (buffer ring, manager detach/supersede/idle-GC with fake clock, mapper meta turn-state, view-state round-trip + exact-page source contract, and a full integration: real server + real CLI → detach → session survives → reattach with stale seq → replay includes the missed result → second turn on the **same pid**) → GUI suite **79/79**, Codex 5/5, E2E; live port-3000 repro `LIVE VERIFY PASS`.

## [Unreleased] — 2026-12-23

### Fixed (Infinite Spinner on File Uploads & /skill Messages — PR #95)
- **Dropped control requests (skills / hooks / MCP):** the GUI answered only `can_use_tool` — `elicitation`, `hook_callback`, `mcp_message`, and any future `control_request` subtype were silently ignored while skye-backend's `sendRequest()` waits with **no timeout**, so the turn never completed and the spinner ran forever (skill commands ship hooks; MCP plugins elicit). The mapper now replies to every non-permission request immediately with a schema-valid safe default (`elicitation → {action:'cancel'}`, `hook_callback → {}`, `mcp_message → {mcp_response:null}`, unknown → `{}`) via a new `onControlResponse` → `transport.sendControlResponse` path; `can_use_tool` keeps its auto-approve/permission-card flow untouched.
- **Silently dropped attachment lines:** `buildUserMessageLine` returned `null` when an image-only message's attachment ids all missed the upload store (expired/evicted) — the WS handler then executed `if (!enrichedLine) return;` and the line never reached the CLI, so no events ever arrived. The builder now substitutes an explanatory line ("attached file could not be loaded… re-upload") so the turn always runs.
- **Verification:** new `gui-markdown` tests (all 4 non-permission subtypes answered with exact payloads + can_use_tool flow intact + builder never-null fallback + image inline happy path) → GUI **69/69**, Codex 5/5, E2E; live WS repro: expired-id image-only, real inline image, and `/skill` messages all reach the CLI and finish with a `result` event.

## [Unreleased] — 2026-12-23

### Fixed (Tool-Card Scroll Yank During Streaming — PR #94)
- **Root cause:** every streaming token re-render wipes the transcript DOM (`inner.innerHTML = ''`) and only agent/think body scroll positions were snapshotted — any other scrollable region (the capped `.search-results` in WebSearch cards) reset to its top, so scrolling a card's results got "pulled back up" on the next update.
- **Fix:** `.search-results` regions are tagged with `data-scroll-id` (= block id, set in `buildSearchResults(rawText, block.id)`) and the transcript now snapshots/restores them alongside agent/think bodies (`toolScrolls` map, same near-bottom snap).
- **Verification:** `gui-markdown.test.js` — region carries `data-scroll-id`, transcript source has snapshot **and** restore selectors (≥2) → GUI **67/67**, Codex 5/5, E2E.

## [Unreleased] — 2026-12-23

### Changed (WebSearch Card Polish — PR #93)
- **Section label follows the payload:** the result sublabel is now **"Results"** when the search returned multiple hits, **"Result"** for a single hit (was always "RESULT") — the card reads as live per-tool output.
- **First 5 results then scroll:** `.search-results` capped at `max-height: calc(5 * 56px)` with in-section scrolling (hidden scrollbar, contained overscroll) — long result sets no longer flood the card.
- **Verification:** `gui-markdown.test.js` — singular label assert on the 1-hit card + new test (7 hits → "Results", 7 rows, CSS cap regex, own DOM stub) → GUI **67/67**, Codex 5/5, E2E; live-served `cards.css?v=19`.

## [Unreleased] — 2026-12-23

### Changed (WebSearch Tool Card — PR #92)
- **Wording:** verb is now **"Searched the web"** (single card `getToolVerb` + grouped summary "Searched the web 3 times") — was "Searched web".
- **RESULT section shows links only:** `buildSearchResults` renders the extracted favicon + title + URL rows and nothing else — the query caption ("Results for …") and the prose/payload (snippets, markdown body = the tool response the **model** sees) no longer render. Zero links → `(no links found)`.
- **Verification:** `gui-markdown.test.js` asserts no caption/prose/response text in the built card, `getToolVerb('WebSearch','ok') === 'Searched the web'`, and a file-level sweep that the old wording is gone from both components → GUI **66/66**, Codex 5/5, E2E.

## [Unreleased] — 2026-12-23

### Fixed (Strip Task List Caps at 3 — PR #91)
- **Expanded plan-strip task list** (`.plan-strip .todo-list`) now shows the **first ~3 tasks** (`max-height: calc(3 * 48px)`) with the **rest scrollable** inside the strip (hidden scrollbar, `overscroll-behavior: contain`) — long TodoWrite plans no longer take over the whole screen above the composer.
- **Verification:** `todo-card.test.js` asserts the cap + scroll rule → GUI **65/65**, Codex 5/5, E2E; live-served `controls.css?v=23`.

## [Unreleased] — 2026-12-23

### Fixed (Pill Reflects the Selected Model — PR #90)
- **Root cause:** the model-pick handler sets `sess.provider`/`sess.model` **directly** before the store round-trip, so `update()`'s `sessChanged` diff saw no change and `syncModePill()` never ran — the card looked right (fresh render) while the pill kept the old name.
- **Fix:** the pick handler now calls **`syncModePill()` explicitly** after applying the selection (same pattern the mode items already used), self-healing even when re-picking the current model. External session changes (init echo, settings) still flow through `update()`'s diff.
- **Verification:** `model-picker.test.js` asserts the pick handler reaches `syncModePill()` → GUI **65/65**, Codex 5/5, E2E; live-served composer verified (pick→pill refresh present).

## [Unreleased] — 2026-12-23

### Fixed (Chat-Local Model/Effort Switching + Models List Polish — PR #89)
- **Model/effort changes no longer create a new chat:** `handlePrefsChange` gained a `keepChat` branch (used by the composer card) that **skips** `persistCurrentChat`/`resetConversation`, patches the live session in the store (pill reflects the new model immediately) and reconnects the websocket. Settings-sheet changes keep the old reset behavior.
- **Context preserved via `--resume`:** transport sends `resume=<sessionId>` on reconnect (`setResumeIdGetter` ← `state.session.sessionId`, set from the CLI init event); the WS spawn now **persists transcripts** (removed `--no-session-persistence` from the WS args only) and adds `--resume <id>` when the transcript file exists (`sessionTranscriptExists` checks isolated config dir / `CLAUDE_CONFIG_DIR` / `~/.claude`). Missing file → graceful fresh spawn. Backend `skye -p --resume <session-id>` restores history under the new `--model`/effort env — the selected model is used for the task, conversation intact.
- **Models list:** `‹ Models` header sits outside the scroll region (**always visible** while the list scrolls); rows live in `.composer-models-scroll` capped at **first ~5 visible** (`max-height: calc(5 * 40px)`, hidden scrollbar), rest scrolls.
- **Verification:** `model-picker.test.js` extended (keepChat branch, resume wiring transport+server, persist-only-WS flag count, scroll region) → GUI **65/65**, Codex 5/5, E2E; server restarted (`controls.css?v=22`, resume/keepChat needles served live).

## [Unreleased] — 2026-12-23

### Fixed (Model Picker — PR #88)
- **"Model service unreachable" errors:** composer fetched `/api/models/nim` but the server only matched `/api/models/nvidia` → the request fell through and the card showed a dead-response error. Server now accepts both paths (`/api/models/nim` + `/api/models/nvidia`) and the handler **always answers JSON** (try/catch → `{ok:false,error:'Model service error'}`) so the card can never see an HTML/dead response; key lookups moved inside the helpers' try blocks.
- **Key-less providers hidden:** Models submenu now filters groups by live `keyConfigured` from `/api/providers` — providers without an API key are not listed (note: "No provider API key configured — add one in Settings."); providers still loading show "Loading providers…". Per-group try/catch so one provider can't blank the list.
- **Real provider icons:** NVIDIA eye + Anthropic official marks (simple-icons brand paths) replace the generic chip/spark glyphs in the model row and every Models-submenu row (`ICONS.brandNvidia` / `ICONS.brandAnthropic`).
- **Pill fits:** auto-mode pill shows only the **first 7 characters of the model name + `...`** (`nemotr...`) — no longer stretches with long model ids.
- **Verification:** `model-picker.test.js` extended (route alias, always-JSON, key filter, 7-char slice, brand icons) → GUI **65/65**, Codex 5/5, E2E; server restarted — `/api/models/nim`, `/api/models/nvidia`, `/api/models/anthropic` all return JSON.

## [Unreleased] — 2026-12-23

### Added (In-Chat Model + Reasoning-Effort Card — PR #87)
- **Mode pill expands into a full card** (claude.ai-style): **Model** row (current model + `›` → nested **Models** view with provider groups + back button), **Reasoning effort** segmented control (pill segments; only shown when the live provider metadata says the provider supports it — values/labels read from `/api/providers`, canonical High/Low/Off), and the existing **Mode** list (Auto/Manual).
- **Live model lists — zero hardcoded ids:**
  - `proxy/providers/Nvidia/modelList.js` — `GET {getBaseUrl()}/models` with the provider's key (`Authorization: Bearer`), returns `{ok, models:[{id,name}], error}` (honest error states: missing key / non-200 / unreachable)
  - `proxy/providers/Anthropic/modelList.js` — `GET https://api.anthropic.com/v1/models` with `x-api-key` + `anthropic-version`, same shape
  - `server-modules/models.js` → `GET /api/models/nvidia` + `/api/models/anthropic`, mounted in `server.js` beside `/api/providers`
- **Selection applies through the existing plumbing:** picking a model sets `{provider, model}` (group switch included — routing correctness), effort sets `reasoningEffort`; both go through the extracted shared `handlePrefsChange(patch, {reconnect:true})` (same path Settings already used: persist → `resetConversation` → transparent WS reconnect, no reload). Composer change gate extended with `modelRef/providerRef/effortRef`.
- **Reference-exact refinement:** pill shows **mode icon + model name** (`» Nemotron 3 Ultra ▾` pattern) instead of "Auto mode"; card = **Model** (provider icon left) / **Effort** (always visible — provider vocabulary or High/Low/Off fallback, label `Effort`, rounded-rect segments) / **Mode** (short `Auto`/`Manual` + `»`/shield icons, no descriptions); Models rows carry provider icons (chip = NIM, spark = Anthropic); card compact (252px, tight paddings, `max-height` scroll for long live lists).
- **Verification:** new `model-picker.test.js` (helpers live-fetch + **no hardcoded ids** in either helper, routes mounted, card needles, provider-switch on pick, shared handler, styles), GUI **65/65**, Codex **5/5**, E2E; server restarted — `/api/models/nvidia` + `/api/models/anthropic` return honest JSON, `/api/providers` intact.

## [Unreleased] — 2026-12-23

### Changed (Interruption Renders as a Centered Stop Divider — PR #86)
- **New `.stop-divider`:** `———— You stopped this response ————` — flex row, hairline `--rule` lines on both sides, muted 12.5px label centered. Replaces the poor mono "Interrupted" box.
- **Both interruption paths covered:** standalone stop notice (mapper now pushes `{ text: 'You stopped this response', stop: true }`; transcript branches to the divider) **and** assistant-message footer (when `footer.interrupted`, the divider renders after the turn footer; the old right-aligned `Interrupted` meta is gone — summary set to `''`).
- Generic `.msg-notice` error/warn boxes untouched.
- **Verification:** esbuild ✓, GUI **63/63** (new `stop-divider.test.js`: flagged notice, both branches, divider CSS, old wording gone, generic notice retained), Codex **5/5**, E2E, live-served files confirmed (`messages.css?v=17`).

## [Unreleased] — 2026-12-23

### Changed (Strip Icon Circles + "Task complete" — PR #85)
- **`ICONS.planList` checkboxes are now circles** (`circle r=2.7`, same footprint as the rects) — 3 lines + 3 circular checkboxes right, matching the plan card's circular-checkbox language.
- **Strip done-state wording:** `Plan complete` → **`Task complete`**, rendered in **green (`--ok`)** via a new `.plan-strip-form.is-done` class (set only in the all-completed branch; cleared on any other state).
- **Verification:** esbuild ✓, GUI **62/62** (asserts: circles not rects, `Task complete` present + old wording gone, `is-done` wiring + green style), Codex **5/5**, E2E, live-served files confirmed (`controls.css?v=19`).

## [Unreleased] — 2026-12-23

### Fixed (Strip Hover Shape + Plan List Icon — PR #84)
- **Hover follows the strip's rounded top:** attached strip gets `overflow: hidden` and the head inherits `--radius-composer` top corners — the hover fill is clipped to the strip shape instead of painting a square rectangle over the rounded corners.
- **New `ICONS.planList`** on the strip head, left of the activeForm: **3 horizontal lines with 3 checkbox squares on the right of each line** (14px stroke style, matching the library).
- **Verification:** esbuild ✓, GUI **62/62** (asserts: `planList` icon, `plan-strip-icon` + `ICONS.planList` in composer, overflow-clip + head-radius CSS), Codex **5/5**, E2E, live-served files confirmed (`controls.css?v=18`).

## [Unreleased] — 2026-12-20

### Changed (Strip Blends Into Composer, Message Card Loses List — PR #83)
- **Attached strip (Manus-style):** plan strip moved INSIDE the composer card — new `.composer-stack` wraps `planStrip + composer-box` flush (zero gap): strip gets the box's `--rule-strong` border with **bottom edge shared** and top radii only; the box's top corners square off while active (`has-plan` class) so both read as **one unified card** with a divider row, exactly like the reference. No more floating pill with a gap.
- **Message TodoWrite card = header only:** the task list is no longer rendered in transcripts (the strip owns tracking) — just the static icon + verb + status row.
- **Verification:** esbuild ✓, GUI **62/62** (new asserts: no `todo-list` in the message card, `composer-stack`/`has-plan` wiring, attached-strip CSS), Codex **5/5**, E2E, live-served files confirmed (`controls.css?v=17`).

## [Unreleased] — 2026-12-20

### Changed (Plan Tracking Moves to a Composer Strip — PR #82)
- **Message TodoWrite card is now a static record:** header never clickable, **chevron removed**, task list always visible (no open state). Tracking no longer depends on scrolling back through messages.
- **New Manus-style plan strip above the composer** (`.plan-strip`, `controls.css?v=16`): rounded bordered bar showing the **current phase's `activeForm`** with a **spinning ring on the right**; it auto-advances when the LLM updates the todo list (driven by `findLastTodoBlock(state.items)` passed as `planRef` into `composer.update`, with its own change gate in `main.js` so todo updates re-render the strip even when nothing else changed).
  - in_progress → its activeForm + spinner; first pending → its activeForm (no spinner); all completed → "Plan complete"; no plan → strip hidden
- **Click the strip → expands in place on the composer:** full task list with **content fields** (not activeForm) + circular checkboxes — green check (completed), spinning ring (in_progress), **dotted yellow** (pending). Click again to fold.
- **Verification:** esbuild ✓ (tool-card/composer/main), GUI **62/62** (`todo-card.test.js`: static-card asserts — no addEventListener/chevron/isOpen — plus strip wiring, helper export, strip CSS), Codex **5/5**, E2E, live-served files confirmed.

## [Unreleased] — 2026-12-20

### Changed (Plan Card — Collapsible + Dotted-Yellow Pending — PR #81)
- **Droppable (collapsible):** TodoWrite header is now a real button — chevron rotates with `.tool-card.open`, click calls `onToggle(block.id)`; the task list renders only while open. Follows the same lifecycle as every other tool card (mapper: open while running, folds on completion, click re-opens).
- **Pending state:** incomplete items get a **dotted `var(--warn)` (yellow)** checkbox border; completed green check + in-progress spinner unchanged.
- Removed the #80 non-interactive header overrides (cursor/hover) — header is interactive again.
- **Verification:** esbuild ✓, GUI **62/62** (`todo-card.test.js` now asserts toggle wiring + dotted-yellow pending), Codex **5/5**, E2E, live-served files confirmed.

## [Unreleased] — 2026-12-20

### Added (Dedicated TodoWrite Plan Card — PR #80)
- **Own card design** (replaces generic INPUT/RESULT JSON): fixed header — `checklist_rtl` icon (lines left, check-circles right, drawn in our 14px stroke style — Material source unavailable offline) + tense-aware verb + status — then **the task list only**: `content` rows with **circular checkboxes on the left**: completed = green check circle (muted text), `in_progress` = **spinning ring** (`todoSpin`, accent arc), pending = empty gray circle.
- **Wording:** `Creating plan` / `Created plan` for the first TodoWrite in a message, `Updating plan` / `Updated plan` for later ones (ordinal computed at both render sites — transcript + agent nested thread — and passed as `opts.updateIndex`); error → `Couldn't create/update plan`.
- No chevron/expand — the list is the whole card; mid-stream partial `inputRaw` tolerated (empty list until JSON parses).
- **Verification:** new `todo-card.test.js` (branch + 4 verbs + icon + updateIndex wiring + CSS), GUI **62/62**, Codex **5/5**, E2E, live-served `tool-card.js`/`icons.js`/`cards.css?v=17`.

## [Unreleased] — 2026-12-20

### Fixed (Tool-Call Icons Inline + Uniform — PR #79)
- **One icon column:** `.tool-head` left inset `7px` matched to `.think-toggle` (`padding: 2px 4px 2px 0`) — bulb / terminal / file icons now share the same left edge inside a worked group instead of the tool row drifting right of the thought rows.
- **Uniform sizes:** `ICONS.search` `17x17` -> `14x14` (Grep/Glob rows were visibly larger than every other tool icon); all TOOL_MAP icons now 14px.
- **Vertical inline:** `.tool-icon` + `.think-icon` get `align-items: center` so glyphs center on the text line.
- Mobile/desktop card overrides checked — no tool-head rules there (nothing re-breaks it at any width).
- **Verification:** new `tool-icons.test.js` (left inset + centering + search=14), GUI **61/61**, Codex **5/5**, E2E, live `cards.css?v=16` + `messages.css?v=16` served.

## [Unreleased] — 2026-12-20

### Changed (System-Prompt Identity — No Anthropic SDK / No CLI — PR #78)
- **All `You are Skye…` identity lines rewritten** to a single clean identity — `You are Skye, the AI assistant from the Cactus AI team.` — eliminating the phrases that made the model self-describe as Anthropic's:
  - `constants/system.ts` — all three prefixes (`DEFAULT`, `AGENT_SDK_CLAUDE_CODE_PRESET`, `AGENT_SDK`): removed `Cactus's official CLI for Skye`, `running within the Claude Agent SDK`, `built on Anthropic's Claude Agent SDK`
  - `constants/prompts.ts` — `CLAUDE_CODE_SIMPLE` path literal (mirrors DEFAULT) + `DEFAULT_AGENT_PROMPT` subagent line (`official CLI` removed)
  - `tools/AgentTool/built-in/generalPurposeAgent.ts` + `exploreAgent.ts` — subagent prefixes (`official CLI` removed)
- **Left alone:** coordinator's orchestration line (no CLI/Anthropic wording), guide/remote agents' factual doc references (external product names per standing rule), `prompts.ts` body (zero `Anthropic` hits).
- **Verification:** final sweep `official CLI|built on Anthropic|running within the Claude Agent SDK` over prompt sources = **CLEAN**; `node build.mjs` ✓ (2 baseline warnings); Codex **5/5**; rebuilt `dist/main.js` = 4× new identity, **0** CLI offenders; server restarted on the fresh bundle (pid 12309).

## [Unreleased] — 2026-12-20

### Fixed (Message Info Card — Compact + On-Screen — PR #77)
- **Smaller card:** padding `12/14`→`9/11`, min-width `232`→`188` + `max-width: calc(100vw - 40px)`, title `13→12px`, rows `12.5→12px` with `1.5px` row padding, tighter gaps, `radius-sm` — footprint roughly halved.
- **Display fix:** on open, if the above-anchored card would clip the viewport top (`box.top < 8` — first message footers pushed it over the header), it **flips below** the footer (`top: calc(100% + 6px)`); `width: max-content` keeps it hugging the rows instead of stretching.
- **Verification:** esbuild ✅ · GUI **60/60** · Codex **5/5** · E2E ✅ · live: flip logic + compact CSS both served.

## [Unreleased] — 2026-12-20

### Changed (Message Info Popover Replaces Inline Token Meter — PR #76)
- **Inline budget text removed** from assistant turn footers (`20896→30 tok · $0.1052`) — replaced by a small **ⓘ circle-i button** (`ICONS.info`, same `msg-act-btn` styling as Copy) between the copy action and the summary meta.
- **Click ⓘ → "Message info" popover** (reference-matched card: `surface-elevated`, rule border, `shadow-pop`, anchored above the footer, right-aligned): **Model** (`state.model`), **Input** (`N tokens`), **Output** (`N tokens`), **Total** (`$X.XXXX`, shown when cost exists) — values tabular-num, label/value rows.
- **Dismissal:** click ⓘ again, click anywhere else (root delegated handler), or `Escape`; popover clicks don't close it; only one open at a time; re-renders naturally reset it.
- **Footer layout:** actions grouped left (`.turn-acts`: copy + info), summary meta stays right — no more full-width 3-way `space-between` spread.
- **Verification:** esbuild parse ✅ · GUI **60/60** (new `message-info.test.js`: old arrow-meter gone, icon/popover/toggle/CSS present) · Codex **5/5** · proxy real-dist E2E ✅ · live: served `transcript.js` has popover ×6, old meter = 0, `messages.css?v=15`.

## [Unreleased] — 2026-12-20

### Fixed (Dangling Buddy References Broke Composer + Sidebar — PR #75)
- **Root cause of "can't send / sidebar dead":** PR #74 removed the buddy object (`const buddy = createBuddyBadge()`) but left all **8 call sites** in `composer.js` — `buddy.update(state.buddy)` (first line of `update()`, so the render loop threw immediately), `buddy.handleUserMessage` ×3 (send paths), `buddy.setInputText` (input handler), `buddy.handleCommand` (submit), `buddy.openSheet` (API), plus the `isBuddyTriggerText`/rainbow tease. First `ReferenceError` froze composer + sidebar.
- **Fix:** all 8 refs removed; `/buddy`-prefixed text is still intercepted and swallowed silently (never leaks to Skye); `parseBuddyCommand` gate kept; `openBuddy` API dropped (zero callers); rainbow-on-trigger visual removed with the feature.
- **Regression test:** new `buddy-ui.test.js` statically asserts no `buddy.*`/`createBuddyBadge`/`openBuddy` refs survive in `composer.js`, no `sb-buddy-mini`/`buddyFace` in `sidebar.js`, no inspector row — suite **59/59**.
- **Verification:** esbuild ✅ · GUI **59/59** · Codex **5/5** · proxy real-dist E2E ✅ · live served `composer.js` = **0 dangling refs**.

## [Unreleased] — 2026-12-20

### Changed (Light-Mode Refresh, Buddy Pulled & Composer Polish — PR #74)
- **Buddy pulled from the UI** (kept as hidden `/buddy` command + module): sidebar mini-face row, composer buddy strip/badge, inspector "Buddy Micro-strip" row removed (`sidebar.js`, `composer.js`, `inspector.js`).
- **Fresh light-mode palette (neutral, reference-inspired):** page `#FBF8F3`→**`#F6F6F4`**, sidebar `#F6EFE3`→`#EFEFEC`, rules warm Dune→neutral `#E5E5E2`/`#D4D4D0`/`#B9B9B4`, text Midnight→neutral near-black **`#1B1B1A`** (muted `#61615E`, dim `#8A8A86`), user bubble blue tint→neutral **`#ECECEA`**, code bg→`#F1F1EF`, scrim/shadows neutralized. **Skye Blue accents kept** (links `#1A63C7`, primary fills, `--accent-*`), dark mode untouched.
- **Mode switcher → pill:** `.composer-model-pill` (Auto mode / model chip) now fully rounded `999px` with `--surface-subtle` fill — matches the reference pill.
- **Send button light-mode color:** neutral gray `#E8E8E5` + near-black arrow (hover `#DCDCD8`) via light-scoped `.composer-send.ready` override — **dark mode stays Skye Blue**.
- **theme-color metas** follow the new light bg (`#f6f6f4` inline + runtime updater).
- **Verification:** esbuild parse of 4 touched modules, GUI **58/58**, Codex **5/5**, proxy real-dist E2E; live: served `tokens.css?v=8` (`f6f6f4`), `controls.css?v=15` (999px pill ×5, light send override ×2), served `composer.js`/`sidebar.js` = 0 buddy surfaces.

## [Unreleased] — 2026-12-20

### Changed (Skye Plugins Storefront + Connector Auth Policy — PR #73)
- **Marketplace rebrand (UI chrome only):** `Anthropic Official` → **Skye Plugins**, `Knowledge Work Plugins` → **Skye Plugins · Workflows** (+ new descriptions); "Loading Anthropic plugin catalog…" → "Loading Skye Plugins…"; "Browse Anthropic sources" → **"Browse Skye Plugins"**; marketplaces sheet → **"Skye verified sources"** with `Skye verified` tooltip; official-mode source cards show **"Auto-synced · N plugins"** instead of the `anthropics/…` repo line (repo retained in Manage view + fetch config). Fetch repos, slugs, and `ALLOWED_OFFICIAL_NAMES` unchanged (immutable install ids, Apache-2.0 sources).
- **Hide list — 14 Claude-ecosystem plugins filtered from browse** (`HIDDEN_PLUGINS` in `plugins-api.js`, guarded at the remote-catalog + local-manifest loops; installed copies stay manageable): `agent-sdk-dev`, `b12-claude-plugin`, `champion-kit`, `claude-code-setup`, `claude-for-financial-advisors`, `claude-md-management`, `claude-security`, `cwc-makers`, `informatica-for-claude-platform`, `plugin-dev`, `receipts`, `remember`, `session-report`, `unreal-engine-skills-for-claude-code`. Catalog 439 → **424 entries**.
- **Connector auth policy (locked decision: key/token paste or Skye OAuth only):** Sign-in field now declares **`OAuth via Skye`** / **`API key`** / `API key (header)` (was `OAuth sign-in` / `API key / env var` / `Header auth`); **provider-pinned OAuth clients refused** — the non-automatic (localhost-paste) flow no longer renders "Open sign-in page"/paste box/Complete; instead an honest note: *"approval page would never say Skye — Skye won't open it. Add this connector with your own API key instead."* Automatic (Skye-owned/DCR) flows keep working incl. the manual-URL escape hatch.
- **Stale brand sweep:** user-visible `Clew` → `Skye` (notification titles ×2, settings notification description, memory-export header, OAuth auto-redirect note); tests updated (`notifications`, `memory-codex`).
- **Verification:** esbuild parse of 9 touched modules, GUI **58/58** (6 new `marketplace-brand` tests: labels, 14-name hide list + both guards, auth labels, refusal + paste-box gating, no Anthropic chrome, Clew sweep), Codex **5/5**, proxy real-dist E2E; live after server restart: catalog labels `Skye Plugins`/`Skye Plugins · Workflows`, **424** served, hidden = NONE, `"Anthropic Official"` = 0, served GUI modules show new strings.

## [Unreleased] — 2026-12-20

### Added (Custom Rename-Chat Modal — PR #72)
- **Native `window.prompt` removed from chat renaming:** new `components/rename-modal.js` (`promptRename()` → Promise) renders an in-app dialog on the existing modal system (`.gui-modal-root` + `.settings-dialog` — same family as Settings & Memory), shaped after the reference modal: **header row (title + × close)**, helper line **"Use 1 to 100 characters."**, **Chat name** label, prefilled auto-selected input capped at `maxLength=100`, and **stacked full-width buttons — Rename (Skye Blue fill + Midnight text) over Cancel (outline)**. Behaviors: Enter confirms (IME-composition safe, invalid input ignored), Escape / × / scrim tap cancel, Rename live-disables while the trimmed value is empty, empty submit = no change (old prompt contract), focus restored to the trigger on close; `role="dialog"` + `aria-modal`. Mounted at `#gui-rename-root`; wired into both call sites (header title menu + sidebar chat item) via the now-async `renameChat`.
- **Styles:** `.rn-*` block in `controls.css` (v11→v14) — **640px compact card matching the reference modal size**, header/hint/label/field/stacked-actions, `--accent` focus ring with `color-mix` glow, `--radius-md` input+buttons; all tokens, both themes. **Stays a centered card at every width:** high-specificity `.settings-dialog.rn-dialog` override opts out of the ≤860px full-screen sheet treatment in `mobile/base.css` (Settings keeps it), root keeps its 14px gutter.
- **Not touched:** the separate `window.prompt` for "New file path" in Workspace Manager (out of scope), `/buddy` inline rename (already custom).
- **Verification:** esbuild parse of `main.js` + module, GUI **52/52** (6 new `rename-modal` tests: compact-card regression guard included, prompt gone, dialog semantics, reference shape incl. stacked full-width buttons, root mounted, styles imported), proxy real-dist E2E, live curls (module 200, `gui-rename-root` present, served `main.js` 0 `window.prompt`, `controls.css?v=14` + `.rn-*`).

## [Unreleased] — 2026-12-20

### Changed (Skye Brand Color System — PR #71)
- **Anthropic exact-copy colors removed, Skye palette installed:** `gui/styles/tokens.css` rewritten from "Exact Anthropic warm design tokens" to the Skye system — **Skye Blue `#4C9AFF`** (accent/fill/buttons/focus), **Midnight `#0E1A2F`** (dark bg + text on light), **Sand `#F6EFE3`** (text on dark), **Dune `#C9BBA3`** (strong borders), Cactus `#2F7D5B` success, **Bloom `#F27B5B`** working dot, plus the UI roles (light page `#FBF8F3`, surfaces `#F6EFE3`/`#FFFFFF`, borders `#E5DAC6`, user bubble `#1B2E4F`/`#E3EEFF`, code `#0A1424`, per-mode success/warning/error). Contrast rules enforced: links on light use deep **`#1A63C7`** (Skye Blue ≈2.7:1 on cream), buttons use **Midnight text on Skye Blue** (≈6.1:1), **light hover darkens `#3B87EB` / dark hover lightens `#6AAEFF`**, warning-on-light darkened to `#92600F` for AA text.
- **Full-stack sync (one palette everywhere):** GUI component fallbacks across 9 stylesheets, `live.css` root tokens, xterm theme (`live.js` cursor → Skye Blue, selection → navy), `styles.css` `:root` defaults, `data.js` **all 6 themes** + backend `theme.ts` source of truth (`claude`/`claudeShimmer`/`clawd_body`/`briefLabelClaude` → per-mode blue; daltonized = CVD-safe blue; ANSI = `ansi:blueBright`), `heatmap.ts` `claudeOrange`→`skyeBlue` `#4c9aff`, file-icon palette (json→blue, md→`#a9b4c8`), both `theme-color` metas → `#0E1A2F`/`#FBF8F3` (inline + runtime updater). Font stacks drop `Anthropic Sans/Serif/Mono`, Styrene, Tiempos — Inter + Newsreader + JetBrains Mono remain (all vendored locally); Settings → Font option `Anthropic` → **`Skye`** (value `skye`; legacy stored `anthropic` renders the identical default stack, no reload). New `--bloom` token drives the agent-working dots (header busy, mini-browser loading).
- **Kept deliberately:** semantic category colors (PDF/zip/rarity/tone badges), generic syntax hues, terminal neutral grays, `provider: 'anthropic'` API id, `CLAUDE_*` keys; light-mode code blocks stay light (`#F6EFE3`) so the light syntax set remains readable (spec's always-dark code would strand it).
- **Verification:** engine build (2 warnings), GUI **46/46** (css-entry integrity: 9 `?v` bumps, no orphan/duplicate imports), proxy real-dist E2E, Codex E2E **5/5**; residual gate = **0** (`215,119,87`, `#d97757`, `#d77757`, `#c6613f`, `#faf9f5`, `#f0efe9`, `Anthropic Sans/Serif/Mono`, `Styrene`, `Tiempos`, `Skye orange`, `claudeOrange`); live: served `tokens.css` 15×Skye/0 coral, `data.js` 8×`rgb(76,154,255)`/0 coral, `theme-color #0e1a2f`, font option `Skye`.

## [Unreleased] — 2026-12-20

### Changed (Skye Rename + Rebrand Phases E & D combined — PR #70)
- **Brand correction Skew → Skye (single sweep):** `Skew`→`Skye` (1,228), `SKEW`→`SKYE` (200 — memory file is now **`SKYE.md`** with the same `SKYE.md → CLAUDE.md → AGENTS.md` dual-read chain), targeted lowercase `skew`→`skye` (engine label `skye-agent-dist`, /init intent regex, plan text, simulator prompt) across **420 files**; the `clock skew`/`skews` verbs untouched by word-bounded rules. Our tmp config dir renamed too: `/tmp/claude-web-config` → **`/tmp/skye-web-config`** (`server.js` single source, lazy-recreated).
- **Phase E — directory renames:** `clew-code` → **`sky...`** i.e. **`skye-backend`**, `cli-web` → **`skye-frontend`** (`git mv` +187/+135 reference updates across Dockerfile, render.yaml, server spawn, tests, `.gitignore`, docs). **Kept:** Render service name `clew-code` (preserves deploy URL) and package name `claude-code-cli-web`; audit gate = those two protects only.
- **Phase D — identifier sweep:** tokens `ClaudeCode`→`Skye` (91), `claudeCode`→`skye` (26), `ClaudeInChrome`/`claudeInChrome`→`SkyeInChrome`/`skyeInChrome` (98), `ClaudeForChrome`→`SkyeForChrome` (10); binary display name `program.name('claude')`→`'skye'` + all usage strings (`skye ssh/auth/mcp/--remote//logout` etc,106 phrase hits); `claude/` teleport branch prefix → `skye/`;8 files/dirs renamed (`skyeHints.ts`, `skyeGuideAgent.ts`, `SkyeHint/`, `utils/skyeInChrome/`, `SkyeInChromeOnboarding.tsx`, skill file,2 hooks). **Kept:** path/registry/winget `ClaudeCode` (MDM `Policies\ClaudeCode`, `Application Support/ClaudeCode`, `Anthropic.ClaudeCode`), `getClaudeCodeUserAgent`, persisted config keys (`claudeCodeFirstTokenDate`…), wire type `ClaudeCodeInternalEvent` + `event_type` strings, theme palette tokens (`claude`/`claudeShimmer`/`briefLabelClaude`), tmux/socket/alias plumbing (`-s claude`, `alias claude=`), `/home/claude` remote paths, `claude/`-less interop (`claude.ai`, `.claude/`, model IDs).
- **Verification:** engine build (2 warnings) + bundle gates (`official CLI for Claude`=0, `You are Skye Agent`×3), GUI **46/46**, proxy real-dist E2E, Codex E2E **5/5**; live: banner `Skye web interface listening`, served `app.js` =0 `Skew`/0 `Claude Code`, `/api/init` → `# SKYE.md` + `guidance to Skye Agent`, `SKYE.md` save/read OK; E-gate remaining = Render service + package name only.

## [Unreleased] — 2026-12-20

### Changed (Skye Rebrand Phase C — Logs, Errors & Comment Sweep — PR #69)
- **Engine + cli-wide product-string sweep:** ~400 `Claude Code` → `Skye Agent` (CLI help, version string, error messages, dialog titles, MCP client title, notifications, terminal/logo banners, skill prompts, insights facets), ~584 bare `Claude` → `Skye` (assistant-addressing comments, logs, warnings, UI labels), 23 surgical `Anthropic` → `Cactus` narrative swaps (internal-rule text, employees/privacy notices, plugin-trust warning), and 16 `claude.ai style` / `Claude.ai-style` design comments → `Skye-style` across **393 files**.
- **Kept deliberately (interop/external accuracy):** `constants/github-app.ts` whole file (external Action content), keychain service strings (`Claude Code-credentials`, legacy key item), Chrome native-host path segment (`AppData/Claude Code/ChromeNativeHost`), archive description (`Archived Claude Code npm sourcemap leak`), model/plan/account names (`Claude Opus/Sonnet/Haiku/Pro/Max/Team/Enterprise`, `Claude account/subscription/models/IDs/API/Agent SDK/Desktop/GitHub App/browser extension`), all `claude.ai` service refs and URLs, `Anthropic API/SDK/Console/account/marketplace/OAuth` + SDK namespace `Anthropic.*`, provider labels.
- **Adjudicated restores after the sweep:** `Claude AI` service comments (×6), subscription plan labels (`Claude Enterprise/Team`), URL-bound external `Claude GitHub app` errors, `The most recent Claude model family is Claude 4.5/4.6` model-fact sentence.
- **Verification:** engine build (2 warnings) + bundle gates (`official CLI for Claude`=0, `You are Skye Agent`×3), GUI **46/46**, proxy real-dist E2E, Codex E2E **5/5**; live: served `app.js`/`data.js`/`gui/js/main.js` show **0** `Claude Code` (keeps intact: `Switch between Claude models`, archive line), `/api/init` → `guidance to Skye Agent` + archive keep; artifact gates (`Skye API/SDK/Opus/account/Code/.ai`, `Cactus API/SDK/account`, style leftovers) all **0**.

## [Unreleased] — 2026-12-20

### Changed (Skye Rebrand Phase B2 — SKYE.md Default with Legacy Read Support — PR #68)
- **SKYE.md is the default memory file, with dual-read support:** engine loaders resolve `SKYE.md` → `CLAUDE.md` → `AGENTS.md` per directory via new `resolveExistingMemoryPath()` (`skye-backend/src/utils/memoryPaths.ts`); `getMemoryPath` write semantics return `SKYE.md` / `SKYE.local.md`; `isMemoryFile` accepts all three names plus local variants. Legacy `CLAUDE.md` is never deleted and still read everywhere (engine, settings sync reads, onboarding, memory selector, doctor).
- **Writes always produce SKYE.md:** `/init` prompt + `remember` skill + insights guidance + verification/guide-agent instructions, memory dialog (`MEMORY_FILE='SKYE.md'`, `LEGACY_MEMORY_FILE` read fallback — appending to SKYE migrates legacy content), repo-layout generator (`# SKYE.md` header, Skye Agent guidance), simulator `/api/tool/write` scope allows SKYE.md + CLAUDE.md, `/api/init` reports SKYE path.
- **Settings & hints:** memory-setting describe (`SKYE.md / CLAUDE.md`), hooks/yolo memory-file context, deep-link banner, tips, command suggestions, doctor large-file warning → SKYE.md wording.
- **Retained on purpose:** `CLAUDE_*` env names, `.claude/` dirs, settings-sync remote slot `projects/<id>/CLAUDE.local.md`, Codex `AGENTS.md` mapping (primary side now SKYE.md), comment-only mentions (Phase C).
- **Verification:** engine build (2 warnings), esbuild parse of16 touched files, GUI **46/46** (incl. new legacy-fallback test: SKYE missing + CLAUDE present → reads legacy, saves SKYE.md), proxy real-dist E2E green, Codex E2E **5/5**; live curls: SKYE read→missing (client falls back), CLAUDE read→legacy content, save SKYE/CLAUDE→200, tool/write rogue→403, `/api/init`→`# SKYE.md`.

## [Unreleased] — 2026-12-20

### Changed (Skye Rebrand Phase B — Persona & Prompts — PR #67)
- **Every model-facing persona now introduces Skye Agent:** `DEFAULT_PREFIX` / resume prefix / `DEFAULT_AGENT_PROMPT` → `You are Skye Agent, Cactus's official CLI for Skye.`; Agent-SDK presets → `You are a Skye agent, built on Anthropic's Claude Agent SDK.` (external SDK name kept); coordinator orchestrator prompt; all built-in sub-agent personas (general-purpose, explore, plan, statusline-setup, guide agent — `You are the Skye guide agent…`).
- **Product copy rewritten or stripped:**
  - `/help` line → "Get help with using Skye Agent"
  - availability answer → `Skye Agent runs in this web app and as a terminal CLI.` (was CLI/desktop/claude.ai-code/IDE list)
  - fast-mode answer keeps model facts, product name → Skye Agent
  - **stripped** the Anthropic-internal bug-report tail (ccshare link + Slack `#claude-code-feedback` channel offer) from the feedback recommendation
  - GitHub-issue format example → `facelessbwoy/clew#100`
  - auto-mode classifier critique prompt, MCP reset message, hook-eval/stop-condition prompts, undercover phrase rules → Skye Agent
- **Skills catalog:** `Claude in Chrome` → `Skye in Chrome`, update-config → "Configure the Skye Agent harness…". **Kept** `Claude API` / `Anthropic SDK` / `Claude Agent SDK` / doc & action URLs as external names (same class as model IDs).
- **Verification:** built bundle gate = **0** occurrences of `official CLI for Claude`, persona present ×3 lines; GUI **45/45** + proxy suite incl. real-dist E2E + Codex E2E **5/5**; live `/api/skills` serves new labels; Phase-B source files show **zero** `Claude Code`.

### Changed (Skye Rebrand Phase A — Brand Surface — PR #66)
- **Product rebrand begins: Claude Code → Skye / Claude Code → Skye Agent / Anthropic → Cactus.** Phase A covers every user-visible chrome string:
  - **Titles & brand:** `<title>` (GUI, raw terminal, simulator), sidebar brand → `Skye`, buddy fallback → `Skye Agent`, dynamic `document.title`, welcome dialog `Welcome to Skye`, raw-terminal logo/`Skye Agent v…` system lines.
  - **Composer & cards:** `Message Skye Agent…` (×3), `Tell Skye what to do with the file`, `Optional note for Skye…`, `Tell Skye what to do differently…`, workspace toasts (`Connect to Skye session first…` ×3, `Connection to Skye closed`, `Files Skye creates…`, `…by Skye`, document-card notes).
  - **Plugins & help:** `Create with Skye`, `Instructions for Skye…`, prefill prompt, `managed in Skye Web`, settings hint `Skye-style standard size`.
  - **Raw terminal feed:** 17 demo-command descriptions, `/init … instructions for Skye`, `Live Skye Agent bridge active`, interrupt/export/help strings; engine label value `claude-code-dist` → `skye-agent-dist` (server + client, protocol kept in lockstep).
  - **Server console:** banner → `Skye web interface listening`, session errors → `Skye session …`.
  - **Docs/meta:** README product lines + **`Copyright © 2026 Cactus`** footer (no Anthropic copyrights existed; third-party notices kept), `gui/README.md` title, `skye-frontend/package.json` description (name kept per plan).
- **Deliberately untouched (functional keeps):** `CLAUDE.md`, `~/.claude.json`, `ANTHROPIC_*` env/endpoints, `claude-*` model IDs, `claude-code-main.zip`, `briefLabelClaude` keys, identifiers (`onCreateWithClaude`, `ClaudeCliWorker`, …), generated CLAUDE.md text (→ B2), skills catalog copy (→ B), comments (→ C).
- **Verification:** broad residual-string gate clean (only B/B2-scope items remain); GUI suites **45/45** + full proxy suite incl. real-dist E2E; live server verified (`<title>Skye</title>` ×2, sidebar/composer/welcome served with new strings, zero `Claude Code` in served `app.js`).

### Changed (Categories Page Sticky Header — PR #65)
- **Categories page header now pins on scroll** like the browse view: `← Plugins` back link, `Categories` title, and Search + Add ▾ toolbar are wrapped in a `pl-cats-sticky pl-sticky-top` block reusing the shared sticky mechanism (`position: sticky`, `is-scrolled` border toggled by the existing scroll listener). The `Topic` label and rows scroll beneath it in a new `.pl-cats-body`.
- Layout split: `.pl-cats-page` padding moved into `.pl-cats-sticky` / `.pl-cats-body` so the pinned block's background covers the full width; title/back/toolbar margins retuned so the stuck state has no transparent gaps. `plugins.css?v=12`.
- Test: `plugins-ui.test.js` asserts the sticky wrapper exists, carries `pl-sticky-top`, and contains back + title + toolbar. GUI suite **45/45**.

### Added (Plugins Categories Section & Page — PR #64)
- **All tab now ends with a Categories section** (claude.ai style): a `Categories` section header with an ×-less `Show all →` button plus inline icon rows for the top 10 real catalog categories (`/api/plugins/catalog` → `categories`, sorted by count). Tapping a row jumps straight to the plugin list filtered by that category.
- **`Show all` opens a separate categories page module** — new file `modules/pluginsManager/components/categoriesPage.js`, matching the reference screenshots: `← Plugins` back link, large serif `Categories` title, Search + Add ▾ toolbar (no filter icon), `Topic` group label, and full-width icon+label rows for every category. The search box filters the rows live (local to the page, focus preserved).
- **Category filtering reuses the filter-chip pattern:** picking a category closes the page, lands on the All tab, and shows an ×-clearable `Design`-style chip in the search bar alongside the existing Verified/Community chips — the chip row is now a `.pl-filter-chips` container so multiple active chips sit side by side (padding measured after attach). `filteredPlugins()` gained a `st.category` check; the filter button also lights up while a category is active.
- **Module wiring:** `st.categoriesOpen` + `st.category` state; browse view yields to the page module; `hasSubView()`/`closeTop()` include the categories page (Android/back closes it after sheets and detail). Category icons are self-contained in the new module (keyword-matched stroke SVG set + generic tag fallback).
- **Tests:** `plugins-ui.test.js` gained the end-to-end flow (section header → Show all → page structure → live search → row pick → chip + `Results (50)` → × clear → home) and the fixture now ships two categories; DOM stub `textContent` exposes tag-stripped markup for `innerHTML`-only elements. GUI suite **45/45**.

## [Unreleased] — 2026-12-18

### Added (OpenAI Codex Plugin Support — PR #63)
- **skye-backend can now load OpenAI Codex plugins** — Codex (v0.117+, 2026) and Claude share the same plugin design (identical component layout, `./`-prefixed paths, marketplace entry schema), so the bridge is discovery + normalization only:
  - **New `src/utils/plugins/codexCompat.ts`:** `findPluginManifestPath` (`.claude-plugin/plugin.json` → **`.codex-plugin/plugin.json`**), `findMarketplaceManifestPath` (`.claude-plugin/marketplace.json` → **`.agents/plugins/marketplace.json`**), `isPluginManifestDirName` — Claude-native always wins, Codex paths are pure fallbacks.
  - **Manifest discovery patched at every load site:** pluginLoader (cache-install with preserved error messages, `createPluginFromPath`, marketplace-entry `hasManifest`, local-copy version probe), pluginOperations version probe, installedPluginsManager version reader + manifest-dir check, `plugin validate` directory/file-type/content flows, `cli/handlers/plugins.ts`, zipCacheAdapters marketplace reader, GUI `plugins-api.js` local-marketplace reader.
  - **Marketplace sources:** `PluginSourceSchema` normalizes Codex `{source:'local', path}` → Claude's bare `'./path'` (with `./` prefixing); `PluginMarketplaceSchema.owner` defaults to `{name:'unknown'}` when absent (Codex files use `interface.displayName` instead) — no output-type change.
  - **`plugin validate` accepts Codex manifests:** `$schema`/`apps`/`interface`/`extensions` stripped before the strict check as targeted *warnings* (same pattern as the existing marketplace-only-field warnings); marketplace validate likewise warns+strips Codex `interface` and entry `policy`.
  - Runtime path unchanged for Claude plugins: unknown keys were already stripped by zod; only discovery order + the two normalizations are new.
- **Tests:** new `skye-backend/test/codex-compat.test.mjs` **5/5** — E2E against the built CLI in an isolated `CLAUDE_CODE_PLUGIN_CACHE_DIR`: codex manifest discovered at `.codex-plugin`, Claude wins when both exist, Codex marketplace (`.agents/plugins` + local-source entries) registers, `plugin install` loads + lists it, Claude fixture regression. `node build.mjs` green (2 pre-existing warnings). GUI suites **44/44** + `proxy.test.js`.
- **Deploy:** Render Docker stage 1 rebuilds `dist/main.js` from `src`, so the compat layer ships on merge; `dist/` stays gitignored.


### Changed (Filter Chip in Search Bar — PR #62)
- **Active filter shows as a chip inside the plugins search bar** (claude.ai style): picking Verified/Community from the bottom sheet renders a rounded `.pl-filter-chip` pill (label + ×) inside the search input; results load automatically (existing filter path). Clicking the chip's × clears the filter → full results restore, chip and toolbar active-state disappear. Input `padding-left` is measured post-attach so typed text never overlaps the chip; chip CSS in `plugins.css?v=10`.
- **Tests:** `plugins-ui.test.js` extended — no chip when unfiltered, chip labeled with active filter, auto-loaded count behind it, × clears filter/chip/active-state. **44/44** green + `proxy.test.js`.


### Changed (Plugins: Infinite Scroll + Filter Bottom Sheet — PR #61)
- **Infinite scroll on the plugins browse list:** the `Show more (N remaining)` button is gone — a `.pl-load-sentinel` div at the list tail is watched by an `IntersectionObserver` (`root: .pl-scroll`, `rootMargin: 300px`) that grows `st.listLimit` by 40 as it approaches the viewport, so results keep loading while you scroll. Observer re-armed every render, disconnected when the list ends / overlays open / panel closes; `IntersectionObserver`-less environments no-op safely.
- **Filter → claude.ai-style bottom sheet (replaces the old inline filter bar):** clicking the toolbar filter icon now opens a bottom sheet (reusing `.pl-sheet-backdrop`/`.pl-add-sheet`/`.pl-sheet-handle` from the Add menu) with exactly the screenshot's rows — **Verified** and **Community** — active row highlighted with accent color + check icon (`menuitemradio`); picking a row applies it (mutually exclusive), tapping the active row clears the filter, backdrop tap cancels. Category/marketplace selects, the Verified switch, and Reset are removed with the bar (state simplified to `officialOnly` + new `communityOnly`).
- **CSS cleanup:** deleted `.pl-filter-bar`/`.pl-filter-sel`/`.pl-mini-toggle`/`.pl-cselect-filter`/`.pl-load-more`; added `.pl-load-sentinel`, `.pl-sheet-item.is-active`, `.pl-sheet-check`. Bump `plugins.css?v=9`.
- **Tests:** new `plugins-ui.test.js` **2/2** — sheet structure/active-check/callbacks; full mount with stubbed fetch (100-plugin catalog): no "Show more" anywhere, sentinel on the results list, filter sheet toggles Verified(50)/Community(50)/replace/clear with active button state. **44/44** across eight suites + `proxy.test.js`.

## [Unreleased] — 2026-12-18

### Changed (Single CSS Entry Point — PR #60)
- **`styles/base.css` created as the app's only stylesheet** (mirrors how `main.js` is the single JS entry): `index.html` now has **one** `<link rel="stylesheet" href="/gui/styles/base.css?v=1">` instead of 34 — base.css `@import`s every stylesheet in exact cascade order (14 shared, 10 mobile `(max-width: 860px)`, 10 desktop `(min-width: 861px)`), preserving each file's `?v=` cache-bust. The `@font-face` declarations ride along inside `tokens.css` (first import); the three font `<link rel="preload">` hints stay in HTML because preload is an HTML-only mechanism CSS cannot express.
- **New guard test `css-entry.test.js` (3):** index.html has exactly 1 stylesheet link (versioned base.css); every `.css` file on disk is imported by base.css and every import target exists (no orphans/duplicates); media conditions match the old `<link media>` values exactly.
- **Verification:** **42/42** across seven suites + `proxy.test.js`; live curl — 1 stylesheet link served, 34 `@import`s, all 34 targets HTTP 200.

## [Unreleased] — 2026-12-18

### Changed (Hide Title on Welcome — PR #59)
- **No title at all while no chat is active:** `header.update()` hides the entire title button (`titleBtn.hidden = noChat`) — the green status dot, the "New chat" word, and the chevron all disappear on the welcome screen; they return together once a chat has messages. Workspace folder stays hidden on the same flag.
- **Cache-bust:** `main.js?v=58`.
- **Tests:** `welcome-header.test.js` now asserts the whole title button (with dot + chevron inside) hidden→visible→hidden across state changes. **39/39** green + `proxy.test.js`.

## [Unreleased] — 2026-12-18

### Changed (Welcome Cleanup — PR #58)
- **Removed the 2-column icon-chip grid** (Build a website · Write or edit · Search the web · Plan a project · Ask a question) and its CSS — the welcome/empty state is now just the centered **"How can I help?"** greeting, clean like claude.ai. `STARTERS` array and `.tx-starters`/`.tx-starter`/`.tx-starter-icon` rules deleted.
- **New-chat chevron hidden when no chat is active:** `.hdr-title-chev` gets `hidden` on the same `noChat` condition as the workspace folder button (`!items.length`), restored when messages exist.
- **Cache-busts:** `messages.css?v=14`, `main.js?v=57`.
- **Tests:** `welcome-header.test.js` updated — greeting is the only content block (no mark/subtitle/chips), chevron hidden→visible→hidden alongside the folder. **39/39** green + `proxy.test.js`.

## [Unreleased] — 2026-12-18

### Changed (Claude-Style Welcome Screen & Header Cleanup — PR #57)
- **Welcome/empty state redesigned** to match the claude.ai home layout (no name — no accounts yet): large sans-serif **"How can I help?"** greeting (replaces the serif heading), brand asterisk mark and the technical `/ws/stdio` subtitle removed, and a **2-column icon-chip grid** replaces the 3 stacked text pills — **Build a website · Write or edit · Search the web · Plan a project · Ask a question** (5th chip centered on its own row, `width:fit-content`), each with a new 16px stroke icon (`layout`/`clipboard`/`question` added to `icons.js`, existing `edit`/`globe` reused). Chips fill the composer with fitting starter prompts (repo-aware: e.g. *Ask a question → "Explain how /proxy/nim works"*).
- **Header border removed:** `.gui-header` no longer has `border-bottom` (the dropdown menu's internal rule kept).
- **Folder icon hidden when no chat is active:** `header.update()` sets `folderBtn.hidden = !state.items.length`, and `main.js` `chromeChanged` now includes the empty↔active crossing so visibility flips exactly when the welcome screen appears/disappears.
- **Cache-busts:** `layout.css?v=7`, `messages.css?v=13`, `main.js?v=56`.
- **Tests:** new `welcome-header.test.js` (2): greeting/no-mark/no-subtitle/5-chip order + icons + click fills prompt not label + welcome hides when timeline active; folder hidden→visible→hidden across state changes. **39/39** green across six suites + `proxy.test.js`.

## [Unreleased] — 2026-12-17

### Added (Typography, Notification Modules & Codex-Mapped Memory System — PR #56)
- **Typography settings (Settings → Typography, instant apply):** **Text size** (Small / Default / Large / Extra large) drives a new `--text-scale` CSS variable consumed by transcript text (`.msg-text`, `.msg-user` via `calc(px * var(--text-scale))`); **Font** (Anthropic / System / Monospace) swaps the `--sans`/`--serif` stacks through `[data-font]` overrides appended to `tokens.css`. New prefs `textSize`/`uiFont`, applied at boot and on every prefs change — no reload.
- **Notification system refactored into a dedicated module** — `modules/notifications/` with **one file per category**: `finished.js` (reply finished), `permission.js` (question/permission prompts, `tag` = request id so re-surfaced prompts replace instead of stacking), and `index.js` (manager: registry, `fire()` gates on pref + `Notification.permission` **at fire time**, click focuses the window, ctor throws swallowed, `permissionState()`/`requestPermission()` helpers). `main.js` routes `onTurnComplete`/`onPermissionRequest` through `notifier.fire(categoryId, payload)`; mapper now passes `requestId` for dedupe tags.
- **Memory system (exact claude.ai import/export flow + Codex mapping):**
  - New **Memory dialog** (`modules/memory/`, opened from Settings → Memory) with **Import/Export tabs**:
    - **Import** mirrors the screenshot: ① copy the export prompt into another AI, ② paste its answer → **appended** to `CLAUDE.md` under a dated `## Imported memory — YYYY-MM-DD` section (existing memory never overwritten), ③ one-tap **Import AGENTS.md** — reads Codex's memory file from the workspace and maps it in.
    - **Export**: live `CLAUDE.md` preview, **Copy memory** / **Copy export prompt**, and the Codex hand-off — **Copy as AGENTS.md** / **Save AGENTS.md** (writes the mapped file into the workspace for Codex to pick up).
  - `modules/memory/codex.js`: the mapping layer — `codexToClaude()` (provenance header, content verbatim), `claudeToCodex()` (`<!-- Exported from Clew memory -->` header + H1 normalization), `appendToMemory()`, shared `EXPORT_PROMPT`/`MEMORY_FILE='CLAUDE.md'`/`CODEX_FILE='AGENTS.md'`. Mapping rationale: skye-backend's durable memory/instructions file is **`CLAUDE.md`** (context loader injects it every session); OpenAI Codex's equivalent is **`AGENTS.md`** (skye-backend `/init` already treats them as equivalents).
  - New **`GET /api/workspace/read?path=`** endpoint (mirrors `save`'s guards: workspace-root resolve, realpath check, `.git` forbidden, 1 MB cap, `missing:true` for absent files) — added inline beside the existing workspace routes.
- **Cache-busts:** `tokens.css?v=6`, `messages.css?v=12`, `controls.css?v=11`, `main.js?v=55`; `#gui-memory-root` added to `index.html`.
- **Tests:** new `notifications.test.js` (3: category files/pref keys/tags, fire-time gating + focus-on-click, denied/unsupported/ctor-throw) and `memory-codex.test.js` (5: codex↔claude mappings, append semantics, export prompt, full dialog DOM flow — add-to-memory preserves existing, codex import maps, export tab saves AGENTS.md). Settings tests extended with Typography/Memory sections. **37/37** green + `proxy.test.js` + live endpoint checks (`README.md` 200, `../etc/passwd` 403, `.git/config` 403, missing → `missing:true`).

### Added (Claude.ai-Style Settings Sheet with Instant Apply — PR #55)
- **Full redesign of `settings-panel.js`** modeled on claude.ai's mobile settings screenshots: sheet header (`‹` back | centered serif title | `×` close, Escape also closes), **sectioned rows** — section titles (serif 17px) with hairline-divided rows, each row = label + muted description + control beneath. Sections: **Appearance**, **Model**, **Notifications**, **API access** (no Account section — user management isn't implemented).
- **Every setting applies instantly — no Apply button, no page reload:**
  - Theme (Light/Dark/System segmented) saves + applies live.
  - Provider / Reasoning effort / Model override save immediately and main.js transparently reconnects the websocket (`persistCurrentChat` → `resetConversation` → `transport.connect`) while the sheet stays open — status shows "Applied — reconnecting…".
  - Permission mode switches **live over the control channel** via the existing `setOrchestratorMode()` path (`transport.setPermissionMode`) — no reconnect at all; the composer mode pill stays in sync.
  - Model override applies on `change` (Enter/tap-away).
- **Notifications (new, browser Notification API, fully functional):** new prefs `notifyFinished` + `notifyPermission` (default off). Switches request browser permission on first enable; denied permission shows an inline explanation instead of silently failing; permission state shown as a note. `fireNotification()` in `main.js` gates at fire time (browser revocation respected). Finished replies notify from `onTurnComplete`; permission/question prompts notify via a new `onPermissionRequest` mapper callback (fires only for prompts that actually surface to the user — auto-approved requests are skipped).
- **API access section:** existing RAM-only key save/test/clear flows, now with an amber **`RAM only`** badge (reuses `--warn`/`--warn-bg` tokens) and shared status line.
- **CSS:** `controls.css` (v10) — grid header, `.set-section`/`.set-row`/`.set-label`/`.set-desc`/`.set-note`/`.set-badge`, pill `.set-switch` (`role="switch"`, accent fill, focus-visible ring); `mobile/base.css` (v3) — full-screen sheet on ≤860px (`width/height:100%`, radius 0, scrim padding removed via `:has`). `main.js` bumped to `v=54`.
- **Tests:** new `settings-panel.test.js` (3 tests, DOM stub): section/row/badge rendering + no "Apply & reconnect" + no Account section, instant switch apply with granted permission, permission request-on-enable flow, denied-permission stays-off with error status, Escape closes. **29/29** green across GUI+search suites + `proxy.test.js`.

### Changed (Search-Result Display Polish, Snippet Sanitization & Mobile Tables — PR #54)
- **One-line search results:** `.search-result-title` and `.search-result-url` are now single-line with ellipsis truncation (`white-space:nowrap; overflow:hidden; text-overflow:ellipsis`) — no more 2-line wrapped titles or breadcrumb URLs in the WebSearch card. Row/body got `min-width:0` + `flex:1 1 auto` so the ellipsis engages correctly inside the flex layout.
- **Malformed extracted-markdown sanitization (WebSearch output prose):**
  - **`skye-frontend/proxy/web-search.js` `formatSnippet()`** (source of every Tavily/Firecrawl snippet, now exported for tests): unescapes literal `\n`/`\t`/`\"`/`\[`/`\{`-style escapes from scraped content, drops fenced code blocks entirely, strips line-leading and mid-line `#` heading markers, removes markdown table separator rows and squashed separator runs (`||-|-|-|-||`), collapses `**bold**` to plain text, then truncates to 320 chars as before. `formatSummaryText()` also strips `*`/`` ` ``/`#` from bullet titles so a stray marker can't break the `**title**` emphasis.
  - **GUI `search-results.js` `normalizeProse()`** (defense-in-depth for existing transcripts): same unescape → fence-drop → heading/separator cleanup pass on card prose before markdown rendering.
- **Tables: soft rounded corners + mobile horizontal scrolling, scrollbar hidden:** `markdown.js` wraps every rendered table in `<div class="md-table-wrap">`; the wrapper carries `border-radius:10px` (clips the table's square edge), `overflow-x:auto` with `scrollbar-width:none` + `-webkit-scrollbar{display:none}`, and touch scrolling. Tables size `width:max-content; min-width:100%` inside the wrapper so columns keep natural width and the wrapper scrolls instead of crushing cells on narrow viewports (fixes the syllable-wrapped column screenshots).
- **Cache-busts:** `main.js?v=53`, `cards.css?v=15`, `messages.css?v=11`.
- **Tests:** `gui-markdown.test.js` grew to 7 (table wrapper contract, prose normalization incl. fences/escapes/separator runs/heading markers); `web-search.test.js` grew to 19 (`formatSnippet` sanitization suite). **26/26** green + `proxy.test.js` pass.

### Changed (GUI Tool-Card Makeover + App-Wide Markdown Rendering — PR #53)
- **Vendored markdown renderer (no CDN):** added `skye-frontend/public/gui/vendor/markdown-it.min.mjs` (markdown-it 15.1.0, MIT, ESM browser build) + `markdown-it.LICENSE.txt`, served locally by the existing `PUBLIC_DIR` static handler (`.mjs` MIME already registered). Rewrote `js/components/markdown.js` on top of it: CommonMark-correct rendering with `html:false` (raw HTML escaped → XSS-safe), `linkify:true` (bare URLs become links), chat-style `breaks:true`, external links forced `target="_blank" rel="noopener noreferrer"`, and Clew's code-block chrome preserved (language badge, line count, `highlightCode` tokens, `.md-copy-btn` copy delegation contract).
- **App-wide markdown makeup:** `messages.css` (`.msg-text`) now styles all markdown constructs markdown-it emits — `a`, `ol`, `h4–h6`, `em`, `del`, `table`, `img`, `hr`, nested lists (previously only `p/h1–h3/ul/strong/blockquote/code` existed). `.msg-text` also gained link hover/underline rules and table scroll (`display:block; overflow-x:auto`).
- **WebSearch card:** input shows a labeled **`Query:`** row (`.tool-kv`, mid-stream tolerant via lazy `inputRaw` parse) instead of raw JSON; output parses the CLI's `Links: [{title,url},…]` payload (bracket-matching scanner — safe for `]` inside titles) and renders a **search-engine-style results list**: per-URL favicon (Google s2 favicon service with letter-badge `onerror` fallback), title, breadcrumb URL, caption "Results for “…”, `target="_blank"` rows — plus any prose summaries as markdown, with the model-facing `REMINDER:` line and header stripped. Errors keep the red `.tool-pre.error`.
- **WebFetch card:** input shows labeled **`Url:`** and **`Prompt:`** rows instead of raw JSON; the markdown result (from `turndown`) is rendered via the new markdown-it pipeline in a `.tool-md` body (headings, lists, tables, code, links) instead of a raw `<pre>`.
- **Tests:** new `skye-frontend/proxy/test/gui-markdown.test.js` (5 tests): renderer behavior (headings/linkify/tables/lists/XSS escape/fence chrome/breaks), `parseWebSearchResult` (multi-`Links` payloads, `]`-in-title safety, malformed JSON tolerance, http(s)-only URLs), and `renderToolCard` DOM assertions for both cards (no raw JSON anywhere; Bash display unchanged). **21/21** green + `proxy.test.js` passes.
- **Cache-busts:** `index.html` → `main.js?v=52`, `cards.css?v=14`, `messages.css?v=10`.

### Changed (Firecrawl 5-Result Credit Cap — PR #52)
- **`skye-frontend/proxy/web-search.js` (`buildFirecrawlPayload`):** Firecrawl search `limit` is now **hard-capped at 5 results per query** (`FIRECRAWL_MAX_LIMIT = 5`), applied after `FIRECRAWL_MAX_RESULTS` / `max_uses` so neither can raise it above 5 (they can only lower it, clamped `1..5`).
- **Why:** Firecrawl bills search as **2 credits per 10 results** — capping each query at 5 results means **2 queries cost the same 2 credits as one uncapped 10-result query**, effectively doubling how far the 1,000 free monthly credits stretch. Tavily is unaffected (still up to 10 results).
- **Tests:** `buildFirecrawlPayload` assertions updated (`max_uses: 25` → `limit: 5`; default request → `limit: 5`); all **16/16** `web-search.test.js` tests + `proxy.test.js` pass.

### Added (Firecrawl Backup Provider + Round-Robin Search Rotation — PR #51)
- **Why:** Tavily keyless/Researcher free tiers are rate-limited; a single provider becomes a single point of throttling. Firecrawl's free plan gives **1,000 credits/month** (refreshed monthly, no card; search = 2 credits per 10 results, 10 req/min, plus capped keyless access) — ideal as a backup that "refills" every month.
- **`skye-frontend/proxy/web-search.js`:**
  - Added `executeFirecrawlSearch()` calling `POST {baseUrl}/v2/search` with `{ query, limit, sources:[{type:'web'}], includeDomains, excludeDomains }` (camelCase filters), mapping `data.web[]` → Anthropic hits/snippets. Auth: `Authorization: Bearer <key>` when `FIRECRAWL_API_KEY`/RAM key `'firecrawl'` is set; **keyless omits the header entirely** (an empty Bearer returns 401 per Firecrawl docs).
  - Added `executeSearchRotating()` — **round-robin** across providers (`tavily,firecrawl` by default; configurable via `WEB_SEARCH_PROVIDERS`) with automatic **failover**: if the chosen provider errors (429/5xx/timeout), the next one is tried; `invalid_input`/abort short-circuit. The cursor advances every request so load spreads evenly across free tiers.
  - New env vars: `FIRECRAWL_API_KEY`, `FIRECRAWL_API_URL` (default `https://api.firecrawl.dev`), `FIRECRAWL_MAX_RESULTS` (now clamped `1..5`, hard cap 5 — see PR #52), `WEB_SEARCH_PROVIDERS` (default `tavily,firecrawl`).
- **`skye-frontend/proxy/router.js`:** search logs now include `via=<provider>` and `tries=[...]` when failover occurred.
- **`render.yaml`:** added optional `FIRECRAWL_API_KEY` (`sync: false`).
- **Tests (`skye-frontend/proxy/test/web-search.test.js`):** now **16 tests** — added Firecrawl payload mapping, keyless (no `Authorization`) + runtime-key auth, 429 mapping, round-robin order rotation, `WEB_SEARCH_PROVIDERS` override, Tavily-429→Firecrawl failover, and a full router loopback test proving request 1 → Tavily, request 2 → Firecrawl.

### Added & Fixed (Real-Time `WebSearch` via Tavily Proxy Module & `WebFetch` Preflight Bypass — PR #50)
- **Root cause:**
  - `WebSearchTool` in `skye-backend/src/tools/WebSearchTool/WebSearchTool.ts` wraps Anthropic's server-side hosted tool (`type: 'web_search_20250305'`). On non-Anthropic providers (such as NVIDIA NIM), `skye-frontend/proxy/schema.js` silently stripped server tools without an `input_schema`, so searches returned no results.
  - `WebFetchTool` in `skye-backend/src/tools/WebFetchTool/utils.ts` always called `https://api.anthropic.com/api/web/domain_info?domain=...` before fetching any URL; when unreachable or blocked, it aborted with `DomainCheckFailedError` without trying the actual URL.
- **Added `skye-frontend/proxy/web-search.js` (separate modular interceptor, zero `skye-backend/src/` changes):**
  - Detects `web_search_20250305` / `web_search*` server tools in `POST /proxy/<provider>/.../v1/messages` via `skye-frontend/proxy/router.js` **before** OpenAI tool translation runs.
  - Executes live searches via **Tavily REST API** (`POST https://api.tavily.com/search`, referencing `tavily.com/agent-setup/SKILL.md` Path B / Path E):
    - Uses `Authorization: Bearer <key>` when `TAVILY_API_KEY` (env) or RAM-only runtime key (`key-store.js` `'tavily'`) is configured.
    - Falls back to Tavily **keyless mode** (`X-Tavily-Access-Mode: keyless`, omitting `Authorization`) when no key is set.
    - Supports `TAVILY_API_URL`, `TAVILY_SEARCH_DEPTH` (`basic`/`advanced`), `TAVILY_MAX_RESULTS` (`1..10`), `allowed_domains` / `blocked_domains` (sent to Tavily and enforced defensively locally including subdomains), timeout & abort propagation.
  - Returns Anthropic-shaped `server_tool_use` → `web_search_tool_result` → `text` blocks for both streaming SSE (`input_json_delta`, `text_delta`, `usage.server_tool_use.web_search_requests: 1`) and non-streaming JSON responses, mapping `429`/`400`/`5xx` to `too_many_requests`/`invalid_input`/`unavailable`.
- **Fixed `WebFetch` in `skye-frontend/server.js`:** `ensureIsolatedClaudeConfig()` now writes `<CLAUDE_CONFIG_DIR>/settings.json` with `skipWebFetchPreflight: true` when unset (preserving any explicit user override), bypassing the `api.anthropic.com/api/web/domain_info` preflight so direct HTTP fetches work on Render.
- **Config & tests:** Added optional `TAVILY_API_KEY` (`sync: false`) to `render.yaml`, added `skye-frontend/proxy/test/web-search.test.js` (9 unit + router tests), updated `docs/PROGRESS.md` with full architecture/implementation notes.

### Fixed (Separate Queued Message Dispatch & Graceful Interrupts — PR #49)
- **One queued message per turn:** Updated `drainQueuedMessages()` in `skye-frontend/public/gui/js/main.js` to call `messageQueue.dequeue()` instead of `messageQueue.drainBatch()`, ensuring multiple queued prompts are sent sequentially as separate message bodies and turns (never concatenated into one bubble). Added `enqueueFront()` to `skye-frontend/public/gui/js/state/messageQueue.js` to preserve superseded interrupt-and-send prompts without dropping them.
- **Graceful, resumable interrupts connected to `skye-backend`'s loop:**
  - Replaced `transport.interrupt()`'s OS `SIGINT` signal in `skye-frontend/public/gui/js/protocol/transport.js` with `skye-backend`'s native `control_request` `{ subtype: 'interrupt' }` (`skye-backend/src/cli/print.ts:2865`), which aborts the active `abortController`, synthesizes missing `tool_result` blocks, and keeps the CLI process alive for continuation.
  - Updated `skye-frontend/server.js` `/ws/stdio` handler to translate any legacy `{ type: 'signal', signal: 'SIGINT' }` messages into stdin `control_request` `{ subtype: 'interrupt' }` instead of `proc.kill('SIGINT')` (which invoked `print.ts`'s `sigintHandler` → `gracefulShutdown(0)` and exited the session with `[CLI exited: code=0]`).
  - Removed the premature `650ms` fallback timer from `interruptAndSend()` in `skye-frontend/public/gui/js/main.js`; now strictly waits for `onTurnComplete` before dispatching the interrupting message (preventing overlap races), deduplicates in-flight interrupts, handles rejections/disconnects by restoring drafts cleanly, and clears pending interrupt state across chat switches/reconnects.
  - Updated `skye-frontend/public/gui/js/protocol/mapper.js` to track user interrupts and `[Request interrupted by user]` markers so `QueryEngine.ts`'s expected post-interrupt `error_during_execution` renders neutrally as **`Interrupted`** (buddy quip `'Paused cleanly.'`, finalizing any still-running tool blocks) while real errors still surface full error details (`obj.errors[0]`).
- Bumped `skye-frontend/public/gui/index.html` (`main.js?v=51`).

### Fixed (Queue Polish: Hide Redundant Stop Button & Borderless Action Buttons — PR #48)
- Hid the inline Stop button in `skye-frontend/public/gui/js/components/composer.js` when typing while busy (`isBusy && hasContent`), since the `[ ↑ | ▾ ]` split pill already handles both queueing and interrupting.
- Made the queue row **`↑ Send`** and **`⋯`** buttons borderless and background-transparent in `skye-frontend/public/gui/styles/queue.css` (retaining subtle hover feedback).
- Bumped `index.html` cache-busts (`queue.css?v=2`, `main.js?v=50`).

### Added & Improved (Queue UI Actions & Busy Split Send Button — PR #47)
- Added modular `skye-frontend/public/gui/modules/queueUi/index.js` and split styles `styles/{,mobile/,desktop/}queue.css` while preserving Clew's compact inline queue row above the composer (under the Buddy strip).
- Upgraded queued row display & actions: queue-list arrow SVG icon, compact `/skill` & `N files` badges, **`↑ Send`** button (interrupts active turn and sends that item immediately without dropping other queued items), and **`⋯`** overflow popover with **Edit** (pulls only that single item back into the composer) and danger-styled **Delete**.
- Added Manus-style busy split send pill **`[ ↑ | ▾ ]`** next to the Stop button when typing while Claude is working: left half queues fast; caret opens **Interrupt and send** and **Add to queue**.
- Wired safe `interruptAndSend()` in `main.js` (flushes on `onTurnComplete` regardless of `isError`, with `650ms` fallback), updated `composer.js`, bumped `index.html` (`queue.css?v=1`, `mobile/queue.css?v=1`, `desktop/queue.css?v=1`, `main.js?v=49`).

### Added (Content-Length Counter & Auto Text-to-File Conversion — PR #46)
- Added `skye-frontend/public/gui/modules/fileUploads/textToFile.js` (`TEXT_LIMIT = 3000`, `countTextLength`, `buildTextFilename`, `createTextFileFromContent`, `shouldAutoConvertPaste`, `createTextLimitBar`) modeled on Manus screenshots (`Screenshot_20261217-145841.jpg`, `145818.jpg`).
- Automatically converts pasted plain text exceeding `3000` chars into a collision-safe `pasted_content.txt` (or `pasted_content_2.txt`, …) uploaded via `/api/uploads` (so users can preview/edit it in Workspace Manager), keeping any short prompt already in the textarea.
- Displays an inline counter (`5795/3000 • Convert text to file` when exceeded; subtle counter above `80%`) below the composer textarea and also converts automatically on Send if manually typed past `3000` chars.
- Styled `.txt` cards with the blue document tile (`Text · size`) matching `pasted_content.txt`, updated empty-composer placeholder with files attached to `Tell Claude what to do with the file`, added `getNames()` / `canAddMore()` on `fileUploads/index.js`, and bumped `index.html` (`uploads.css?v=8`, `main.js?v=48`).

### Fixed (`/buddy` Inline Rename Form & Left `>` Chevron — PR #45)
- Replaced native browser `window.prompt()` in `skye-frontend/public/gui/modules/buddy/buddySheet.js` with an in-app inline rename form (`buddy-rename-row`: prefilled auto-selected input, `Save`/`Cancel`, inline empty-name validation, `Escape` dismisses rename before closing sheet).
- Updated `skye-frontend/public/gui/modules/buddy/index.js` and `styles/buddy.css` to use a right chevron (`>`) positioned on the **left** above the composer, keeping buddy face, name, quip, floating heart FX, and speech bubble aligned on the **right**.
- Bumped `index.html` cache-busts (`buddy.css?v=2`, `main.js?v=47`).

### Added (Living Interactive `/buddy` Companion — PR #44)
- **Modular backend (`skye-frontend/server-modules/buddy/{sprites,engine,routes}.js`), mounted from `skye-frontend/server.js`:**
  - Ported all 18 deterministic species, 3 fidget frames each, 8 hats, 6 eye styles, 5 weighted rarities (`common` 60%, `uncommon` 25%, `rare` 10%, `epic` 4%, `legendary` 1%), 1% shiny variant, and 5 stats (`DEBUGGING`, `PATIENCE`, `CHAOS`, `WISDOM`, `SNARK`) from `skye-backend/src/buddy/`.
  - Added endpoints: `GET /api/buddy`, `POST /api/buddy/pet`, `POST /api/buddy/mute`, `POST /api/buddy/rename`, `POST /api/buddy/reroll`, and `POST /api/buddy/seed` (preview & adopt), persisting atomically in `.claude.json`.
- **Modular frontend (`skye-frontend/public/gui/modules/buddy/{api,spriteAnimator,buddySheet,commandHandler,index}.js`) & split CSS (`styles/{,mobile/,desktop/}buddy.css`):**
  - Animated 500 ms face/sprite life loop with periodic blinking, idle fidgets, and fast excited frames while speaking or petting.
  - Tap the buddy pill to **pet** immediately (2.5s floating `♥` particle burst + `navigator.vibrate(25)` haptics + bounce animation + happy quip persisted via `POST /api/buddy/pet`).
  - Long-press (`450 ms`) or tap the chevron button to open the mobile-first **Buddy Bottom Sheet** (centered modal on desktop) with full animated 5-line ASCII sprite stage, shiny badge, rarity stars/color pill, personality bio, hatch date, pet counter, 5 animated stat bars, **Pet / Mute / Rename / Reroll** buttons, and **Seed Preview / Adopt** input.
  - Floating reaction speech bubble above the composer strip (`10s` display, smooth fade during last `3s`), direct name mention detection (`hey <name>`, `@<name>`), muted `"Show buddy"` chip, rainbow `/buddy` glow when typing `/buddy`, and local interception of `/buddy`, `/buddy pet`, `/buddy mute|off`, `/buddy unmute|on`, `/buddy rename <name>`, `/buddy reroll`, and `/buddy seed <word>` in `composer.js`.
  - Updated `buddy-badge.js` to re-export `modules/buddy/index.js`, removed duplicate `fetch('/api/buddy')` from `main.js`, and bumped `index.html` (`buddy.css?v=1`, `mobile/buddy.css?v=1`, `desktop/buddy.css?v=1`, `main.js?v=46`).

### Fixed (Mixed Images + Files Single-Row Strip — PR #43)
- Unified sent images and non-image files in `skye-frontend/public/gui/modules/fileUploads/messageDisplay.js` into **one** `.msg-user-atts` horizontally scrollable row (preserving attachment order, scrollbar hidden on mobile & desktop) instead of two stacked sub-rows (`.msg-att-images` above `.msg-att-files`).
- Added mode classes on `.msg-user-atts`: `is-single-image` (hero photo card), `is-images-only` (square `104px`/`132px` tiles), `is-files-only` (file cards), and `is-mixed` (compact `58px`/`62px` square image tiles aligned to the height of file cards). Expired image `onerror` fallbacks transition cleanly inline into `is-mixed` without breaking the single row.
- Bumped `index.html` cache-busts (`uploads.css?v=7`, `mobile/uploads.css?v=5`, `desktop/uploads.css?v=4`, `main.js?v=45`).

### Added (Open File Cards in Workspace Manager Viewer — PR #42)
- Added `workspaceManager.openUpload(att)` in `skye-frontend/public/gui/modules/workspaceManager/index.js`: resolves the upload ID from `att.id` or `att.previewUrl`, opens Workspace Manager (full-screen on mobile `<= 860px`, sidebar open on desktop `>= 861px`), refreshes `Uploads/`, and routes the file into the matching in-app viewer (`pdfjs-dist` canvas for `.pdf`, GitHub-style viewer for `.ipynb`, rendered Markdown/HTML/JSON preview, image preview, syntax-highlighted Source view for text/code, or document/archive card for `.docx`/`.xlsx`/`.pptx`/`.epub`/`.odt`/`.ods`/`.odp`/`.zip`).
- Wired `onOpenAttachment` through `main.js`, `composer.js`, `transcript.js`, `fileUploads/index.js`, `fileUploads/chips.js`, and `fileUploads/messageDisplay.js` so clicking any ready composer file card or sent chat file card opens it inside Workspace Manager instead of immediately downloading (while preserving Ctrl/Cmd/middle-click native `/api/uploads/:id` fallback and keyboard `Enter`/`Space` activation on composer cards).
- Added `.is-clickable` cursor, hover, and focus-visible styling in `uploads.css` and bumped `index.html` (`uploads.css?v=6`, `main.js?v=44`).

### Fixed (Sent File Cards Single-Row Horizontal Scroll — Follow-up after PR #41)
- Changed `.msg-att-files` in `skye-frontend/public/gui/styles/uploads.css` from a vertical column to a single horizontally scrollable row (`flex-direction: row; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none` + `::-webkit-scrollbar { display: none }`) with `min-width: 0; max-width: 100%;` so multiple sent file cards stay cleanly on one row without overflowing the chat transcript.
- Set `flex: 0 0 auto` and compact uniform widths on `.msg-file-card` (`196px–240px` on mobile, `220px–280px` on desktop) so the next card peeks horizontally while single cards stay right-aligned above the user bubble.
- Bumped `index.html` cache-busts (`messages.css?v=9`, `uploads.css?v=5`, `mobile/uploads.css?v=4`, `desktop/uploads.css?v=3`).

### Added & Changed (GitHub-style Notebook Viewer & `/skill` Slash Menu — PR #41)
- **GitHub-style Jupyter Notebook (`.ipynb`) viewer:**
  - Added `skye-frontend/public/gui/modules/workspaceManager/helpers/notebookMarkdown.js` (GFM headings h1–h6 with anchors, pipe tables with column alignment, ordered/unordered/task lists, blockquotes, horizontal rules, syntax-highlighted fenced code + Copy, LaTeX `$...$` / `$$...$$` styling, strikethrough, safe links, and `attachment:` image resolution).
  - Added `skye-frontend/public/gui/modules/workspaceManager/helpers/notebookOutput.js` (ANSI SGR color rendering for streams/tracebacks, sanitized auto-height Shadow DOM rendering for pandas HTML tables matching dark/light themes, click-to-zoom plots, JSON/Markdown/plain/LaTeX outputs, and collapsible toggle for tall outputs `> 22` lines).
  - Upgraded `skye-frontend/public/gui/modules/workspaceManager/helpers/notebookPreview.js` with exact GitHub Dark (`#0d1117`/`#161b22`/`#30363d`) and Light (`#ffffff`/`#f6f8fa`/`#d0d7de`) cell chrome, `In [N]:` / `Out[N]:` gutters (stacked cleanly on mobile `<= 860px`), execution duration pill, `Outputs` toggle, `RAW` cell card, and `Download`.
  - Updated `workspaceManager/index.js` to load workspace `.ipynb` files via `getDownloadUrl()` (up to `10 MB`) instead of `/api/tool/file-raw`'s `200 KB` cap.
- **`/skill` slash autocomplete menu & inline skill chips:**
  - Added `skye-frontend/server-modules/skills.js` and `pluginsApi.getInstalledSkillEntries()` serving `GET /api/skills` (aggregates workspace `.claude/{skills,commands}`, installed & enabled plugin skills/commands on disk, user config skills, and bundled `skye-backend` slash skills — zero GitHub API calls).
  - Added `skye-frontend/public/gui/modules/skillsMenu/{skillIcons,chipView,index}.js` and split `styles/{,mobile/,desktop/}skills-menu.css`. Typing `/` opens the searchable floating popover (`Add skills >`, `Manage skills`, verified shield badge, `/slug` pill, descriptions); selecting a skill or typing `/<exact-skill-name>` + `Space` converts it into a compact chip in a single horizontally scrollable row with hidden scrollbar (in both composer and sent user bubbles), with per-skill brand logos (`resolveBrandIcons` from `plugin.json`) or distinct semantic SVG icons + subtle tones (since `SKILL.md` frontmatter has no built-in `icon` field).
  - Wired skill chip persistence through `composer.js`, `transcript.js`, `main.js`, and `messageQueue.js`; bumped `index.html` (`workspace-previews.css?v=3`, `skills-menu.css?v=2`, `main.js?v=42`).
- **Manus-inspired file upload display redesign (composer & chat UI):**
  - Added `skye-frontend/public/gui/modules/fileUploads/fileCardIcons.js` providing shared solid color-coded icon tiles (amber zipper for `.zip`, crimson for `.pdf`, orange for `.ipynb`, coral for `.pptx`/`.odp`, emerald for `.xlsx`/`.ods`/`.csv`/`.tsv`, blue for `.docx`/`.odt`, violet for `.epub`, slate for code/text/image), category labels (`Archive`, `PDF`, `Notebook`, `Presentation`, `Spreadsheet`, `Document`, `Book`, `Code`, `Markdown`), and a zero-dependency full-screen in-app image lightbox (`Escape`/backdrop/`Close` + `Download`).
  - Redesigned `skye-frontend/public/gui/modules/fileUploads/chips.js`: images render as clean rounded square thumbnail tiles (`60px` mobile / `68px` desktop) with a floating corner `×` badge (no filename clutter); non-image files render as sleek rounded cards with solid icon tile, filename, `Category · Size` subtitle (or `Uploading · %` / `Failed`), and bottom progress bar; all items stay on a single horizontally scrollable row with hidden scrollbar.
  - Redesigned `skye-frontend/public/gui/modules/fileUploads/messageDisplay.js` and updated `transcript.js`: sent attachments now render **outside** (right-aligned directly above) the user text bubble, omitting the bubble completely when sending files/images without text or skills. Single images render as rounded photo cards; multiple images render in a horizontally scrollable row with hidden scrollbar; clicking opens the lightbox; expired/404 images degrade gracefully to an `Image · Unavailable` card via `onerror` instead of blank space. Non-image files render as right-aligned cards linking to `/api/uploads/:id`.
  - Fixed swapped media-specific override files: `skye-frontend/public/gui/styles/mobile/uploads.css` now holds mobile rules (`<= 860px`) and `desktop/uploads.css` now holds desktop rules (`>= 861px`); bumped `index.html` (`uploads.css?v=4`, `mobile/uploads.css?v=3`, `desktop/uploads.css?v=2`, `main.js?v=43`).

### Fixed (Upload Reliability & Proxy Hardening — PR #40, `b6dbead`, `09:23:45Z`)
- **Mobile & Render upload resilience (`skye-frontend/public/gui/modules/fileUploads/api.js`):**
  - Buffered selected `File` bytes once (`arrayBuffer()`, with `FileReader` fallback) before upload so Android Chrome `content://` handles (Downloads, Drive, WhatsApp, Office apps) do not drop mid-stream.
  - Switched primary upload transport to standard `multipart/form-data` (`FormData`) with `withCredentials = true`, `90s` timeout, and filename sent via both `?name=` query param and `X-File-Name` header.
  - Removed the unused `X-File-Type` request header.
  - Added automatic retry with exponential backoff (`600ms`, `1500ms`) for transient connection resets / proxy errors (`status 0`, `408`, `429`, `502`, `503`, `504`, timeout), with a final raw binary `fetch()` fallback and actionable offline/timeout/status error messages.
  - Throttled chip upload progress DOM re-renders to `>= 5%` steps in `fileUploads/index.js`.
- **Multipart & reverse-proxy hardening (`skye-frontend/server-modules/uploads/`):**
  - Added zero-dependency RFC 2046 single-file parser `skye-frontend/server-modules/uploads/multipart.js` so `POST /api/uploads` accepts both `multipart/form-data` and raw `application/octet-stream` payloads.
  - Drained rejected request bodies (`drainRequest`, capped at `12 MB`) before sending `400`/`413`/`415` JSON errors so HTTP/2 reverse proxies do not reset streams before delivering the error message.
  - Added structured `[uploads]` server warning logs on upload failures without logging file contents or secrets.
- **Node HTTP keep-alive & response headers (`skye-frontend/server.js`):**
  - Set `server.keepAliveTimeout = 65000`, `server.headersTimeout = 66000`, and `server.requestTimeout = 300000` so Node does not close idle keep-alive sockets ahead of Render's proxy pool (prevents intermittent `POST` resets after pauses).
  - Added explicit `Content-Length` header in `sendJson()` and drained request bodies before early `401` responses on `POST`/`PUT`/`PATCH`.
  - Bumped `skye-frontend/public/gui/index.html` script cache-bust to `main.js?v=40`.

### Added (Documentation)
- Created `CHANGELOG.md` covering all merged PRs `#1`–`#39` and current fixes.
- Expanded `docs/PROGRESS.md`, `skye-frontend/public/gui/README.md`, and root `README.md` with full architecture, module trees, API endpoints, upload policy, and deployment notes.

---

## 2026-12-17

### PR #39 — In-app PDF canvas viewer, `.ipynb` notebook preview & untouched office/archive uploads (`8071158`, `09:14:46Z`)
- **Added:** Installed `pdfjs-dist@6.5.438` in `skye-frontend`; served `/vendor/pdfjs/pdf.min.mjs` and `/vendor/pdfjs/pdf.worker.min.mjs` locally via `VENDOR_FILES` and added `.mjs` MIME type in `skye-frontend/server.js`.
- **Changed:** Rewrote `workspaceManager/helpers/pdfPreview.js` to render multi-page high-DPI `<canvas>` PDFs directly inside Workspace Manager on both mobile and desktop (`‹`/`›`, `1 / N`, `−`/`Fit`/`+`, `Open`, `Download`); removed the mobile `"Open PDF / Download"` fallback card.
- **Added:** Jupyter notebook (`.ipynb`) upload kind in `policy.js` (validates JSON with `cells[]`), inline `application/json; charset=utf-8` serving in `routes.js`, and `workspaceManager/helpers/notebookPreview.js` (markdown cells, syntax-highlighted code with `In [N]:` gutter & copy, stdout/stderr streams, raster/SVG images, sandboxed HTML iframe, JSON, plain text, ANSI-stripped errors, plus `Preview`/`Source` toggle).
- **Added:** Untouched container uploads for `.docx`, `.xlsx`, `.pptx`, `.epub`, `.odt`, `.ods`, `.odp`, and `.zip` (ZIP `PK` magic-byte verified, zero server extraction, passed via `@<absPath>` so `skye-backend` works on them directly with CLI tools), plus `workspaceManager/helpers/documentCard.js`.
- **Changed:** Updated `fileUploads/{validator,chips,messageDisplay}.js`, `workspaceManager/{fileIcons,preview,index}.js`, `styles/uploads.css` (`NB`, `DOC`, `XLS`, `PPT`, `EPUB`, `ZIP` badges), `{,mobile/,desktop/}workspace-previews.css`, and cache-bust versions in `index.html`.
- **Fixed:** Corrected relative imports in `notebookPreview.js` from `../../js/components/` to `../../../js/components/`.

### PR #38 — `+` menu redesign, Workspace `Uploads/` folder & media preview modules (`cb49dea`, `08:52:13Z`)
- **Added:** `GET /api/uploads` (`store.list()`) listing active uploaded files without exposing server temp paths.
- **Added:** Virtual `Uploads/` folder in Workspace Manager (`helpers/uploadsFolder.js`), `helpers/imagePreview.js`, `helpers/pdfPreview.js` (initial), `helpers/fileIcons.js`, and media preview routing in `preview.js`, `fileTabs.js`, `fileTree.js`, and `index.js`.
- **Changed:** Redesigned composer `+` popover menu (`Skills` with count pill & `>`, divider, `Camera` capture input, `Local files`) with custom SVG icons in `icons.js`.
- **Fixed:** Switched `main.js` installed-skills count lookup from nonexistent `/api/plugins/installed` to `GET /api/plugins/catalog` (`installedCount`).
- **Added:** Split preview stylesheets `styles/{,mobile/,desktop/}workspace-previews.css`.

### PR #37 — Auto-collapse errored tool cards & remove composer paperclip (`04ae694`, `08:32:23Z`)
- **Changed:** Auto-collapsed errored tool cards by default in `mapper.js` / `transcript.js` instead of auto-expanding them.
- **Removed:** Redundant standalone paperclip upload button from the composer bar (uploads accessed via `+` menu).

### PR #36 — Modular file uploads system (`90e8870`, `08:05:51Z`)
- **Added:** Backend `skye-frontend/server-modules/uploads/` (`policy.js`, `store.js`, `routes.js`, `message-builder.js`, `index.js`) with `10 MB`/file limit, `10` files/message limit, magic-byte/binary checks, `0700`/`0600` temp storage with `4h` TTL auto-sweep, and hybrid delivery (native base64 `image`/`document` blocks under Anthropic limits, `@<absPath>` otherwise).
- **Added:** Frontend `skye-frontend/public/gui/modules/fileUploads/` (`validator.js`, `imagePrep.js`, `api.js`, `chips.js`, `inputs.js`, `messageDisplay.js`, `index.js`) with client-side `<canvas>` resizing for large images, drag-and-drop, clipboard paste, and split `styles/{,mobile/,desktop/}uploads.css`.

### PR #35 — Remove `"Tools & map"` from sidebar (`86f1f14`, `07:52:02Z`)
- **Removed:** `"Tools & map"` sidebar navigation entry.

### PR #34 — Fix `"Server not found"` when authenticating plugin MCP servers (`6db40f4`, `07:35:08Z`)
- **Fixed:** Resolved dynamically loaded plugin MCP servers during auth and reconnect flows.

### PR #33 — Avoid GitHub API rate limits in plugin catalog (`9d996aa`, `07:22:06Z`)
- **Fixed:** Eliminated unnecessary GitHub API calls when loading the plugin catalog.

### PR #32 — Plugin detail overflow, Finish setup action & stale MCP auth cache (`19bb484`, `07:07:30Z`)
- **Fixed:** Plugin detail sheet layout overflow, `"Finish setup"` CTA wiring, and stale `needs-auth` MCP cache state.

### PR #31 — Hybrid automatic MCP OAuth callback flow (`8bcd27e`, `06:45:27Z`)
- **Added:** Automatic `/oauth/callback` and `/oauth/client-metadata.json` handling in `skye-frontend/server.js` using `RENDER_EXTERNAL_URL` / `MCP_OAUTH_PUBLIC_URL` with TTL-scoped pending OAuth state.

### PR #30 — Marketplace command/url-path sources & native MCP OAuth / env key auth (`016df93`, `06:21:58Z`)
- **Fixed:** Support for command and URL-path marketplace sources plus native MCP OAuth and environment-key authentication flows.

### PR #29 — Plugins, Marketplaces & MCP Connectors manager (`f3c78ea`, `02:51:14Z`)
- **Added:** `skye-frontend/plugins-api.js` backend and modular frontend `skye-frontend/public/gui/modules/pluginsManager/` with persistent header, marketplaces sheet, plugin detail view, real brand icons, custom selects, pill switches, and split `styles/{,mobile/,desktop/}plugins.css`.

### PR #28 — Clue Corey mascot SVG in sub-agent cards (`74ec8a5`, `01:45:05Z`)
- **Changed:** Replaced the sub-agent working dot with `assets/clue-corey.svg` and refined status indicator sizes.

### PR #27 — Sub-agent card scroll & timer stability (`5d21f9d`, `01:15:44Z`)
- **Fixed:** Preserved scroll position inside nested sub-agent cards and fixed frozen/jumping live timers.

### PR #26 — Live streaming inside sub-agent cards (`215219f`, `01:06:07Z`)
- **Added:** Real-time streaming of sub-agent text, thinking blocks, and nested tool calls inside `Agent` cards.

### PR #25 — Grok-style nested chat cards for sub-agents (`c759097`, `00:52:45Z`)
- **Added:** `js/components/agent-card.js` rendering nested chat interfaces for spawned sub-agents.

### PR #24 — Clean Bash/Write/Edit tool input rendering (`908d1bf`, `00:35:25Z`)
- **Changed:** Formatted `Bash`, `Write`, and `Edit` tool inputs with compact diff counters.

### PR #23 — Compact send/stop composer buttons (`e1c438b`, `00:24:09Z`)
- **Changed:** Reduced composer send and stop button dimensions to `26px`.

---

## 2026-12-16

### PR #22 — Auto mode / Manual orchestrator pill (`93e1791`, `23:58:49Z`)
- **Added:** Interactive `Auto mode` / manual permission mode pill wired in the composer.

### PR #21 — User message truncation & compact UI scale (`56f49d6`, `23:43:49Z`)
- **Changed:** Added frontend truncation for long user messages and tightened overall GUI scale.

### PR #20 — Boxless monospace ghost queue lines (`faf6ec6`, `23:16:17Z`)
- **Changed:** Styled queued messages as boxless monospace ghost lines with `+N` collapse summary.

### PR #19 — Priority FIFO message queuing (`8bad5f6`, `22:52:01Z`)
- **Added:** `js/state/messageQueue.js` allowing users to queue messages FIFO while the agent is mid-turn.

### PR #18 — Multi-file pill tabs & Chrome-style Mini Browser tabs (`b9e2921`, `22:25:09Z`)
- **Added:** Multi-file pill tabs in `workspaceManager/fileTabs.js` and Chrome-style tabs in `helpers/miniBrowser/`.

### PR #17 — Workspace Viewer & modular Mini Browser preview (`1511ec5`, `22:06:12Z`)
- **Added:** `skye-frontend/public/gui/modules/workspaceManager/` (tree, editor, toolbar, preview, touched files, mini browser) and split `styles/{,mobile/,desktop/}workspace.css` + `mini-browser.css`.

### PR #16 — Remove red border box around failed tool rows (`91aed42`, `21:34:42Z`)
- **Changed:** Cleaner styling for failed tool rows without heavy red borders.

### PR #15 — Split mobile/desktop CSS, AskUserQuestion UI & progress docs (`5a639ba`, `21:19:47Z`)
- **Added:** `styles/mobile/` (`<= 860px`) and `styles/desktop/` (`>= 861px`) split CSS, interactive `js/components/ask-user-card.js`, and initial `docs/PROGRESS.md`.

### PR #14 — Deduplicate repeated file actions & rounded user bubble (`d0b5a01`, `21:12:40Z`)
- **Added:** `N×` badge deduplicating repeated `Read`/`Write`/`Edit`/`NotebookEdit` calls to the same path; rounded all four corners of user message bubbles (`18px`).

### PR #13 — Thinking verb spinner below vertical thread line (`52f002e`, `21:02:05Z`)
- **Changed:** Placed active thinking verb spinner directly below the vertical thread rail during multi-step tool runs.

### PR #12 — Unthreaded top thinking verb (`9ce703a`, `20:50:33Z`)
- **Removed:** Assistant brand header row; displayed the initial thinking verb in that top slot without a vertical thread line.

### PR #11 — Syntax highlighting, 10-line code blocks & WS keepalive (`8ef31e4`, `20:37:51Z`)
- **Added:** Zero-dependency XSS-safe `syntax.js`, 10-line internally scrollable code blocks in `markdown.js`, and `15s` JSON heartbeat + `ping`/`pong` + backoff auto-reconnect + tab-wake revival in `transport.js`.

### PR #10 — Dynamic permission approval cards (`5a987f4`, `20:23:14Z`)
- **Added:** `permission-card.js`, `diff-view.js`, and workspace-scoped `POST /api/tool/file-raw` supporting live `Write`/`Edit`/`MultiEdit` diffs, dynamic `permission_suggestions[]`, inline `Amend input`, `Deny with note…`, and `Deny & stop turn`.

### PR #9 — Present-tense pending tool verbs & auto-dismiss permission cards (`2793879`, `19:55:34Z`)
- **Changed:** Present-tense verbs while tools run (`Writing…` → `Wrote`); auto-dismissed permission cards immediately on Allow/Deny.

### PR #8 — Accurate work timer, trailing chevrons & chronological tool order (`f88bc0f`, `19:22:02Z`)
- **Fixed:** LLM-only work timer, trailing chevrons (`Thought for 3s >`), chronological prose/tool interleaving, and bottom spinner rail placement.

### PR #7 — Authentic Claude Code thinking verbs (`0438423`, `19:02:09Z`)
- **Added:** All 187 exact spinner verbs and 12-frame ping-pong glyph sequence extracted from `skye-backend/src/constants/spinnerVerbs.ts`.

### PR #6 — Chat GUI layout refactor & Anthropic themes (`986247e`, `18:31:23Z`)
- **Changed:** Full-height slide-over drawer with `localStorage` chat history, 3-slot header, floating rounded composer, and exact Anthropic Dark (`#141413`) / Milk White Light (`#faf9f5`) / System themes.

### PR #5 — Modular Chat GUI (`/gui/`) (`39d36eb`, `18:18:46Z`)
- **Added:** Zero-build ES-module Chat GUI at `/gui/` over `/ws/stdio`, `/api/buddy`, sidebar toggle, and provider switching fix.

### PR #4 — Anti-freeze fixes & `skye-backend/README.md` (`75c1527`, `17:10:20Z`)
- **Fixed:** PTY drain buffering (`128 KB`), resize deduplication, and idle pause `< 100` cols; rewrote `skye-backend/README.md`.

### PR #3 — Restore Buddy companion (`8d876bd`, `17:00:47Z`)
- **Added:** Restored `/buddy` companion (`Pip`) stubs and `fireCompanionObserver` hook in `skye-backend/build.mjs`.

### PR #2 — Fix `colorFile.render` crash (`687d0d9`, `16:32:18Z`)
- **Fixed:** `color-diff-napi` `.render()` stub and `highlight.js` `_emitter` mismatch in `skye-backend/build.mjs`.

### PR #1 — Initial repository setup & NIM proxy (`fad868e`, `16:08:24Z`)
- **Added:** Renamed `claude-code-main` to `skye-backend`, added `skye-frontend/` (`server.js`, `pty_bridge.py`, in-process NVIDIA NIM proxy bridge with RAM-only key store), local fonts, `Dockerfile`, and `render.yaml`.
