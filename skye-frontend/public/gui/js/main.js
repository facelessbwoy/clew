/**
 * Entry point for the modular Skye Agent Chat GUI (/gui/).
 * Coordinates theme switching, localStorage chat history, sidebar drawer,
 * folder inspector, header popover, floating composer, and /ws/stdio transport.
 */
import { formatAgentDuration } from './components/agent-card.js';
import { mountComposer } from './components/composer.js';
import { findLastTodoBlock } from './components/tool-card.js';
import { mountHeader } from './components/header.js';
import { mountInspector } from './components/inspector.js';
import { promptRename } from './components/rename-modal.js';
import { mountSidebar } from './components/sidebar.js';
import { mountTranscript } from './components/transcript.js';
import { pickSpinnerVerb, SPINNER_FRAMES } from './components/spinner-verbs.js';
import { createEventMapper } from './protocol/mapper.js';
import { createStdioTransport, setRejoinInfoGetter, setResumeIdGetter } from './protocol/transport.js';
import { applyTheme, applyTypography, loadPrefs, savePrefs } from './state/prefs.js';
import {
  deriveTitle,
  loadDraft,
  loadLastActiveChatId,
  loadQueuedMessages,
  loadViewState,
  markLastActiveChat,
  saveDraft,
  saveQueuedMessages,
  saveSessions,
  saveViewState,
  upsertSession,
} from './state/sessions.js';
import { createInitialState, createStore } from './state/store.js';
import { createMessageQueue } from './state/messageQueue.js';
import { mountSettingsPanel } from './views/settings-panel.js';
import { mountWorkspaceDesktop } from '../modules/workspaceDesktop/index.js';
import { mountPluginsManager } from '../modules/pluginsManager/index.js';
import { createNotifier } from '../modules/notifications/index.js';
import { mountMemoryDialog } from '../modules/memory/index.js';

let prefs = loadPrefs();
applyTheme(prefs.theme);
applyTypography(prefs.textSize, prefs.uiFont);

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
const pluginsRoot = document.getElementById('gui-plugins-root');

const store = createStore(createInitialState(prefs));
// Reconnects inside an active chat resume the same CLI session (context kept)
setResumeIdGetter(() => store.getState().session.sessionId);
// Always-on rejoin: the live CLI session id + last processed event seq, so a
// reload attaches to the running agent and replays exactly what it missed.
let rejoinBaseline = 0;
setRejoinInfoGetter(() => ({
  sessionId: store.getState().session.sessionId,
  lastSeq: Math.max(rejoinBaseline, transport.getLastSeq()),
}));
// Exact-page state: which overlay (settings/plugins/workspace/inspector) and
// sidebar were open, so a reload lands on the same page — not a random chat.
let uiViewState = loadViewState();

function persistViewState(patch) {
  uiViewState = { ...uiViewState, ...patch };
  saveViewState(uiViewState);
}

function isViewOpen(name) {
  if (name === 'settings') return !settingsRoot.hidden;
  if (name === 'plugins') return pluginsManager.isOpen();
  if (name === 'workspace') return !workspaceRoot.hidden;
  if (name === 'inspector') return !inspectorRoot.hidden;
  return false;
}

// Ground truth when a close happened inside a module we did not intercept.
function readCurrentView() {
  if (!settingsRoot.hidden) return 'settings';
  if (pluginsManager.isOpen()) return 'plugins';
  if (!workspaceRoot.hidden) return 'workspace';
  if (!inspectorRoot.hidden) return 'inspector';
  return '';
}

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
    // Always-on rejoin: which CLI session owns this chat and how far the
    // stored items match the server event stream (atomic single write).
    cliSessionId: s.session.sessionId || '',
    lastSeq: transport.getLastSeq(),
    // Live-turn state rides along so a reload resumes the SAME assistant
    // card instead of spawning a duplicate (spinner rows / split cards).
    activeAssistantId: s.activeAssistantId || null,
    activeStreamBlocks: s.activeStreamBlocks || {},
  };
  const nextList = upsertSession(s.sessions, record);
  saveSessions(nextList);
  store.update((cur) => ({ ...cur, activeTitle: title, sessions: nextList }));
}

