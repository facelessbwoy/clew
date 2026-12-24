/**
 * Chrome-style Tab Management Overview for helpers/miniBrowser/
 * Inspired by Screenshot_20261217-012135.jpg:
 *   [+] [ N ]           [×]
 *   [ Search your tabs    ]
 *   [Card] [Card] (2-col mobile, 3-4 col desktop; accent border on active tab)
 */
import { ICONS } from '../../../../js/components/icons.js';

function badgeForKind(kind) {
  if (kind === 'port') return { text: '●', cls: 'port' };
  if (kind === 'file') return { text: '<>', cls: 'file' };
  if (kind === 'external') return { text: '↗', cls: 'ext' };
  return { text: '○', cls: 'empty' };
}

export function createTabOverview({ onNewTab, onSelectTab, onCloseTab, onDone }) {
  const overlay = document.createElement('div');
  overlay.className = 'mb-tabs-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Browser tabs');
  overlay.hidden = true;

  const head = document.createElement('div');
  head.className = 'mb-tabs-head';

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'mb-tabs-new-btn';
  newBtn.setAttribute('aria-label', 'New tab');
  newBtn.title = 'New tab';
  newBtn.innerHTML = ICONS.plus;
  newBtn.addEventListener('click', () => onNewTab());

  const countBadge = document.createElement('span');
  countBadge.className = 'mb-tabs-total';

  const doneBtn = document.createElement('button');
  doneBtn.type = 'button';
  doneBtn.className = 'mb-icon-btn mb-tabs-done';
  doneBtn.setAttribute('aria-label', 'Close tab overview');
  doneBtn.title = 'Done';
  doneBtn.innerHTML = ICONS.close;
  doneBtn.addEventListener('click', () => onDone());

  head.append(newBtn, countBadge, doneBtn);

  const searchWrap = document.createElement('div');
  searchWrap.className = 'mb-tabs-search';
  const sIcon = document.createElement('span');
  sIcon.className = 'wm-search-icon';
  sIcon.innerHTML = ICONS.search;
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'mb-tabs-search-input';
  searchInput.placeholder = 'Search your tabs';
  searchInput.setAttribute('aria-label', 'Search browser tabs');
  searchWrap.append(sIcon, searchInput);

  const grid = document.createElement('div');
  grid.className = 'mb-tabs-grid';

  let lastState = { tabs: [], activeId: null };

  const renderGrid = () => {
    const q = searchInput.value.trim().toLowerCase();
    const list = q
      ? lastState.tabs.filter((t) => (
        t.title.toLowerCase().includes(q) || t.raw.toLowerCase().includes(q)
      ))
      : lastState.tabs;

    grid.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-tabs-empty';
      empty.textContent = q ? 'No matching tabs.' : 'No open tabs.';
      grid.append(empty);
      return;
    }

    for (const tab of list) {
      const isActive = tab.id === lastState.activeId;
      const card = document.createElement('div');
      card.className = `mb-tab-card${isActive ? ' active' : ''}`;
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.addEventListener('click', () => onSelectTab(tab.id));
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelectTab(tab.id);
        }
      });

      const top = document.createElement('div');
      top.className = 'mb-tab-card-head';

      const b = badgeForKind(tab.kind);
      const ic = document.createElement('span');
      ic.className = `mb-tab-card-ic ${b.cls}`;
      ic.textContent = b.text;

      const title = document.createElement('span');
      title.className = 'mb-tab-card-title';
      title.textContent = tab.title || 'New tab';

      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.className = 'mb-tab-card-close';
      xBtn.setAttribute('aria-label', `Close ${tab.title || 'tab'}`);
      xBtn.textContent = '×';
      xBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onCloseTab(tab.id);
      });

      top.append(ic, title, xBtn);

      const preview = document.createElement('div');
      preview.className = 'mb-tab-card-body';

      const hostLine = document.createElement('div');
      hostLine.className = 'mb-tab-card-url';
      hostLine.textContent = tab.raw || 'Empty launcher';

      const kindLine = document.createElement('div');
      kindLine.className = 'mb-tab-card-kind';
      kindLine.textContent = tab.kind === 'port'
        ? 'Local dev server'
        : tab.kind === 'file'
          ? 'Sandboxed HTML file'
          : tab.kind === 'external'
            ? 'External page'
            : 'Start page';

      const bar1 = document.createElement('div');
      bar1.className = 'mb-tab-card-skel w70';
      const bar2 = document.createElement('div');
      bar2.className = 'mb-tab-card-skel w45';

      preview.append(hostLine, kindLine, bar1, bar2);
      card.append(top, preview);
      grid.append(card);
    }
  };

  searchInput.addEventListener('input', renderGrid);
  overlay.append(head, searchWrap, grid);

  return {
    el: overlay,
    setOpen(open) {
      overlay.hidden = !open;
      if (open) {
        searchInput.value = '';
        renderGrid();
      }
    },
    isOpen: () => !overlay.hidden,
    update(tabs, activeId) {
      lastState = { tabs: Array.isArray(tabs) ? tabs : [], activeId };
      countBadge.textContent = String(lastState.tabs.length);
      if (!overlay.hidden) renderGrid();
    },
  };
}
