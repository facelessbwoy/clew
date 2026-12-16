/**
 * In-app Workspace Mini Browser (`modules/workspaceManager/helpers/miniBrowser/`).
 * Inspired by Screenshot_20261217-005813 (full-width) & Screenshot_20261217-005819 (mobile bezel).
 * Previews workspace HTML files via /api/preview/file/* (strict opaque-origin sandbox) and
 * running sandbox dev servers via /api/preview/port/:port/* (loopback-only reverse proxy).
 * Engine-agnostic so Scramjet can be dropped in via engines/scramjetEngine.js later.
 */
import { getPreviewFileUrl, getPreviewPortUrl } from '../api.js';
import { createAddressBar } from './addressBar.js';
import { createEngine } from './engines/index.js';
import { createHistory } from './history.js';
import { createMiniBrowserToolbar } from './toolbar.js';
import { createViewport } from './viewport.js';

export function resolvePreviewTarget(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return null;

  // Shorthand port syntax: ":5173" or "5173"
  const portOnly = raw.match(/^:?(\d{4,5})(\/.*)?$/);
  if (portOnly) {
    const port = Number(portOnly[1]);
    if (port >= 1024 && port <= 65535) {
      const sub = portOnly[2] || '/';
      return { raw: `localhost:${port}${sub}`, url: getPreviewPortUrl(port, sub), kind: 'port' };
    }
  }

  // Localhost / 127.0.0.1 URLs -> route strictly through the sandbox reverse proxy
  const localMatch = raw.match(/^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1):(\d{4,5})(\/.*)?$/i);
  if (localMatch) {
    const port = Number(localMatch[1]);
    if (port >= 1024 && port <= 65535) {
      const sub = localMatch[2] || '/';
      return { raw: `localhost:${port}${sub}`, url: getPreviewPortUrl(port, sub), kind: 'port' };
    }
  }

  // Explicit external http/https URL (used directly now; future Scramjet SW intercepts)
  if (/^https?:\/\//i.test(raw)) {
    return { raw, url: raw, kind: 'external' };
  }

  // Workspace-relative HTML/file path
  const cleanRel = raw.replace(/^file:\/\//i, '').replace(/^\.\//, '').replace(/^\/+/, '');
  return { raw: cleanRel, url: getPreviewFileUrl(cleanRel), kind: 'file' };
}

export function mountMiniBrowser({ onNewFile, onToggleTree, onClose, getHtmlFiles, onStatus } = {}) {
  const root = document.createElement('div');
  root.className = 'mb-root';

  const history = createHistory();
  let engine = createEngine('iframe');
  let engineId = 'iframe';
  let deviceMode = 'desktop'; // 'desktop' | 'mobile'
  let treeOpen = false;

  const notify = (msg, isErr = false) => {
    if (typeof onStatus === 'function') onStatus(msg, isErr);
  };

  const syncToolbar = () => {
    const cur = history.current();
    toolbar.update({
      canBack: history.canBack(),
      canForward: history.canForward(),
      deviceMode,
      treeOpen,
      engineId,
      hasUrl: Boolean(cur && cur.url),
    });
  };

  const navigateEntry = (entry, { pushHistory = true } = {}) => {
    if (!entry) return;
    if (pushHistory) history.push(entry);
    addressBar.setDisplay(entry.raw, 'loading');
    viewport.showEngine();
    engine.navigate(entry.url);
    syncToolbar();
  };

  const openTarget = (raw) => {
    const resolved = resolvePreviewTarget(raw);
    if (!resolved) return;
    navigateEntry(resolved, { pushHistory: true });
  };

  const mountActiveEngine = () => {
    engine.destroy();
    engine = createEngine(engineId);
    engine.mount(viewport.mountNode, {
      onLoad: () => {
        const cur = history.current();
        if (cur) addressBar.setDisplay(cur.raw, 'live');
      },
      onError: (msg) => {
        const cur = history.current();
        if (cur) addressBar.setDisplay(cur.raw, 'error');
        notify(msg, true);
      },
    });
  };

  const refreshPorts = async () => {
    const ports = await addressBar.refreshPorts();
    if (!history.current()) {
      viewport.showEmpty({ ports, htmlFiles: getHtmlFiles ? getHtmlFiles() : [] });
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
    onRefreshPorts: () => refreshPorts(),
  });

  const toolbar = createMiniBrowserToolbar({
    addressBar,
    onBack: () => {
      const prev = history.back();
      if (prev) navigateEntry(prev, { pushHistory: false });
    },
    onForward: () => {
      const next = history.forward();
      if (next) navigateEntry(next, { pushHistory: false });
    },
    onReload: () => {
      const cur = history.current();
      if (!cur) return;
      addressBar.setDisplay(cur.raw, 'loading');
      engine.reload();
    },
    onNewFile: () => onNewFile && onNewFile(),
    onToggleDevice: () => {
      deviceMode = deviceMode === 'mobile' ? 'desktop' : 'mobile';
      viewport.setDeviceMode(deviceMode);
      syncToolbar();
    },
    onToggleTree: () => onToggleTree && onToggleTree(),
    onOpenExternal: () => {
      const cur = history.current();
      if (cur && cur.url) window.open(cur.url, '_blank', 'noopener,noreferrer');
    },
    onCopyUrl: () => {
      const cur = history.current();
      if (!cur || !cur.url) return;
      const full = /^https?:\/\//i.test(cur.url) ? cur.url : `${window.location.origin}${cur.url}`;
      if (navigator.clipboard) navigator.clipboard.writeText(full).catch(() => {});
      notify(`Copied ${full}`);
    },
    onRefreshPorts: () => refreshPorts(),
    onSelectEngine: (nextId) => {
      engineId = nextId || 'iframe';
      mountActiveEngine();
      const cur = history.current();
      if (cur) {
        viewport.showEngine();
        engine.navigate(cur.url);
      }
      syncToolbar();
    },
    onClose: () => onClose && onClose(),
  });

  root.append(toolbar.el, viewport.el);
  mountActiveEngine();
  viewport.showEmpty({ ports: [], htmlFiles: getHtmlFiles ? getHtmlFiles() : [] });
  syncToolbar();

  return {
    el: root,
    openTarget,
    openFile: (relPath) => openTarget(relPath),
    openPort: (port, subPath = '/') => openTarget(`localhost:${port}${subPath}`),
    setTreeOpen(open) {
      treeOpen = Boolean(open);
      syncToolbar();
    },
    showEmpty() {
      history.reset();
      engine.navigate('');
      addressBar.setDisplay('', 'idle');
      viewport.showEmpty({ ports: addressBar.getPorts(), htmlFiles: getHtmlFiles ? getHtmlFiles() : [] });
      syncToolbar();
    },
    refreshPorts,
    getDeviceMode: () => deviceMode,
    getEngineId: () => engineId,
    destroy: () => engine.destroy(),
  };
}