const messageQueue = createMessageQueue();
let pendingInterruptSend = null;
let interruptInFlight = false;

function clearPendingInterrupt() {
  pendingInterruptSend = null;
  interruptInFlight = false;
  mapper.clearInterruptRequested();
}

function flushPendingInterruptSend() {
  if (!pendingInterruptSend) return false;
  const next = pendingInterruptSend;
  pendingInterruptSend = null;
  interruptInFlight = false;
  sendPrompt(next.text, next.attachments || [], next.skills || []);
  return true;
}

function restoreFailedInterruptDraft(draft) {
  if (!draft) return;
  if (draft.text) {
    const cur = composer.getValue();
    composer.setValue([draft.text, cur].filter((p) => Boolean(p && p.trim())).join('\n'));
  }
  if (draft.attachments?.length) composer.restoreAttachments(draft.attachments);
  if (draft.skills?.length) composer.restoreSkills(draft.skills);
}

function interruptAndSend(text, attachments = [], skills = []) {
  if (!store.getState().busy) {
    sendPrompt(text, attachments, skills);
    return;
  }
  // Preserve any earlier pending interrupt-and-send item at the front of the queue
  // instead of silently overwriting it.
  if (pendingInterruptSend) {
    messageQueue.enqueueFront({
      value: pendingInterruptSend.text,
      attachments: pendingInterruptSend.attachments,
      skills: pendingInterruptSend.skills,
      mode: 'prompt',
      priority: 'now',
    });
  }
  const req = { text, attachments, skills };
  pendingInterruptSend = req;
  mapper.markInterruptRequested();
  store.update((s) => (s.busy ? { ...s, thinkingVerb: 'Interrupting…' } : s));
  if (interruptInFlight) return;
  interruptInFlight = true;
  // Send native control_request interrupt and wait strictly for onTurnComplete so we
  // never race the unwinding turn with a premature send.
  Promise.resolve(transport.interrupt()).catch((err) => {
    if (pendingInterruptSend !== req) return;
    if (!store.getState().busy && store.getState().connection === 'live') {
      flushPendingInterruptSend();
      return;
    }
    clearPendingInterrupt();
    restoreFailedInterruptDraft(req);
    store.pushItem({
      kind: 'notice',
      level: 'error',
      text: `Could not interrupt current turn: ${err?.message || 'connection lost'}`,
    });
  });
}

function drainQueuedMessages() {
  const cur = store.getState();
  if (cur.busy || cur.connection !== 'live' || !messageQueue.hasItems()) return;
  // Dispatch strictly one queued message per turn so separate queued prompts are
  // never merged into a single message body.
  const next = messageQueue.dequeue();
  if (!next) return;
  const value = String(next.value || '');
  const hasAtt = Array.isArray(next.attachments) && next.attachments.length > 0;
  const hasSkills = Array.isArray(next.skills) && next.skills.length > 0;
  if (!value.trim() && !hasAtt && !hasSkills) {
    if (messageQueue.hasItems()) queueMicrotask(drainQueuedMessages);
    return;
  }
  sendPrompt(value, next.attachments || [], next.skills || []);
}

/**
 * Browser notification gate via the notifications module (one file per
 * category under modules/notifications/). Gating happens at fire time:
 * pref on AND browser permission granted — revocation needs no reload.
 */
const notifier = createNotifier({ getPrefs: () => prefs });

