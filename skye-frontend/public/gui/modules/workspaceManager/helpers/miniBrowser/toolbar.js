/**
 * Chrome-style Mini Browser navigation bar:
 * - Mobile (<=860px): Row 1 = [ address pill ] [+ [N] ···] (full readable URL bar!),
 *                     Row 2 = [< > ↻]  ...  [📱 ☰ ▭]
 * - Desktop (>=861px): Single horizontal row via `display: contents` + CSS order:
 *                     [< > ↻] [ address pill ] [+ [N] 📱 ☰ ··· ▭]
 * The rounded-square `[N]` button mirrors Chrome's tab counter (Screenshot_20261217-012141).
 */
import { ICONS } from '../../../../js/components/icons.js';
import { listEngines } from './engines/index.js';

const MB_ICONS = {
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  forward: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  reload: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>',
  list: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  more: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
  splitClose: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/></svg>',
};

export function createMiniBrowserToolbar({
  addressBar,
  onBack,
  onForward,
  onReload,
  onNewTab,
  onToggleTabs,
  onNewFile,
  onToggleDevice,
  onToggleTree,
  onOpenExternal,
  onCopyUrl,
  onRefreshPorts,
  onSelectEngine,
  onClose,
}) {
  const bar = document.createElement('div');
  bar.className = 'mb-toolbar';

  const makeBtn = (html, title, onClick, extraCls = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mb-icon-btn${extraCls ? ` ${extraCls}` : ''}`;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = html;
    b.addEventListener('click', onClick);
    return b;
  };

  // Row 1 (primary Chrome bar): address pill + [+  [N]  ···]
  const rowPrimary = document.createElement('div');
  rowPrimary.className = 'mb-row-primary';

  const tabPill = document.createElement('div');
  tabPill.className = 'mb-pill mb-tab-pill';
  const newTabBtn = makeBtn(ICONS.plus, 'New tab', onNewTab);

  // Chrome-style rounded-square tab counter button ([1], [2], ... [11])
  const tabsBtn = document.createElement('button');
  tabsBtn.type = 'button';
  tabsBtn.className = 'mb-icon-btn mb-tabs-btn';
  tabsBtn.title = 'Manage browser tabs';
  tabsBtn.setAttribute('aria-label', 'Manage browser tabs');
  const tabCountBox = document.createElement('span');
  tabCountBox.className = 'mb-tab-count';
  tabCountBox.textContent = '1';
  tabsBtn.append(tabCountBox);
  tabsBtn.addEventListener('click', onToggleTabs);

  const moreWrap = document.createElement('div');
  moreWrap.className = 'mb-more-wrap';
  const moreMenu = document.createElement('div');
  moreMenu.className = 'mb-more-menu';
  moreMenu.hidden = true;
  const moreBtn = makeBtn(MB_ICONS.more, 'Browser options', (e) => {
    e.stopPropagation();
    const opening = moreMenu.hidden;
    if (opening) renderMoreMenu(currentEngineId);
    moreMenu.hidden = !opening;
  });

  let currentEngineId = 'iframe';
  let hasActiveUrl = false;

  const closeMore = () => { moreMenu.hidden = true; };
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (!moreWrap.contains?.(e.target)) closeMore();
    });
  }

  const addMenuItem = (label, fn, { disabled = false, active = false } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mb-pop-item${active ? ' active' : ''}`;
    b.disabled = disabled;
    b.textContent = label;
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeMore();
      fn();
    });
    moreMenu.append(b);
  };

  function renderMoreMenu(engineId) {
    moreMenu.innerHTML = '';
    addMenuItem('New file in workspace', onNewFile);
    addMenuItem('Open in new tab', onOpenExternal, { disabled: !hasActiveUrl });
    addMenuItem('Copy preview URL', onCopyUrl, { disabled: !hasActiveUrl });
    addMenuItem('Detect running servers', onRefreshPorts);

    const sep = document.createElement('div');
    sep.className = 'mb-pop-sep';
    moreMenu.append(sep);

    const lbl = document.createElement('div');
    lbl.className = 'mb-menu-label';
    lbl.textContent = 'Browser engine';
    moreMenu.append(lbl);

    for (const eng of listEngines()) {
      const tag = eng.available ? '' : ' (slot ready)';
      addMenuItem(`${eng.id === engineId ? '● ' : ''}${eng.label}${tag}`, () => onSelectEngine(eng.id), {
        active: eng.id === engineId,
      });
    }
  }

  moreWrap.append(moreBtn, moreMenu);
  tabPill.append(newTabBtn, tabsBtn, moreWrap);
  rowPrimary.append(addressBar.el, tabPill);

  // Row 2 (nav & layout controls): [<  >  ↻]  ...  [📱  ☰  ▭]
  const rowSecondary = document.createElement('div');
  rowSecondary.className = 'mb-row-secondary';

  const navPill = document.createElement('div');
  navPill.className = 'mb-pill mb-nav-pill';
  const backBtn = makeBtn(MB_ICONS.back, 'Back', onBack);
  const fwdBtn = makeBtn(MB_ICONS.forward, 'Forward', onForward);
  const reloadBtn = makeBtn(MB_ICONS.reload, 'Reload preview', onReload);
  navPill.append(backBtn, fwdBtn, reloadBtn);

  const utilPill = document.createElement('div');
  utilPill.className = 'mb-pill mb-util-pill';
  const deviceBtn = makeBtn(MB_ICONS.phone, 'Toggle mobile frame', onToggleDevice);
  const treeBtn = makeBtn(MB_ICONS.list, 'Toggle file tree', onToggleTree);
  const closeBtn = makeBtn(MB_ICONS.splitClose, 'Close browser preview', onClose);
  utilPill.append(deviceBtn, treeBtn, closeBtn);

  rowSecondary.append(navPill, utilPill);
  bar.append(rowSecondary, rowPrimary);

  return {
    el: bar,
    update({ canBack, canForward, deviceMode, treeOpen, engineId, hasUrl, tabCount = 1, tabsOpen = false }) {
      backBtn.disabled = !canBack;
      fwdBtn.disabled = !canForward;
      reloadBtn.disabled = !hasUrl;
      deviceBtn.classList.toggle('active', deviceMode === 'mobile');
      treeBtn.classList.toggle('active', Boolean(treeOpen));
      tabsBtn.classList.toggle('active', Boolean(tabsOpen));
      tabCountBox.textContent = tabCount > 99 ? '99+' : String(Math.max(1, tabCount));
      tabsBtn.setAttribute('aria-label', `${tabCount} open tab${tabCount === 1 ? '' : 's'} — manage tabs`);
      currentEngineId = engineId || 'iframe';
      hasActiveUrl = Boolean(hasUrl);
    },
  };
}
