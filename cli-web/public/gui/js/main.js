/**
 * Entry point for the modular Claude Code Chat GUI (/gui/).
 * Coordinates theme switching, localStorage chat history, sidebar drawer,
 * folder inspector, header popover, floating composer, and /ws/stdio transport.
 */
import { mountComposer } from './components/composer.js';
import { mountHeader } from './components/header.js';
import { mountInspector } from './components/inspector.js';
import { mountSidebar } from './components/sidebar.js';
import { mountTranscript } from './components/transcript.js';
import { pickSpinnerVerb, SPINNER_FRAMES } from './components/spinner-verbs.js';
import { createEventMapper } from './protocol/mapper.js';
import { createStdioTransport } from './protocol/transport.js';
import { applyTheme, loadPrefs, savePrefs } from './state/prefs.js';
import { deriveTitle, saveSessions, upsertSession } from './state/sessions.js';
import { createInitialState, createStore } from './state/store.js';
import { createMessageQueue } from './state/messageQueue.js';
import { mountSettingsPanel } from './views/settings-panel.js';
import { mountWorkspaceManager } from '../modules/workspaceManager/index.js';

let prefs = loadPrefs();
applyTheme(prefs.theme);

if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (prefs.theme === 'system') applyTheme('system');
  });
}

const shell = document.getElementById('gui-shell');
const sidebarEl = document.getElementById('gui-sidebar');
const scrim = document.getElementById('gui-scrim');
const settingsRoot = document.getElementById('gui-settings-root');
const inspectorRoot = document.getElementById('gui-inspector-root');
const workspaceRoot = document.getElementById('gui-workspace-root');

const store = createStore(createInitialState(prefs));

function persistCurrentChat() {
  const s = store.getState();
  const hasUser = s.items.some((it) => it.kind === 'user');
  if (!hasUser) return;
  const title = s.activeTitle && s.activeTitle !== 'New chat'
    ? s.activeTitle
    : deriveTitle(s.items);
  const record = {
    id: s.activeChatId,
    title,
    updatedAt: Date.now(),
    usage: s.usage,
    items: s.items.filter((it) => it.kind !== 'permission' || it.resolution),
  };
  const nextList = upsertSession(s.sessions, record);
  saveSessions(nextList);
  store.update((cur) => ({ ...cur, activeTitle: title, sessions: nextList }));
}

const messageQueue = createMessageQueue();

function drainQueuedMessages() {
  const cur = store.getState();
  if (cur.busy || cur.connection !== 'live' || !messageQueue.hasItems()) return;
  const drained = messageQueue.drainBatch();
  if (!drained || !drained.combinedText.trim()) return;
  sendPrompt(drained.combinedText);
}

const mapper = createEventMapper(store, {
  getPermissionMode: () => prefs.permissionMode,
  onAutoApprove: (requestId, payload) => {
    transport.sendPermissionResponse(requestId, payload);
  },
  onTurnComplete: (info) => {
    persistCurrentChat();
    if (!info || !info.isError) {
      queueMicrotask(drainQueuedMessages);
    }
  },
});

function setOrchestratorMode(nextMode) {
  if (!nextMode || prefs.permissionMode === nextMode) return;
  prefs = { ...prefs, permissionMode: nextMode };
  savePrefs(prefs);
  store.update((s) => ({
    ...s,
    session: { ...s.session, permissionMode: nextMode },
  }));
  const cliMode = nextMode === 'auto' ? 'acceptEdits' : nextMode;
  transport.setPermissionMode(cliMode);
}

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
  if (e.key !== 'Escape') return;
  if (!workspaceRoot.hidden) {
    workspaceManager.setOpen(false);
    return;
  }
  if (!inspectorRoot.hidden) {
    inspector.setOpen(false);
    return;
  }
  if (settingsRoot.hidden && store.getState().sidebarOpen) {
    setSidebarOpen(false);
  }
});

const workspaceManager = mountWorkspaceManager(workspaceRoot, {
  getState: () => store.getState(),
  onClose: () => workspaceManager.setOpen(false),
});

const inspector = mountInspector(inspectorRoot, {
  getState: () => store.getState(),
  onClose: () => inspector.setOpen(false),
});

