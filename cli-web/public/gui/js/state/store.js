/**
 * Lightweight pub/sub store for a single structured Claude Code chat session.
 * All UI modules subscribe to state snapshots rather than reaching into each other.
 */
let nextItemId = 1;
const makeId = (prefix) => `${prefix}_${nextItemId++}`;

export function createInitialState(prefs) {
  return {
    connection: 'connecting', // 'connecting' | 'live' | 'closed' | 'error'
    busy: false,
    sidebarOpen: false,
    settingsOpen: false,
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
    activeStreamBlocks: {}, // blockIndex -> blockId inside active assistant item
    toolIndex: {}, // tool_use_id -> { itemId, blockId }
    providers: [],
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
    ensureActiveAssistant() {
      if (state.activeAssistantId) {
        const found = state.items.find((it) => it.id === state.activeAssistantId);
        if (found) return found;
      }
      const assistantItem = {
        id: makeId('asst'),
        kind: 'assistant',
        blocks: [],
        footer: null,
      };
      state = {
        ...state,
        items: [...state.items, assistantItem],
        activeAssistantId: assistantItem.id,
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
    resetConversation(prefs) {
      state = {
        ...createInitialState(prefs),
        providers: state.providers,
        buddy: state.buddy,
        connection: 'connecting',
      };
      notify();
    },
  };
}