const mapper = createEventMapper(store, {
  getPermissionMode: () => prefs.permissionMode,
  onAutoApprove: (requestId, payload) => {
    transport.sendPermissionResponse(requestId, payload);
  },
  onPermissionRequest: (info) => {
    notifier.fire('permission', info);
  },
  onControlResponse: (requestId, response) => {
    transport.sendControlResponse(requestId, response);
  },
  onTurnComplete: (info) => {
    interruptInFlight = false;
    persistCurrentChat();
    if (pendingInterruptSend) {
      queueMicrotask(flushPendingInterruptSend);
      return;
    }
    if (!info || (!info.isError && !info.interrupted)) {
      notifier.fire('finished');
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
  onStateChange: (conn) => {
    if (conn === 'closed' || conn === 'error') {
      if (pendingInterruptSend) {
        const draft = pendingInterruptSend;
        clearPendingInterrupt();
        restoreFailedInterruptDraft(draft);
      } else {
        interruptInFlight = false;
        mapper.clearInterruptRequested();
      }
    }
    store.update((s) => ({ ...s, connection: conn }));
  },
  onOAuthComplete: (ev) => pluginsManager.handleOAuthComplete(ev),
});

// Persist the active chat (items + seq) at most once a second while a turn is
// running so a reload resumes from a consistent items/lastSeq pair.
let lastTurnPersistAt = 0;
store.subscribe((state) => {
  if (!state.busy) return;
  const t = Date.now();
  if (t - lastTurnPersistAt < 1000) return;
  lastTurnPersistAt = t;
  persistCurrentChat();
});
if (typeof window !== 'undefined') {
  const flush = () => {
    persistCurrentChat();
    // Exact-page state: DOM/store is ground truth (covers closes that went
    // through module-internal paths our setOpen wrappers never saw).
    const view = isViewOpen(uiViewState.view) ? uiViewState.view : readCurrentView();
    persistViewState({ view, sidebarOpen: store.getState().sidebarOpen });
  };
  window.addEventListener('beforeunload', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

function setSidebarOpen(open) {
  store.update((s) => ({ ...s, sidebarOpen: open }));
  shell.classList.toggle('sidebar-open', open);
  sidebarEl.setAttribute('aria-hidden', String(!open));
  scrim.hidden = !open;
  persistViewState({ sidebarOpen: open });
}

scrim.addEventListener('click', () => setSidebarOpen(false));
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (pluginsManager.isOpen() && pluginsManager.hasSubView()) {
    pluginsManager.closeTop();
    return;
  }
  if (store.getState().sidebarOpen && settingsRoot.hidden) {
    setSidebarOpen(false);
    return;
  }
  if (pluginsManager.isOpen()) {
    pluginsManager.setOpen(false);
    return;
  }
  if (!workspaceRoot.hidden) {
    workspaceManager.setOpen(false);
    return;
  }
  if (!inspectorRoot.hidden) {
    inspector.setOpen(false);
    return;
  }
});

const pluginsManager = mountPluginsManager(pluginsRoot, {
  onClose: () => pluginsManager.setOpen(false),
  onOpenChange: (open) => {
    shell.classList.toggle('plugins-open', Boolean(open));
  },
  onPluginsChanged: () => {
    if (transport.isOpen()) transport.reloadPlugins();
    void composer.refreshSkills();
  },
  onCreateWithClaude: () => {
    pluginsManager.setOpen(false);
    composer.setValue('Help me create and validate a custom Skye plugin (plugin.json + skill/command/hook/MCP connector). Start by asking what it should do.');
  },
  mcpAuth: {
    isConnected: () => transport.isOpen(),
    getStatus: () => transport.getMcpStatus(),
    authenticate: (serverName) => transport.mcpAuthenticate(serverName),
    submitCallback: (serverName, callbackUrl) => transport.mcpSubmitOAuthCallback(serverName, callbackUrl),
    reconnect: (serverName) => transport.mcpReconnect(serverName),
    clearAuth: (serverName) => transport.mcpClearAuth(serverName),
  },
});

const workspaceManager = mountWorkspaceDesktop(workspaceRoot, {
  getState: () => store.getState(),
  onClose: () => workspaceManager.setOpen(false),
});

const inspector = mountInspector(inspectorRoot, {
  getState: () => store.getState(),
  onClose: () => inspector.setOpen(false),
});

function handlePrefsChange(patch, opts = {}) {
  prefs = { ...prefs, ...patch };
  savePrefs(prefs);
  applyTheme(prefs.theme);
  applyTypography(prefs.textSize, prefs.uiFont);
  // Connection-affecting changes reconnect the websocket transparently —
  // the settings sheet stays open, no page reload.
  if (opts.reconnect) {
    clearPendingInterrupt();
    messageQueue.clear();
    if (opts.keepChat) {
      // Model / effort change inside an active chat: keep the conversation,
      // patch the live session (pill reflects immediately) and reconnect with
      // resume so the backend restores history under the new settings.
      const fields = {};
      if ('model' in patch) fields.model = patch.model;
      if ('provider' in patch) fields.provider = patch.provider;
      if ('reasoningEffort' in patch) fields.reasoningEffort = patch.reasoningEffort;
      store.update((s) => ({ ...s, session: { ...s.session, ...fields } }));
      // New spawn under the new settings (--resume keeps context) — do NOT
      // reattach to the old-settings process.
      transport.connect({ attach: false });
    } else {
      persistCurrentChat();
      store.resetConversation(prefs);
      rejoinBaseline = 0;
      transport.resetSeq();
      markLastActiveChat(store.getState().activeChatId);
      transport.connect({ attach: false });
    }
  }
}

const settingsPanel = mountSettingsPanel(settingsRoot, {
  getPrefs: () => prefs,
  onThemePreview: (theme) => {
    prefs = { ...prefs, theme };
    savePrefs(prefs);
    applyTheme(theme);
  },
  onPrefsChange: handlePrefsChange,
  onModeChange: (mode) => setOrchestratorMode(mode),
  onOpenMemory: () => memoryDialog.setOpen(true),
  onClose: () => settingsPanel.setOpen(false),
});

const memoryRoot = document.getElementById('gui-memory-root');
const memoryDialog = mountMemoryDialog(memoryRoot);

// Track overlay opens/closes so reload restores the exact view. All main.js
// call sites go through these wrapped setOpen refs; module-internal closes are
// reconciled from the DOM at unload time (see flush above).
function trackOverlay(name, mgr) {
  const rawSetOpen = mgr.setOpen;
  mgr.setOpen = (open) => {
    rawSetOpen.call(mgr, open);
    if (open) persistViewState({ view: name });
    else if (uiViewState.view === name) persistViewState({ view: '' });
  };
}
trackOverlay('settings', settingsPanel);
trackOverlay('plugins', pluginsManager);
trackOverlay('workspace', workspaceManager);
trackOverlay('inspector', inspector);

function startNewChat() {
  persistCurrentChat();
  clearPendingInterrupt();
  messageQueue.clear();
  pluginsManager.setOpen(false);
  setSidebarOpen(false);
  store.resetConversation(prefs);
  rejoinBaseline = 0;
  transport.resetSeq();
  markLastActiveChat(store.getState().activeChatId);
  transport.connect();
}

async function renameChat(id, currentTitle) {
  const next = await promptRename(currentTitle || 'New chat');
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
    clearPendingInterrupt();
    messageQueue.clear();
    store.resetConversation(prefs);
    rejoinBaseline = 0;
    transport.resetSeq();
    markLastActiveChat(store.getState().activeChatId);
    transport.connect();
  }
}

function selectChat(id) {
  const target = store.getState().sessions.find((c) => c.id === id);
  if (!target) return;
  persistCurrentChat();
  clearPendingInterrupt();
  messageQueue.clear();
  pluginsManager.setOpen(false);
  setSidebarOpen(false);
  store.resetConversation(prefs, target);
  rejoinBaseline = Number(target.lastSeq) || 0;
  transport.resetSeq();
  markLastActiveChat(id);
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
  onOpenPlugins: () => {
    setSidebarOpen(false);
    pluginsManager.setOpen(true);
  },
  onOpenSettings: () => {
    if (window.innerWidth <= 860) setSidebarOpen(false);
    settingsPanel.setOpen(true);
  },
  onSelectChat: selectChat,
  onRenameChat: renameChat,
  onDeleteChat: deleteChat,
});

