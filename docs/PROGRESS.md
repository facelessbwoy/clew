# Clew — Progress & Architecture Log

Comprehensive record of everything built, verified, and merged on `facelessbwoy/clew` (**PR #1–#111**).
For the chronological release-note log, see [`CHANGELOG.md`](../CHANGELOG.md).

---

## 1. Repository Overview

| Path | Role |
|---|---|
| `skye-backend/` | Claude Code engine source (`src/`), build pipeline (`build.mjs`), stubs (`stubs/`), bundled `dist/main.js` (built during Docker deploy or locally). |
| `skye-frontend/server.js` | Node HTTP + WebSocket server (`0.0.0.0:3000`): serves `/` (raw xterm CLI), `/gui/` (modular Chat GUI), `/vendor/pdfjs/*`, `/healthz`, `/oauth/*`, `/api/*`, `/ws/pty`, `/ws/stdio`. |
| `skye-frontend/server-modules/uploads/` | Modular file-upload backend: `policy.js`, `multipart.js`, `store.js`, `routes.js`, `message-builder.js`, `index.js`. |
| `skye-frontend/plugins-api.js` | Plugins, Marketplaces & MCP Connectors backend API (`/api/plugins/*`). |
| `skye-frontend/proxy/` | In-process loopback-only provider proxy (e.g., NVIDIA NIM) with RAM-only API key store (`key-store.js`). |
| `skye-frontend/pty_bridge.py` | PTY bridge with `128 KB` drain buffer and resize deduplication for the raw terminal view. |
| `skye-frontend/public/gui/` | Zero-build ES-module Chat GUI with separated shared, `mobile/`, and `desktop/` stylesheets and feature modules (`fileUploads/`, `workspaceManager/`, `pluginsManager/`). |
| `Dockerfile`, `render.yaml` | Multi-stage Docker / Render Blueprint (`skye-backend`, Node 22 + `python3` + `git`, `npm ci --omit=dev` bundling `pdfjs-dist`, `/healthz`). |
| `CHANGELOG.md` | Release-style changelog for PR `#1`–`#40`. |

---

## 2. Pull Request Timeline

| PR | Merge SHA | Summary |
|---|---|---|
| **#1** | `fad868e` | Rename `claude-code-main` to `skye-backend`, add `skye-frontend/`, NIM proxy bridge, local fonts, and Docker/Render deploy. |
| **#2** | `687d0d9` | Fix `color-diff-napi` `.render()` stub and `highlight.js` `_emitter` mismatch in `build.mjs`. |
| **#3** | `8d876bd` | Bring back `/buddy` companion (`Pip`) stubs and `fireCompanionObserver` hook. |
| **#4** | `75c1527` | Anti-freeze fixes (`128 KB` PTY drain, resize dedupe, idle pause `< 100` cols) and `skye-backend/README.md`. |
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
| **#40** | `b6dbead` | Fix mobile/Render upload network errors (`FormData` + buffered bytes + retry + raw `fetch` fallback, `multipart.js`, drained error responses, `keepAliveTimeout = 65s`, `Content-Length` in `sendJson`), add `CHANGELOG.md`, and refresh docs. |
| **#41** | `1426191` | GitHub-style Jupyter notebook viewer and `/skill` slash menu with inline chips. |
| **#42** | `3a6b0ca` | Single-row sent file cards and open clicked file cards in Workspace Manager. |
| **#43** | `44d4411` | Keep sent images + files together on one horizontal scrolling row with hidden scrollbar. |
| **#44** | `864435e` | Living interactive `/buddy` companion (`server-modules/buddy/`, `modules/buddy/`). |
| **#45** | `1ee3eef` | `/buddy` inline rename form (replacing `window.prompt()`) and left `>` chevron above composer. |
| **#46** | `bbebe98` | Composer `3000`-char content-length counter and auto `pasted_content.txt` conversion (`fileUploads/textToFile.js`). |
| **#47** | `49d4d38` | Modular queue UI (`modules/queueUi/`, `styles/{,mobile/,desktop/}queue.css`), `↑ Send` / `⋯` row actions, and busy split send pill `[ ↑ \| ▾ ]`. |
| **#48** | `59bd87c` | Hide redundant inline Stop button while typing a queued message and make `↑ Send` / `⋯` queue buttons borderless. |
| **#49** | `7d4009b` | Send queued messages individually (`messageQueue.dequeue()` instead of `drainBatch()`) and wire graceful resumable `control_request` `{ subtype: 'interrupt' }` interrupts to `skye-backend`. |
| **#50** | `e805dd4` | Enable real-time `WebSearch` (Tavily proxy interceptor in `skye-frontend/proxy/web-search.js`, API key + keyless mode) and `WebFetch` (`skipWebFetchPreflight: true` in isolated `settings.json`). |
| **#51** | `ffe9521` | Add Firecrawl as backup search provider (1,000 free credits/mo, keyless fallback) with round-robin rotation + failover across Tavily ↔ Firecrawl (`WEB_SEARCH_PROVIDERS`). |
| **#52** | `70a75ee` | Hard-cap Firecrawl searches at **5 results/query** (`FIRECRAWL_MAX_LIMIT = 5`) to stretch the 2-credits-per-10-results free-tier billing (2 queries ≈ 2 credits). |
| **#53** | `6b0ff39` | GUI tool-card makeover: `Query:`/`Url:`/`Prompt:` labeled inputs, favicon search-style WebSearch results, markdown-rendered WebFetch output, app-wide markdown via vendored markdown-it (no CDN). |
| **#54** | `086edea` | Search-result display polish: one-line ellipsized titles/URLs, sanitization of malformed extracted markdown in WebSearch snippets/prose, scrollable rounded-corner tables with hidden scrollbars on mobile. |
| **#55** | `a65c5d5` | Claude.ai-style Settings sheet: sectioned rows (Appearance/Model/Notifications/API access), instant apply for every setting (no reload), browser notifications for finished responses + permission prompts, RAM-only key badge. |
| **#56** | `5691d4f` | Typography settings (text scale + font stack, live), notifications module (one file per category, tags + fire-time gating), Memory dialog with exact claude.ai import/export flow and Codex `AGENTS.md` ↔ `CLAUDE.md` mapping (+ `/api/workspace/read`). |
| **#57** | `22d035c` | Claude-style welcome screen (sans greeting, 2-column icon-chip grid, no name/mark/subtitle), header border removed, folder icon hidden while no chat is active. |
| **#58** | `7fd57b4` | Chip grid removed (greeting-only welcome), New-chat chevron hidden while no chat is active. |
| **#59** | `8d82c4a` | Whole title button (dot + "New chat" + chevron) hidden while no chat is active. |
| **#60** | `d4d4e86` | Single CSS entry point: `styles/base.css` `@import`s all 34 stylesheets; `index.html` reduced to one stylesheet link (+ drift-guard test). |
| **#61** | `e3cfd52` | Plugins: infinite scroll (sentinel + IntersectionObserver) replacing "Show more"; filter icon opens Verified/Community bottom sheet (old inline filter bar removed). |
| **#62** | `c299506` | Active filter shown as an ×-clearable chip inside the plugins search bar (claude.ai style). |
| **#63** | `3fd953d` | OpenAI Codex plugin support in skye-backend: `.codex-plugin/plugin.json` + `.agents/plugins/marketplace.json` discovery, `{source:'local'}`/`owner` normalization, validate warnings for Codex-only keys (+ E2E suite). |
| **#64** | `ed2466d` | Plugins Categories section at the All-tab tail (header + Show all → + inline icon rows) opening a **separate categories page module** (← Plugins, title, Search + Add ▾, Topic, full category list); category pick filters the list via a multi-chip `.pl-filter-chips` container. |
| **#65** | `1c4b829` | Categories page header (back + title + Search/Add toolbar) pinned on scroll via shared `pl-sticky-top` mechanism; page split into `pl-cats-sticky` + `.pl-cats-body`. |
| **#66** | `b001228` | **Skye rebrand Phase A (brand surface):** Claude Code → Skye / Skye Agent across titles, sidebar, composer, cards, raw terminal, server banner, engine label `skye-agent-dist`, README + `Copyright © 2026 Cactus`. Functional keeps untouched (CLAUDE.md, ANTHROPIC_*, model IDs, identifiers). |
| **#67** | `f6c6c8b` | **Skye rebrand Phase B (persona & prompts):** all system/agent/sub-agent personas → "You are Skye Agent, Cactus's official CLI for Skye"; product copy rewritten (availability, /help, fast mode) + ccshare/Slack feedback tail stripped; skills catalog `Skye in Chrome`/`Skye Agent harness` (external API/SDK names kept). |
| **#68** | `6bfde99` | **Skye rebrand Phase B2 (SKYE.md dual-read):** `SKYE.md` default with `CLAUDE.md`/`AGENTS.md` legacy read fallback (engine `resolveExistingMemoryPath`, memory dialog read-fallback + SKYE writes, `/init` + generator + simulator scope, prompts/tips/settings strings); new legacy-fallback test. |
| **#69** | `b86e5bb` | **Skye rebrand Phase C (logs/errors/comments):** ~400 `Claude Code`→`Skye Agent` + ~584 `Claude`→`Skye` + 23 `Anthropic`→`Cactus` narrative + 16 `claude.ai style`→`Skye-style` across 393 files; keeps (github-app, keychain, native-host path, models/plans/accounts, claude.ai, Anthropic API/SDK) + adjudicated restores; tests 46/46 + E2E green. |
| **#70** | _this PR_ | **Skye rename + Phases E/D combined:** Skew→Skye sweep (1,228+200+targeted,420 files, `SKYE.md`, `/tmp/skye-web-config`); dirs → `skye-backend`/`skye-frontend` (refs×322, Render service + package name kept); identifier tokens (`ClaudeCode`→`Skye`, `ClaudeInChrome`→`SkyeInChrome`, binary→`skye`,8 file renames) with interop keeps; tests46/46 + E2E green. |
| **#71** | _this PR_ | **Skye brand color system (Anthropic exact-copy removal):** `tokens.css` → Skye palette (Skye Blue `#4C9AFF`, Midnight `#0E1A2F`, Sand `#F6EFE3`, Dune, Cactus, Bloom `#F27B5B`; light `#FBF8F3`/deep-blue links `#1A63C7`; Midnight-on-blue buttons; light hover darkens) + full-stack sync (9 stylesheet fallbacks, `live.css`, xterm cursor, `data.js` 6 themes + `theme.ts`, heatmap, file icons, theme-colors, Font option → `Skye`); residual gate 0; tests 46/46 + E2E green. |
| **#72** | _this PR_ | **Custom rename-chat modal (reference shape + size):** native `window.prompt` → in-app `promptRename()` (`components/rename-modal.js`, `.gui-modal-root` + `.settings-dialog` family, `#gui-rename-root`) — header ×, hint "Use 1 to 100 characters.", Chat name label, stacked full-width Rename (Skye Blue)/Cancel (outline); **640px compact card** via `.settings-dialog.rn-dialog` override (opts out of the mobile full-screen sheet); Enter/Escape/scrim cancel, `maxLength=100`, live disable, focus restore; `controls.css` v14; tests **52/52** + E2E green. |
| **#73** | _this PR_ | **Skye Plugins storefront + auth policy:** marketplace labels → `Skye Plugins` / `Skye Plugins · Workflows` (strings + official-sheet repo line hidden in official mode); `HIDDEN_PLUGINS` (14 Claude-ecosystem slugs) filtered from browse (439→424); Sign-in field → `OAuth via Skye`/`API key`; provider-pinned OAuth refused with honest key-paste note (paste box gated on automatic flows); stale `Clew`→`Skye` strings; tests **58/58** + Codex 5/5 + E2E green. |
| **#74** | _this PR_ | **Light-mode refresh + buddy pulled + composer polish:** neutral light palette from reference (`#F6F6F4` bg, `#1B1B1A` text, neutral rules, `#ECECEA` bubble; Skye Blue accents kept, dark untouched); mode switcher pill `999px`; light send → gray `#E8E8E5`; buddy UI surfaces removed (sidebar mini, composer strip, inspector row; `/buddy` command kept); theme-colors updated; tests **58/58** + Codex 5/5 + E2E green. |
| **#75** | _this PR_ | **Bugfix:** #74 buddy pull left 8 dangling `buddy.*` call sites in `composer.js` — `buddy.update()` threw in the render loop, killing send + sidebar. Removed all refs (command swallow kept, rainbow tease dropped); new `buddy-ui.test.js` static guard; tests **59/59** + Codex 5/5 + E2E green. |
| **#76** | _this PR_ | **Message info popover:** inline `in→out tok · $cost` meter replaced with an ⓘ circle-i button; click → "Message info" card (Model / Input / Output / Total); dismiss via re-click / outside / Escape; footer actions grouped left; tests **60/60** + Codex 5/5 + E2E green. |
| **#77** | _this PR_ | **Info card polish:** compact sizing (188px min, tighter padding/fonts, radius-sm, max-content) + auto-flip below the footer when the above-anchored card would clip the viewport top; tests **60/60** + Codex 5/5 + E2E green. |
| **#78** | _this PR_ | **System-prompt identity:** all `You are Skye…` lines → `You are Skye, the AI assistant from the Cactus AI team.` (3 prefixes in system.ts + simple path + DEFAULT_AGENT_PROMPT + generalPurpose/explore subagents) — Anthropic-SDK and CLI self-description removed; sweep CLEAN, build ✓, Codex 5/5, server restarted on fresh bundle. |
| **#79** | _this PR_ | **Tool icons inline:** `.tool-head` inset matched to think rows (icons in one column), `ICONS.search` 17→14 (Grep/Glob), icon spans center-aligned; new `tool-icons.test.js`; tests **61/61** + Codex 5/5 + E2E green. |
| **#80** | _this PR_ | **TodoWrite plan card:** dedicated renderer (task list only, no JSON), checklist_rtl icon, circular checkboxes (green check / spinning in_progress ring / pending), verbs Creating/Created + Updating/Updated via updateIndex; new `todo-card.test.js`; tests **62/62** + Codex 5/5 + E2E green. |
| **#81** | _this PR_ | **Plan card polish:** collapsible head (button + rotating chevron + onToggle, list gated on open) + pending checkboxes dotted yellow (`--warn`); tests **62/62** + Codex 5/5 + E2E green. |
| **#82** | _this PR_ | **Plan strip:** message TodoWrite card static (no chevron/click); Manus-style strip above composer (activeForm + spinner, auto-advances via `findLastTodoBlock`/planRef gate) that expands to the task list (content + checkboxes) on click; tests **62/62** + Codex 5/5 + E2E green. |
| **#83** | _this PR_ | **Strip attached + message card slimmed:** `.composer-stack` merges plan strip with input box (shared border/radii, divider row, Manus-style); transcript TodoWrite card header-only (no list); tests **62/62** + Codex 5/5 + E2E green. |
| **#84** | _this PR_ | **Strip polish:** hover clipped to rounded top (overflow hidden + head radii) + `ICONS.planList` (3 lines, 3 checkboxes) left of the activeForm; tests **62/62** + Codex 5/5 + E2E green. |
| **#85** | _this PR_ | **Strip done-state:** planList icon checkboxes circular; `Plan complete` → green **`Task complete`** (`.is-done`); tests **62/62** + Codex 5/5 + E2E green. |
| **#86** | _this PR_ | **Stop display:** interruption → centered `———— You stopped this response ————` divider (notice + footer paths; old mono box + `Interrupted` meta removed); new `stop-divider.test.js`; tests **63/63** + Codex 5/5 + E2E green. |
| **#87** | _this PR_ | **In-chat model/effort card:** mode pill → Model row (nested live Models view, provider groups) + Reasoning effort segments (provider-driven) + Mode list; `modelList.js` helpers (Nvidia + Anthropic, no hardcoded ids) + `/api/models/*` routes; shared `handlePrefsChange` reconnect path; new `model-picker.test.js`; tests **65/65** + Codex 5/5 + E2E green; refined to reference (pill = mode icon + model, `Effort` always visible, short icon mode rows, compact card, provider icons). |
| **#88** | _this PR_ | **Model-picker fixes:** `/api/models/nim` route alias (was404 → "unreachable"), always-JSON handler, keyConfigured filter (hide key-less providers), real NVIDIA/Anthropic brand icons, 7-char pill label; tests **65/65** + Codex 5/5 + E2E. |
| **#89** | _this PR_ | **Chat-local model/effort switch:** `keepChat` prefs path (no new session, pill updates live) + `--resume <sessionId>` WS spawn (transcripts persist; best-effort file check) so context survives reconnect under new settings; Models header outside scroll + first-~5-rows scroll region (`controls.css?v=22`); tests **65/65** + Codex 5/5 + E2E. |
| **#90** | _this PR_ | **Pill fix:** model-pick sets `sess` directly → `update()` diff missed it → pill stale; pick handler now calls `syncModePill()` explicitly (self-heal on re-pick); test asserts the call → tests **65/65** + Codex 5/5 + E2E. |
| **#91** | _this PR_ | **Strip list cap:** expanded `.plan-strip .todo-list` shows first ~3 tasks then scrolls (`controls.css?v=23`, hidden scrollbar); test asserts rule → tests **65/65** + Codex 5/5 + E2E. |
| **#92** | _this PR_ | **WebSearch card:** verb → "Searched the web" (card + group summary); RESULT = extracted links only (caption + prose/payload dropped — that text is the model's context); tests **66/66** + Codex 5/5 + E2E. |
| **#93** | _this PR_ | **WebSearch polish:** result sublabel = Result/Results by hit count; `.search-results` capped at first ~5 rows + in-section scroll (`cards.css?v=19`); tests **67/67** + Codex 5/5 + E2E. |
| **#94** | _this PR_ | **Scroll-yank fix:** streaming re-render wiped card scroll positions (only agent/think were saved) — `.search-results` tagged `data-scroll-id` + transcript `toolScrolls` snapshot/restore; tests **67/67** + Codex 5/5 + E2E. |
| **#95** | _this PR_ | **Infinite-spinner fix (uploads + /skill):** mapper now answers EVERY non-`can_use_tool` `control_request` (elicitation/hook_callback/mcp_message/unknown → schema-valid defaults; backend `sendRequest()` has no timeout → dropped requests hung turns forever); upload enrichment never returns `null` for id-bearing lines (expired store + image-only → explanatory text instead of a silent drop); tests **69/69** + Codex 5/5 + E2E + live WS repro. |
| **#97** | _this PR_ | **Always-on sessions (phases 1–3):** `server-modules/session/{manager,buffer}.js` — WS close detaches (never kills), 15-min idle GC, seq'd event ring buffer + `sessionId`/`lastSeq` replay handshake, `meta.turnActive`, `GET /api/sessions`, multi-tab fanout; GUI restores last chat + draft + queue on boot, reattaches with replay, 45 s stale-link force-reconnect, `cliSessionId`/`lastSeq` persisted atomically per chat; tests **79/79** (new `session-rejoin` incl. real-server integration + exact-page/overlay restore) + Codex 5/5 + E2E + live verify. |
| **#98** | _this PR_ | **Reload transcript integrity:** restored chats re-seed the item-id counter (`seedItemIdCounter` — fresh `asst_1` used to collide with the restored one → mutations hit the FIRST card = work rendered before the file bubble, and every colliding card rendered its own spinner row = duplicated `Cooking…` rows per reload); record now carries `activeAssistantId` + `activeStreamBlocks` so replay resumes the SAME card; connect-meta clears a restored card when the turn is no longer live; restored queue ids seed the queue counter; tests **12/12** session-rejoin (10→12). |
| **#99** | _this PR_ | **Plan-mode tool icons:** `EnterPlanMode` + `ExitPlanMode` had no `TOOL_MAP` entry (generic wrench) → both map to `ICONS.clipboardList` (researched ClipboardList, 14px uniform) + verbs `Entering plan mode…`/`Entered plan mode` and `Exiting plan mode…`/`Exited plan mode`; tool-icons contract test extended. |
| **#100** | _this PR_ | **Full tool mappings + KaTeX LaTeX:** all 43 backend tool names in `TOOL_MAP` (29 added, 12 new 14px icons, verbs per tool) + `mcp__*` box fallback — no more generic wrench; vendored KaTeX 0.19.1 (`public/vendor/katex/`, woff2-only fonts, `styles/vendor-katex.css` via base.css single entry) with fence/inline-code-aware math segmentation in `renderMarkdown` (`$…$`, `$$…$$`, `\(\)`, `\[\]`, errors never throw, display scrolls on mobile); tests: gui-markdown +math suite, tool-icons map sweep → GUI suite green. |
| **#101** | `8268039` | **LaTeX correctness (mobile screenshot):** `◇0◇` tofu = inline-code stash used NUL slots → markdown-it CommonMark rewrites \u0000→U+FFFD (tofu on Android) → slots now PUA \uE000/\uE001 (pass through md verbatim) + `renderInline` for code substitution; prose now rendered markdown-it ONCE with math slotted in place → `<li>` keeps formula+text, sentences stay one paragraph; code slots inside tex resolve to literal content pre-KaTeX; gui-markdown +3 screenshot regressions → 82/82. |
| **#102** | `95cfd0e` | **Remote sandbox execution (real E2B, no mocks):** Skye no longer runs agent commands on the host — `Shell.exec` branches to `remoteExec()` (src/remoteSandbox/) when `E2B_API_KEY` is set (`SKYE_REMOTE_SANDBOX=off` opts out) → one lazy E2B sandbox per process, workspace synced one-way (secrets/`node_modules`/`.git` excluded, caps), streaming exec with timeout/abort + `$PWD` tracking, egress allowlist (`SKYE_SANDBOX_NETWORK` / `SKYE_SANDBOX_ALLOWED_HOSTS`), optional `SKYE_SANDBOX_PACKAGES` installs, transparent rebuild on expiry, kill on exit; `TaskType` += `remote_bash`; tests `remoteSandbox.test.mjs` 10/10 (pure logic), gates: codex 5/5, E2E, GUI green, build clean, tsc-clean for touched files, residual 0. |
| **#103** | `73a1726` | **Remote-sandbox error visibility fix (user report: bare `Exit code 126`):** root cause = BashTool reads ONLY `result.stdout` (local merged-fd contract) while remote errors went to `result.stderr` → invisible in tool card AND model context; `remoteExec` now puts error text in stdout on all paths (result/catch/no-key), stage tags `[remoteSandbox:create\|sync\|exec]`, no-key message says key must be in process env (`.env` not loaded), sync failure kills the fresh sandbox (no leak), sync batch 100→25 (rate limits), `::1` dropped from allowOut (API validator = CIDR/IPv4/domain), `ensureSandbox(root)` syncs the exec cwd; reproduced via bundled real-code repro (both paths show full message in stdout); gates unit 10/10, codex 5/5, E2E, GUI green, build, tsc-clean, residual 0. |
| **#104** | `f87cf26` | **E2B egress 400 fix (user screenshot):** `[remoteSandbox:create] 400 … must include ALL_TRAFFIC in deny out` — API requires deny-all beside allowOut; error names the sentinel but only CIDR `0.0.0.0/0` is accepted (live-verified by third-party driver; SDK exports it as ALL_TRAFFIC); `buildAllowOut` → `buildEgressPolicy` returning `{allowOut, denyOut:[0.0.0.0/0]}` in allowlist mode, undefined for open; tests assert the pairing; gates unit 10/10, codex 5/5, E2E, GUI green, build, tsc-clean, residual 0. |
| **#106** | `6fa47ad` | **Blank box + data template + remote file tools (user: "Don't sync my project repo… all cmds from /home/user/skye"; "docker style… document everything… no another render env var"; "route all tools that interact with files to the remote sandbox"):** `syncWorkspace` deleted (no repo sync ever); commands run from workspace `/home/user/skye`; template `skye-data` auto-built once from `templateSpec.ts` Dockerfile (python 3.11, ripgrep, tesseract+OCR, ghostscript/qpdf/poppler, pandoc, pandas/openpyxl, pymupdf/pypdf/pdfplumber, python-docx/pptx, matplotlib, weasyprint; `WORKDIR /home/user/skye`) using existing `E2B_API_KEY` — no new env var; Read/Write/Edit/Notebook/Glob/Grep route via `pathPolicy.ts` (relative→sandbox cwd, uploads mapped, host paths → `SandboxIsolationError`), `fs.ts` remote FsOperations + async twins, rg runs inside the box, PDFs materialize for existing pipelines; uploads pushed to `uploads/`, write-back mirror `skye-workspace/` (git-ignored); docs `docs/REMOTE-SANDBOX.md`; gates unit 17/17, codex 5/5, E2E, GUI green, build, tsc-baseline 1881 (0 new), residual 0. |
| **#107** | `7f53117` | **Template provisioning fixes (user report: `[remoteSandbox:template] exit status 100` + `[remoteSandbox:create] 404: tag 'default' does not exist … skye-data`):** root cause 1 = Dockerfile installed `libgdk-pixbuf2.0-0` (transitional pkg **dropped in Debian trixie**, which python:3.11-slim tracks) → apt exit 100; renamed `libgdk-pixbuf-2.0-0` + test guard. root cause 2 = failed build registers the name/alias but no `default` tag, and `Template.exists()` gate skipped rebuild forever (bundled real-code repro: build calls = 0, create 404 verbatim); gate now checks `Template.getInfo().defaultBuild`, deletes broken records, rebuilds, and create retries once after forced rebuild (repro: delete=1 build=1 create=2 → success, fast path no-rebuild). No new env var; account self-heals next chat; gates unit 18/18, codex 5/5, E2E, GUI green, build, tsc-baseline, residual 0. |
| **#108** | `46d1cf2` | **Sandbox cwd reset + uploads identity + PDF poppler (user report: `Shell cwd was reset to /app` → Glob(/app) isolation error; upload `@absPath` confusion; `pdftoppm is not installed`):** root cause 1 = host cwd enforcement (Shell realpath recovery + BashTool `resetCwdIfOutsideProject`) reset sandbox cwd to host original (reproduced: true → host cwd); both skip sandbox paths when remote is on. root cause 2 = uploads pushed to `workspace/uploads` while prompts embed host `@/tmp/clew-uploads/…` (bash saw nothing); now identity push + identity policy (dead `uploadsSubdir` removed). root cause 3 = host has no poppler; `remotePdf.ts` runs `pdftoppm`/`pdfinfo` in the box (poppler in skye-data) and fetches JPEGs to host tool-results (reproduced old error verbatim → fix renders). Gates unit 20/20, codex 5/5, E2E, GUI 83/83, build, tsc-baseline, residual 0. |
| **#109** | `61e1269` | **Uploads dir rename (user: rename `/tmp/clew-uploads/` → `/tmp/skye-uploads/`):** default upload path updated in all three readers — frontend `uploads/store.js`, backend `fs.ts#getUploadRoot`, e2b `pushUploads` — plus pathPolicy comment, test fixtures, `docs/REMOTE-SANDBOX.md`, README default. Env override `CLEW_UPLOADS_DIR` unchanged (no Render change); old-dir files expire via 4h sweep. Gates unit 20/20, codex 5/5, E2E, GUI green, build, tsc-baseline, residual 0. |
| **#110** | `62af3dc` | **Model told host cwd `/app` on turn 1 (user: why does the LLM keep seeing `/app`?):** three prompt surfaces (`prompts.ts` CWD / `<env>` Working directory / Primary working directory) injected `getCwd()` = host process cwd at session start (reproduced: all three = host path, workspace never mentioned); Fix 1 = `cli.tsx` seeds `setCwdState(workspaceRoot)` before full CLI load when `E2B_API_KEY` present (no key → host fallback untouched); Fix 2 = three surfaces render `toolCwd()` (sandbox-aware even unseeded); skills discovery keeps host `getCwd()` (host files). Gates unit 20/20, codex 5/5, E2E, GUI 83/83, build, tsc-baseline, residual 0. |
| **#111** | _this PR_ | **Silent `[CLI exited: code=0]`, no reply (user: fix the errors + option 1):** root cause = #110 cwd seed → `setup()` → `Shell setCwd()` host realpath → `Path "/home/user/skye" does not exist` → swallowed rejection → process drained to exit 0 with zero output (reproduced: key present = instant silent exit 0; key absent = normal). Fix = revert the seed; Fix 2 (`toolCwd()` on all three prompt surfaces) proven green with unseeded host state; host bootstrap (hooks/config/git/skills/transcripts) untouched; dead-session messages now surface an explicit error instead of silent drop. Option 1 = `NODE_OPTIONS=--max-old-space-size=192` on CLI children + deferred spawn (pending meta/pong on connect, materialize on first user message, race-safe re-check), idle reaping unchanged. Gates unit 20/20, codex 5/5, E2E, GUI 83/83 (session-rejoin: meta→materialize→reattach same pid), build, tsc-baseline, residual 0. |

---

## 3. Chat GUI Architecture (`skye-frontend/public/gui/`)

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

## 4. File Upload Policy & Pipeline (`skye-frontend/server-modules/uploads/`)

- **Limits:** `10 MB` per file, `10` files per message, `4h` temporary storage TTL (`15m` sweep interval, mode `0700` dir / `0600` files).
- **Accepted formats:**
  - **Images** (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`) — magic-byte verified; sent as native base64 `image` blocks if `<= 3.75 MB`, else `@<absPath>`.
  - **PDF** (`.pdf`) — `%PDF-` magic-byte verified; native base64 `document` block on Anthropic if `<= 3 MB`, else `@<absPath>`; rendered in-app via `pdfjs-dist` `<canvas>`.
  - **Jupyter Notebooks** (`.ipynb`) — JSON with `cells[]` verified; served inline as `application/json`; rendered in-app via `notebookPreview.js`; passed via `@<absPath>`.
  - **Office / ebook / archive containers** (`.docx`, `.xlsx`, `.pptx`, `.epub`, `.odt`, `.ods`, `.odp`, `.zip`) — ZIP `PK` magic-byte verified; **never extracted on upload**; stored untouched and passed via `@<absPath>` so `skye-backend` works on them directly with CLI tools.
  - **Plain text & code** — any extension not in remaining `BINARY_EXTENSIONS` that passes the `8 KB` binary buffer check; passed via `@<absPath>`.
- **Blocked legacy/binary formats:** unsupported images (`.bmp`, `.ico`, `.tiff`), audio/video, non-ZIP archives (`.tar`, `.gz`, `.7z`, `.rar`, etc.), executables/bytecode, legacy Office (`.doc`, `.xls`, `.ppt`), fonts, databases, and design/3D binaries.
- **Endpoints:**
  - `GET /api/uploads/policy` — authoritative client policy & `acceptAttr`.
  - `GET /api/uploads` — active uploads for Workspace `Uploads/`.
  - `POST /api/uploads` — accepts both `multipart/form-data` (`multipart.js`) and raw `application/octet-stream`; drains bodies cleanly before `400`/`413`/`415` JSON errors.
  - `GET /api/uploads/:id` — sandboxed serving with `X-Content-Type-Options: nosniff`.
  - `DELETE /api/uploads/:id` — remove upload immediately.

---

## 5. HTTP & WebSocket Endpoints Summary (`skye-frontend/server.js`)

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

- **Node HTTP timeouts (`skye-frontend/server.js`):** `keepAliveTimeout = 65000`, `headersTimeout = 66000`, `requestTimeout = 300000` prevent Render upstream proxy keep-alive races on `POST` requests.
- **Render ephemeral filesystem:** runtime-installed plugins, skills, and temporary uploads (`4h` TTL) do not persist across container restarts or redeploys.
- **`pdftoppm` not installed in `Dockerfile`:** `skye-backend`'s CLI PDF image fallback expects `poppler-utils` if a model asks to rasterize PDFs via shell; adding `poppler-utils` to `Dockerfile` is a possible future enhancement. In-app GUI PDF preview uses client-side `pdfjs-dist` and does not need `pdftoppm`.
- **No headless browser in the sandbox:** visual mobile/desktop screenshots cannot be captured locally; changes are verified with syntax checks, module import/export checks, unit tests, and live HTTP roundtrips on `:3000`.
- **Core `skye-backend` loop untouched for uploads:** file-format bridging (`@<absPath>`, native image/PDF blocks, in-app viewers) stays cleanly in the CLI↔frontend bridge (`skye-frontend/`).

---

## 7. Real-Time Web Search & Web Fetch Implementation (PR #50)

### 7.1 Diagnosis in `skye-backend/` and `skye-frontend/`
1. **`WebSearch` (`skye-backend/src/tools/WebSearchTool/WebSearchTool.ts`):**
   - Does not execute a local search. It invokes a nested `queryModelWithStreaming()` call with `tools: []` and `extraToolSchemas: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8, allowed_domains?, blocked_domains? }]`, expecting the upstream API to return `server_tool_use`, `web_search_tool_result`, and `text` blocks.
   - `WebSearchTool.isEnabled()` returns `true` whenever `getAPIProvider() === 'firstParty'`, which is true even when `ANTHROPIC_BASE_URL` points at Clew's local proxy (`/proxy/nim/...`).
   - `translateTools()` in `skye-frontend/proxy/schema.js` strips Anthropic-hosted server tools that lack `input_schema`, so NVIDIA NIM never received the search tool and searches returned nothing.
2. **`WebFetch` (`skye-backend/src/tools/WebFetchTool/utils.ts`):**
   - Fetches URLs directly via `axios.get()`, converts HTML to Markdown with `turndown`, caches 15 min / 50 MB, and summarizes with `queryHaiku()` (already mapped to the active NIM model via `ANTHROPIC_DEFAULT_HAIKU_MODEL` / `ANTHROPIC_SMALL_FAST_MODEL`).
   - Before fetching any URL, it calls `https://api.anthropic.com/api/web/domain_info?domain=<host>`. When blocked/unreachable/non-200, it throws `DomainCheckFailedError` and aborts without fetching the target URL.
   - `skye-backend` supports `skipWebFetchPreflight: true` in `settings.json` (`skye-backend/src/utils/settings/types.ts:649`, verified in `skye-backend/dist/main.js`), which `ensureIsolatedClaudeConfig()` was not setting.

