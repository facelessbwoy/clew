/**
 * Explorer-style chrome for the Files app:
 *  - navigation row: back / forward / up / refresh, clickable breadcrumbs, search box
 *  - command bar: New, Copy path, Rename, Download, Delete, Save, Open in Browser, Sort, View, Preview pane
 *  - phone top bar: back, title, search toggle and a menu that holds every command
 */
import { ICONS } from '../../../../js/components/icons.js';

const svg = (p, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
const P = {
  back: '<path d="m15 6-6 6 6 6"/>',
  fwd: '<path d="m9 6 6 6-6 6"/>',
  up: '<path d="M12 19V6M6 11l6-6 6 6"/>',
  reload: '<path d="M20 12a8 8 0 1 1-2.5-5.8M20 4v5h-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a1 1 0 0 1 1-1h9"/>',
  rename: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  down: '<path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7M8 20v-6h8v6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>',
  sort: '<path d="M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  pane: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  dots: '<circle cx="12" cy="5" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="19" r="1.3"/>',
  nav: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
};
export const FX_ICONS = P;
export const fxSvg = svg;

export function createToolbar(h) {
  const el = document.createElement('div');
  el.className = 'fx-chrome';

  const mk = (tag, cls, html = '') => { const n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html; return n; };
  const btn = (cls, icon, label, title, fn) => {
    const b = mk('button', cls, `${svg(icon)}${label ? `<span class="fx-lbl">${label}</span>` : ''}`);
    b.type = 'button'; b.title = title || label; b.setAttribute('aria-label', title || label);
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(e); });
    return b;
  };

  // ---- phone top bar
  const mtop = mk('div', 'fx-mtop');
  const mBack = btn('fx-mbtn', P.back, '', 'Back', () => h.onUpOrBack());
  const mTitle = mk('div', 'fx-mtitle');
  const mName = mk('b'); const mSub = mk('span');
  mTitle.append(mName, mSub);
  const mSearch = btn('fx-mbtn', P.search, '', 'Search', () => { el.classList.toggle('fx-search-open'); if (el.classList.contains('fx-search-open')) input.focus(); });
  const mMenu = btn('fx-mbtn fx-menu-btn', P.dots, '', 'More', () => toggleMenu());
  mtop.append(mBack, mTitle, mSearch, mMenu);

  // ---- navigation row
  const nav = mk('div', 'fx-navrow');
  const bBack = btn('fx-nbtn', P.back, '', 'Back', () => h.onBack());
  const bFwd = btn('fx-nbtn', P.fwd, '', 'Forward', () => h.onForward());
  const bUp = btn('fx-nbtn', P.up, '', 'Up one level', () => h.onUp());
  const bReload = btn('fx-nbtn', P.reload, '', 'Refresh', () => h.onRefresh());
  const bNavToggle = btn('fx-nbtn fx-navtoggle', P.nav, '', 'Toggle navigation pane', () => h.onToggleNav());
  const addr = mk('div', 'fx-addr');
  addr.setAttribute('aria-label', 'Location');
  const searchWrap = mk('label', 'fx-search', svg(P.search, 15));
  const input = mk('input'); input.type = 'search'; input.placeholder = 'Search workspace'; input.setAttribute('aria-label', 'Search workspace files');
  input.addEventListener('input', () => h.onSearch(input.value));
  searchWrap.append(input);
  nav.append(bNavToggle, bBack, bFwd, bUp, bReload, addr, searchWrap);

  // ---- command bar (desktop)
  const cmd = mk('div', 'fx-cmd');
  const cNew = btn('fx-cbtn fx-pri', P.plus, 'New', 'New file', () => h.onNew());
  const cSave = btn('fx-cbtn fx-pri', P.save, 'Save', 'Save (Ctrl+S)', () => h.onSave());
  const cCopy = btn('fx-cbtn', P.copy, 'Copy path', 'Copy path', () => h.onCopyPath());
  const cRename = btn('fx-cbtn', P.rename, 'Rename', 'Rename', () => h.onRename());
  const cDown = btn('fx-cbtn', P.down, 'Download', 'Download', () => h.onDownload());
  const cDel = btn('fx-cbtn', P.trash, 'Delete', 'Delete', () => h.onDelete());
  const cBrowser = btn('fx-cbtn', P.globe, 'Open in Browser', 'Open in Browser', () => h.onOpenBrowser());
  const sep = () => mk('span', 'fx-csep');
  const cSort = btn('fx-cbtn', P.sort, 'Sort', 'Sort by', (e) => popup(sortMenu, e.currentTarget));
  const cView = btn('fx-cbtn', P.grid, 'View', 'Change view', (e) => popup(viewMenu, e.currentTarget));
  const cPane = btn('fx-cbtn fx-panebtn', P.pane, 'Preview pane', 'Preview pane', () => h.onTogglePane());
  const grow = mk('span', 'fx-grow');
  cmd.append(cNew, cSave, sep(), cCopy, cRename, cDown, cDel, sep(), cBrowser, cSort, cView, grow, cPane);

  // ---- popup menus (sort/view on desktop, everything on phone)
  const sortMenu = mk('div', 'fx-menu'); sortMenu.hidden = true;
  const viewMenu = mk('div', 'fx-menu'); viewMenu.hidden = true;
  const bigMenu = mk('div', 'fx-menu fx-bigmenu'); bigMenu.hidden = true;
  const menuItem = (label, icon, fn, cls = '') => {
    const b = mk('button', `fx-mi ${cls}`, `${icon ? svg(icon, 16) : '<span class="fx-mi-gap"></span>'}<span>${label}</span>`);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); closeMenus(); fn(); });
    return b;
  };
  const closeMenus = () => { sortMenu.hidden = viewMenu.hidden = bigMenu.hidden = true; };
  const popup = (menu, anchor) => {
    const wasHidden = menu.hidden;
    closeMenus();
    if (!wasHidden) return;
    menu.hidden = false;
    const r = anchor.getBoundingClientRect();
    const host = el.getBoundingClientRect();
    menu.style.top = `${r.bottom - host.top + 4}px`;
    menu.style.left = `${Math.max(4, Math.min(r.left - host.left, host.width - 224))}px`;
  };
  function toggleMenu() { popup(bigMenu, mMenu); bigMenu.style.left = 'auto'; bigMenu.style.right = '8px'; }
  document.addEventListener('click', closeMenus);
  el.append(mtop, nav, cmd, sortMenu, viewMenu, bigMenu);

  let st = {};
  const crumb = (label, dir, isLast) => {
    const b = mk('button', `fx-crumb${isLast ? ' last' : ''}`);
    b.type = 'button'; b.textContent = label;
    if (isLast && st.mode === 'file') { b.disabled = true; } else b.addEventListener('click', () => h.onNavigate(dir));
    return b;
  };

  function rebuildMenus() {
    sortMenu.replaceChildren(); viewMenu.replaceChildren(); bigMenu.replaceChildren();
    const keys = [['name', 'Name'], ['mtimeMs', 'Date modified'], ['type', 'Type'], ['size', 'Size']];
    const mark = (on) => (on ? '✓ ' : '');
    const addSort = (m) => {
      for (const [k, l] of keys) m.append(menuItem(`${mark(st.sortKey === k)}${l}`, '', () => h.onSort(k)));
      m.append(menuItem(st.sortDir === 'asc' ? 'Descending' : 'Ascending', '', () => h.onSort(st.sortKey)));
    };
    addSort(sortMenu);
    viewMenu.append(
      menuItem(`${mark(st.viewStyle === 'details')}Details`, P.list, () => h.onView('details')),
      menuItem(`${mark(st.viewStyle === 'grid')}Large icons`, P.grid, () => h.onView('grid')),
    );
    const browse = st.mode === 'browse';
    if (browse) bigMenu.append(menuItem('New file', P.plus, () => h.onNew()));
    if (st.mode === 'file' && !st.isBinary) bigMenu.append(menuItem('Save', P.save, () => h.onSave(), st.dirty ? '' : 'off'));
    bigMenu.append(
      menuItem('Copy path', P.copy, () => h.onCopyPath(), st.hasTarget ? '' : 'off'),
      menuItem('Rename', P.rename, () => h.onRename(), st.canRename ? '' : 'off'),
      menuItem('Download', P.down, () => h.onDownload(), st.hasTarget && st.canDownload ? '' : 'off'),
      menuItem('Delete', P.trash, () => h.onDelete(), st.canDelete ? 'danger' : 'off'),
      menuItem('Open in Browser', P.globe, () => h.onOpenBrowser()),
    );
    if (browse) { const s = mk('div', 'fx-msep'); bigMenu.append(s); addSort(bigMenu); bigMenu.append(mk('div', 'fx-msep'), menuItem('Details', P.list, () => h.onView('details')), menuItem('Large icons', P.grid, () => h.onView('grid'))); }
  }

  return {
    el,
    openMenu() { popup(bigMenu, mMenu); bigMenu.style.left = 'auto'; bigMenu.style.right = '8px'; },
    focusSearch() { el.classList.add('fx-search-open'); input.focus(); },
    setQuery(q) { if (input.value !== q) input.value = q; },
    update(s) {
      const sig = JSON.stringify([s.sortKey, s.sortDir, s.viewStyle, s.mode, s.dirty, s.canRename, s.canDelete, s.hasTarget, s.isBinary, s.canDownload]);
      const rebuild = sig !== st._sig;
      st = { ...s, _sig: sig };
      // address
      addr.replaceChildren();
      const parts = (s.mode === 'file' ? s.filePath : s.cwd).split('/').filter(Boolean);
      const root = crumb('Workspace', '', parts.length === 0);
      addr.append(root);
      let acc = '';
      parts.forEach((p, i) => {
        acc = acc ? `${acc}/${p}` : p;
        const isFileSeg = s.mode === 'file' && i === parts.length - 1;
        const chevron = mk('span', 'fx-chev', svg(P.chev, 13));
        const target = acc;
        const c = crumb(s.mode === 'file' && s.displayName && isFileSeg ? s.displayName : p, target, i === parts.length - 1);
        addr.append(chevron, c);
      });
      addr.scrollLeft = addr.scrollWidth;
      bBack.disabled = !s.canBack; bFwd.disabled = !s.canForward;
      bUp.disabled = s.mode === 'browse' && !s.cwd;
      bNavToggle.classList.toggle('active', Boolean(s.navOpen));
      // commands
      cNew.hidden = s.mode !== 'browse';
      cSave.hidden = s.mode !== 'file' || s.isBinary;
      cSave.disabled = !s.dirty || s.saving;
      cSave.classList.toggle('dirty', Boolean(s.dirty));
      cCopy.disabled = !s.hasTarget; cRename.disabled = !s.canRename; cDown.disabled = !(s.hasTarget && s.canDownload); cDel.disabled = !s.canDelete;
      cSort.hidden = cView.hidden = s.mode !== 'browse';
      cPane.hidden = s.mode !== 'browse';
      cPane.classList.toggle('on', Boolean(s.pane));
      cBrowser.disabled = !s.canOpenBrowser;
      // phone title
      mName.textContent = s.mode === 'file' ? (s.displayName || s.filePath.split('/').pop()) : (s.cwd ? s.cwd.split('/').pop() : 'Workspace');
      mSub.textContent = s.mode === 'file' ? (s.dirty ? 'Unsaved changes' : (s.filePath || '')) : `${s.count} item${s.count === 1 ? '' : 's'}`;
      mSub.classList.toggle('warn', s.mode === 'file' && Boolean(s.dirty));
      if (rebuild) rebuildMenus();
    },
  };
}
