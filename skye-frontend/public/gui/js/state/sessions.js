/**
 * Lightweight localStorage persistence for Chat GUI conversation history
 * (powers the grouped TODAY / YESTERDAY / EARLIER sidebar list, Search, Rename, Delete).
 */
export const SESSIONS_KEY = 'claude-skye-frontend-sessions-v1';
const MAX_SESSIONS = 40;

export function makeSessionId() {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function deriveTitle(items) {
  const firstUser = Array.isArray(items) ? items.find((it) => it && it.kind === 'user' && it.text) : null;
  if (!firstUser) return 'New chat';
  const clean = String(firstUser.text).replace(/\s+/g, ' ').trim();
  return clean.length > 36 ? `${clean.slice(0, 35)}…` : (clean || 'New chat');
}

export function loadSessions() {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((s) => s && s.id) : [];
  } catch {
    return [];
  }
}

export function saveSessions(list) {
  try {
    const trimmed = list
      .slice()
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, MAX_SESSIONS);
    localStorage.setItem(SESSIONS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertSession(list, record) {
  const next = list.filter((s) => s.id !== record.id);
  next.unshift(record);
  next.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return next.slice(0, MAX_SESSIONS);
}

export function groupSessions(list, query = '') {
  const q = String(query || '').trim().toLowerCase();
  const filtered = q
    ? list.filter((s) => String(s.title || '').toLowerCase().includes(q))
    : list;

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const yesterdayMs = todayMs - 86400000;

  const groups = { Today: [], Yesterday: [], Earlier: [] };
  for (const s of filtered) {
    const t = Number(s.updatedAt || 0);
    if (t >= todayMs) groups.Today.push(s);
    else if (t >= yesterdayMs) groups.Yesterday.push(s);
    else groups.Earlier.push(s);
  }
  return Object.entries(groups).filter(([, items]) => items.length > 0);
}

// ---------------------------------------------------------------------------
// Always-on rejoin persistence: which chat was open, the composer draft, and
// the pending message queue — all survive page reloads and network drops.
// ---------------------------------------------------------------------------

const LAST_ACTIVE_KEY = 'claude-skye-frontend-last-active-v1';
const DRAFT_KEY = 'claude-skye-frontend-draft-v1';
const QUEUE_KEY = 'claude-skye-frontend-queue-v1';

export function loadLastActiveChatId() {
  try {
    return String(localStorage.getItem(LAST_ACTIVE_KEY) || '');
  } catch {
    return '';
  }
}

export function markLastActiveChat(id) {
  try {
    if (id) localStorage.setItem(LAST_ACTIVE_KEY, String(id));
    else localStorage.removeItem(LAST_ACTIVE_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function loadDraft() {
  try {
    return String(localStorage.getItem(DRAFT_KEY) || '');
  } catch {
    return '';
  }
}

export function saveDraft(text) {
  try {
    const value = String(text || '');
    if (value) localStorage.setItem(DRAFT_KEY, value);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore storage quota errors
  }
}

const QUEUE_FIELDS = ['id', 'value', 'attachments', 'skills', 'mode', 'priority', 'isMeta', 'origin', 'workload', 'createdAt'];

export function loadQueuedMessages() {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((q) => q && (String(q.value || '').trim() || (Array.isArray(q.attachments) && q.attachments.length)))
      .map((q) => {
        const out = {};
        for (const key of QUEUE_FIELDS) {
          if (q[key] !== undefined) out[key] = q[key];
        }
        return out;
      });
  } catch {
    return [];
  }
}

const VIEW_KEY = 'claude-skye-frontend-view-v1';

/** Which overlay view + sidebar state was open (exact-page restore). */
export function loadViewState() {
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return { view: '', sidebarOpen: false };
    return {
      view: typeof parsed.view === 'string' ? parsed.view : '',
      sidebarOpen: Boolean(parsed.sidebarOpen),
    };
  } catch {
    return { view: '', sidebarOpen: false };
  }
}

export function saveViewState(state) {
  try {
    const view = state && typeof state.view === 'string' ? state.view : '';
    const sidebarOpen = Boolean(state && state.sidebarOpen);
    if (!view && !sidebarOpen) localStorage.removeItem(VIEW_KEY);
    else localStorage.setItem(VIEW_KEY, JSON.stringify({ view, sidebarOpen }));
  } catch {
    // ignore storage quota errors
  }
}

export function saveQueuedMessages(list) {
  try {
    const items = Array.isArray(list) ? list : [];
    if (items.length === 0) localStorage.removeItem(QUEUE_KEY);
    else localStorage.setItem(QUEUE_KEY, JSON.stringify(items.map((q) => {
      const out = {};
      for (const key of QUEUE_FIELDS) {
        if (q && q[key] !== undefined) out[key] = q[key];
      }
      return out;
    })));
  } catch {
    // ignore storage quota errors
  }
}