### 7.2 Architecture (Option 1 — Separate Proxy Module, Zero `skye-backend/src/` Changes)
- **`skye-frontend/proxy/web-search.js`** (new standalone module):
  - `findWebSearchTool(anthropicReq)`: detects `type: 'web_search_20250305'` (or `name: 'web_search'` with `type.startsWith('web_search')`).
  - `extractSearchQuery(anthropicReq)`: reads the last user message and strips the `"Perform a web search for the query: "` wrapper from `WebSearchTool.ts:266`.
  - `resolveTavilyConfig()`: reads RAM runtime key `getRuntimeKey('tavily')` or `process.env.TAVILY_API_KEY` and optional `process.env.TAVILY_API_URL` (default `https://api.tavily.com`).
    - Authenticated mode: sends `Authorization: Bearer <key>`.
    - Keyless mode (per `tavily.com/agent-setup/SKILL.md` Path E): omits `Authorization` and sends `X-Tavily-Access-Mode: keyless` (rate-limited).
  - `buildTavilyPayload(query, searchTool)`: builds `POST /search` JSON with `search_depth` (`TAVILY_SEARCH_DEPTH`, default `'basic'`), `max_results` (clamped `1..10`, default `8`, overridable via `TAVILY_MAX_RESULTS`), `include_answer: true`, `include_raw_content: false`, plus `include_domains` / `exclude_domains`.
  - `executeTavilySearch(...)`: executes `fetch` with linked `AbortSignal` + `20s` timeout, deduplicates URLs, applies defensive hostname/subdomain filtering (`allowed_domains` / `blocked_domains`), trims snippets (`320` chars) and answer (`4000` chars), and maps HTTP errors (`429` → `too_many_requests`, `400`/`422` → `invalid_input`, others → `unavailable`).
  - `buildSearchAnthropicMessage(...)` & `emitSearchAnthropicSse(res, message)`: emits Anthropic-native `server_tool_use` (`input_json_delta`), `web_search_tool_result` (links array or `web_search_tool_result_error`), and `text` summary blocks with `usage.server_tool_use.web_search_requests: 1`. Supports both `stream: true` (SSE) and `stream: false` (JSON).
