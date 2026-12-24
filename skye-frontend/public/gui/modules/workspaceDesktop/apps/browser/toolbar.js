/**
 * Chrome-style Browser chrome.
 * - Desktop (>=861px): tab strip, then [< > ↻] [ omnibox ☆ ] [Files ···], then a bookmarks bar.
 * - Phone (<=860px): [<] [ omnibox ] [N] [···]. The tab grid replaces the strip; Forward, Reload,
 *   Mobile frame and Open Files live in the ··· menu (items marked .mb-menu-narrow).
 */
import { ICONS } from '../../../../js/components/icons.js';
import { listEngines } from './engines/index.js';

const MB_ICONS = {
  back: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  forward: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>',
  reload: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/></svg>',
  list: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  star: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
  more: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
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
  tabStrip,
  bookmarkBar,
  onToggleBookmark,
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

  const row = document.createElement('div');
  row.className = 'mb-row-primary';

  // Phone only: back sits next to the omnibox since the nav buttons are hidden there.
  const narrowBackBtn = makeBtn(MB_ICONS.back, 'Back', onBack, 'mb-narrow-only');
  const navBtns = document.createElement('div');
  navBtns.className = 'mb-nav-btns';
  const backBtn = makeBtn(MB_ICONS.back, 'Back', onBack);
  const fwdBtn = makeBtn(MB_ICONS.forward, 'Forward', onForward);
  const reloadBtn = makeBtn(MB_ICONS.reload, 'Reload', onReload);
  navBtns.append(backBtn, fwdBtn, reloadBtn);
  const starBtn = makeBtn(MB_ICONS.star, 'Bookmark this page', () => onToggleBookmark(), 'mb-star');
  const omni = document.createElement('div');
  omni.className = 'mb-omni';
  omni.append(addressBar.el, starBtn);
  const filesBtn = makeBtn(MB_ICONS.list, 'Open Files', onToggleTree, 'mb-files-btn');
  const deviceBtn = makeBtn(MB_ICONS.phone, 'Toggle mobile frame', onToggleDevice, 'mb-device-btn');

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
  let canForwardNow = false;
  let deviceIsMobile = false;
  let bookmarkedNow = false;

  const closeMore = () => { moreMenu.hidden = true; };
  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (!moreWrap.contains?.(e.target)) closeMore();
    });
  }

  const addMenuItem = (label, fn, { disabled = false, active = false, narrow = false } = {}) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `mb-pop-item${active ? ' active' : ''}${narrow ? ' mb-menu-narrow' : ''}`;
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
    addMenuItem('New tab', onNewTab, { narrow: true });
    addMenuItem('Forward', onForward, { narrow: true, disabled: !canForwardNow });
    addMenuItem('Reload', onReload, { narrow: true, disabled: !hasActiveUrl });
    addMenuItem(`${deviceIsMobile ? '● ' : ''}Mobile frame`, onToggleDevice, { narrow: true });
    addMenuItem('Open Files', onToggleTree, { narrow: true });
    addMenuItem(bookmarkedNow ? 'Remove bookmark' : 'Bookmark this page', onToggleBookmark, { disabled: !hasActiveUrl });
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
  row.append(narrowBackBtn, navBtns, omni, deviceBtn, filesBtn, tabsBtn, moreWrap);
  bar.append(tabStrip.el, row, bookmarkBar.el);

  return {
    el: bar,
    update({ canBack, canForward, deviceMode, engineId, hasUrl, tabCount = 1, tabsOpen = false, bookmarked = false }) {
      backBtn.disabled = !canBack;
      starBtn.classList.toggle('on', Boolean(bookmarked));
      starBtn.disabled = !hasUrl;
      starBtn.title = bookmarked ? 'Remove bookmark' : 'Bookmark this page';
      narrowBackBtn.disabled = !canBack;
      canForwardNow = Boolean(canForward);
      deviceIsMobile = deviceMode === 'mobile';
      fwdBtn.disabled = !canForward;
      reloadBtn.disabled = !hasUrl;
      deviceBtn.classList.toggle('active', deviceMode === 'mobile');
      tabsBtn.classList.toggle('active', Boolean(tabsOpen));
      tabCountBox.textContent = tabCount > 99 ? '99+' : String(Math.max(1, tabCount));
      tabsBtn.setAttribute('aria-label', `${tabCount} open tab${tabCount === 1 ? '' : 's'} — manage tabs`);
      currentEngineId = engineId || 'iframe';
      hasActiveUrl = Boolean(hasUrl);
      bookmarkedNow = Boolean(bookmarked);
    },
  };
}
