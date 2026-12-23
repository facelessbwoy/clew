/**
 * Top workspace toolbar inspired by Screenshot_20261217-003928 / 004025:
 * - Search/open pill input
 * - Compact action pill cluster: New file (+), File tree toggle, Save (when dirty/editing), Download, Close
 */
import { ICONS } from '../../../../js/components/icons.js';

const WM_ICONS = {
  globe: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18z"/></svg>',
  list: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  save: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>',
};

export function createToolbar({ onSearch, onNewFile, onOpenBrowser, onToggleTree, onSave, onDownload, onClose }) {
  const bar = document.createElement('div');
  bar.className = 'wm-toolbar';

  const searchWrap = document.createElement('div');
  searchWrap.className = 'wm-search-pill';
  const sIcon = document.createElement('span');
  sIcon.className = 'wm-search-icon';
  sIcon.innerHTML = ICONS.search;
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'wm-search-input';
  searchInput.placeholder = 'Search or open file…';
  searchInput.setAttribute('aria-label', 'Search workspace files');
  searchInput.addEventListener('input', () => onSearch(searchInput.value));
  searchWrap.append(sIcon, searchInput);

  const actions = document.createElement('div');
  actions.className = 'wm-actions-pill';

  const makeBtn = (html, title, cls, handler) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `wm-icon-btn${cls ? ` ${cls}` : ''}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = html;
    b.addEventListener('click', handler);
    return b;
  };

  const newBtn = makeBtn(ICONS.plus, 'New file', '', onNewFile);
  const browserBtn = makeBtn(WM_ICONS.globe, 'Open mini browser', '', onOpenBrowser);
  const treeBtn = makeBtn(WM_ICONS.list, 'Toggle file tree', '', onToggleTree);
  const saveBtn = makeBtn(WM_ICONS.save, 'Save changes', 'wm-save-btn', onSave);
  const dlBtn = makeBtn(WM_ICONS.download, 'Download file', '', onDownload);
  const closeBtn = makeBtn(ICONS.close, 'Close workspace viewer', '', onClose);

  actions.append(newBtn, browserBtn, treeBtn, saveBtn, dlBtn, closeBtn);
  bar.append(searchWrap, actions);

  return {
    el: bar,
    focusSearch() { searchInput.focus(); },
    setQuery(q) {
      if (searchInput.value !== q) searchInput.value = q;
    },
    update({ hasFile, isBinary, dirty, saving, treeOpen }) {
      treeBtn.classList.toggle('active', Boolean(treeOpen));
      dlBtn.hidden = !hasFile;
      saveBtn.hidden = !hasFile || isBinary;
      saveBtn.disabled = !dirty || saving;
      saveBtn.classList.toggle('dirty', Boolean(dirty));
      saveBtn.title = saving ? 'Saving…' : (dirty ? 'Save changes' : 'Saved');
    },
  };
}