- **`skye-frontend/proxy/router.js`**: intercepts `POST /proxy/<provider>/.../v1/messages` when `findWebSearchTool(body)` matches, routing directly to `handleWebSearchRequest()` before OpenAI translation runs. Normal chat requests remain untouched.
- **`skye-frontend/server.js` (`ensureIsolatedClaudeConfig`)**: writes `<CLAUDE_CONFIG_DIR>/settings.json` with `skipWebFetchPreflight: true` if not already set (preserving explicit user overrides), bypassing the `api.anthropic.com/api/web/domain_info` round-trip.
- **`render.yaml`**: documents optional `TAVILY_API_KEY` (`sync: false`) alongside `NVIDIA_API_KEY` and `ANTHROPIC_API_KEY`.
- **`skye-frontend/proxy/test/web-search.test.js`**: 9 unit + loopback router tests covering tool detection, query extraction, domain filtering, keyless vs runtime-key auth, HTTP error mapping, SSE & JSON framing, and full `createProxyHandler` interception.

### 7.2b Firecrawl Backup + Round-Robin Rotation (PR #51)
- **Motivation:** Tavily's free tiers are rate-limited (keyless per-IP/day; Researcher 1,000 credits/mo). Firecrawl's free plan gives **1,000 credits/month refreshed monthly, no card** (search = 2 credits per 10 results, 10 req/min on `/search`; keyless access capped per IP/day) — a backup that refills instead of running out once.
- **`executeFirecrawlSearch()`** in `skye-frontend/proxy/web-search.js`:
  - `POST {FIRECRAWL_API_URL|https://api.firecrawl.dev}/v2/search` with `{ query, limit, sources: [{ type: 'web' }], includeDomains?, excludeDomains? }` (camelCase domain filters per Firecrawl v2 schema).
  - **Credit optimization:** `limit` is **hard-capped at 5** (`FIRECRAWL_MAX_LIMIT = 5`) regardless of `max_uses` or `FIRECRAWL_MAX_RESULTS` — Firecrawl bills 2 credits per 10 results, so a 5-result cap means 2 queries consume the same 2 credits as one uncapped 10-result query, stretching the 1,000 free monthly credits (2× the queries per credit). `FIRECRAWL_MAX_RESULTS` can only *lower* the cap (clamped `1..5`).
  - Auth: `Authorization: Bearer <key>` when `FIRECRAWL_API_KEY` (env) or RAM key `'firecrawl'` is configured; **keyless omits `Authorization` entirely** (Firecrawl returns 401 on an empty Bearer token).
  - Maps `data.web[]` → Anthropic `web_search_result` hits + snippets (`description`/`markdown`), local subdomain domain-filtering, shared 20s timeout/abort, HTTP error mapping (`429`→`too_many_requests`, `400`/`422`→`invalid_input`, else `unavailable`).
