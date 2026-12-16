/**
 * Entry point for the modular Claude Code Chat GUI (/gui/).
 * Wires prefs, pub/sub store, /ws/stdio transport, event mapper, and UI components.
 */
import { mountComposer } from './components/composer.js';
import { mountHeader } from './components/header.js';
import { mountSidebar } from './components/sidebar.js';
import { mountTranscript } from './components/transcript.js';
import { createEventMapper } from './protocol/mapper.js';
import { createStdioTransport } from './protocol/transport.js';
import { loadPrefs, savePrefs } from './state/prefs.js';
import { createInitialState, createStore } from './state/store.js';
import { mountSettingsPanel } from './views/settings-panel.js';

let prefs = loadPrefs();
const shell = document.getElementById('gui-shell');
const sidebarEl = document.getElementById('gui-sidebar');
const scrim = document.getElementById('gui-scrim');

const store = createStore(createInitialState(prefs));
const mapper = createEventMapper(store);

const transport = createStdioTransport({
  getPrefs: () => prefs,
  onMessage: (raw) => mapper.handleServerMessage(raw),
  onStateChange: (conn) => store.update((s) => ({ ...s, connection: conn })),
});

function setSidebarOpen(open) {
  store.update((s) => ({ ...s, sidebarOpen: open }));
  shell.classList.toggle('sidebar-open', open);
  sidebarEl.setAttribute('aria-hidden', String(!open));
  scrim.hidden = !open;
}

scrim.addEventListener('click', () => setSidebarOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && store.getState().sidebarOpen && document.getElementById('gui-settings-root').hidden) {
    setSidebarOpen(false);
  }
});

const settingsPanel = mountSettingsPanel(document.getElementById('gui-settings-root'), {
  getPrefs: () => prefs,
  onClose: () => settingsPanel.setOpen(false),
  onApply: (nextPrefs) => {
    prefs = { ...prefs, ...nextPrefs };
    savePrefs(prefs);
    settingsPanel.setOpen(false);
    setSidebarOpen(false);
    store.resetConversation(prefs);
    transport.connect();
  },
});

const header = mountHeader(document.getElementById('gui-header'), {
  onToggleSidebar: () => setSidebarOpen(!store.getState().sidebarOpen),
  onOpenSettings: () => settingsPanel.setOpen(true),
  onNewSession: () => {
    setSidebarOpen(false);
    store.resetConversation(prefs);
    transport.connect();
  },
});

const sidebar = mountSidebar(document.getElementById('gui-sidebar'));

function sendPrompt(text) {
  if (!text) return;
  if (!transport.isOpen()) {
    store.pushItem({ kind: 'notice', level: 'error', text: 'Not connected to /ws/stdio. Tap New to reconnect.' });
    return;
  }
  store.pushItem({ kind: 'user', text });
  store.update((s) => ({ ...s, busy: true }));
  transport.sendUserMessage(text);
}

const transcript = mountTranscript(document.getElementById('gui-transcript'), {
  onStarter: (prompt) => sendPrompt(prompt),
  onToggleBlock: (itemId, blockId) => {
    store.mutateItem(itemId, (item) => ({
      ...item,
      blocks: item.blocks.map((b) => (b.id === blockId ? { ...b, open: !b.open } : b)),
    }));
  },
  onPermissionDecision: (item, allow) => {
    transport.sendPermissionResponse(item.requestId, allow, item.input);
    store.mutateItem(item.id, (cur) => ({ ...cur, resolution: allow ? 'allow' : 'deny' }));
  },
});

const composer = mountComposer(document.getElementById('gui-composer-wrap'), {
  onSend: sendPrompt,
  onStop: () => transport.interrupt(),
});

store.subscribe((state) => {
  header.update(state);
  sidebar.update(state);
  transcript.update(state);
  composer.update(state);
});

// Hydrate Buddy metadata from the server so the pill matches the raw CLI companion
fetch('/api/buddy')
  .then((r) => r.json())
  .then((data) => {
    if (data && data.companion) {
      store.update((s) => ({
        ...s,
        buddy: {
          ...s.buddy,
          name: data.companion.name || 'Pip',
          muted: Boolean(data.muted),
        },
      }));
    }
  })
  .catch(() => {});

// Initial render + connect to real clew-code/dist/main.js over /ws/stdio
sidebarEl.setAttribute('aria-hidden', 'true');
header.update(store.getState());
sidebar.update(store.getState());
transcript.update(store.getState());
composer.update(store.getState());
transport.connect();
