/**
 * In-app Mini Browser (`modules/workspaceDesktop/apps/browser/`).
 * Chrome-style multi-tab navigation bar + rounded-square `[N]` tab counter + Tab Grid Overview.
 * Each tab keeps its own history, URL, title, and live engine mount (ready for Scramjet).
 */
import { getPreviewFileUrl, getPreviewPortUrl } from '../../services/api.js';
import { createAddressBar } from './addressBar.js';
import { createEngine } from './engines/index.js';
import { createTabOverview } from './tabOverview.js';
import { createTabManager } from './tabs.js';
import { createMiniBrowserToolbar } from './toolbar.js';
import { createViewport } from './viewport.js';
import { bookmarks } from './bookmarks.js';
import { createBookmarkBar } from './bookmarkBar.js';
import { createTabStrip } from './tabStrip.js';

export function resolvePreviewTarget(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  const portOnly = raw.match(/^:?(\d{4,5})(\/.*)?$/);
  if (portOnly) {
    const port = Number(portOnly[1]);
    if (port >= 1024 && port <= 65535) {
      const sub = portOnly[2] || '/';
      return { raw: `localhost:${port}${sub}`, title: `localhost:${port}`, url: getPreviewPortUrl(port, sub), kind: 'port' };
    }
  }

  const localMatch = raw.match(/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1):(\d{4,5})(\/.*)?$/i);
  if (localMatch) {
    const port = Number(localMatch[1]);
    if (port >= 1024 && port <= 65535) {
      const sub = localMatch[2] || '/';
      return { raw: `localhost:${port}${sub}`, title: `localhost:${port}`, url: getPreviewPortUrl(port, sub), kind: 'port' };
    }
  }

  if (/^https?:\/\//i.test(raw)) {
    let title = raw;
    try { title = new URL(raw).hostname; } catch {}
    return { raw, title, url: raw, kind: 'external' };
  }

  const cleanRel = raw.replace(/^file:\/\//i, '').replace(/^\.\//, '').replace(/^\/+/, '');
  const title = cleanRel.split('/').pop() || cleanRel;
  return { raw: cleanRel, title, url: getPreviewFileUrl(cleanRel), kind: 'file' };
}

