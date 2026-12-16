# Clew Code — Modular Chat GUI Scaffolding

A zero-build, native ES-module chat interface for **Claude Code** (`clew-code/dist/main.js`), served directly by `cli-web/server.js` alongside the raw PTY terminal (`/`) on the same port and origin.

> **Design System:** Flat `#0c0c0e` Anthropic palette, self-hosted fonts (`/vendor/fonts/{inter,newsreader,jetbrains-mono}-latin.woff2`), custom ARIA menus (zero native `<select>` elements), and mobile-first responsive layout.

---

## Live Routes

- **GUI Chat:** `/gui/` (also reachable from the **Chat** tab in the CLI header)
- **Raw Terminal CLI:** `/` (full `xterm.js` PTY with 100% Ink TUI parity)
- **WebSocket transport:** `/ws/stdio` (`--input-format stream-json --output-format stream-json --include-partial-messages --permission-prompt-tool stdio`)

---

## Module Architecture

Every concern lives in its own small, focused file — no giant monoliths and no bundler required.

```text
cli-web/public/gui/
├── README.md                    # This guide: module contracts & CLI-to-GUI event map
├── index.html                   # Minimal semantic shell + ES module entrypoint
├── styles/
│   ├── tokens.css               # Design tokens (#0c0c0e palette, typography, reset)
│   ├── layout.css               # App shell, header, collapsible sidebar/drawer, pane grid
│   ├── messages.css             # User/assistant messages, streaming cursor, thinking card
│   ├── cards.css                # Tool-call cards, diffs/results, permission & result bars
│   └── controls.css             # Composer, custom ARIA selects, settings drawer, Buddy pill
└── js/
    ├── main.js                  # Entry point: instantiates store, transport, and UI modules
    ├── state/
    │   ├── prefs.js             # Shared localStorage prefs (`claude-cli-web-prefs-v1`)
    │   └── store.js             # Pub/sub session state (messages, tools, status, usage, buddy)
    ├── protocol/
    │   ├── mapper.js            # Translates raw Claude Code stream-json -> store mutations
    │   └── transport.js         # /ws/stdio WebSocket client (send, allow/deny, stop, reconnect)
    ├── components/
    │   ├── header.js            # Top bar (status dot, model, mode, Drawer/CLI/Settings/New)
    │   ├── sidebar.js           # Session map (info, active tools, usage/cost, event legend)
    │   ├── transcript.js        # Scrollable conversation renderer + smart auto-scroll
    │   ├── markdown.js          # Safe zero-dep markdown renderer (code, bold, lists, links)
    │   ├── thinking-card.js     # Collapsible live thinking/thoughts block
    │   ├── tool-card.js         # Structured tool_use + tool_result card with JSON inspector
    │   ├── permission-card.js   # Interactive Allow / Deny prompt wired to control_response
    │   ├── composer.js          # Auto-growing Anthropic-style prompt composer + Send/Stop
    │   ├── buddy-badge.js       # Compact Buddy pill synced with /api/buddy & turn reactions
    │   └── custom-select.js     # Reusable flat ARIA listbox menu (zero native <select>)
    └── views/
        └── settings-panel.js    # In-GUI Settings drawer (Provider, API key, Effort, Mode)
```

---

## CLI → GUI Event Mapping (`js/protocol/mapper.js`)

| Claude Code Event (`stream-json`) | Store Mutation | Rendered Component |
| --- | --- | --- |
| Server `meta` (WS open) | `setMeta(...)` | `header.js`, `sidebar.js` |
| `system` (`subtype: "init"`) | `setSessionInit({ model, cwd, tools, permissionMode, sessionId })` | `header.js`, `sidebar.js` |
| `stream_event` → `content_block_start` (`thinking`) | `startThinkingBlock(...)` | `thinking-card.js` |
| `stream_event` → `content_block_delta` (`thinking_delta`) | `appendThinking(...)` | `thinking-card.js` |
| `stream_event` → `content_block_start/delta` (`text`) | `appendText(...)` | `transcript.js` + `markdown.js` |
| `stream_event` → `content_block_start/delta` (`tool_use`, `input_json_delta`) | `startToolUse(...)` / `appendToolInput(...)` | `tool-card.js` |
| `assistant` (final block snapshot) | Reconciles blocks by index/id (prevents duplicate rendering) | `thinking-card.js`, `tool-card.js`, `markdown.js` |
| `user` (`tool_result`) | `attachToolResult(tool_use_id, content, is_error)` | `tool-card.js` |
| `control_request` (`can_use_tool`) | `addPermissionRequest(...)` | `permission-card.js` (`control_response`) |
| `result` (`success` / `error`) | `finishTurn({ durationMs, costUsd, usage, isError })` | `sidebar.js`, `transcript.js`, `buddy-badge.js` |
| `stderr` / `error` / `exit` | `pushSystemNotice(...)`, `setConnectionState(...)` | `transcript.js`, `header.js` |

### Outgoing Client → CLI Messages

- **Send user prompt:**
  ```json
  {
    "type": "user",
    "message": { "role": "user", "content": "..." },
    "parent_tool_use_id": null,
    "session_id": ""
  }
  ```
- **Approve / deny tool permission (`control_response`):**
  ```json
  {
    "type": "control_response",
    "response": {
      "subtype": "success",
      "request_id": "<request_id>",
      "response": { "behavior": "allow", "updatedInput": {} }
    }
  }
  ```
- **Interrupt current turn:** `{ "type": "signal", "signal": "SIGINT" }`

---

## Shared Configuration & State

The GUI shares the exact same `localStorage` preferences key (`claude-cli-web-prefs-v1`) and server API endpoints as the raw CLI (`/`):

- `GET /api/providers` — provider list & key status (no raw keys returned)
- `POST /api/providers/key` / `DELETE /api/providers/key` — in-memory runtime API key store
- `POST /api/providers/test` — live upstream reachability & latency probe
- `GET /api/buddy` — reads the active companion soul (`name`, `personality`, `muted`) from the isolated `.claude.json`

---

## Module Contracts (How to Extend Safely)

1. **Adding a specialized tool renderer (e.g. colored `Edit` diff or file preview):**
   Add a small formatter module under `js/components/tools/` and call it from `tool-card.js` based on `block.name`.
2. **Adding a new provider (e.g. Groq, Google Gemini):**
   Register it under `cli-web/proxy/providers/` on the server and add the matching option entry in `js/views/settings-panel.js` (or replace the static options list with `fetchProviders()`).
3. **Adding slash commands in the composer:**
   Intercept local GUI commands (e.g. `/new`, `/cli`, `/settings`, `/clear`) in `main.js` before calling `transport.sendUserMessage(...)`.

---

## Current Scaffolding Scope vs Next Steps

**Included in this scaffold:**
- Full responsive chat layout with collapsible session/event-map sidebar
- Live `/ws/stdio` connection to real `clew-code/dist/main.js` (supporting Anthropic & NVIDIA NIM proxy)
- Streaming assistant markdown, collapsible thinking blocks, live tool-use/result cards with JSON inspection, Allow/Deny permission card wiring, turn cost/duration/usage summary, compact Buddy badge, and in-GUI Settings drawer

**Natural next iterations:**
- Side-by-side / inline unified diff viewer for `Edit` and `Write` tool cards
- Slash-command autocomplete popover inside the composer
- Persistent session list & resume support (`--resume`)
- File-tree drawer and inline image attachment previews
