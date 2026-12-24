/**
 * Explorer-style tab strip. The first tab is always the folder view ("Browse");
 * every open file adds a tab with its badge, name, unsaved dot and close button.
 */
import { getFileBadge } from '../../services/fileIcons.js';

export function createFileTabs({ onSelectTab, onSelectBrowse, onCloseTab }) {
  const bar = document.createElement('div');
  bar.className = 'fx-tabs';
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Open files');

  return {
    el: bar,
    update({ tabs = [], activePath = '', browseLabel = 'Workspace' } = {}) {
      bar.replaceChildren();
      bar.classList.toggle('solo', tabs.length === 0);
      const browse = document.createElement('button');
      browse.type = 'button';
      browse.className = `fx-tab fx-tab-browse${activePath ? '' : ' active'}`;
      browse.setAttribute('role', 'tab');
      browse.setAttribute('aria-selected', String(!activePath));
      browse.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#e5b567" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
      const bl = document.createElement('span');
      bl.className = 'fx-tab-name';
      bl.textContent = browseLabel;
      browse.append(bl);
      browse.addEventListener('click', () => onSelectBrowse());
      bar.append(browse);

      for (const tab of tabs) {
        const isActive = tab.path === activePath;
        const dirty = !tab.isBinary && tab.draftContent !== tab.savedContent;
        const name = tab.displayName || tab.path.split('/').pop() || tab.path;
        const badge = getFileBadge(name);

        const pill = document.createElement('div');
        pill.className = `fx-tab${isActive ? ' active' : ''}`;
        pill.setAttribute('role', 'tab');
        pill.setAttribute('aria-selected', String(isActive));
        pill.title = tab.displayName ? `Uploads/${tab.displayName}` : tab.path;

        const main = document.createElement('button');
        main.type = 'button';
        main.className = 'fx-tab-main';
        main.addEventListener('click', () => onSelectTab(tab.path));
        const ic = document.createElement('span');
        ic.className = 'fx-tab-ic';
        ic.style.color = badge.color;
        ic.textContent = badge.glyph;
        const label = document.createElement('span');
        label.className = 'fx-tab-name';
        label.textContent = name;
        main.append(ic, label);
        if (dirty) {
          const dot = document.createElement('span');
          dot.className = 'fx-tab-dirty';
          dot.title = 'Unsaved changes';
          main.append(dot);
        }
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'fx-tab-close';
        close.setAttribute('aria-label', `Close ${name}`);
        close.title = `Close ${name}`;
        close.textContent = '×';
        close.addEventListener('click', (e) => { e.stopPropagation(); onCloseTab(tab.path); });
        pill.append(main, close);
        bar.append(pill);
      }
    },
  };
}