export function mountMiniBrowser({ onNewFile, onToggleTree, getHtmlFiles, onStatus, onTitle } = {}) {
  const root = document.createElement('div');
  root.className = 'mb-root';

  const tabManager = createTabManager();
  let engineId = 'iframe';
  let deviceMode = 'desktop'; // 'desktop' | 'mobile'
  let treeOpen = false;

  const notify = (msg, isErr = false) => {
    if (typeof onStatus === 'function') onStatus(msg, isErr);
  };

  const syncUi = () => {
    const active = tabManager.getActive();
    tabOverview.update(tabManager.getAll(), active ? active.id : null);
    tabStrip.update(tabManager.getAll(), active ? active.id : null);
    bookmarkBar.update(bookmarks.list());
    toolbar.update({
      canBack: Boolean(active && active.history.canBack()),
      canForward: Boolean(active && active.history.canForward()),
      deviceMode,
      treeOpen,
      engineId,
      hasUrl: Boolean(active && active.url),
      tabCount: tabManager.getCount(),
      tabsOpen: tabOverview.isOpen(),
      bookmarked: Boolean(active && active.url && bookmarks.has(active.raw)),
    });
  };

  const mountEngineOnTab = (tab) => {
    if (!tab.mountEl) tab.mountEl = viewport.createTabMount();
    if (tab.engine) tab.engine.destroy();
    const eng = createEngine(engineId);
    eng.mount(tab.mountEl, {
      onLoad: () => {
        tab.status = 'live';
        if (tabManager.getActiveId() === tab.id) {
          addressBar.setDisplay(tab.raw, 'live');
        }
      },
      onError: (msg) => {
        tab.status = 'error';
        if (tabManager.getActiveId() === tab.id) {
          addressBar.setDisplay(tab.raw, 'error');
        }
        notify(msg, true);
      },
    });
    tab.engine = eng;
  };

  const renderActiveTab = () => {
    const active = tabManager.getActive();
    if (!active) return;
    if (typeof onTitle === 'function') onTitle(active.url ? (active.title || active.raw || 'Browser') : 'New tab');
    if (!active.url) {
      addressBar.setDisplay('', 'idle');
      viewport.showEmpty({ ports: addressBar.getPorts(), htmlFiles: getHtmlFiles ? getHtmlFiles() : [], bookmarks: bookmarks.list() });
    } else {
      addressBar.setDisplay(active.raw, active.status || 'loading');
      viewport.showTabMount(active.mountEl);
    }
    syncUi();
  };

  const ensureTab = () => tabManager.getActive() || createNewTab();

  const createNewTab = ({ activate = true } = {}) => {
    const tab = tabManager.create({}, { activate });
    mountEngineOnTab(tab);
    if (activate) {
      tabOverview.setOpen(false);
      renderActiveTab();
      refreshPorts();
    } else {
      syncUi();
    }
    return tab;
  };

  const navigateTab = (tab, entry, { pushHistory = true } = {}) => {
    if (!tab || !entry) return;
    if (pushHistory) tab.history.push(entry);
    tab.raw = entry.raw;
    tab.title = entry.title || entry.raw;
    tab.url = entry.url;
    tab.kind = entry.kind || 'file';
    tab.status = 'loading';
    if (!tab.engine) mountEngineOnTab(tab);
    tab.engine.navigate(entry.url);
    if (tabManager.getActiveId() === tab.id) {
      tabOverview.setOpen(false);
      renderActiveTab();
    } else {
      syncUi();
    }
  };

  const openTarget = (raw, { newTab = false } = {}) => {
    const resolved = resolvePreviewTarget(raw);
    if (!resolved) return;
    let tab = newTab ? null : tabManager.getActive();
    if (!tab) tab = createNewTab({ activate: true });
    navigateTab(tab, resolved, { pushHistory: true });
  };

  const openFile = (relPath) => {
    const existing = tabManager.getAll().find((t) => t.kind === 'file' && t.raw === relPath);
    if (existing) {
      tabManager.activate(existing.id);
      tabOverview.setOpen(false);
      renderActiveTab();
      return;
    }
    const active = ensureTab();
    const resolved = resolvePreviewTarget(relPath);
    if (resolved) navigateTab(active, resolved, { pushHistory: true });
  };

  const switchToTab = (id) => {
    if (!tabManager.activate(id)) return;
    tabOverview.setOpen(false);
    renderActiveTab();
  };

  const closeTabById = (id) => {
    const { closed } = tabManager.close(id);
    if (closed) {
      if (closed.engine) closed.engine.destroy();
      if (closed.mountEl) closed.mountEl.remove();
    }
    if (tabManager.getCount() === 0) {
      createNewTab({ activate: true });
      return;
    }
    renderActiveTab();
  };

  const refreshPorts = async () => {
    const ports = await addressBar.refreshPorts();
    const active = tabManager.getActive();
    if (active && !active.url) {
      viewport.showEmpty({ ports, htmlFiles: getHtmlFiles ? getHtmlFiles() : [], bookmarks: bookmarks.list() });
    }
    return ports;
  };

  const addressBar = createAddressBar({
    onSubmit: (val) => openTarget(val),
    getHtmlFiles,
  });

  const viewport = createViewport({
    onPickPort: (port) => openTarget(`localhost:${port}`),
    onPickFile: (rel) => openTarget(rel),
    onPickTarget: (raw) => openTarget(raw),
    onRefreshPorts: () => refreshPorts(),
  });

  const tabOverview = createTabOverview({
    onNewTab: () => createNewTab({ activate: true }),
    onSelectTab: (id) => switchToTab(id),
    onCloseTab: (id) => closeTabById(id),
    onDone: () => {
      tabOverview.setOpen(false);
      syncUi();
    },
  });

  const tabStrip = createTabStrip({
    onSelect: (id) => switchToTab(id),
    onClose: (id) => closeTabById(id),
    onNew: () => createNewTab({ activate: true }),
  });

  const bookmarkBar = createBookmarkBar({
    onOpen: (raw, { newTab } = {}) => openTarget(raw, { newTab }),
    onRemove: (raw) => { bookmarks.remove(raw); syncUi(); },
  });

  const toolbar = createMiniBrowserToolbar({
    addressBar,
    tabStrip,
    bookmarkBar,
    onToggleBookmark: () => {
      const active = tabManager.getActive();
      if (!active || !active.url) return;
      const on = bookmarks.toggle(active.raw, active.title);
      notify(on ? 'Bookmark added' : 'Bookmark removed');
      renderActiveTab();
    },
    onBack: () => {
      const active = tabManager.getActive();
      const prev = active && active.history.back();
      if (prev) navigateTab(active, prev, { pushHistory: false });
    },
    onForward: () => {
      const active = tabManager.getActive();
      const next = active && active.history.forward();
      if (next) navigateTab(active, next, { pushHistory: false });
    },
    onReload: () => {
      const active = tabManager.getActive();
      if (!active || !active.url || !active.engine) return;
      active.status = 'loading';
      addressBar.setDisplay(active.raw, 'loading');
      active.engine.reload();
    },
    onNewTab: () => createNewTab({ activate: true }),
    onToggleTabs: () => {
      tabOverview.setOpen(!tabOverview.isOpen());
      syncUi();
    },
    onNewFile: () => onNewFile && onNewFile(),
    onToggleDevice: () => {
      deviceMode = deviceMode === 'mobile' ? 'desktop' : 'mobile';
      viewport.setDeviceMode(deviceMode);
      syncUi();
    },
    onToggleTree: () => onToggleTree && onToggleTree(),
    onOpenExternal: () => {
      const active = tabManager.getActive();
      if (active && active.url) window.open(active.url, '_blank', 'noopener,noreferrer');
    },
    onCopyUrl: () => {
      const active = tabManager.getActive();
      if (!active || !active.url) return;
      const full = /^https?:\/\//i.test(active.url) ? active.url : `${window.location.origin}${active.url}`;
      if (navigator.clipboard) navigator.clipboard.writeText(full).catch(() => {});
      notify(`Copied ${full}`);
    },
    onRefreshPorts: () => refreshPorts(),
    onSelectEngine: (nextId) => {
      engineId = nextId || 'iframe';
      for (const tab of tabManager.getAll()) {
        mountEngineOnTab(tab);
        if (tab.url) tab.engine.navigate(tab.url);
      }
      renderActiveTab();
    },
  });

  root.append(toolbar.el, viewport.el, tabOverview.el);
  createNewTab({ activate: true });

  return {
    el: root,
    openTarget,
    openFile,
    openPort: (port, subPath = '/') => openTarget(`localhost:${port}${subPath}`),
    createNewTab,
    closeTab: closeTabById,
    reloadFile(relPath) {
      for (const tab of tabManager.getAll()) {
        if (tab.kind === 'file' && tab.raw === relPath && tab.engine) {
          tab.engine.reload();
        }
      }
    },
    setTreeOpen(open) {
      treeOpen = Boolean(open);
      syncUi();
    },
    showEmpty() {
      const active = ensureTab();
      active.raw = '';
      active.url = '';
      active.title = 'New tab';
      active.kind = 'empty';
      active.status = 'idle';
      active.history.reset();
      if (active.engine) active.engine.navigate('');
      tabOverview.setOpen(false);
      renderActiveTab();
    },
    refreshPorts,
    getDeviceMode: () => deviceMode,
    getEngineId: () => engineId,
    getTabCount: () => tabManager.getCount(),
    getTabs: () => tabManager.getAll(),
    isOverviewOpen: () => tabOverview.isOpen(),
    setOverviewOpen: (open) => { tabOverview.setOpen(open); syncUi(); },
    destroy() {
      for (const tab of tabManager.getAll()) {
        if (tab.engine) tab.engine.destroy();
      }
    },
  };
}
