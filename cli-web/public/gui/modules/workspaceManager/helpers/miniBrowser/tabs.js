/**
 * Multi-tab state manager for helpers/miniBrowser/.
 * Each tab owns its own navigation history, active target URL, engine instance,
 * and DOM mount container so switching tabs preserves state without reloading.
 */
import { createHistory } from './history.js';

let seq = 1;

export function createTabManager() {
  const tabs = [];
  let activeId = null;

  const makeTab = (initial = {}) => ({
    id: `tab_${seq++}`,
    title: initial.title || 'New tab',
    raw: initial.raw || '',
    url: initial.url || '',
    kind: initial.kind || 'empty', // 'empty' | 'file' | 'port' | 'external'
    status: initial.status || 'idle', // 'idle' | 'loading' | 'live' | 'error'
    history: createHistory(),
    engine: null,
    mountEl: null,
  });

  return {
    create(initial = {}, { activate = true } = {}) {
      const tab = makeTab(initial);
      tabs.push(tab);
      if (activate || !activeId) activeId = tab.id;
      return tab;
    },
    getAll: () => [...tabs],
    getCount: () => tabs.length,
    getActiveId: () => activeId,
    getById: (id) => tabs.find((t) => t.id === id) || null,
    getActive: () => tabs.find((t) => t.id === activeId) || null,
    activate(id) {
      const found = tabs.find((t) => t.id === id);
      if (!found) return null;
      activeId = found.id;
      return found;
    },
    close(id) {
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx < 0) return { closed: null, nextActive: this.getActive() };
      const [removed] = tabs.splice(idx, 1);
      if (activeId === id) {
        const fallback = tabs[Math.min(idx, tabs.length - 1)] || null;
        activeId = fallback ? fallback.id : null;
      }
      return { closed: removed, nextActive: this.getActive() };
    },
    search(query = '') {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return [...tabs];
      return tabs.filter((t) => (
        t.title.toLowerCase().includes(q)
        || t.raw.toLowerCase().includes(q)
        || t.url.toLowerCase().includes(q)
      ));
    },
  };
}
