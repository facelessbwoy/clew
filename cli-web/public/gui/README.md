# Claude Code Chat GUI (`/gui/`)

Modular, zero-build ES-module web interface for `clew-code` over `/ws/stdio`.
For the full project history and PR log (**PR #1–#15**), see [`docs/PROGRESS.md`](../../../docs/PROGRESS.md).

## Directory Structure

```text
cli-web/public/gui/
├── README.md                    # Architecture & module overview
├── index.html                   # Shell, flash-free theme boot, media-split CSS links
├── styles/
│   ├── tokens.css               # Dark (#141413) & Light (#faf9f5) tokens + syntax colors
│   ├── layout.css               # Shared header, title popover, shell, transcript container
│   ├── sidebar.css              # Shared drawer visuals (brand, nav, chats, footer)
│   ├── messages.css             # Shared bubbles, rails, thinking verbs, 10-line code blocks
│   ├── cards.css                # Shared tool rows, diffs, permission, AskUser, inspector
│   ├── controls.css             # Shared floating composer, theme picker, Settings modal
│   ├── mobile/                  # Viewport <= 860px (loaded via media="(max-width: 860px)")
│   │   ├── base.css             # Compact paddings, safe-area inset, smaller code font
│   │   ├── sidebar.css          # Full-height slide-over overlay drawer
│   │   └── cards.css            # Touch-sized buttons, stacked AskUser grid, compact diffs
│   └── desktop/                 # Viewport >= 861px (loaded via media="(min-width: 861px)")
│       ├── base.css             # Hidden scrim, roomy transcript width & padding
│       ├── sidebar.css          # Collapsible inline side rail
│       └── cards.css            # 2-column AskUser grid, taller diff pane
└── js/
    ├── main.js                  # Entry point: theme, chat persistence, UI & transport wiring
    ├── state/
    │   ├── prefs.js             # Shared prefs (`claude-cli-web-prefs-v1`) + applyTheme()
    │   ├── sessions.js          # localStorage chat history (Today/Yesterday/Earlier, search)
    │   └── store.js             # Pub/sub session state (timeline, turns, tools, usage, buddy)
    ├── protocol/
    │   ├── mapper.js            # Claude Code stream-json → store (LLM timer, full can_use_tool)
    │   └── transport.js         # Resilient /ws/stdio client (15s keepalive, backoff, queue)
    ├── components/
    │   ├── icons.js             # Stroke SVG icon library
    │   ├── spinner-verbs.js     # Exact 187 Claude Code spinner verbs & glyph frames
    │   ├── header.js            # [sidebar-open] [Chat Title ▾] [folder]
    │   ├── sidebar.js           # Brand, New chat, Search, Tools & map, Chats, Settings
    │   ├── inspector.js         # Workspace & Tools modal (session info, usage, tools, map)
    │   ├── transcript.js        # Interleaved flow, N× file dedupe, trailing >, bottom spinner
    │   ├── markdown.js          # Safe markdown + copyable 10-line scrollable code blocks
    │   ├── syntax.js            # Zero-dep single-pass syntax highlighter
    │   ├── thinking-card.js     # Collapsible "Thought for Xs >" block
    │   ├── tool-card.js         # Tense-aware verbs (Writing… → Wrote) + N× pill + JSON
    │   ├── diff-view.js         # LCS line-by-line unified diff viewer with +/- stats
    │   ├── permission-card.js   # Dynamic can_use_tool card (diffs, suggestions, amend, deny)
    │   ├── ask-user-card.js     # Interactive AskUserQuestion card (tabs, multi, Other, preview)
    │   ├── composer.js          # Floating rounded composer (+, model pill ▾, ↑ send / ■ stop)
    │   ├── buddy-badge.js       # Compact Buddy micro-strip synced with /api/buddy
    │   └── custom-select.js     # Flat ARIA listbox menu (document click-outside / Escape)
    └── views/
        └── settings-panel.js    # Theme (Light/Dark/System), Provider, Effort, Mode, API key
```

## Theme Tokens

- **Dark (`data-theme="dark"`):** `--bg: #141413`, `--sidebar-bg: #181817`, `--surface: #1f1e1d`, `--fg: #faf9f5`, `--accent: #d97757`.
- **Light (`data-theme="light"`, milk white):** `--bg: #faf9f5`, `--sidebar-bg: #f3f2ec`, `--surface: #ffffff`, `--user-bubble: #eeece3`, `--fg: #141413`, `--accent: #c6613f`.
- **System:** Follows `prefers-color-scheme` live.

## Server Endpoints Used

- `GET /api/buddy` — Buddy name, face, and status text.
- `GET /api/providers`, `POST/DELETE /api/providers/key`, `POST /api/providers/test` — Provider config & RAM-only key testing.
- `POST /api/tool/file-raw` — Workspace-scoped, symlink-safe raw file reader (`200 KB` cap) powering live `Write` overwrite diffs.
- `WS /ws/stdio` — Structured `stream-json` bridge with `15s` JSON heartbeat and `ping`/`pong` keepalive.
