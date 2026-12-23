/**
 * Multi-file pill tab strip rendered directly below the Workspace Manager toolbar.
 * Shows each open file with its extension badge, filename, dirty indicator, and `×` close button.
 */
import { getFileBadge } from '../../services/fileIcons.js';

export function createFileTabs({ onSelectTab, onCloseTab }) {
  const bar = document.createElement('div');
  bar.className = 'wm-file-tabs';
  bar.setAttribute('role', 'tablist');
  bar.setAttribute('aria-label', 'Open files');
  bar.hidden = true;

  return {
    el: bar,
    update({ tabs = [], activePath = '', hidden = false } = {}) {
      if (hidden || tabs.length === 0) {
        bar.hidden = true;
        bar.innerHTML = '';
        return;
      }
      bar.hidden = false;
      bar.innerHTML = '';

      for (const tab of tabs) {
        const isActive = tab.path === activePath;
        const dirty = !tab.isBinary && tab.draftContent !== tab.savedContent;
        const name = tab.displayName || tab.path.split('/').pop() || tab.path;
        const badge = getFileBadge(name);

        const pill = document.createElement('div');
        pill.className = `wm-file-tab${isActive ? ' active' : ''}`;
        pill.setAttribute('role', 'tab');
        pill.setAttribute('aria-selected', String(isActive));
        pill.title = tab.displayName ? `Uploads/${tab.displayName}` : tab.path;

        const main = document.createElement('button');
        main.type = 'button';
        main.className = 'wm-file-tab-btn';
        main.addEventListener('click', () => onSelectTab(tab.path));

        const ic = document.createElement('span');
        ic.className = 'wm-file-tab-ic';
        ic.style.color = badge.color;
        ic.textContent = badge.glyph;

        const label = document.createElement('span');
        label.className = 'wm-file-tab-name';
        label.textContent = name;

        main.append(ic, label);
        if (dirty) {
          const dot = document.createElement('span');
          dot.className = 'wm-file-tab-dirty';
          dot.title = 'Unsaved changes';
          main.append(dot);
        }

        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'wm-file-tab-close';
        close.setAttribute('aria-label', `Close ${name}`);
        close.title = `Close ${name}`;
        close.textContent = '×';
        close.addEventListener('click', (e) => {
          e.stopPropagation();
          onCloseTab(tab.path);
        });

        pill.append(main, close);
        bar.append(pill);
      }
    },
  };
}
