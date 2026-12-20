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