- **`executeSearchRotating()` — round-robin + failover:**
  - Provider order from `WEB_SEARCH_PROVIDERS` (default `tavily,firecrawl`); cursor advances **every request** so successive searches alternate providers and neither free tier absorbs all traffic.
  - If the chosen provider fails (429/5xx/timeout), the **next provider is tried immediately** (attempts recorded, e.g. `tries=[tavily:429 -> firecrawl:200]` in proxy logs); `invalid_input` and caller aborts short-circuit without wasting the backup quota.
  - `handleWebSearchRequest()` now routes through the rotating executor; router log line includes `via=<provider>`.
- **Env vars added:** `FIRECRAWL_API_KEY` (optional, `render.yaml` `sync: false`), `FIRECRAWL_API_URL` (default `https://api.firecrawl.dev`), `FIRECRAWL_MAX_RESULTS` (`1..5`, default `5`, hard cap `5` — see §7.2c), `WEB_SEARCH_PROVIDERS` (default `tavily,firecrawl`; set to a single provider to pin).
- **Scope note:** only `/search` (Tavily) and `/v2/search` (Firecrawl) are used — no scrape/crawl/extract/agent endpoints. `WebFetch` does **not** use Tavily/Firecrawl at all: it fetches the target URL directly via `axios.get()` + `turndown` (now unblocked by `skipWebFetchPreflight: true`).

### 7.2c Firecrawl 5-Result Credit Cap (PR #52)
- **Change:** `buildFirecrawlPayload()` now hard-caps `limit` at **5** (`FIRECRAWL_MAX_LIMIT = 5`), applied *after* `FIRECRAWL_MAX_RESULTS`/`max_uses` so those env vars/tools can only lower it (clamped `1..5`), never raise it. Tavily is unaffected (still up to 10).
- **Why:** Firecrawl bills search as **2 credits per 10 results**. With a 5-result cap, each query uses ~half a "10-result block", so **2 queries ≈ 2 credits** instead of 2 queries ≈ 4 credits at the old default of 8–10 — effectively doubling how far the 1,000 free monthly credits stretch (≈500 → ≈1,000 queries/month).
- **Tests:** `buildFirecrawlPayload` assertions updated (`max_uses: 25` → `limit: 5`; default → `5`); **16/16** pass in `web-search.test.js`, `proxy.test.js` passes.

### 7.3 Tavily `SKILL.md` Setup Note
- Read `https://tavily.com/agent-setup/SKILL.md` and implemented its **Path B / Path E** product integration pattern (direct Tavily REST API `POST https://api.tavily.com/search`, supporting both `TAVILY_API_KEY` Bearer auth and `X-Tavily-Access-Mode: keyless`).
- Global CLI onboarding steps in `SKILL.md` (`npm install -g @tavily/cli`, interactive browser `tvly login`, `npx skills add tavily-ai/skills --global --yes`) were **not** run in this sandbox because outbound access only allows GitHub/npm/PyPI (so `api.tavily.com` and browser OAuth are unreachable here) and product integrations should call the REST API directly rather than shelling out to a CLI.

### 7.4 Environment Variables for Web Search
| Variable | Required | Default | Purpose |
|---|---|---|---|
| `TAVILY_API_KEY` | Optional | _(keyless mode)_ | Enables authenticated Tavily `POST /search` with higher limits (set in Render env vars). |
| `TAVILY_API_URL` | Optional | `https://api.tavily.com` | Override endpoint (e.g., loopback mock server in tests). |
| `TAVILY_SEARCH_DEPTH` | Optional | `basic` | `basic` or `advanced`. |
| `TAVILY_MAX_RESULTS` | Optional | `8` (or `max_uses`) | Clamped `1..10`. |

### 7.5 Verification Results (PR #50)
- `node --check` passed on `skye-frontend/proxy/web-search.js`, `skye-frontend/proxy/router.js`, and `skye-frontend/server.js`.
- `node --test skye-frontend/proxy/test/web-search.test.js`: **9/9 passed** (`229ms`).
- `node skye-frontend/proxy/test/proxy.test.js`: **passed** (no regressions in NIM proxy).
- **Real `skye-backend/dist/main.js` E2E loopback test** (real binary → `/proxy/nim/effort/high` → `web-search.js` → mock Tavily `/search` → mock NIM SSE): exited `0`, `tavilyCalls=1`, `nimCalls=2`, `sawToolResultWithUrl=true`, `nimSawTavilyUrl=true`, `nimSawTavilyAnswer=true`, `subtype='success'`.
- Live outbound calls to `https://api.tavily.com/search` were **not** executed in this sandbox due to the outbound host allowlist; verify a live query after Render redeploys (and set `TAVILY_API_KEY` on Render if keyless mode hits rate limits).
- **PR #51 (Firecrawl + round-robin):** `node --test skye-frontend/proxy/test/web-search.test.js`: **16/16 passed** (Firecrawl payload/auth/429, rotation order, `WEB_SEARCH_PROVIDERS` override, Tavily-429→Firecrawl failover, router loopback request-1→Tavily / request-2→Firecrawl); `proxy.test.js` still passes; real `skye-backend/dist/main.js` e2e re-run passed with `via=tavily` (first rotation slot) and `E2E_ROUND_ROBIN: {code:0, tavilyCalls:1, firecrawlCalls:0, nimCalls:2, subtype:'success'}`. Live outbound calls to `api.firecrawl.dev` also blocked by the sandbox allowlist — verify after Render redeploys.

### 7.6 Next Steps / Optional Follow-Ups
- Expose an optional RAM-only Tavily API key input in the Settings panel (using the existing `key-store.js` `'tavily'` slot that `web-search.js` already reads).
- Consider optional fallback providers (Brave Search / Serper) if desired alongside Tavily.

---

## 8. GUI Tool-Card Makeover & App-Wide Markdown (PR #53)

### 8.1 Why
Tool cards showed raw JSON for WebSearch/WebFetch inputs and raw text (including `Links: [{…}]` JSON arrays and a model-facing `REMINDER:` line) for results, and the assistant-prose renderer was a homegrown line-based converter that only handled `p/h1–h3/ul/strong/blockquote/code` — no links, ordered lists, tables, images, hr, or h4+ headings. Screenshots (`/tmp/arena-coding-uploads/Screenshot_20261217-184820.jpg`, `…-184512.jpg`) captured both problems.

### 8.2 Vendored Markdown Library (No CDN)
- **`skye-frontend/public/gui/vendor/markdown-it.min.mjs`** — markdown-it **15.1.0** ESM browser build (126,595 B, MIT) + `markdown-it.LICENSE.txt`, vendored from `npm pack markdown-it@latest`.
- Served by the existing `PUBLIC_DIR` static handler at `/gui/vendor/markdown-it.min.mjs` (`MIME_TYPES['.mjs']` already registered) — **no server.js, package.json, or Dockerfile changes**; nothing loads from a CDN.
- Config: `html:false` (raw HTML in model output is escaped → XSS-safe), `linkify:true`, `breaks:true` (chat-style single-newline `<br>`), `typographer:false`.

### 8.3 `js/components/markdown.js` (rewritten)
- Uses vendored markdown-it; default export is a factory (`markdownit({...})`, no `new`).
- Custom `fence` / `code_block` renderer rules keep Clew's code chrome: `.md-code-wrap` → `.md-code-head` (language badge + optional `N lines`) + `.md-copy-btn` (`data-copy-code="1"`, matches `transcript.js` delegation at :175/:199) + `highlightCode` from `syntax.js`.
- `link_open` rule forces `target="_blank" rel="noopener noreferrer"` on every link.
- Export contract unchanged: `renderMarkdown(source) → html` — call sites `transcript.js:370` and `agent-card.js:249/:287` needed no edits.