const settingsPanel = mountSettingsPanel(settingsRoot, {
  getPrefs: () => prefs,
  onThemePreview: (theme) => {
    prefs = { ...prefs, theme };
    savePrefs(prefs);
    applyTheme(theme);
  },
  onClose: () => settingsPanel.setOpen(false),
  onApply: (nextPrefs) => {
    const connChanged = (
      nextPrefs.provider !== prefs.provider
      || nextPrefs.reasoningEffort !== prefs.reasoningEffort
      || nextPrefs.permissionMode !== prefs.permissionMode
      || nextPrefs.model !== prefs.model
    );
    prefs = { ...prefs, ...nextPrefs };
    savePrefs(prefs);
    applyTheme(prefs.theme);
    settingsPanel.setOpen(false);
    setSidebarOpen(false);
    if (connChanged) {
      persistCurrentChat();
      messageQueue.clear();
      store.resetConversation(prefs);
      transport.connect();
    }
  },
});

function startNewChat() {
  persistCurrentChat();
  messageQueue.clear();
  setSidebarOpen(false);
  store.resetConversation(prefs);
  transport.connect();
}

function renameChat(id, currentTitle) {
  const next = window.prompt('Rename chat', currentTitle || 'New chat');
  if (!next || !next.trim()) return;
  const trimmed = next.trim();
  store.update((s) => {
    const sessions = s.sessions.map((c) => (c.id === id ? { ...c, title: trimmed } : c));
    saveSessions(sessions);
    return {
      ...s,
      sessions,
      activeTitle: s.activeChatId === id ? trimmed : s.activeTitle,
    };
  });
}

function deleteChat(id) {
  store.update((s) => {
    const sessions = s.sessions.filter((c) => c.id !== id);
    saveSessions(sessions);
    return { ...s, sessions };
  });
  if (store.getState().activeChatId === id) {
    messageQueue.clear();
    store.resetConversation(prefs);
    transport.connect();
  }
}

function selectChat(id) {
  const target = store.getState().sessions.find((c) => c.id === id);
  if (!target) return;
  persistCurrentChat();
  messageQueue.clear();
  setSidebarOpen(false);
  store.resetConversation(prefs, target);
  transport.connect();
}

const header = mountHeader(document.getElementById('gui-header'), {
  onToggleSidebar: () => setSidebarOpen(!store.getState().sidebarOpen),
  onOpenInspector: () => workspaceManager.setOpen(true),
  onOpenSettings: () => settingsPanel.setOpen(true),
  onNewSession: startNewChat,
  onRenameActive: () => renameChat(store.getState().activeChatId, store.getState().activeTitle),
});

const sidebar = mountSidebar(sidebarEl, {
  onClose: () => setSidebarOpen(false),
  onNewChat: startNewChat,
  onToggleSearch: () => store.update((s) => ({ ...s, searchOpen: !s.searchOpen, searchQuery: s.searchOpen ? '' : s.searchQuery })),
  onSearchChange: (q) => store.update((s) => ({ ...s, searchQuery: q })),
  onOpenInspector: () => {
    if (window.innerWidth <= 860) setSidebarOpen(false);
    inspector.setOpen(true);
  },
  onOpenSettings: () => {
    if (window.innerWidth <= 860) setSidebarOpen(false);
    settingsPanel.setOpen(true);
  },
  onSelectChat: selectChat,
  onRenameChat: renameChat,
  onDeleteChat: deleteChat,
});

function sendPrompt(text) {
  if (!text) return;
  if (!transport.isOpen()) {
    store.pushItem({ kind: 'notice', level: 'error', text: 'Not connected to /ws/stdio. Open title menu → New chat to reconnect.' });
    return;
  }
  store.pushItem({ kind: 'user', text });
  store.update((s) => ({
    ...s,
    busy: true,
    activeTurnStartedAt: 0, // starts when LLM begins streaming or invoking tools
    thinkingVerb: pickSpinnerVerb(s.thinkingVerb),
    activeTitle: s.activeTitle === 'New chat' ? deriveTitle([{ kind: 'user', text }]) : s.activeTitle,
  }));
  persistCurrentChat();
  transport.sendUserMessage(text);
}

function popQueuedToComposer(currentInput = '') {
  const popped = messageQueue.popAllEditable(currentInput);
  if (popped) composer.setValue(popped.text);
}

