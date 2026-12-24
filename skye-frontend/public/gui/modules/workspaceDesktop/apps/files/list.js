/**
 * Folder view: Explorer-style details list (Name, Date modified, Type, Size) or large-icon grid,
 * grouped into Folders and Files. Rows select on click and open on double-click (one tap on touch).
 */
import { ICONS } from '../../../../js/components/icons.js';
import { formatBytes, getFileBadge, getFileExt } from '../../services/fileIcons.js';

const TYPE_NAMES = {
  md: 'Markdown', html: 'HTML document', htm: 'HTML document', css: 'CSS stylesheet', js: 'JavaScript', mjs: 'JavaScript', ts: 'TypeScript',
  json: 'JSON file', txt: 'Text document', py: 'Python file', png: 'PNG image', jpg: 'JPEG image', jpeg: 'JPEG image', gif: 'GIF image',
  svg: 'SVG image', webp: 'WebP image', pdf: 'PDF document', ipynb: 'Notebook', zip: 'Zip archive', csv: 'CSV file', yml: 'YAML file', yaml: 'YAML file',
  sh: 'Shell script', docx: 'Word document', xlsx: 'Excel workbook',
};
export function typeLabel(entry) {
  if (entry.type === 'dir') return 'File folder';
  const ext = getFileExt(entry.isUpload ? entry.name : entry.path);
  return TYPE_NAMES[ext] || (ext ? `${ext.toUpperCase()} file` : 'File');
}

export function formatWhen(ms, now = Date.now()) {
  if (!ms) return '';
  const d = new Date(ms);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const days = Math.floor((startToday.getTime() - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
  if (days <= 0) return `Today ${t}`;
  if (days === 1) return `Yesterday ${t}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'short' })} ${t}`;
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

export function sortEntries(entries, key, dir) {
  const mul = dir === 'desc' ? -1 : 1;
  const val = (e) => {
    if (key === 'mtimeMs') return Number(e.mtimeMs || 0);
    if (key === 'size') return Number(e.size || 0);
    if (key === 'type') return typeLabel(e).toLowerCase();
    return String(e.name || '').toLowerCase();
  };
  return [...entries].sort((a, b) => {
    const A = val(a); const B = val(b);
    if (A < B) return -1 * mul;
    if (A > B) return 1 * mul;
    return String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase());
  });
}

export function createList({ onSelect, onOpen, onSort, onRowMenu }) {
  const root = document.createElement('div');
  root.className = 'fx-list';
  root.setAttribute('role', 'grid');

  function icon(entry) {
    const s = document.createElement('span');
    if (entry.type === 'dir') { s.className = 'fx-ic folder'; s.innerHTML = ICONS.folder; return s; }
    const b = getFileBadge(entry.isUpload ? entry.name : entry.path);
    s.className = 'fx-ic file'; s.style.color = b.color; s.textContent = b.glyph;
    return s;
  }

  function row(entry, state, touchedMap, showPath) {
    const r = document.createElement('div');
    r.className = `fx-row${state.selected === entry.path ? ' sel' : ''}`;
    r.setAttribute('role', 'row');
    r.tabIndex = 0;
    r.dataset.path = entry.path;

    const nm = document.createElement('span');
    nm.className = 'fx-cell fx-nm';
    nm.append(icon(entry));
    const label = document.createElement('span');
    label.className = 'fx-nm-text';
    const main = document.createElement('b'); main.textContent = entry.name;
    label.append(main);
    const sub = document.createElement('small');
    sub.textContent = showPath ? (entry.isUpload ? 'Uploads' : entry.path.split('/').slice(0, -1).join('/') || 'Workspace') : '';
    sub.hidden = !showPath;
    label.append(sub);
    nm.append(label);
    const touched = entry.type === 'file' ? touchedMap.get(entry.path) : null;
    if (touched) {
      const tag = document.createElement('span');
      tag.className = `fx-tag ${touched.action}`;
      tag.textContent = touched.action === 'write' ? 'created' : touched.action === 'edit' ? 'edited' : 'read';
      nm.append(tag);
    }
    const when = document.createElement('span'); when.className = 'fx-cell fx-when'; when.textContent = formatWhen(entry.mtimeMs);
    const type = document.createElement('span'); type.className = 'fx-cell fx-type'; type.textContent = typeLabel(entry);
    const size = document.createElement('span'); size.className = 'fx-cell fx-size'; size.textContent = entry.type === 'dir' ? '' : formatBytes(entry.size);
    // phone summary line
    const meta = document.createElement('span');
    meta.className = 'fx-meta';
    meta.textContent = entry.type === 'dir'
      ? (entry.isUploadsRoot ? `${entry.count || 0} item${entry.count === 1 ? '' : 's'}` : (when.textContent || 'Folder'))
      : [formatBytes(entry.size), when.textContent].filter(Boolean).join(' · ');
    label.append(meta);
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'fx-row-more'; more.setAttribute('aria-label', `Actions for ${entry.name}`);
    more.textContent = '⋮';
    more.addEventListener('click', (e) => { e.stopPropagation(); onSelect(entry); onRowMenu(); });

    r.append(nm, when, type, size, more);
    r.addEventListener('click', () => {
      if (window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 860) onOpen(entry);
      else onSelect(entry);
    });
    r.addEventListener('dblclick', () => onOpen(entry));
    r.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); onOpen(entry); }
      else if (e.key === ' ') { e.preventDefault(); onSelect(entry); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const sib = e.key === 'ArrowDown' ? r.nextElementSibling : r.previousElementSibling;
        let n = sib; while (n && !n.classList.contains('fx-row')) n = e.key === 'ArrowDown' ? n.nextElementSibling : n.previousElementSibling;
        if (n) { n.focus(); onSelect({ path: n.dataset.path }); }
      }
    });
    return r;
  }

  return {
    el: root,
    update(state, entries, touchedList, { loading = false, searching = false } = {}) {
      root.className = `fx-list ${state.viewStyle === 'grid' ? 'grid' : 'details'}`;
      root.replaceChildren();
      const touchedMap = new Map(touchedList.map((t) => [t.path, t]));

      const hdr = document.createElement('div');
      hdr.className = 'fx-lh';
      for (const [k, l] of [['name', 'Name'], ['mtimeMs', 'Date modified'], ['type', 'Type'], ['size', 'Size']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = l + (state.sortKey === k ? (state.sortDir === 'asc' ? ' ▲' : ' ▼') : '');
        b.addEventListener('click', () => onSort(k));
        hdr.append(b);
      }
      root.append(hdr);

      if (loading) { const m = document.createElement('div'); m.className = 'fx-empty'; m.textContent = 'Loading files…'; root.append(m); return; }
      if (!entries.length) {
        const m = document.createElement('div'); m.className = 'fx-empty';
        m.textContent = searching ? 'No matching files.' : 'This folder is empty.';
        root.append(m); return;
      }
      const sorted = sortEntries(entries, state.sortKey, state.sortDir);
      const dirs = sorted.filter((e) => e.type === 'dir');
      const files = sorted.filter((e) => e.type !== 'dir');
      const group = (label, list) => {
        if (!list.length) return;
        const g = document.createElement('div'); g.className = 'fx-grp'; g.textContent = `${label} (${list.length})`; root.append(g);
        const wrap = document.createElement('div'); wrap.className = 'fx-rows';
        for (const e of list) wrap.append(row(e, state, touchedMap, searching));
        root.append(wrap);
      };
      group('Folders', dirs);
      group('Files', files);
    },
  };
}
