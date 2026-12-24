/**
 * Navigation pane: "Touched in this chat" shortcuts followed by the workspace folder tree.
 * Clicking a folder opens it in the list view; the chevron expands or collapses it.
 */
import { ICONS } from '../../../../js/components/icons.js';
import { getFileBadge } from '../../services/fileIcons.js';

export function createFileTree({ onOpenFile, onToggleDir, onNavigate }) {
  const root = document.createElement('aside');
  root.className = 'fx-nav';
  root.setAttribute('aria-label', 'Workspace navigation');

  const head = (t) => { const d = document.createElement('div'); d.className = 'fx-nh'; d.textContent = t; return d; };

  function item({ depth = 0, active = false, icon, name, onClick, chev, onChev, badge, dot, title }) {
    const row = document.createElement('div');
    row.className = `fx-ni${active ? ' on' : ''}`;
    row.style.paddingLeft = `${8 + depth * 16}px`;
    if (title) row.title = title;
    const c = document.createElement('button');
    c.type = 'button';
    c.className = `fx-ni-chev${chev === undefined ? ' none' : ''}${chev ? ' open' : ''}`;
    c.innerHTML = ICONS.chevRight;
    c.setAttribute('aria-label', chev ? 'Collapse' : 'Expand');
    if (chev !== undefined) c.addEventListener('click', (e) => { e.stopPropagation(); onChev(); });
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'fx-ni-main';
    main.addEventListener('click', onClick);
    main.append(icon);
    const nm = document.createElement('span');
    nm.className = 'fx-ni-name';
    nm.textContent = name;
    main.append(nm);
    if (badge) { const b = document.createElement('span'); b.className = 'fx-ni-badge'; b.textContent = badge; main.append(b); }
    if (dot) { const d = document.createElement('span'); d.className = `fx-dot ${dot}`; main.append(d); }
    row.append(c, main);
    return row;
  }
  const folderIcon = () => { const s = document.createElement('span'); s.className = 'fx-ic folder'; s.innerHTML = ICONS.folder; return s; };
  const fileIcon = (path) => { const b = getFileBadge(path); const s = document.createElement('span'); s.className = 'fx-ic file'; s.style.color = b.color; s.textContent = b.glyph; return s; };

  function walk(container, dir, depth, state) {
    for (const e of state.dirCache.get(dir) || []) {
      if (e.type !== 'dir') continue;
      const open = state.expandedDirs.has(e.path);
      container.append(item({
        depth, active: state.cwd === e.path && !state.activePath, icon: folderIcon(), name: e.name,
        chev: open, onChev: () => onToggleDir(e.path), onClick: () => onNavigate(e.path),
        badge: e.isUploadsRoot && Number(e.count) > 0 ? String(e.count) : '',
      }));
      if (open) walk(container, e.path, depth + 1, state);
    }
  }

  return {
    el: root,
    update(state, touched) {
      root.replaceChildren();
      if (touched.length) {
        root.append(head('Touched in this chat'));
        for (const t of touched.slice(0, 8)) {
          root.append(item({
            icon: fileIcon(t.path), name: t.path.split('/').pop(), title: t.path,
            active: state.activePath === t.path, onClick: () => onOpenFile(t.path),
            dot: t.action === 'write' ? 'created' : t.action === 'edit' ? 'edited' : 'read',
          }));
        }
      }
      root.append(head('Workspace'));
      root.append(item({ active: state.cwd === '' && !state.activePath, icon: folderIcon(), name: 'All files', onClick: () => onNavigate('') }));
      if (state.loadingTree && !state.dirCache.has('')) {
        const m = document.createElement('div'); m.className = 'fx-note'; m.textContent = 'Loading files…'; root.append(m);
      } else walk(root, '', 1, state);
    },
  };
}