### 8.4 `js/components/search-results.js` (new)
- `parseWebSearchResult(raw)` → `{ query, links, prose }`:
  - Reads the query from `Web search results for query: "…"` header.
  - Extracts **every** `Links: [...]` payload via bracket matching with string/escape awareness (titles containing `]` do not truncate; multiple `Links:` segments accumulate).
  - `JSON.parse` failures tolerated (partial/malformed output → `links: []`); only `http(s):` URLs accepted (blocks `javascript:` etc.).
  - Prose = header/Links payloads/`REMINDER:`/`No links found.` stripped, whitespace-normalized.
- `buildSearchResults(raw)` → DocumentFragment:
  - **Search-engine-style list** `.search-results`: caption `Results for “…”`, rows `.search-result-row` (`<a target="_blank" rel="noopener noreferrer">`) with `.search-result-favicon` (`https://www.google.com/s2/favicons?domain=<host>&sz=64`, `onerror` → letter-badge fallback `.search-result-fallback`), `.search-result-title` (accent), `.search-result-url` (breadcrumb, `www.` stripped, path kept).
  - Leftover prose rendered as markdown in `.search-results-prose`.

### 8.5 `js/components/tool-card.js` (input/output branches)
- Input rows (`.tool-kv` / `.tool-kv-row` / `.tool-kv-key` / `.tool-kv-val`, modeled on `.perm-kv`):
  - **WebSearch → `Query:`** + query text.
  - **WebFetch → `Url:`** + url and **`Prompt:`** + prompt (omitted when empty).
  - Mid-stream tolerance: if `block.input` isn't parsed yet, lazily `JSON.parse(block.inputRaw)` for these two tools; partial JSON falls back to the generic display until complete.
- Output branches (only when `!isError`):
  - **WebSearch → `buildSearchResults(resultText)`** — favicon list, never raw JSON.
  - **WebFetch → `.tool-md` + `renderMarkdown(resultText)`** — real markdown body.
  - Errors keep `pre.tool-pre.error`; all other tools keep the existing generic `<pre>` JSON display (Bash `$ command`, Write content, etc. unchanged).

### 8.6 CSS
- **`styles/cards.css`** (`.tool-kv*`, `.search-results*`, `.tool-md` — full markdown body styling incl. tables/code/img/hr; hover on result rows uses `--surface-subtle`/`--rule`).
- **`styles/messages.css`** (`.msg-text`): added `a` (accent + underline + hover), `ol`/nested lists, `h4–h6`, `em`, `del`, `table/th/td` (bordered, `display:block; overflow-x:auto`), `img`, `hr`.
- Mobile/desktop card stylesheets needed no changes (new classes are layout-agnostic flex blocks).
- **`index.html` cache-busts:** `messages.css?v=10`, `cards.css?v=14`, `main.js?v=52`.

### 8.7 Verification (PR #53)
- **`skye-frontend/proxy/test/gui-markdown.test.js` — 5/5:** renderer (h1/strong/link + linkify + `target=_blank`, `<br>` breaks, table, ol/ul, XSS `<script>`/`<img onerror>` escaped, fence → `.md-copy-btn` + `tok-kw` highlighting, `javascript:` never emitted as `href`); parser (query/3-links extraction incl. `]`-in-title, REMINDER/header/Links stripping, malformed JSON tolerance, http(s)-only); `renderToolCard` DOM-stub e2e (WebSearch `Query:` + 1 result row + no `{` in any `.tool-pre`; WebFetch `Url:`/`Prompt:` + `.tool-md` with `<h2>`/`<table>`; error path keeps `.tool-pre.error`; Bash `$ ls -la` unchanged).
- **Full suite green:** `21/21` (`gui-markdown` 5 + `web-search` 16) + `proxy.test.js` pass + `node --check server.js`.
- **Live server checks (`:3000`):** `/gui/vendor/markdown-it.min.mjs` → `200 application/javascript 126595 B`; all GUI modules `200`; `/gui` serves the new `?v=`s.
- **Runtime import smoke:** `markdown.js`, `search-results.js`, `tool-card.js` all import cleanly in Node (module-syntax detection).

### 8.8 Notes & Follow-Ups
- Favicon source is Google's s2 favicon service with a graceful letter-badge fallback — swap for a self-hosted/favicon proxy if a privacy preference comes up.
- `permission-card.js` (permission prompts) already renders generic key/value rows; left as-is — it was never showing tool results.
- Raw JSON fallback remains for any other tool name (deliberate: Bash/Write/etc. have dedicated displays already).

### 8.9 Search-Result Display Polish & Snippet Sanitization (PR #54)
Follow-up on the live Render screenshots (mobile, `Screenshot_20261217-2005*`/`200709`):
- **One-line results:** `.search-result-title` / `.search-result-url` → `white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:100%`; `.search-result-body` → `flex:1 1 auto` + `min-width:0`, row → `min-width:0` (flex ellipsis preconditions).
- **Snippets/prose sanitation** — the extractor squashed page markdown (headings, fences, JSON blobs, pipe tables) into one-line bullets like `- **Title**: # H1 ## H2 ```py …``` ||-|-|-|-||`:
  - `formatSnippet()` (proxy, exported): unescape (`\n`,`\t`,`\"`,`\[`,`\{`,`\]`,`\}`,`\(`,`)`) → drop fences (closed + unterminated) → per-line strip `^#+ ` and separator-only rows → strip `**bold**` and mid-line `#+ ` → remove `(?:\|\s*-\s*){2,}` separator runs and merge `(?:\|\s*){2,}` pipe runs → whitespace-collapse → 320-char truncation.
  - `formatSummaryText()`: bullet titles scrubbed of `` * ` # `` before bolding.
  - GUI `normalizeProse()` (display defense for old transcripts): same unescape/fence/heading/separator pass inside `parseWebSearchResult`.
- **Tables:** `md.renderer.rules.table_open/table_close` wrap output in `<div class="md-table-wrap">`; `.md-table-wrap` (messages.css, shared by `.msg-text` and `.tool-md`) = `border-radius:10px; overflow-x:auto` (clips square table corners → soft rounded edge) + `scrollbar-width:none; -ms-overflow-style:none; -webkit-overflow-scrolling:touch; ::-webkit-scrollbar{display:none}`; table = `width:max-content; min-width:100%` → natural column widths, wrapper scrolls on mobile, no visible scrollbar.
- **Cache-busts:** `main.js?v=53`, `cards.css?v=15`, `messages.css?v=11`.
- **Verification:** `gui-markdown.test.js` **7/7**, `web-search.test.js` **19/19** (26/26 combined) + `proxy.test.js` + `node --check` on `web-search.js`/`server.js`; table-wrap e2e render check passed. Test inputs for backslash-heavy cases are built with `String.fromCharCode(92)` to stay immune to shell/tool escaping layers.

---

## 9. Claude.ai-Style Settings Screen (PR #55)

### 9.1 Design (from claude.ai mobile screenshots)
- **Sheet:** `.settings-dialog` — header grid `‹ back | centered title | × close` (back reuses `ICONS.chevRight` rotated 180°), Escape closes (skipped when a select menu is open), scrim click closes. Full-screen on ≤860px via `mobile/base.css` (`height:100%`, radius 0, `.gui-modal-root:has(.settings-dialog){padding:0}`); centered `min(560px, 100%)` card on desktop.
- **Rows:** `.set-section` (serif 17px title) → `.set-row` (14px vertical padding, hairline `border-top` between siblings only) → `.set-row-head` (`.set-label` 15px/500 + optional `.set-badge`) → `.set-desc` (13px muted) → control beneath (matches screenshot layout).
- **Controls:** pill `.set-switch` (`role="switch"`, 42×24, accent-fill when on, white knob translate, focus-visible ring), existing `createCustomSelect` dropdowns, `theme-seg` segmented control, `.field-input` + `.btn-flat` for model/key.
- **Sections:** Appearance (Theme) · Model (Provider, Reasoning effort [NIM only], Permission mode, Model override) · Notifications (Finished responses, Permission requests + permission-state note) · API access (key + Save/Test/Clear + `RAM only` badge). **No Account section** (no user management yet).

### 9.2 Instant-apply wiring (`main.js`) — no reload anywhere
- Panel callbacks: `getPrefs`, `onThemePreview` (save+`applyTheme`), `onPrefsChange(patch, {reconnect})` (merge+save+applyTheme; when `reconnect` → `persistCurrentChat`/`clearPendingInterrupt`/`messageQueue.clear`/`store.resetConversation`/`transport.connect` — sheet stays open), `onModeChange` → existing `setOrchestratorMode()` (saves, updates `store.session.permissionMode`, `transport.setPermissionMode(cliMode)` live), `onClose`.
- Old `onApply`/"Apply & reconnect" footer removed — every control commits on change.
- Model override commits on `change` (Enter/blur); provider change clears the key input and re-syncs NIM-only effort row + placeholders.

### 9.3 Notifications
- `prefs.js` defaults: `notifyFinished:false`, `notifyPermission:false`.
- `fireNotification(body)` in `main.js`: gates on `typeof Notification !== 'undefined' && Notification.permission === 'granted'` at fire time; title `Clew`, icon `assets/clue-corey.svg`; try/catch for private-mode throws.
- `onTurnComplete` (success, non-interrupted) → `'Response finished.'` when `prefs.notifyFinished`.
- `createEventMapper` gained `onPermissionRequest({toolName,title,displayName})`, called **after** the auto-approve early-return (only prompts that surface to the user) → `'Waiting for permission: <display name>'` when `prefs.notifyPermission`.
- Panel switches: first enable runs `Notification.requestPermission()`; `denied` → switch stays off + `.settings-status.err` explains blocked permission; note line reflects `Notification.permission`/unsupported.

### 9.4 Verification (PR #55)
- `settings-panel.test.js` **3/3** (DOM stub): sections/rows/badge present, no Account, no Apply footer, instant switch apply (granted), permission requested once on default→granted, denied → nothing saved + error status, theme seg → `onThemePreview`, Escape → close.
- Full suites: **29/29** (`gui-markdown` 7 + `web-search` 19 + `settings-panel` 3) + `proxy.test.js` + `node --check` on `main.js`/`settings-panel.js`/`mapper.js`/`prefs.js`/`server.js`.
- Live server: `controls.css?v=10`, `mobile/base.css?v=3`, `main.js?v=54` served; `.set-switch`/`.set-section-title` present in served assets.

---

## 10. Typography, Notification Modules & Memory System (PR #56)

### 10.1 Typography (Settings → Typography)
- **Text size** (`textSize`: `sm|auto|lg|xl` → scale `0.92|1|1.14|1.28`) → `applyTypography()` sets `--text-scale` on `<html>`; `messages.css` uses `calc(13.5px * var(--text-scale))` for `.msg-text` and `calc(13px * …)` for `.msg-user`.
- **Font** (`uiFont`: `anthropic|system|mono`) → `data-font` attribute; `tokens.css` (v6) appends `:root[data-font=…]` overrides for `--sans`/`--serif` (mono mode routes `--serif` → `--mono`).
- Applied at boot (`main.js` next to `applyTheme`) and inside `onPrefsChange` — instant, no reload. Raw CLI view's own `fontSize` pref (px values consumed by `live.js`) intentionally untouched — it has its own in-page control.

### 10.2 Notifications module (`gui/modules/notifications/`)
- `index.js` — `createNotifier({ getPrefs })` → `{ fire, permissionState, requestPermission, categories }`; registry maps ids → category modules; `fire()` requires pref ON **and** `Notification.permission === 'granted'` checked at fire time; `new Notification(title, {body, tag, icon})` with `onclick → window.focus()`; constructor throws swallowed; `isSupported()` for UI.
- `finished.js` — tag `clew-finished`, body `Response finished.` (fired from `onTurnComplete` success path).
- `permission.js` — tag `clew-perm-<requestId>` (dedupe), body `Waiting for permission: <displayName|title|toolName>`; mapper passes `requestId` + names (fired after the auto-approve early-return — only prompts that surface).
- Settings switches (PR #55) remain the one-time permission requester; module only gates at fire time.

### 10.3 Memory system (`gui/modules/memory/`)
- **Files:** `CLAUDE.md` = skye-backend memory (context loader injects it as durable user instructions every session); `AGENTS.md` = Codex's instructions/memory file (skye-backend `/init` already lists them as equivalents). Both plain Markdown → mapping = provenance headers + verbatim content.
- **Dialog** (`index.js`, `#gui-memory-root`, opened from Settings → Memory row):
  - **Import tab** = exact claude.ai screenshot flow: ① `EXPORT_PROMPT` copy box, ② paste → `appendToMemory()` (appends `## Imported memory — <date>`; empty file seeded with `# CLAUDE.md`), ③ **Import AGENTS.md** button → `codexToClaude()` + append under `## Imported from Codex AGENTS.md`.
  - **Export tab**: `CLAUDE.md` preview (truncated 4,000 chars), Copy memory / Copy export prompt, and Codex hand-off: **Copy as AGENTS.md** (`claudeToCodex()` — `<!-- Exported from Clew memory … -->` + H1 normalization) / **Save AGENTS.md** → `POST /api/workspace/save`.
  - Status line mirrors settings; Escape/scrim/back close; `navigator.clipboard` with `execCommand` fallback.