function sendPrompt(text, attachments = [], skills = []) {
  const atts = Array.isArray(attachments) ? attachments.filter((a) => a && a.id) : [];
  const sks = Array.isArray(skills) ? skills.filter((s) => s && s.name) : [];
  if (!text && atts.length === 0 && sks.length === 0) return;
  if (!transport.isOpen()) {
    if (atts.length > 0) composer.restoreAttachments(atts);
    if (sks.length > 0) composer.restoreSkills(sks);
    store.pushItem({ kind: 'notice', level: 'error', text: 'Not connected to /ws/stdio. Open title menu → New chat to reconnect.' });
    return;
  }
  store.pushItem({ kind: 'user', text, attachments: atts, skills: sks });
  const titleSeed = text || (sks[0] ? `/${sks[0].name}` : (atts[0] ? atts[0].name : 'Uploaded file'));
  store.update((s) => ({
    ...s,
    busy: true,
    activeTurnStartedAt: 0, // starts when LLM begins streaming or invoking tools
    thinkingVerb: pickSpinnerVerb(s.thinkingVerb),
    activeTitle: s.activeTitle === 'New chat' ? deriveTitle([{ kind: 'user', text: titleSeed }]) : s.activeTitle,
  }));
  persistCurrentChat();
  const slashPrefix = sks.map((s) => `/${s.name}`).join(' ');
  const wirePrompt = [slashPrefix, text].filter((p) => Boolean(p && p.trim())).join(' ');
  transport.sendUserMessage(wirePrompt, atts.map((a) => a.id));
}

