/**
 * Lightweight pub/sub store for the Chat GUI.
 * Tracks the active chat, persisted chat list, inspector/sidebar state,
 * live streaming blocks, usage totals, and Buddy metadata.
 */
import { loadSessions, makeSessionId } from './sessions.js';

let nextItemId = 1;
const makeId = (prefix) => `${prefix}_${nextItemId++}`;

export function createInitialState(prefs, existingSessions) {
  return {
    connection: 'connecting', // 'connecting' | 'live' | 'closed' | 'error'
    busy: false,
    sidebarOpen: false,
    inspectorOpen: false,
    searchOpen: false,
    searchQuery: '',
    activeChatId: makeSessionId(),
    activeTitle: 'New chat',
    sessions: Array.isArray(existingSessions) ? existingSessions : loadSessions(),
    session: {
      sessionId: '',
      model: prefs.model || 'default',
      provider: prefs.provider || 'anthropic',
      reasoningEffort: prefs.reasoningEffort || 'high',
      permissionMode: prefs.permissionMode || 'default',
      cwd: '',
      tools: [],
      hasApiKey: false,
    },
    usage: {
      turns: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalCostUsd: 0,
      lastDurationMs: 0,
    },
    buddy: {
      name: 'Pip',
      face: '(◉◉)',
      quip: 'Ready when you are.',
      muted: false,
    },
    items: [], // ordered timeline: user | assistant | notice | permission
    activeAssistantId: null,
    activeTurnStartedAt: 0,
    thinkingVerb: '',
    activeStreamBlocks: {}, // blockIndex -> blockId
    toolIndex: {}, // tool_use_id -> { itemId, blockId }
  };
}

export function createStore(initialState) {
  let state = initialState;
  const listeners = new Set();

  const notify = () => {
    for (const fn of listeners) fn(state);
  };

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    update(updater) {
      state = typeof updater === 'function' ? updater(state) : updater;
      notify();
    },
    pushItem(item) {
      const created = { id: item.id || makeId(item.kind || 'item'), ...item };
      state = { ...state, items: [...state.items, created] };
      notify();
      return created;
    },
    ensureActiveAssistant({ startWork = false } = {}) {
      if (state.activeAssistantId) {
        const found = state.items.find((it) => it.id === state.activeAssistantId);
        if (found) {
          if (startWork && !state.activeTurnStartedAt) {
            state = { ...state, activeTurnStartedAt: Date.now() };
            notify();
          }
          return found;
        }
      }
      const assistantItem = {
        id: makeId('asst'),
        kind: 'assistant',
        blocks: [],
        workedMs: 0,
        workedOpen: false,
        openGroups: {},
        footer: null,
      };
      state = {
        ...state,
        items: [...state.items, assistantItem],
        activeAssistantId: assistantItem.id,
        activeTurnStartedAt: state.activeTurnStartedAt || (startWork ? Date.now() : 0),
        activeStreamBlocks: {},
        busy: true,
      };
      notify();
      return assistantItem;
    },
    mutateItem(itemId, fn) {
      const idx = state.items.findIndex((it) => it.id === itemId);
      if (idx === -1) return;
      const items = state.items.slice();
      items[idx] = fn(items[idx]);
      state = { ...state, items };
      notify();
    },
    makeId,
    resetConversation(prefs, nextRecord = null) {
      const next = createInitialState(prefs, state.sessions);
      next.buddy = state.buddy;
      next.session.cwd = state.session.cwd;
      next.session.tools = state.session.tools;
      if (nextRecord) {
        next.activeChatId = nextRecord.id;
        next.activeTitle = nextRecord.title || 'New chat';
        next.items = Array.isArray(nextRecord.items) ? nextRecord.items : [];
        next.usage = nextRecord.usage || next.usage;
        // CLI session id travels with the chat record so switching back or
        // reloading reattaches / --resumes the same backend conversation.
        next.session.sessionId = nextRecord.cliSessionId || '';
      }
      state = next;
      notify();
    },
  };
}
