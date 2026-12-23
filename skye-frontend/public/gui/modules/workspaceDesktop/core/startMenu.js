/**
 * Start menu: pinned apps, files Skye touched in this chat, and search over
 * apps + workspace files (/api/workspace/list?q=) + "open this address in Browser".
 */
import { listDir } from '../../workspaceManager/helpers/api.js';
import { getFileBadge } from '../../workspaceManager/helpers/fileIcons.js';
import { getTouchedFiles } from '../../workspaceManager/helpers/touchedFiles.js';
import { ago, h } from './dom.js';
import { WD_ICONS } from './icons.js';
import { listApps } from './registry.js';

const looksLikeTarget = (q) => /^(https?:\/\/|localhost:|:?\d{4,5}\b)/i.test(q) || (!/\s/.test(q) && /^[\w-]+(\.[\w-]+)+/.test(q));

export function createStartMenu({ wm, getState, onToggle }) {
  const searchInput = h('input', { class: 'wd-s-input', type: 'search', placeholder: 'Search apps and files', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Search apps and files' });
  const main = h('div', { class: 'wd-s-main' });
  const results = h('div', { class: 'wd-s-results', role: 'listbox', hidden: true });
  const el = h('section', { class: 'wd-start', hidden: true, 'aria-label': 'Start menu' },
    h('label', { class: 'wd-s-search' }, h('span', { html: WD_ICONS.search }), searchInput),
    h('div', { class: 'wd-s-scroll' }, main, results),
    h('footer', { class: 'wd-s-foot' },
      h('div', { class: 'wd-s-user' }, h('span', { class: 'wd-avatar', 'aria-hidden': 'true' }, 'S'), h('span', {}, 'Skye workspace'))));

  let items = []; let sel = 0; let timer = null; let seq = 0;

  const isOpen = () => !el.hidden;
  const close = () => {
    if (!isOpen()) return;
    el.hidden = true; searchInput.blur(); onToggle(false);
  };
  const choose = (it) => { close(); it.run(); };

  function renderMain() {
    const pinned = h('div', { class: 'wd-s-pinned' }, listApps().map((app) =>
      h('button', { class: 'wd-stile', type: 'button', onclick: () => { close(); wm.open(app.id); } },
        h('span', { class: 'wd-art wd-art-lg', 'data-app': app.id, html: app.icon }), h('span', {}, app.title))));
    const touched = getTouchedFiles(getState()).slice(0, 4);
    const recs = h('div', { class: 'wd-s-recs' }, touched.length
      ? touched.map((f) => {
        const badge = getFileBadge(f.path);
        return h('button', { class: 'wd-res', type: 'button', onclick: () => { close(); wm.open('files', { path: f.path }); } },
          h('span', { class: 'wd-res-badge', style: `color:${badge.color}` }, badge.glyph),
          h('span', { class: 'wd-res-main' }, f.path),
          h('span', { class: 'wd-res-sub' }, f.action === 'write' ? 'created' : f.action === 'edit' ? 'edited' : 'read'));
      })
      : [h('p', { class: 'wd-s-empty' }, 'Files Skye creates, edits, or reads during this chat appear here automatically.')]);
    main.replaceChildren(
      h('div', { class: 'wd-s-head' }, h('span', {}, 'Pinned')), pinned,
      h('div', { class: 'wd-s-head' }, h('span', {}, 'Recommended'),
        h('button', { class: 'wd-s-more', type: 'button', onclick: () => { close(); wm.open('files', { browseAll: true }); } }, 'Browse all files…')),
      recs);
  }

  function renderResults() {
    const none = !items.length;
    main.hidden = !none; results.hidden = none;
    if (none) return;
    sel = Math.min(sel, items.length - 1);
    results.replaceChildren(...items.map((it, i) => h('button', {
      class: `wd-res${i === sel ? ' on' : ''}`, type: 'button', role: 'option', 'aria-selected': String(i === sel), onclick: () => choose(it),
    },
    it.app ? h('span', { class: 'wd-art wd-art-sm', 'data-app': it.app.id, html: it.app.icon }) : h('span', { class: 'wd-res-ico', html: WD_ICONS.file }),
    h('span', { class: 'wd-res-main' }, it.label), h('span', { class: 'wd-res-sub' }, it.sub))));
  }

  function buildItems(q, fileHits) {
    const s = q.toLowerCase();
    const a = listApps().filter((x) => x.title.toLowerCase().includes(s) || x.id.includes(s))
      .map((x) => ({ label: x.title, sub: 'app', app: x, run: () => wm.open(x.id) }));
    const f = fileHits.slice(0, 8).filter((e) => e.type === 'file')
      .map((e) => ({ label: e.path, sub: 'file', run: () => wm.open('files', { path: e.path }) }));
    const web = looksLikeTarget(q)
      ? [{ label: `Open ${q}`, sub: 'browser', app: listApps().find((x) => x.id === 'browser'), run: () => wm.open('browser', { target: q }) }]
      : [];
    return [...a, ...f, ...web];
  }

  function onInput() {
    const q = searchInput.value.trim();
    sel = 0;
    clearTimeout(timer);
    if (!q) { items = []; renderResults(); return; }
    items = buildItems(q, []);
    renderResults();
    const mine = ++seq;
    timer = setTimeout(async () => {
      try {
        const data = await listDir('', q);
        if (mine !== seq || searchInput.value.trim() !== q) return;
        items = buildItems(q, Array.isArray(data.entries) ? data.entries : []);
        renderResults();
      } catch { /* keep the app results */ }
    }, 160);
  }
  searchInput.addEventListener('input', onInput);
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length) { sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; renderResults(); }
    } else if (e.key === 'Enter' && items[sel]) choose(items[sel]);
  });

  return {
    el,
    isOpen,
    close,
    open(focusSearch) {
      renderMain();
      searchInput.value = ''; items = []; sel = 0; renderResults();
      el.hidden = false; onToggle(true);
      if (focusSearch || window.matchMedia('(pointer: fine)').matches) searchInput.focus();
    },
    focusSearch() { searchInput.focus(); },
    refresh() { if (isOpen() && main.hidden === false) renderMain(); },
  };
}