function popQueuedToComposer(currentInput = '') {
  const popped = messageQueue.popAllEditable(currentInput);
  if (popped) {
    composer.setValue(popped.text);
    if (popped.attachments?.length) composer.restoreAttachments(popped.attachments);
    if (popped.skills?.length) composer.restoreSkills(popped.skills);
  }
}

const composer = mountComposer(document.getElementById('gui-composer-wrap'), {
  onDraftChange: (text) => saveDraft(text),
  onSend: (text, attachments = [], skills = []) => {
    if (store.getState().busy) {
      messageQueue.enqueue({ value: text, attachments, skills, mode: 'prompt', priority: 'next' });
      return;
    }
    sendPrompt(text, attachments, skills);
  },
  onQueue: (text, attachments = [], skills = []) => {
    messageQueue.enqueue({ value: text, attachments, skills, mode: 'prompt', priority: 'next' });
  },
  onStop: () => {
    if (pendingInterruptSend) {
      messageQueue.enqueueFront({
        value: pendingInterruptSend.text,
        attachments: pendingInterruptSend.attachments,
        skills: pendingInterruptSend.skills,
        mode: 'prompt',
        priority: 'now',
      });
      pendingInterruptSend = null;
    }
    mapper.markInterruptRequested();
    store.update((s) => (s.busy ? { ...s, thinkingVerb: 'Stopping…' } : s));
    if (!interruptInFlight) {
      interruptInFlight = true;
      Promise.resolve(transport.interrupt()).catch((err) => {
        interruptInFlight = false;
        mapper.clearInterruptRequested();
        if (store.getState().busy) {
          store.pushItem({
            kind: 'notice',
            level: 'error',
            text: `Could not stop current turn: ${err?.message || 'connection lost'}`,
          });
        }
      });
    }
    // Mirrors REPL.tsx:2166 handleQueuedCommandOnCancel — restore queued drafts to composer.
    popQueuedToComposer(composer.getValue());
  },
  onPopQueue: (currentInput) => popQueuedToComposer(currentInput),
  onRemoveQueued: (id) => messageQueue.removeById(id),
  onPromoteQueued: (id) => messageQueue.promoteToNow(id),
  onSendQueuedNow: (id) => {
    const item = messageQueue.removeById(id);
    if (!item) return;
    interruptAndSend(item.value, item.attachments || [], item.skills || []);
  },
  onEditQueued: (id, currentInput = '') => {
    const item = messageQueue.removeById(id);
    if (!item) return;
    const joined = [item.value, currentInput].filter((part) => Boolean(part && part.trim())).join('\n');
    composer.setValue(joined);
    if (item.attachments?.length) composer.restoreAttachments(item.attachments);
    if (item.skills?.length) composer.restoreSkills(item.skills);
  },
  onInterruptAndSend: (text, attachments = [], skills = []) => interruptAndSend(text, attachments, skills),
  onChangePermissionMode: setOrchestratorMode,
  onSessionPrefs: (patch, opts) => handlePrefsChange(patch, opts),
  onOpenPlugins: () => pluginsManager.setOpen(true),
  onOpenAttachment: (att) => workspaceManager.openUpload(att),
});

