/** Bookmarks for the Browser app, kept in localStorage (per browser, falls back to memory). */
const KEY = 'skye.browser.bookmarks.v1';
let memory = [];

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : memory;
    return Array.isArray(list) ? list.filter((b) => b && typeof b.raw === 'string') : [];
  } catch { return memory; }
}
function write(list) {
  memory = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* storage unavailable */ }
}

export const bookmarks = {
  list: read,
  has: (raw) => read().some((b) => b.raw === raw),
  toggle(raw, title) {
    if (!raw) return false;
    const list = read();
    const idx = list.findIndex((b) => b.raw === raw);
    if (idx >= 0) { list.splice(idx, 1); write(list); return false; }
    list.push({ raw, title: title || raw });
    write(list.slice(-24));
    return true;
  },
  remove(raw) { write(read().filter((b) => b.raw !== raw)); },
};