const composer = mountComposer(document.getElementById('gui-composer-wrap'), {
  onSend: (text) => {
    if (store.getState().busy) {
      messageQueue.enqueue({ value: text, mode: 'prompt', priority: 'next' });
      return;
    }
    sendPrompt(text);
  },
  onQueue: (text) => {
    messageQueue.enqueue({ value: text, mode: 'prompt', priority: 'next' });
  },
  onStop: () => {
    transport.interrupt();
    // Mirrors REPL.tsx:2166 handleQueuedCommandOnCancel — restore queued drafts to composer.
    popQueuedToComposer(composer.getValue());
  },
  onPopQueue: (currentInput) => popQueuedToComposer(currentInput),
  onRemoveQueued: (id) => messageQueue.removeById(id),
  onPromoteQueued: (id) => messageQueue.promoteToNow(id),
  onChangePermissionMode: setOrchestratorMode,
  onNewChat: startNewChat,
  onOpenInspector: () => inspector.setOpen(true),
  onOpenSettings: () => settingsPanel.setOpen(true),
});

messageQueue.subscribe((items) => composer.setQueue(items));

const transcript = mountTranscript(document.getElementById('gui-transcript'), {
  onStarter: (prompt) => sendPrompt(prompt),
  onEditPrompt: (text) => composer.setValue(text),
  onToggleWorked: (itemId, segKey, currentOpen) => {
    store.mutateItem(itemId, (it) => {
      if (segKey) {
        const prev = it.openGroups || {};
        return { ...it, openGroups: { ...prev, [segKey]: !currentOpen } };
      }
      return { ...it, workedOpen: !it.workedOpen };
    });
  },
  onToggleBlock: (itemId, blockId, subBlockId) => {
    store.mutateItem(itemId, (item) => ({
      ...item,
      blocks: item.blocks.map((b) => {
        if (b.id !== blockId) return b;
        if (subBlockId && Array.isArray(b.subBlocks)) {
          return {
            ...b,
            subBlocks: b.subBlocks.map((sb) => (sb.id === subBlockId ? { ...sb, open: !sb.open } : sb)),
          };
        }
        return { ...b, open: !b.open };
      }),
    }));
  },
  onPermissionDecision: (item, result) => {
    transport.sendPermissionResponse(item.requestId, result);
    store.update((s) => ({
      ...s,
      items: s.items.filter((it) => it.id !== item.id),
    }));
    persistCurrentChat();
  },
});

// Lightweight spinner animation: updates glyphs/elapsed in-place (no full re-render),
// and rotates Claude Code thinking verbs every ~4.5s while a turn is active.
let spinnerFrameTimer = null;
let spinnerVerbTimer = null;
let spinnerFrameIdx = 0;

function syncSpinnerTimers(state) {
  if (state.busy) {
    if (!spinnerFrameTimer) {
      spinnerFrameTimer = setInterval(() => {
        spinnerFrameIdx = (spinnerFrameIdx + 1) % SPINNER_FRAMES.length;
        const ch = SPINNER_FRAMES[spinnerFrameIdx];
        document.querySelectorAll('.spinner-glyph').forEach((el) => { el.textContent = ch; });
        const started = store.getState().activeTurnStartedAt;
        const secs = started ? Math.floor((Date.now() - started) / 1000) : 0;
        const label = secs >= 1 ? `${secs}s` : '';
        document.querySelectorAll('.spinner-elapsed').forEach((el) => { el.textContent = label; });
      }, 120);
    }
    if (!spinnerVerbTimer) {
      spinnerVerbTimer = setInterval(() => {
        const cur = store.getState();
        if (!cur.busy) return;
        const next = pickSpinnerVerb(cur.thinkingVerb);
        store.update((s) => ({ ...s, thinkingVerb: next }));
      }, 4500);
    }
  } else {
    if (spinnerFrameTimer) {
      clearInterval(spinnerFrameTimer);
      spinnerFrameTimer = null;
    }
    if (spinnerVerbTimer) {
      clearInterval(spinnerVerbTimer);
      spinnerVerbTimer = null;
    }
    spinnerFrameIdx = 0;
  }
}

store.subscribe((state) => {
  header.update(state);
  sidebar.update(state);
  transcript.update(state);
  composer.update(state);
  inspector.refresh();
  workspaceManager.refresh();
  syncSpinnerTimers(state);
});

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

sidebarEl.setAttribute('aria-hidden', 'true');
header.update(store.getState());
sidebar.update(store.getState());
transcript.update(store.getState());
composer.update(store.getState());
transport.connect();