fetch('/api/plugins/catalog', { cache: 'no-store' })
  .then((r) => (r.ok ? r.json() : null))
  .then((d) => {
    const count = Number(d?.installedCount) || 0;
    if (count > 0) composer.setSkillsCount(count);
  })
  .catch(() => {});

messageQueue.subscribe((items) => {
  composer.setQueue(items);
  saveQueuedMessages(items);
});

const transcript = mountTranscript(document.getElementById('gui-transcript'), {
  onStarter: (prompt) => sendPrompt(prompt),
  onEditPrompt: (text) => composer.setValue(text),
  onOpenAttachment: (att) => workspaceManager.openUpload(att),
  onToggleWorked: (itemId, segKey, currentOpen) => {
    store.mutateItem(itemId, (it) => {
      if (segKey) {
        const prev = it.openGroups || {};
        return { ...it, openGroups: { ...prev, [segKey]: !currentOpen } };
      }
      return { ...it, workedOpen: !it.workedOpen };
    });
    flushRenderNow();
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
    flushRenderNow();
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

// Lightweight spinner animation: updates glyphs, main turn elapsed time, AND
// running sub-agent card timers in-place (zero full re-renders), and rotates
// Skye Agent thinking verbs every ~4.5s while a turn is active.
let spinnerFrameTimer = null;
let spinnerVerbTimer = null;
let spinnerFrameIdx = 0;

function tickLiveTimers() {
  const now = Date.now();
  spinnerFrameIdx = (spinnerFrameIdx + 1) % SPINNER_FRAMES.length;
  const ch = SPINNER_FRAMES[spinnerFrameIdx];
  document.querySelectorAll('.spinner-glyph').forEach((el) => { el.textContent = ch; });

  const started = store.getState().activeTurnStartedAt;
  const secs = started ? Math.floor((now - started) / 1000) : 0;
  const label = secs >= 1 ? `${secs}s` : '';
  document.querySelectorAll('.spinner-elapsed').forEach((el) => { el.textContent = label; });

  // Update every running sub-agent card timer honestly in-place so timers never
  // freeze between token deltas or jump abruptly when the next event arrives.
  document.querySelectorAll('.agent-card[data-agent-started-at]').forEach((card) => {
    const agStart = Number(card.getAttribute('data-agent-started-at') || 0);
    if (!agStart) return;
    const dur = formatAgentDuration(now - agStart);
    const meta = card.querySelector('.agent-meta');
    if (meta && dur) meta.textContent = dur;

    const timerRow = card.querySelector('.agent-thought-row[data-agent-timer="1"]');
    if (timerRow) {
      const tools = Number(card.getAttribute('data-agent-tools') || 0);
      const lastEv = Number(card.getAttribute('data-agent-last-event') || agStart);
      const parts = [dur ? `Working · ${dur}` : 'Working…'];
      if (tools > 0) parts.push(`${tools} ${tools === 1 ? 'tool' : 'tools'}`);
      if (now - lastEv >= 8000) parts.push('waiting…');
      timerRow.textContent = parts.join(' · ');
    }
  });
}

function syncSpinnerTimers(state) {
  if (state.busy) {
    if (!spinnerFrameTimer) {
      spinnerFrameTimer = setInterval(tickLiveTimers, 250);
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

// Coalesce high-frequency streaming delta bursts (~80ms cap) so mobile scrolling
// and touch gestures stay responsive instead of wiping the DOM 30×/sec.
const STREAM_RENDER_INTERVAL_MS = 80;
let renderTimer = null;
let lastRenderAt = 0;
let lastRenderedRef = {
  busy: null,
  connection: null,
  itemsLen: -1,
  sidebarOpen: null,
  activeChatId: null,
  permMode: null,
  activeTitle: null,
  searchOpen: null,
  searchQuery: null,
  sessionsRef: null,
  buddyRef: null,
};

function flushRenderNow(state = store.getState()) {
  if (renderTimer) {
    clearTimeout(renderTimer);
    renderTimer = null;
  }
  lastRenderAt = Date.now();
  const chromeChanged = (
    state.busy !== lastRenderedRef.busy
    || state.connection !== lastRenderedRef.connection
    || state.activeChatId !== lastRenderedRef.activeChatId
    || state.activeTitle !== lastRenderedRef.activeTitle
    || state.session.permissionMode !== lastRenderedRef.permMode
    // Folder button visibility flips when crossing empty <-> active chat
    || (state.items.length === 0) !== (lastRenderedRef.itemsLen === 0)
  );
  const planRef = findLastTodoBlock(state.items);
  const composerChanged = chromeChanged || state.buddy !== lastRenderedRef.buddyRef || planRef !== lastRenderedRef.planRef
    || state.session.model !== lastRenderedRef.modelRef
    || state.session.provider !== lastRenderedRef.providerRef
    || state.session.reasoningEffort !== lastRenderedRef.effortRef;
  const sidebarChanged = (
    chromeChanged
    || state.sidebarOpen !== lastRenderedRef.sidebarOpen
    || state.searchOpen !== lastRenderedRef.searchOpen
    || state.searchQuery !== lastRenderedRef.searchQuery
    || state.sessions !== lastRenderedRef.sessionsRef
  );

  if (chromeChanged) header.update(state);
  if (composerChanged) composer.update(state, planRef);
  if (sidebarChanged) sidebar.update(state);
  transcript.update(state);
  if (chromeChanged || state.items.length !== lastRenderedRef.itemsLen) {
    inspector.refresh();
    workspaceManager.refresh();
  }

  lastRenderedRef = {
    busy: state.busy,
    connection: state.connection,
    itemsLen: state.items.length,
    sidebarOpen: state.sidebarOpen,
    activeChatId: state.activeChatId,
    permMode: state.session.permissionMode,
    activeTitle: state.activeTitle,
    searchOpen: state.searchOpen,
    searchQuery: state.searchQuery,
    sessionsRef: state.sessions,
    buddyRef: state.buddy,
    planRef,
    modelRef: state.session.model,
    providerRef: state.session.provider,
    effortRef: state.session.reasoningEffort,
  };
}

store.subscribe((state) => {
  syncSpinnerTimers(state);
  const urgent = (
    state.busy !== lastRenderedRef.busy
    || state.connection !== lastRenderedRef.connection
    || state.items.length !== lastRenderedRef.itemsLen
    || state.sidebarOpen !== lastRenderedRef.sidebarOpen
    || state.activeChatId !== lastRenderedRef.activeChatId
    || state.session.permissionMode !== lastRenderedRef.permMode
  );
  const elapsed = Date.now() - lastRenderAt;
  if (urgent || elapsed >= STREAM_RENDER_INTERVAL_MS) {
    flushRenderNow(state);
    return;
  }
  if (!renderTimer) {
    renderTimer = setTimeout(() => {
      renderTimer = null;
      flushRenderNow(store.getState());
    }, STREAM_RENDER_INTERVAL_MS - elapsed);
  }
});

sidebarEl.setAttribute('aria-hidden', 'true');

// Always-on rejoin: restore the last open chat (items + CLI session id +
// replay baseline) so a reload lands back where the user was, then reattach
// to its live session (or --resume the transcript if the process is gone).
const lastActiveId = loadLastActiveChatId();
if (lastActiveId) {
  const restored = store.getState().sessions.find((c) => c.id === lastActiveId);
  if (restored && Array.isArray(restored.items) && restored.items.length > 0) {
    store.resetConversation(prefs, restored);
    rejoinBaseline = Number(restored.lastSeq) || 0;
  }
}
markLastActiveChat(store.getState().activeChatId);

// Restore the exact overlay + sidebar that was open before the reload.
if (uiViewState.sidebarOpen) setSidebarOpen(true);
if (uiViewState.view === 'settings') settingsPanel.setOpen(true);
else if (uiViewState.view === 'plugins') pluginsManager.setOpen(true);
else if (uiViewState.view === 'workspace') workspaceManager.setOpen(true);
else if (uiViewState.view === 'inspector') inspector.setOpen(true);

// Restore whatever the user was composing or had queued before the reload.
for (const queued of loadQueuedMessages()) messageQueue.enqueue(queued);
const savedDraft = loadDraft();
if (savedDraft) composer.setValue(savedDraft);

header.update(store.getState());
sidebar.update(store.getState());
transcript.update(store.getState());
composer.update(store.getState());
transport.connect();
