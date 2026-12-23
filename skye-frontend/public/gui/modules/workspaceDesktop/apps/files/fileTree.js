/**
 * Expandable workspace file tree + search results list + row `···` menu.
 * Highlights files created or edited by Skye Agent during the current chat.
 */
import { ICONS } from '../../../../js/components/icons.js';
import { formatBytes, getFileBadge } from '../../services/fileIcons.js';

export function createFileTree({ onOpenFile, onToggleDir, onCopyPath, onDownload, onDelete }) {
  const root = document.createElement('aside');
  root.className = 'wm-tree';
  root.setAttribute('aria-label', 'Workspace files');

  let openMenuPath = null;

  const closeMenu = () => {
    if (openMenuPath) {
      openMenuPath = null;
      root.querySelectorAll('.wm-row-menu').forEach((m) => { m.hidden = true; });
    }
  };
  root.addEventListener('click', (e) => {
    if (!e.target.closest('.wm-more-wrap')) closeMenu();
  });

  function renderEntry(entry, depth, state, touchedMap) {
    const isDir = entry.type === 'dir';
    const isExpanded = isDir && state.expandedDirs.has(entry.path);
    const isActive = !isDir && state.activePath === entry.path;
    const touched = !isDir ? touchedMap.get(entry.path) : null;

    const row = document.createElement('div');
    row.className = `wm-tree-row${isActive ? ' active' : ''}`;
    row.style.paddingLeft = `${10 + depth * 14}px`;

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'wm-row-main';
    main.addEventListener('click', () => {
      if (isDir) onToggleDir(entry.path);
      else onOpenFile(entry.path);
    });

    if (isDir) {
      const chev = document.createElement('span');
      chev.className = `wm-dir-chev${isExpanded ? ' open' : ''}`;
      chev.innerHTML = ICONS.chevRight;
      const ic = document.createElement('span');
      ic.className = 'wm-folder-ic';
      ic.innerHTML = ICONS.folder;
      main.append(chev, ic);
    } else {
      const badge = getFileBadge(entry.isUpload ? entry.name : entry.path);
      const ic = document.createElement('span');
      ic.className = 'wm-file-badge';
      ic.style.color = badge.color;
      ic.textContent = badge.glyph;
      main.append(ic);
    }

    const name = document.createElement('span');
    name.className = 'wm-row-name';
    name.textContent = state.query
      ? (entry.isUpload ? `Uploads/${entry.name}` : entry.path)
      : entry.name;
    main.append(name);

    if (entry.isUploadsRoot && Number(entry.count) > 0) {
      const cnt = document.createElement('span');
      cnt.className = 'wm-upload-count';
      cnt.textContent = String(entry.count);
      main.append(cnt);
    }

    if (touched) {
      const dot = document.createElement('span');
      dot.className = `wm-touched-dot ${touched.action}`;
      dot.title = `${touched.action} by Skye`;
      main.append(dot);
    }
    row.append(main);

    if (!isDir) {
      const moreWrap = document.createElement('div');
      moreWrap.className = 'wm-more-wrap';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'wm-more-btn';
      moreBtn.setAttribute('aria-label', `Actions for ${entry.name}`);
      moreBtn.textContent = '···';

      const menu = document.createElement('div');
      menu.className = 'wm-row-menu';
      menu.hidden = openMenuPath !== entry.path;

      const addAct = (label, cls, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `wm-menu-item${cls ? ` ${cls}` : ''}`;
        b.textContent = label;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          closeMenu();
          fn();
        });
        menu.append(b);
      };
      addAct('Open', '', () => onOpenFile(entry.path));
      addAct('Copy path', '', () => onCopyPath(entry.isUpload ? `Uploads/${entry.name}` : entry.path));
      addAct('Download', '', () => onDownload(entry.path));
      if (entry.size) {
        const sz = document.createElement('div');
        sz.className = 'wm-menu-meta';
        sz.textContent = formatBytes(entry.size);
        menu.append(sz);
      }
      addAct('Delete', 'danger', () => onDelete(entry.path));

      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nextOpen = openMenuPath !== entry.path;
        closeMenu();
        if (nextOpen) {
          openMenuPath = entry.path;
          menu.hidden = false;
        }
      });

      moreWrap.append(moreBtn, menu);
      row.append(moreWrap);
    }

    return row;
  }

  function appendDirChildren(container, dirPath, depth, state, touchedMap) {
    const entries = state.dirCache.get(dirPath) || [];
    for (const entry of entries) {
      container.append(renderEntry(entry, depth, state, touchedMap));
      if (entry.type === 'dir' && state.expandedDirs.has(entry.path)) {
        appendDirChildren(container, entry.path, depth + 1, state, touchedMap);
      }
    }
  }

  return {
    el: root,
    update(state, touchedList) {
      root.innerHTML = '';
      const touchedMap = new Map(touchedList.map((t) => [t.path, t]));

      if (state.loadingTree && !state.dirCache.has('')) {
        const msg = document.createElement('div');
        msg.className = 'wm-tree-empty';
        msg.textContent = 'Loading files…';
        root.append(msg);
        return;
      }

      if (state.query) {
        const head = document.createElement('div');
        head.className = 'wm-tree-section';
        head.textContent = `Search (${state.searchResults.length})`;
        root.append(head);
        if (state.searchResults.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'wm-tree-empty';
          empty.textContent = 'No matching files.';
          root.append(empty);
          return;
        }
        for (const entry of state.searchResults) {
          root.append(renderEntry(entry, 0, state, touchedMap));
        }
        return;
      }

      const list = document.createElement('div');
      list.className = 'wm-tree-list';
      appendDirChildren(list, '', 0, state, touchedMap);
      if (list.children.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'wm-tree-empty';
        empty.textContent = 'Workspace is empty.';
        list.append(empty);
      }
      root.append(list);
    },
  };
}
