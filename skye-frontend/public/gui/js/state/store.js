/**
 * Lightweight pub/sub store for the Chat GUI.
 * Tracks the active chat, persisted chat list, inspector/sidebar state,
 * live streaming blocks, usage totals, and Buddy metadata.
 */
import { loadSessions, makeSessionId } from './sessions.js';

let nextItemId = 1;
const makeId = (prefix) => `${prefix}_${nextItemId++}`;

/**
 * Re-seed the id counter above every id carried by a restored chat record.
 * The counter restarts at 1 on every page load, so without this a fresh
 * `asst_1` collides with the restored `asst_1`: mutations then land in the
 * wrong card (transcript out of order) and every colliding item renders its
 * own spinner row (duplicated thinking rows, one more per reload).
 */
function seedItemIdCounter(items) {
  let max = 0;
  const scan = (id) => {
    if (typeof id !== 'string') return;
    const m = /_(\d+)$/.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  };
  const scanItem = (it) => {
    if (!it || typeof it !== 'object') return;
    scan(it.id);
    for (const b of (Array.isArray(it.blocks) ? it.blocks : [])) {
      scan(b.id);
      if (Array.isArray(b.subBlocks)) b.subBlocks.forEach((sb) => scan(sb && sb.id));
    }
  };
  (Array.isArray(items) ? items : []).forEach(scanItem);
  if (max >= nextItemId) nextItemId = max + 1;
}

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
        // Never let fresh ids collide with the restored transcript.
        seedItemIdCounter(next.items);
        // Live-turn state travels with the record so replay after a reload
        // continues into the same assistant card (no split/duplicate cards)
        // and mid-block deltas keep streaming into their block.
        const resumed = typeof nextRecord.activeAssistantId === 'string'
          && next.items.some((it) => it.id === nextRecord.activeAssistantId && !it.footer);
        next.activeAssistantId = resumed ? nextRecord.activeAssistantId : null;
        next.activeStreamBlocks = resumed && nextRecord.activeStreamBlocks
          ? { ...nextRecord.activeStreamBlocks }
          : {};
      }
      state = next;
      notify();
    },
  };
}
