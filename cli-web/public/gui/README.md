# Clew Code — Modular Chat GUI

A zero-build, native ES-module chat interface for **Claude Code** (`clew-code/dist/main.js`), served directly by `cli-web/server.js` alongside the raw PTY terminal (`/`) on the same port and origin.

> **Design System:** Exact Anthropic warm palette — **Dark** (`#141413` warm obsidian) and **Light** (`#faf9f5` milk white), plus **System** auto-switching — terracotta accent (`#d97757` / `#c6613f`), self-hosted fonts (`/vendor/fonts/{inter,newsreader,jetbrains-mono}-latin.woff2`), custom ARIA menus, and mobile-first responsive layout.

---

## Live Routes

- **GUI Chat:** `/gui/` (linked from the **Chat** tab in `/` header)
- **Raw Terminal CLI:** `/` (full `xterm.js` PTY with 100% Ink TUI parity)
- **WebSocket transport:** `/ws/stdio` (`--input-format stream-json --output-format stream-json --include-partial-messages --permission-prompt-tool stdio`)

---

## Module Architecture

```text
cli-web/public/gui/
├── README.md                    # Architecture, theme tokens & CLI→GUI event map
├── index.html                   # Minimal shell + flash-free theme boot script
├── styles/
│   ├── tokens.css               # Dark (#141413) & Light (#faf9f5 milk white) tokens + fonts
│   ├── layout.css               # Minimal 3-slot header, title popover, chat pane
│   ├── sidebar.css              # Full-height drawer: brand, actions, grouped chats, footer
│   ├── messages.css             # User pill, Claude Code header, Worked/Thought rails, prose
│   ├── cards.css                # Semantic tool-call rows, Allow/Deny card, inspector modal
│   └── controls.css             # Floating rounded composer, theme segmented picker, Settings
└── js/
    ├── main.js                  # Entry point: theme, chat persistence, UI & transport wiring
    ├── state/
    │   ├── prefs.js             # Shared prefs (`claude-cli-web-prefs-v1`) + applyTheme()
    │   ├── sessions.js          # localStorage chat history (Today/Yesterday/Earlier, search)
    │   └── store.js             # Pub/sub session state (timeline, turns, tools, usage, buddy)
    ├── protocol/
    │   ├── mapper.js            # Claude Code stream-json → store (tracks Worked/Thought ms)
    │   └── transport.js         # /ws/stdio WebSocket client (prompt, allow/deny, SIGINT)
    ├── components/
    │   ├── icons.js             # Crisp stroke SVG icon library
    │   ├── spinner-verbs.js     # Exact 187 Claude Code spinner verbs & glyph frames
    │   ├── header.js            # [sidebar-open] [Chat Title ▾] [folder]
    │   ├── sidebar.js           # Brand, New chat, Search, Tools & map, grouped Chats, Settings
    │   ├── inspector.js         # Workspace & Tools modal (session info, usage, tools, map)
    │   ├── transcript.js        # Editorial flow + Worked for Xs rail + Edit/Copy actions
    │   ├── markdown.js          # Zero-dep safe markdown + copyable 10-line scrollable code blocks
    │   ├── syntax.js            # Zero-dep single-pass syntax highlighter (theme-aware tokens)
    │   ├── thinking-card.js     # Collapsible "Thought for Xs" block with lightbulb + rail
    │   ├── tool-card.js         # Mapped verbs (Reading…/Read, Writing…/Wrote, …) + JSON
    │   ├── diff-view.js         # LCS line-by-line diff viewer with +/- stats
    │   ├── permission-card.js   # Dynamic can_use_tool card (diffs, suggestions, amend, deny)
    │   ├── composer.js          # Floating rounded composer (+, model pill ▾, ↑ send / ■ stop)
    │   ├── buddy-badge.js       # Compact Buddy micro-strip synced with /api/buddy
    │   └── custom-select.js     # Flat ARIA listbox menu (document click-outside / Escape)
    └── views/
        └── settings-panel.js    # Theme (Light/Dark/System), Provider, Effort, Mode, API key
```

---

## CLI → GUI Event Mapping (`js/protocol/mapper.js`)

| Claude Code Event (`stream-json`) | Rendered Component |
| --- | --- |
| `system` (`subtype: "init"`) | Header title menu + `inspector.js` (model, cwd, tools) |
| `thinking_delta` / `content_block_stop` | `thinking-card.js` (`Thought for Xs ▾` inside `Worked for Xs`) |
| `tool_use` / `tool_result` | `tool-card.js` (`Read`, `Wrote`, `Edited`, `Ran`, `Searched`, `Fetched`) |
| `control_request` (`can_use_tool`) | `permission-card.js` (Allow / Deny → `control_response`) |
| `text_delta` / `assistant` | `transcript.js` + `markdown.js` (copyable fenced code blocks) |
| `result` (`success` / `error`) | Collapses `Worked for Xs`, records tokens/cost, triggers chat save & Buddy quip |
| `GET /api/buddy` | `buddy-badge.js` + sidebar footer |

---

## Shared Endpoints & Storage

- `localStorage` prefs key: `claude-cli-web-prefs-v1` (shared with `/`, adds `theme`: `'dark' | 'light' | 'system'`)
- `localStorage` chat history key: `claude-cli-web-sessions-v1` (up to 40 conversations, auto-titled)
- Server APIs: `GET /api/providers`, `POST/DELETE /api/providers/key`, `POST /api/providers/test`, `GET /api/buddy`