- **`codex.js`** — pure mapping layer + `MEMORY_FILE`/`CODEX_FILE`/`EXPORT_PROMPT` constants; unit-tested for content preservation, provenance stamps, empty-input behavior, append semantics.
- **Server:** `GET /api/workspace/read?path=` (inline beside list/save/delete/download, same guard set: resolve-in-root, realpath, `.git` forbidden, file-only, 1 MB, `{content:'',missing:true}` when absent).

### 10.4 Verification (PR #56)
- **37/37** across `gui-markdown` (7) + `web-search` (19) + `settings-panel` (3, extended with Typography/Memory rows + `onOpenMemory`) + `notifications` (3) + `memory-codex` (5); `proxy.test.js` pass; `node --check` on `server.js`/`main.js`/`settings-panel.js`/`prefs.js`.
- Live: `/api/workspace/read` README 200 + traversal/`.git` 403 + missing→`missing:true`; `index.html` serves `v=6/12/11/55` + `#gui-memory-root`; modules import clean in Node.
- Server restarted (`clew-gui-web-server-9a8edc5d`, PID 50438) to load the new endpoint.

### 10.5 Custom system instructions — feasibility notes (NOT built)
Research only, per request:
- `skye-backend/src/QueryEngine.ts` builds the prompt as `asSystemPrompt([customPrompt || defaultSystemPrompt, memoryMechanicsPrompt?, appendSystemPrompt?])` — an **`appendSystemPrompt` extension point already exists**.
- `skye-backend/src/cli/print.ts:4413-4418` applies **`systemPrompt`/`appendSystemPrompt` from the stdin request** (explicitly to avoid ARG_MAX limits) — i.e. the stdio bridge can inject per-session appended instructions **without touching the core loop**: `skye-frontend`'s ws/stdio payload writer (`server.js` `stdin.write(payload)`) would add the field, fed by a Settings → "Custom instructions" textarea (RAM or persisted via `settings.json` passthrough or a server-side file).
- The **zero-core-change alternative** is the memory system we already shipped: custom instructions are exactly what `CLAUDE.md` injects, so a dedicated section/file managed through the Memory dialog covers most of the need.
- `.claude/settings.json` (`utils/settings/types.ts`) has **no** system-prompt key (`.passthrough()` allows adding one only if skye-backend reads it — it doesn't today).
- Full `systemPrompt` (replace, not append) is also injectable via stdin but would strip the built-in tool/permission guidance — only sensible as an expert override.

---

## 11. Claude-Style Welcome Screen & Header Cleanup (PR #57)

### 11.1 Welcome/empty state (`transcript.js` `renderEmpty()` + `messages.css`)
- Removed: brand asterisk (`.tx-empty-mark`) and technical subtitle (`.tx-empty-sub`) — matching the claude.ai home screenshot (no name — no accounts yet).
- Greeting stays **"How can I help?"** restyled: `var(--sans)`, `clamp(30px, 7.6vw, 38px)`, weight 450, `-0.02em` tracking (was serif 26px).
- `STARTERS` restructured to `{ label, icon, prompt }` ×5 — screenshot labels, repo-aware prompts (click fills the composer with `prompt`, never the label): Build a website (`layout` icon) · Write or edit (`edit`) · Search the web (`globe`) · Plan a project (`clipboard`) · Ask a question (`question` → *Explain how /proxy/nim works*).
- `.tx-starters` = `grid-template-columns: repeat(2, minmax(0,1fr))`, chips `min-height:46px` pills with icon+label; `:last-child` spans `1/-1`, `justify-self:center`, `width:fit-content` (centered 5th chip).
- New icons in `icons.js`: `layout` (browser window), `clipboard`, `question` — 16px stroke SVGs, `currentColor`.

### 11.2 Header (`layout.css` v7, `header.js`, `main.js` v56)
- `.gui-header`: `border-bottom` removed entirely (dropdown `.hdr-menu-meta` rule untouched).
- `header.update(state)`: `folderBtn.hidden = !(state.items && state.items.length)` — workspace folder only exists once a chat is active.
- `main.js` `chromeChanged` adds `(state.items.length === 0) !== (lastRenderedRef.itemsLen === 0)` so the header re-renders exactly on the empty↔active crossing (not on every item append).

### 11.3 Verification (PR #57)
- New `welcome-header.test.js` **2/2**: welcome renders (greeting, no mark, no subtitle, 5 chips in screenshot order, every chip has an svg icon, click → prompt not label, welcome gone when timeline active); folder hidden→visible→hidden across `items` changes (DOM stub with functional `innerHTML` clearing).
- Full suites: **39/39** (`gui-markdown` 7 + `web-search` 19 + `settings-panel` 3 + `notifications` 3 + `memory-codex` 5 + `welcome-header` 2) + `proxy.test.js` + `node --check` on `main/transcript/header/icons`.
- Live: `layout.css?v=7`, `messages.css?v=13`, `main.js?v=56` served; `.gui-header` block confirmed borderless; `tx-starter-icon` present in served transcript.

### 11.4 Welcome Cleanup (PR #58)
- **Chip grid removed entirely:** `STARTERS` array + the starters block in `renderEmpty()` + `.tx-starters`/`.tx-starter`/`.tx-starter-icon` CSS deleted — welcome = centered `.tx-empty-title` greeting only (clean like claude.ai; no elements added).
- **Title chevron on no chat:** `header.update()` shares one `noChat = !items.length` flag across `folderBtn.hidden` and `chev.hidden` (`.hdr-title-chev`) — "New chat" shows with dot only until a chat is active, then the dropdown chevron returns.
- **Bumps/verify:** `messages.css?v=14`, `main.js?v=57`; `welcome-header.test.js` reworked (greeting-only block, chevron hidden↔visible with folder); **39/39** + proxy green; live curl confirms zero `tx-starter`/`STARTERS` in served JS/CSS and `chev.hidden = noChat` present.

### 11.5 Full Title Hidden on Welcome (PR #59)
- `header.update()`: `titleBtn.hidden = noChat` replaces the per-chevron flag — the entire `.hdr-title-btn` subtree (`.hdr-dot` status dot, "New chat" label, `.hdr-title-chev`) is hidden on the welcome screen; `folderBtn` shares the same `noChat = !items.length` flag. Header center is empty until a chat is active.
- Bump `main.js?v=58`; test now finds `.hdr-title-btn`/`.hdr-dot`/`.hdr-title-chev` and asserts the button hidden→visible→hidden; **39/39** + proxy green; live curl confirms `titleBtn.hidden = noChat` served.

---

## 12. Single CSS Entry Point (PR #60)

### 12.1 `styles/base.css` — the app's only stylesheet
- `index.html`: the 34 `<link rel="stylesheet">` tags (14 shared + 10 `mobile/*` `media=(max-width:860px)` + 10 `desktop/*` `media=(min-width:861px)`) collapsed into **one** link: `<link rel="stylesheet" href="/gui/styles/base.css?v=1" />` — mirroring `main.js` as the single JS entry.
- `base.css` contains **only** `@import url(...)` rules in exact original cascade order; each import keeps its `?v=` (per-file cache-busting survives the merge); media-scoped imports use CSS media conditions — `@import url("mobile/…") (max-width: 860px)` / `(min-width: 861px)` — semantically identical to the old HTML `media` attributes.
- **Fonts:** `@font-face` lives in `tokens.css` (first import) so font CSS comes with the chain; the three `<link rel="preload" …font…>` hints remain in HTML deliberately — preload is an HTML-only resource hint CSS cannot express (removing them would delay font discovery until tokens.css parses).
- Cascade order note: `@import` must precede all other rules — `base.css` is imports-only by design.

### 12.2 Guard test + verification
- New `css-entry.test.js` **3/3**: (1) index.html has exactly one stylesheet link and it is versioned `base.css`; (2) every `.css` file under `styles/` (except base.css) is `@import`ed, every target exists on disk, no duplicates/orphans; (3) media conditions unchanged (`max-width: 860px` / `min-width: 861px`).
- Full suites: **42/42** (`gui-markdown` 7 + `web-search` 19 + `settings-panel` 3 + `notifications` 3 + `memory-codex` 5 + `welcome-header` 2 + `css-entry` 3) + `proxy.test.js`.
- Live: served `/gui` has **1** stylesheet link; served `base.css` has **34** `@import`s; loop-curl of every import target → all **HTTP 200**.

---

## 13. Plugins: Infinite Scroll + Filter Bottom Sheet (PR #61)

### 13.1 Infinite scroll (`pluginsManager/index.js`)
- Removed the `Show more (N remaining)` button (`.pl-load-more` CSS too). The results list now appends a `.pl-load-sentinel` (1px) whenever `list.length > st.listLimit`.
- Mount-scope `observeListSentinel()` creates an `IntersectionObserver` (`root: scrollEl` = `.pl-scroll`, `rootMargin: 300px 0px`) on that sentinel; on intersect it does `st.listLimit += 40; render()` — each render re-arms the observer on the fresh sentinel, so loading continues until the tail scrolls out of prefetch range. Guarded `typeof IntersectionObserver === 'undefined'` (node tests), disconnected when no sentinel / on `setOpen(false)`.
- `scrollEl` captured at render; existing `listLimit = 40` resets (search, tab change, filter pick) keep paging correct.

### 13.2 Filter bottom sheet (`components/filterSheet.js`, new)
- Toolbar filter icon now sets `st.filterOpen = true` → render appends `renderFilterSheet(...)` (only when browse view + catalog, no subView/detail) — reuses the Add-menu sheet classes `.pl-sheet-backdrop` / `.pl-add-sheet` / `.pl-sheet-handle`.
- Rows exactly like the claude.ai screenshot: **Verified** / **Community** (`role=menuitemradio`, `aria-checked`, active row `.is-active` accent + `.pl-sheet-check` icon). `onPick`: mutually exclusive set, tapping the active row clears both; resets `listLimit` and closes. Backdrop click closes.
- State: removed `category`/`marketplace` (+ `createCustomSelect`/`createSwitchToggle` imports and the whole `.pl-filter-bar` block/CSS incl. `.pl-cselect-filter`); added `communityOnly` — `filteredPlugins` now: `officialOnly → p.verified`, `communityOnly → !p.verified`. `hasFilter`/active-class updated.
- `plugins.css?v=9` (base.css import bumped).

### 13.3 Verification (PR #61)
- New `plugins-ui.test.js` **2/2**: (1) sheet structure — 2 rows in order, active check on Verified, click → `onPick('community')`, backdrop → close; (2) full `mountPluginsManager` with stubbed `fetch` (100 fake connectors, 50 verified): no "Show more"/`pl-load-more` anywhere, Connectors tab → `Connectors (100)` heading + sentinel present, filter sheet opens with exactly Verified/Community, picks yield `Connectors (50)` each, switching Verified↔Community replaces, tapping active clears to 100, filter button gets `.active`, sheet closes after picks.
- Full suites: **44/44** (`gui-markdown` 7 + `web-search` 19 + `settings-panel` 3 + `notifications` 3 + `memory-codex` 5 + `welcome-header` 2 + `css-entry` 3 + `plugins-ui` 2) + `proxy.test.js` + `node --check`.
- Live: served `base.css` → `plugins.css?v=9`; served CSS has `.pl-load-sentinel`/`.is-active` and zero `pl-filter-bar`/`pl-load-more`; served `index.js` has no `Show more` code (comments only); `filterSheet.js` served.


### 13.4 Filter chip in the search bar (PR #62)
- When `st.officialOnly || st.communityOnly`, the toolbar search wrap renders a `.pl-filter-chip` pill (absolute, `left:32px` after the search icon) labeled with the active filter + `ICONS.close` ×; click → clears both filters, `listLimit=40`, render (results auto-restore — filtering itself already applied on sheet pick).
- Post-attach measure (`root.querySelector` after `root.append(shell)`): `searchInput.style.paddingLeft = chip.offsetLeft + width + 8` so typed text flows after the chip (skipped when non-finite / detached — tests no-op).
- CSS: `.pl-filter-chip` / `-x` (pill, `--surface-press`, 11px svg) in `plugins.css?v=10` (base.css import bumped).
- Test additions: no chip unfiltered → pick Community → chip present + labeled + `Connectors (50)` auto-loaded → × clears to `(100)`, chip gone, filter button inactive. **44/44** + proxy.


---

## 14. OpenAI Codex Plugin Support (PR #63)

### 14.1 Research: the two systems are the same design
- **Codex plugins (v0.117+, Mar 2026):** manifest at `.codex-plugin/plugin.json` (only `name` required); component keys `skills`/`mcpServers`/`hooks`/`commands` + conventional defaults (`skills/`, `.mcp.json`, `hooks/hooks.json`); paths must start `./` — **identical to Claude's `RelativePath` (`z.string().startsWith('./')`)**. Marketplaces: `.agents/plugins/marketplace.json` (Codex) or `.claude-plugin/marketplace.json` (legacy/Claude); entry `source` = relative string or `{source:'local'|'url'|'git-subdir'|'npm'}`. Codex already reads Claude manifests natively (`.claude-plugin` in its discovery chain) — the gap was one-directional.
- Claude side (`skye-backend`): `src/utils/plugins/{schemas,pluginLoader,marketplaceManager,validatePlugin,installedPluginsManager}.ts` + `src/services/plugins/pluginOperations.ts` + `src/cli/handlers/plugins.ts`; GUI reader `skye-frontend/plugins-api.js`. Component/manifest schemas already strip unknown keys (zod default) and accept every Codex component shape → **only discovery +2 normalizations were missing**.

### 14.2 Implementation
- **`src/utils/plugins/codexCompat.ts` (new):** `findPluginManifestPath` (claude → codex), `findMarketplaceManifestPath` (claude → `.agents/plugins`), `isPluginManifestDirName`, `CODEX_MANIFEST_DIR`, `CODEX_MARKETPLACE_REL`.
- **Manifest discovery sites patched** (Claude first everywhere): `pluginLoader.ts` ×4 (cache-install candidate chain with preserved legacy error labels via `isCodexManifest`; `createPluginFromPath`; marketplace-entry `hasManifest`; local-copy version probe), `pluginOperations.ts` version probe, `installedPluginsManager.ts` (sync version-reader candidate loop + `dirEntries` includes `.codex-plugin`), `validatePlugin.ts` (file-type dirName, marketplace-root walk-up for `.agents/plugins`, version-check manifest candidates, directory validate flow claude→codex for marketplace+plugin), `cli/handlers/plugins.ts:120`, `zipCacheAdapters.ts` reader candidates, `skye-frontend/plugins-api.js` local-marketplace reader fallback.
- **Marketplace source normalization:** `PluginSourceSchema` wrapped in `z.preprocess` — `{source:'local', path}` → bare `'./path'` (prefix added when missing); `PluginMarketplaceSchema.owner` field = `z.preprocess(v => v ?? {name:'unknown'}, PluginAuthorSchema())` (Codex files have no `owner`). Field-level preprocess keeps the schema a ZodObject so `PluginMarketplaceSchema().extend().strict()` callers still work.
- **Validate (developer tool) strictness:** `CODEX_MANIFEST_FIELDS = {$schema, apps, interface, extensions}` stripped before `PluginManifestSchema().strict()` as targeted warnings (mirrors existing `MARKETPLACE_ONLY_MANIFEST_FIELDS` pattern); marketplace strict parse pre-strips Codex top-level `interface` + entry `policy` with warnings.
- **Not touched:** core loop, prompts, Claude load behavior (unknown keys were already stripped at runtime).

### 14.3 Verification (PR #63)
- **`skye-backend/test/codex-compat.test.mjs` 5/5** — spawns built `dist/main.js` with isolated `HOME`/`CLAUDE_CONFIG_DIR`/`CLAUDE_CODE_PLUGIN_CACHE_DIR` + no-telemetry env, fixtures on disk:
  1. `plugin validate` on codex-only plugin → resolves `.codex-plugin/plugin.json`, exit 0 (Codex keys → warnings not errors);
  2. both-manifests plugin → resolves `.claude-plugin` (priority);
  3. `plugin marketplace add` on codex marketplace (`.agents/plugins/marketplace.json` + `{source:'local',path}` + `policy`/`interface`) → registers, `marketplace list` shows `codex-test-mkt`;
  4. `plugin install demo-codex-plugin@codex-test-mkt` → exit 0, `plugin list` shows it;
  5. claude marketplace+plugin regression → add/install/list unchanged.
- `cd skye-backend && node build.mjs` → `dist/main.js` 25.9 MB (2 pre-existing warnings); `dist/` gitignored; **Render Docker stage 1 rebuilds dist from src** so the layer deploys on merge.
- GUI suites **44/44** + `proxy.test.js`; live server restarted (new `plugins-api.js`) — `/api/plugins/catalog` → 439 plugins, `warnings: []`.

---

## 15. Plugins Categories Section & Separate Page Module (PR #64)

### 15.1 What was built (matches the uploaded claude.ai screenshots)
- **All tab tail → Categories section** (`index.js`, `buildBodyContent` home branch): `Categories` section header + `Show all →` button (`.pl-show-all-btn`) + up to 10 inline icon rows (`.pl-cats-inline` → `.pl-cat-row`) from `st.catalog.categories` (`{name,label,count}` sorted by count, `plugins-api.js` `prettyName` labels). Rows sit after the existing sections and before `.pl-catalog-foot`.
- **Separate module `modules/pluginsManager/components/categoriesPage.js`** (own file, as required): `renderCategoriesPage({categories,onBack,onOpenAdd,onPickCategory})` renders `← Plugins` back, large serif `Categories` title, `.pl-toolbar` Search + Add ▾ (**no filter icon**), `Topic` label, full `.pl-cats-list` of icon+label rows. Search filters rows **locally** (input listener re-renders only the list → focus kept). Exports `renderCategoryRow` + `iconForCategory` (keyword-matched stroke-SVG set + generic tag fallback) reused by the home section.
- **Navigation/state:** `st.categoriesOpen` + `st.category` in state; browse guard `!st.detailPluginId && !st.categoriesOpen`; the page branch appends `renderCategoriesPage(...)` to the panel scroll; `hasSubView()`/`closeTop()` include the page (close order: sheet → detail → categories page); `pickCategory(c)` closes the page, sets `st.category`, resets `tab:'all'`/`showAllSection`/`listLimit`, and re-renders.

### 15.2 Category filter reuses the chip pattern (multi-chip)
- `filteredPlugins()` drops non-matching `p.category` first; `hasFilter` includes `st.category` (home ⇄ results switch works); filter button `active` includes it too.
- Chip block now builds an `activeChips[]` list (category label looked up from `st.catalog.categories`, then Verified/Community) inside one `.pl-filter-chips` container — multiple chips sit side by side in front of the input; each chip's click clears only its own filter (`listLimit=40`, re-render). Post-attach padding measures the **container** (`offsetLeft+offsetWidth+8`).
- CSS: `plugins.css?v=11` (base.css bump) — `.pl-filter-chips` takes over the absolute positioning, `.pl-filter-chip` becomes a flex pill; plus `.pl-cats-page/-back/-title/-toolbar/-topic/-list`, `.pl-cats-inline`, `.pl-cat-row/-ic/-label`.

### 15.3 Tests & verification
- `plugins-ui.test.js` **test 3** covers: home Categories header + Show all + inline rows → click opens `.pl-cats-page` (back/`Topic`/rows `['Development','Design']`/Search/Add, **no** `.pl-icon-btn`) → live search narrows rows → row pick → page closes, `.pl-filter-chip` = `Design`, `Results (50)` → × clears → home `.pl-cats-inline` again. Fixture: `category: i%4<2?'development':'design'` + two `categories` entries.
- DOM stub: `textContent` getter falls back to **tag-stripped `_html`** for innerHTML-only elements (needed for `Show all` label assertions; keeps `chip.textContent === 'Design'` exact).
- GUI suites **45/45** + `proxy.test.js`; `npm install` re-run after workspace reset (`skye-frontend` + `skye-backend --legacy-peer-deps`), `node build.mjs` → `dist/main.js` 25.9 MB; server restarted → live `/api/plugins/catalog` = 439 plugins / **14 categories** (Development, Productivity, Database, Monitoring, Security, Design, Deployment, Finance, …).

---

## 16. Categories Page Sticky Header (PR #65)

- `categoriesPage.js` wraps back link + title + toolbar in `div.pl-cats-sticky.pl-sticky-top`; `Topic` + rows moved into `div.pl-cats-body`. Reuses the browse view's sticky machinery — `.pl-sticky-top` (sticky top:0, `var(--bg)`, z-index 20, transparent→`var(--rule)` border) and the existing `scroll` listener that toggles `is-scrolled` past 6px, plus the render-time restore.
- CSS split so the pinned block's background covers the gutters: `.pl-cats-page` padding → 0; `.pl-cats-sticky { padding: 6px 14px 10px }`; `.pl-cats-body { padding: 14px 14px 30px }`; title margin `0 0 18px`, back link margin-top removed, toolbar margin-bottom 0 (gap recreated by body padding-top so the stuck band stays tight). `base.css` → `plugins.css?v=12`.
- Verified: GUI suites **45/45** (new assertions: wrapper present, carries `pl-sticky-top`, contains back/title/toolbar); live server serves the module + v12 CSS; catalog API 439/14 (environment reinstalled after branch reset: `skye-frontend npm install`, `skye-backend --legacy-peer-deps` + `node build.mjs` → dist 25.9 MB).

---

## 17. Skye Rebrand (multi-phase, PR #66+)

### 17.1 Naming dictionary (locked)
| Original | Ours | Rule |
|---|---|---|
| Claude (the assistant) | **Skye** | assistant-addressing UI + narrative |
| Claude Code (the CLI/agent) | **Skye Agent** | identity strings, persona, logs |
| Anthropic (the company) | **Cactus** | narrative/company mentions only |
| `claude-*` model IDs, `ANTHROPIC_*` env/keys/URLs, `api.anthropic.com` | **keep** | functional plumbing, never narrative |
| `CLAUDE.md` → **SKYE.md** (Phase B2, dual-read fallback), `.claude-plugin/`, `claude-plugins-official`, `getClaudeCodeUserAgent`, `claude-code-main.zip`, `~/.claude.json` | **keep standard/artifact names** | interop + mimicry, invisible |

### 17.2 Phase plan (6 PRs: A → B → B2 → C → E → D)
- **A (PR #66, shipped):** brand surface — all visible chrome strings, engine label `skye-agent-dist`, README + `Copyright © 2026 Cactus` footer. No Anthropic copyrights existed; third-party notices (Fira Code, js vectors) kept.
- **B (PR #67, shipped):** persona prompts (`system.ts` DEFAULT_PREFIX → "You are Skye Agent, Cactus's official CLI for Skye"), product-copy strips (ccshare / `#claude-code-feedback` Slack / claude.ai-code availability blurb), skills catalog copy, engine TUI product strings + all built-in sub-agent personas + hook-eval prompts. External names kept: Claude API, Anthropic SDK, Claude Agent SDK, doc/action URLs.
- **B2 (PR #68, shipped):** **SKYE.md** primary + dual-read CLAUDE.md fallback (loaders `config.ts`/`claudemd.ts`, classifier, hooks, settings, doctor), generator body+filename, `Memory (SKYE.md)` label, memory mapping + tests. Own PR (loader entanglement: 63 engine + 10 skye-frontend files).
- **C (PR #69, shipped):** logs/errors/dialog/comment sweep across engine + skye-frontend (plan-named `update.ts`/`mcp.tsx` no longer exist — sweep ran over every file with hits: 393 changed); `claude.ai style` → `Skye-style` design comments; external/interop keeps enumerated in §17.6.
- **E (PR #70, shipped):** top-level dirs renamed to **`skye-backend`** (engine) and **`skye-frontend`** (web) via `git mv` + full reference repoint (Dockerfile, render.yaml, server spawn, tests, `.gitignore`, docs). Render **service name kept** to preserve the deploy URL; package name `claude-code-cli-web` kept; audit gate = exactly those two protects.
- **D (PR #70, shipped):** identifier sweep — tokens `ClaudeCode`→`Skye`, `claudeCode`→`skye`, `ClaudeInChrome`→`SkyeInChrome` (+lowercase), `ClaudeForChrome`→`SkyeForChrome`; binary display `program.name('claude')`→`'skye'` + usage strings (`skye ssh/auth/mcp/--remote//logout`); teleport branch prefix `claude/`→`skye/`;8 files/dirs renamed (`skyeHints`, `skyeGuideAgent`, `SkyeHint/`, `utils/skyeInChrome/`, `SkyeInChromeOnboarding`, skill file,2 hooks). Interop keeps: MDM/registry/winget `ClaudeCode` paths, `getClaudeCodeUserAgent`, persisted config keys, wire `ClaudeCodeInternalEvent`, theme tokens, tmux/alias plumbing, `/home/claude`, `claude.ai`/`.claude`/model IDs.
- Logo: parked (abstract spark placeholder until a Skye/Cactus mark is designed). Package names: kept.

### 17.3 Phase A verification notes
- Replacement executed as an audited table (68 rules with expected counts, fail-loud) + broad residual gate; deferred hits confirmed = skills.js (B) + generated CLAUDE.md (B2) only.
- Suites **45/45** + `proxy.test.js` (real-dist E2E); live checks: both `<title>Skye</title>`, sidebar `<span>Skye</span>`, composer `Message Skye Agent…` ×3, `Welcome to Skye`, zero `Claude Code` in served `app.js`, banner `Skye web interface listening`.
- Environment restored post branch-switch (skye-frontend + skye-backend `--legacy-peer-deps` installs, `node build.mjs` → 25.9 MB).

### 17.4 Phase B verification notes (PR #67)
- 28 audited replacements (fail-loud counts) across `system.ts`, `prompts.ts`, `coordinatorMode.ts`, `autoMode.ts`, `mcp.tsx`, 6 built-in agent personas, `execPromptHook.ts`, `execAgentHook.ts`, `undercover.ts`, `skills.js`.
- Escaping lessons: file bytes for `prompts.ts:452` are single-backslash `\n`; `autoMode` quotes are plain `"` — verify with python `repr()` before writing replacement tables.
- Bundle gates after `node build.mjs`: `official CLI for Claude` → **0**, `You are Skye Agent` present, `hook in Skye Agent` present.
- Suites: GUI **45/45**, proxy incl. real-dist E2E, Codex E2E **5/5**; live `/api/skills` shows `Skye in Chrome` + `Skye Agent harness`, `Claude API` kept as external name.
- Deferred on purpose: 393 `Claude Code` hits in 189 engine files = Phase C (errors/settings descriptions/validate warnings/logs/comments) + D (identifiers) + keeps (github-app action refs, MACRO package URLs, keychain service strings).

### 17.5 Phase B2 verification notes (PR #68)
- Engine: new `utils/memoryPaths.ts` (`MEMORY_FILE_CANDIDATES = SKYE.md → CLAUDE.md → AGENTS.md`, local variants, `resolveExistingMemoryPath()`); reads wrapped at claudemd loader sites (project/dot-claude/local + Managed/User), settings-sync reads (writes keep SKYE), onboarding, `MemoryFileSelector`; `getMemoryPath` returns SKYE names (write semantics); `isMemoryFile` accepts all five names; write-telemetry triggers match `\b(SKYE|CLAUDE|AGENTS)(\.local)?\.md$`.
- Model-facing prompts retargeted: `/init` (old+new prompt, descriptions — Claude Code→Skye Agent, claude.ai label stripped, `CLAUDE.md`→`SKYE.md`, bare Claude→Skye), `remember` skill, insights, verification + guide agents; behavior strings (yolo/hooks/settings describe/doctor/banner/tips/suggestions) → SKYE.md.
- skye-frontend: server dual-reads (`hasClaudeMd`, `/api/init` exists), generator `# SKYE.md` + Skye Agent guidance, fileMatch + intent regex accept skye.md, `/api/tool/write` guard allows SKYE.md + CLAUDE.md; app.js /init steps write SKYE.md; memory module `MEMORY_FILE='SKYE.md'` + `LEGACY_MEMORY_FILE` + client `readMemoryFile()` fallback (6 read sites), writes always SKYE.
- Tests: `memory-codex` retargeted (5→**6** with new legacy-fallback case: SKYE missing + CLAUDE present → dialog reads legacy, saves SKYE.md with content preserved); `settings-panel` label `Memory (SKYE.md)`.
- Verification: engine build + esbuild parse of 16 touched files, GUI **46/46**, proxy real-dist E2E, Codex E2E **5/5**, live curls (fallback read, dual save, write guard, `/api/init` header).
- Kept deliberately: `CLAUDE_*` env, `.claude/` dirs, sync-key `projects/<id>/CLAUDE.local.md`, `AGENTS.md` mapping primary now SKYE, comment-only mentions → Phase C.

### 17.6 Phase C verification notes (PR #69)
- Sweep engine: audited rule script (style-first → literal protects [models/plans/accounts/`claude.ai`/API-SDK/keychain/path/archive] → `Claude Code`→`Skye Agent` → `\bClaude\b`→`Skye` → surgical `Anthropic` phrase table [11 phrases] → restore); `github-app.ts` skipped wholesale.
- Counts: style 16, Claude Code 400, bare Claude 584, Anthropic 23; **393 files changed** (983+/983−); 115 files all-keep (Anthropic API/SDK types, marketplace, accounts, claude.ai, models).
- Post-gates: remaining `Claude Code` = exactly 15 keep lines (github-app 10, keychain 3, native-host path 1, archive 1); forbidden artifacts (`Skye API/SDK/Opus/account/Code/.ai`, `Cactus API/SDK/account`, style leftovers) = 0; `Skye + Capitalized` bigram audit → all adjudicated (Agent/Chrome/Slack/Git/Web/Milk/Got/Desktop/Chat = ours or Phase-A precedent).
- Restores after first pass: `Claude AI` service refs ×6, `Claude Enterprise/Team` plan labels, URL-bound `Claude GitHub app` error + review comment, `Claude model family` fact sentence; kept Phase-A-shipped `Set up Skye GitHub Actions` / `Install the Skye Slack app` (data.js) and aligned the engine command descriptions to them.
- Suites: GUI **46/46**, proxy real-dist E2E, Codex E2E **5/5**; bundle gates `official CLI for Claude`=0; live curls: served JS 0 `Claude Code`, `/api/init` `guidance to Skye Agent`, banner `Skye web interface listening`.

### 17.7 Skye rename + E/D verification notes (PR #70)
- **Skye sweep:** three rule classes — `Skew`→`Skye` (1,228 exact), `SKEW`→`SKYE` (200), targeted lowercase (`skye-agent-dist`×7, intent `(?:skye|claude)`, `skye.md`, plan text, simulator prompt, `claude-web-config`→`skye-web-config`); post-gate `Skew|SKEW`=0 and lowercase remainder = exactly the3 `clock skew`/`skews` verb lines.
- **E:** `git mv` both dirs (node_modules/dist travel along), reference sweep187+135 across41 files with2 protects (`name: clew-code` in render.yaml, `claude-code-cli-web` in package files); gate shows only those4 lines.
- **D:** fail-loud token table with literal protects (`getClaudeCodeUserAgent`,3 persisted config keys, `ClaudeCodeInternalEvent`) + lookbehind protect `(?<=[/\.])ClaudeCode` for paths/registry/winget (10 hits); phrase table for binary usage (106 hits incl. `claude mcp`×24, `claude --`×32, `claude ssh`×17); teleport.tsx file-scoped `claude/`→`skye/` (6, guarded against `.claude/`);8 `git mv` renames with import paths rewritten by the same tokens. One over-protect miss caught by gate (`REPL.tsx` `SkyeHint` import) and fixed.
- Remaining standalone `claude` eyeballed = keeps only: intent regex, theme palette keys, tmux socket/registry, shell aliases, `/home/claude`, `.claude`-dir matcher.
- Suites: GUI **46/46**, proxy real-dist E2E, Codex E2E **5/5**; bundle `official CLI for Claude`=0, `You are Skye Agent`×3; live banner `Skye web interface listening`, served JS0 `Skew`/0 `Claude Code`, `/api/init` `# SKYE.md`.

### 17.8 Brand color system notes (PR #71)
- **Palette:** Skye Blue `#4C9AFF` (accent/fill/send/focus), deep `#1A63C7` (light-mode links/accent text, AA), Midnight `#0E1A2F` (dark bg + button text), Sand `#F6EFE3` (dark-mode fg), Dune `#C9BBA3` (strong rules), Cactus `#2F7D5B` (light ok), Bloom `#F27B5B` (`--bloom`: header busy + mini-browser loading dots only).
- **Structure kept:** every existing `--*` token name unchanged (components untouched at runtime); `base.css` import count unchanged (9 version bumps only); theme system still applies live from `data.js` (`applyTheme` = CSS-var passthrough) — no-reload rule intact.
- **Per-mode values:** dark bg `#0E1A2F`/surface `#14233D`/fg `#F6EFE3`; light bg `#FBF8F3`/surface `#FFFFFF`/fg `#0E1A2F`; hover asymmetry (light `#3B87EB`, dark `#6AAEFF`) is the reviewed fix; `--accent-fg` = Midnight and only ever pairs with blue `--accent-fill` (verified all8 call sites).
- **Sync map:** `data.js` ↔ `theme.ts` (6 themes: dark/daltonized bright `rgb(76,154,255)`+shimmer `rgb(125,182,255)`, light/daltonized deep `rgb(26,99,199)`, ANSI `blueBright`/`#1a63c7`/`#4c9aff`); `styles.css` defaults; `live.css` + `live.js` xterm; `heatmap.ts` `skyeBlue`; metas in both `index.html`s + `prefs.js` runtime updater.
- **Verification:** build (2 warnings); GUI **46/46** incl. css-entry drift guard; proxy real-dist E2E; Codex **5/5**; residual gate 0 over `skye-frontend/public` + `skye-backend/src`; live curls confirm served tokens/data/metas.

