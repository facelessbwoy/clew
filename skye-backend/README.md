# skye-backend

Local build harness for running Anthropic's Claude Code CLI (`src/`) on Node.js 22 as a single self-contained ESM bundle (`dist/main.js`), paired with the mobile-first web terminal & multi-provider proxy in [`../skye-frontend/`](../skye-frontend/).

> **Scope & Credits:** `src/` holds the archived Claude Code TypeScript source (originally discovered by [Chaofan Shou](https://x.com/Fried_rice/status/2038894956459290963) in npm sourcemaps). All original source files in `src/` remain property of **Anthropic PBC** and are left **unmodified**; every local compatibility patch, feature flag override, and companion shim lives in `build.mjs` and `stubs/`. This is not an official Anthropic product.

---

## How It Works

```text
skye-backend/src/ (unmodified TypeScript/TSX)
        │
        ▼  node build.mjs (esbuild + local stubs + feature DCE)
skye-backend/dist/main.js  (25.9 MB self-contained ESM, zero runtime deps)
        │
        ▼  spawned per session via skye-frontend/pty_bridge.py
skye-frontend/server.js  (Web UI + WebSocket PTY + in-process /proxy/* bridge)
```

Key design choices in `build.mjs`:
- **Self-contained bundle:** `bundle: true`, `platform: 'node'`, `target: 'node22'`, `format: 'esm'` with a `createRequire(import.meta.url)` banner. Stage 2 of the root `Dockerfile` ships only `dist/main.js` — no `skye-backend/node_modules` needed at runtime.
- **Zero edits to `src/`:** All telemetry/analytics/internal SDKs are stubbed via `STUB_PACKAGES`, `STUB_SRC_PATTERNS`, and `NAMED_STUBS`, and runtime shims are applied inside esbuild's `onLoad` hook.
- **Real syntax highlighting & diffs (`color-diff-napi`):** Routes `color-diff-napi` to the built-in pure-TS implementation at `src/native-ts/color-diff/index.ts`, adapts `highlight.js` `11.x` (`result._emitter`), and memoizes `highlightLine()` (600-entry bounded cache) so Ink redraws stay fast.
- **Feature flags & Buddy:** All `feature('FLAG')` calls are dead-code eliminated to `false` except those in `ENABLED_FEATURES` (`BUDDY`). The missing `/buddy` command and post-turn reaction observer are implemented in `stubs/buddy-command.js` and `stubs/buddy-observer.js`.
- **Commander compatibility:** Rewrites `-d2e, --debug-to-stderr` to `--debug-to-stderr` in `onLoad` for `commander >= 13`.

---

## Directory Layout

```text
skye-backend/
├── build.mjs                # esbuild bundler, stubs, feature DCE, and onLoad shims
├── package.json             # Build scripts & runtime deps bundled into dist/main.js
├── tsconfig.json            # TypeScript configuration
├── stubs/
│   ├── bun-bundle.js        # Shim for bun:bundle
│   ├── noop.js              # Generic Proxy stub for unused internal/telemetry modules
│   ├── buddy-command.js     # /buddy slash command (card, pet, name, say, reroll, mute)
│   └── buddy-observer.js    # Zero-API-cost post-turn companion quips (<= 23 chars)
├── src/                     # Unmodified Claude Code source (1,900+ files)
│   ├── entrypoints/cli.tsx  # Bundle entry point
│   ├── buddy/               # Companion sprite, types, PRNG roller, speech bubble
│   ├── native-ts/           # Pure-TS ports (color-diff, file-index, yoga-layout)
│   ├── components/          # Ink TUI components
│   ├── tools/               # File, Bash, Search, Web, Notebook, MCP tools
│   └── services/            # API client, MCP, hooks, memory
└── dist/
    └── main.js              # Generated bundle (gitignored)
```

---

## Prerequisites

- **Node.js 22+**
- **Python 3** (required only when running via `skye-frontend/pty_bridge.py`)
- **Git**

---

## Build & Run Locally

### 1. Build `skye-backend/dist/main.js`

```bash
cd skye-backend
npm ci --no-audit --no-fund --legacy-peer-deps
npm run build
```

Run standalone (with your own Anthropic API key):

```bash
ANTHROPIC_API_KEY="sk-ant-..." node dist/main.js
```

### 2. Run with the Web UI & NVIDIA NIM Proxy (`skye-frontend/`)

From the repo root:

```bash
cd skye-frontend
npm ci --no-audit --no-fund
CLEW_ACCESS_PASSWORD="your-password" node server.js
```

Open `http://localhost:3000`, enter any username (e.g. `clew`) plus `CLEW_ACCESS_PASSWORD`, then open **Settings** (gear icon) to choose a provider:
- **Anthropic:** uses `ANTHROPIC_API_KEY` (or a key saved in Settings).
- **NVIDIA NIM:** routes through the in-process loopback-only proxy at `/proxy/nim` targeting `nvidia/nemotron-3.5-super-vl-120b-a12b` (uses `NVIDIA_API_KEY` or an in-memory key saved in Settings).

Tap **Test**, then **Apply & restart CLI**.

### 3. Tests

```bash
# Proxy unit, security, SSE, tool-call, retry, and real dist/main.js E2E test
node skye-frontend/proxy/test/proxy.test.js
```

---

## Buddy Companion

Buddy (`feature('BUDDY')`) is enabled out of the box. When launched through `skye-frontend/`, a default companion (`Pip`) is auto-seeded in the isolated `.claude.json` config if none exists yet.

- **On mobile (`< 100` cols):** renders as a compact one-line face + name (or quip / heart). Idle animation ticks are paused on narrow screens to avoid wasted re-renders.
- **On desktop (`>= 100` cols):** renders as a full animated multi-line ASCII sprite with blinking, fidgeting, floating hearts, and speech bubbles.

Slash commands:

| Command | Action |
| --- | --- |
| `/buddy` | Show companion card (sprite, rarity, species, hat, eyes, stats); hatches one if missing |
| `/buddy pet` | Trigger floating heart burst and a happy quip |
| `/buddy name <name>` | Rename your companion |
| `/buddy say <text>` | Make your buddy speak in a bubble |
| `/buddy reroll` | Hatch a new buddy with fresh species, rarity, hat, eyes, stats, and personality |
| `/buddy mute` / `/buddy unmute` | Hide or restore your companion |
| `/buddy help` | Show subcommand list |

---

## Environment Variables (Web Server & Render)

| Variable | Purpose |
| --- | --- |
| `CLEW_ACCESS_PASSWORD` | Enables HTTP Basic Auth across HTTP routes and WebSocket upgrades (`/ws/pty`, `/ws/stdio`). **Always set this on public deployments.** |
| `NVIDIA_API_KEY` | Hosted NVIDIA NIM API key for `/proxy/nim` |
| `ANTHROPIC_API_KEY` | Direct Anthropic API key |
| `NIM_DEFAULT_MODEL` | Optional override (default: `nvidia/nemotron-3.5-super-vl-120b-a12b`) |
| `NIM_UPSTREAM_BASE_URL` | Optional OpenAI-compatible upstream override |
| `PORT` | HTTP listen port (default: `3000`; Render injects `10000`) |

---

## Deployment (Render)

The repo root includes a multi-stage `Dockerfile` and `render.yaml` Blueprint:
1. **Stage 1 (`builder`)** installs `skye-backend/` deps with `--legacy-peer-deps` and compiles `dist/main.js` with `NODE_OPTIONS="--max-old-space-size=1536"`.
2. **Stage 2 (`runtime`)** installs `python3`, `git`, and `ca-certificates`, installs `skye-frontend/` production deps, and copies `dist/main.js` (no `skye-backend/src/` or builder `node_modules`).
3. Health check endpoint: `GET /healthz` (unauthenticated, returns `200 {"ok":true}`).

> **Note on Render Free tier:** The container shares `0.1 vCPU` and `512 MB RAM` between `skye-frontend/server.js` and the spawned `skye-backend/dist/main.js` process. If you still see occasional pauses during large tool outputs or cold starts, upgrading to a paid instance with dedicated CPU/RAM removes container throttling.

---

## Troubleshooting

- **`DNS_PROBE_FINISHED_NXDOMAIN` on `*.onrender.com`:** Some ISP resolvers fail to resolve `*.onrender.com`. Switch Android **Private DNS** (e.g. `1dot1dot1dot1.cloudflare-dns.com` or `dns.google`) or Chrome **Use secure DNS**.
- **`colorFile.render is not a function`:** Fixed in `build.mjs` by routing `color-diff-napi` to `src/native-ts/color-diff/index.ts` and supporting `highlight.js` `11.x` `_emitter`.
- **Adding a new stub or feature flag:** Edit `skye-backend/build.mjs` and `skye-backend/stubs/` rather than modifying files under `skye-backend/src/`, then rebuild with `npm run build`.
- **Keep `skye-backend/src/` untouched:** If you need to override behavior inside an existing `src/` file, apply a narrow, guarded transform in `build.mjs`'s `onLoad` hook.
