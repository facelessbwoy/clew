/**
 * Files app (`modules/workspaceDesktop/apps/files/`).
 * Windows Explorer style file manager: address bar with breadcrumbs, command bar, navigation pane,
 * details list with a preview pane, tabs for open files, line-numbered editor and Preview/Source toggle. It no longer embeds the
 * Mini Browser. HTML previews and "open browser" go through the desktop (`ctx.open('browser')`),
 * and saved HTML files notify open browsers over the bus (`file:saved`).
 */
import { createEditor } from './editor.js';
import { createFileTabs } from './fileTabs.js';
import { createFileTree } from './fileTree.js';
import { deleteFile, getDownloadUrl, listDir, readFileRaw, saveFile } from '../../services/api.js';
import { getFileBadge, getFileExt, isDocumentOrArchiveFile, isImageFile, isNotebookFile, isPdfFile, isPreviewable } from '../../services/fileIcons.js';
import { getTouchedFiles } from '../../services/touchedFiles.js';
import { createUploadsFolder, isUploadVirtualPath } from './uploadsFolder.js';
import { createPreview } from './preview.js';
import { createToolbar } from './toolbar.js';
import { createList } from './list.js';
import { createPreviewPane } from './previewPane.js';

export function mountFilesApp(root, ctx) {
  const getState = () => ctx.services.getState();
  const uploadsFolder = createUploadsFolder();

  const wm = {
    open: true,
    treeOpen: typeof window !== 'undefined' ? window.innerWidth >= 861 : true,
    loadingTree: false,
    dirCache: new Map(), // relDir -> entry[]
    expandedDirs: new Set(),
    openTabs: [], // [{ path, savedContent, draftContent, isBinary, truncated, viewMode, displayName?, previewUrl?, uploadKind?, size?, isUpload? }]
    cwd: '',
    selected: '',
    sortKey: 'name',
    sortDir: 'asc',
    viewStyle: 'details', // 'details' | 'grid'
    pane: typeof window !== 'undefined' ? window.innerWidth >= 1000 : true,
    hist: [],
    fwd: [],
    query: '',
    searchResults: [],
    activePath: '',
    activeMeta: null, // upload/file display metadata
    savedContent: '',
    draftContent: '',
    isBinary: false,
    truncated: false,
    viewMode: 'source', // 'source' | 'preview'
    saving: false,
    error: '',
    statusMsg: '',
  };

  let searchTimer = null;

  const panel = document.createElement('div');
  panel.className = 'wm-overlay wm-embedded fx-files';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Workspace files');

  const body = document.createElement('div');
  body.className = 'wm-body';

  const main = document.createElement('div');
  main.className = 'wm-main';

  const banner = document.createElement('div');
  banner.className = 'wm-banner';
  banner.hidden = true;

  const browseWrap = document.createElement('div');
  browseWrap.className = 'fx-browse';
  const status = document.createElement('div');
  status.className = 'fx-status';

  const modePill = document.createElement('div');
  modePill.className = 'wm-mode-pill';
  modePill.hidden = true;
  const previewTab = document.createElement('button');
  previewTab.type = 'button';
  previewTab.className = 'wm-pill-tab';
  previewTab.textContent = 'Preview';
  const sourceTab = document.createElement('button');
  sourceTab.type = 'button';
  sourceTab.className = 'wm-pill-tab';
  sourceTab.textContent = 'Source';
  previewTab.addEventListener('click', () => {
    // HTML files preview in the Browser app; every other previewable type previews in place.
    if (wm.activePath && isHtmlFile(wm.activePath) && !wm.activeMeta?.isUpload) {
      ctx.open('browser', { file: wm.activePath });
      return;
    }
    wm.viewMode = 'preview'; syncActiveTab(); render();
  });
  sourceTab.addEventListener('click', () => { wm.viewMode = 'source'; syncActiveTab(); render(); });
  modePill.append(previewTab, sourceTab);

  const editor = createEditor({
    onChange: (next) => {
      wm.draftContent = next;
      syncActiveTab();
      const entries = entriesOfView();
      toolbar.update(toolbarState('file', entries, null));
      fileTabs.update({ tabs: wm.openTabs, activePath: wm.activePath, browseLabel: wm.cwd ? wm.cwd.split('/').pop() : 'Workspace' });
      status.textContent = `${wm.activeMeta?.displayName || wm.activePath}${wm.draftContent !== wm.savedContent ? '   ·   Unsaved changes' : ''}`;
    },
    onSave: () => handleSave(),
  });

  const preview = createPreview();

  const isHtmlFile = (p) => {
    const ext = getFileExt(p);
    return ext === 'html' || ext === 'htm';
  };

  const collectHtmlFiles = () => {
    const set = new Set();
    for (const entries of wm.dirCache.values()) {
      for (const e of entries) {
        if (e.type === 'file' && isHtmlFile(e.path)) set.add(e.path);
      }
    }
    for (const t of getTouchedFiles(getState())) {
      if (isHtmlFile(t.path)) set.add(t.path);
    }
    return [...set];
  };

  // The Browser app asks for the HTML files it can offer on its start page.
  ctx.services.registerHtmlFiles?.(collectHtmlFiles);

  const tree = createFileTree({
    onOpenFile: (p) => openFile(p),
    onToggleDir: (dir) => toggleDir(dir),
    onNavigate: (dir) => navigate(dir),
  });

  const list = createList({
    onSelect: (e) => { wm.selected = e.path; render(); },
    onOpen: (e) => openEntry(e),
    onSort: (k) => setSort(k),
    onRowMenu: () => toolbar.openMenu(),
  });

  const pane = createPreviewPane({
    onOpen: (e) => openEntry(e),
    onOpenBrowser: (e) => ctx.open('browser', { file: e.path }),
  });

  const toolbar = createToolbar({
    onSearch: (q) => handleSearch(q),
    onNew: () => handleNewFile(),
    onOpenBrowser: () => {
      const target = wm.activePath || selectedEntry()?.path || '';
      const entry = selectedEntry();
      if (target && isHtmlFile(target) && !(wm.activePath ? wm.activeMeta?.isUpload : entry?.isUpload)) ctx.open('browser', { file: target });
      else ctx.open('browser', {});
    },
    onToggleNav: () => { wm.treeOpen = !wm.treeOpen; render(); },
    onTogglePane: () => { wm.pane = !wm.pane; render(); },
    onSave: () => handleSave(),
    onCopyPath: () => { const p = targetPath(); if (!p) return; if (navigator.clipboard) navigator.clipboard.writeText(p).catch(() => {}); flashStatus(`Copied ${p}`); },
    onRename: () => handleRename(),
    onDownload: () => { const p = targetPath(); if (p) triggerDownload(p); },
    onDelete: () => { const p = targetPath(); if (p) handleDelete(p); },
    onBack: () => goBack(),
    onForward: () => goForward(),
    onUp: () => goUp(),
    onUpOrBack: () => { if (wm.activePath) selectBrowse(); else goUp(); },
    onRefresh: () => { wm.dirCache.delete(wm.cwd); ensureDir(wm.cwd); if (wm.cwd) ensureDir(''); flashStatus('Refreshed'); },
    onNavigate: (dir) => navigate(dir),
    onSort: (k) => setSort(k),
    onView: (v) => { wm.viewStyle = v; render(); },
  });

  const fileTabs = createFileTabs({
    onSelectTab: (p) => selectTab(p),
    onSelectBrowse: () => selectBrowse(),
    onCloseTab: (p) => closeTab(p),
  });

  browseWrap.append(list.el, pane.el);
  main.append(banner, browseWrap, editor.el, preview.el, modePill);
  const scrim = document.createElement('div');
  scrim.className = 'fx-scrim';
  scrim.addEventListener('click', () => { wm.treeOpen = false; render(); });
  body.append(tree.el, main, scrim);
  const fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'fx-fab';
  fab.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>New';
  fab.addEventListener('click', () => handleNewFile());
  panel.append(toolbar.el, fileTabs.el, body, status, fab);
  root.replaceChildren(panel);

  const entriesOfView = () => (wm.query ? wm.searchResults : (wm.dirCache.get(wm.cwd) || []));
  const selectedEntry = () => entriesOfView().find((e) => e.path === wm.selected) || null;
  /** The file or folder the command bar acts on: the open file, else the selected row. */
  function targetPath() { return wm.activePath || wm.selected || ''; }
  const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

  function navigate(dir, { push = true } = {}) {
    syncActiveTab();
    if (push && dir !== wm.cwd) { wm.hist.push(wm.cwd); wm.fwd = []; }
    wm.cwd = dir;
    wm.selected = '';
    wm.query = '';
    wm.searchResults = [];
    toolbar.setQuery('');
    applyTab(null);
    // keep every ancestor expanded so the nav pane shows where we are
    const parts = dir.split('/').filter(Boolean);
    let acc = '';
    for (const part of parts) { acc = acc ? `${acc}/${part}` : part; wm.expandedDirs.add(acc); }
    if (typeof window !== 'undefined' && window.innerWidth <= 860) wm.treeOpen = false;
    if (!wm.dirCache.has(dir)) ensureDir(dir);
    render();
  }
  function goBack() { if (!wm.hist.length) return; wm.fwd.push(wm.cwd); navigate(wm.hist.pop(), { push: false }); }
  function goForward() { if (!wm.fwd.length) return; wm.hist.push(wm.cwd); navigate(wm.fwd.pop(), { push: false }); }
  function goUp() { if (wm.activePath) { selectBrowse(); return; } if (wm.cwd) navigate(dirOf(wm.cwd)); }
  function selectBrowse() { syncActiveTab(); applyTab(null); render(); }
  function openEntry(e) { if (e.type === 'dir') navigate(e.path); else openFile(e.path); }
  function setSort(k) {
    if (wm.sortKey === k) wm.sortDir = wm.sortDir === 'asc' ? 'desc' : 'asc';
    else { wm.sortKey = k; wm.sortDir = 'asc'; }
    render();
  }

  async function handleRename() {
    const p = targetPath();
    if (!p || isUploadVirtualPath(p)) return;
    const entry = wm.activePath ? null : selectedEntry();
    if (entry && entry.type === 'dir') return;
    const oldName = p.split('/').pop();
    const next = String(window.prompt('Rename to:', oldName) || '').trim().replace(/[\\/]+/g, '');
    if (!next || next === oldName) return;
    const newPath = dirOf(p) ? `${dirOf(p)}/${next}` : next;
    try {
      if (wm.activePath === p) syncActiveTab();
      const tab = findTab(p);
      let content;
      if (tab && !tab.isBinary) content = tab.draftContent;
      else {
        const data = await readFileRaw(p);
        if (!data.exists) throw new Error(`File not found: ${p}`);
        if (data.truncated) throw new Error('File is too large to rename here.');
        content = String(data.content || '');
      }
      await saveFile(newPath, content);
      await deleteFile(p);
      if (tab) { tab.path = newPath; tab.savedContent = content; tab.draftContent = content; if (wm.activePath === p) wm.activePath = newPath; }
      if (wm.selected === p) wm.selected = newPath;
      wm.dirCache.delete(dirOf(p));
      await ensureDir(dirOf(p));
      flashStatus(`Renamed to ${next}`);
    } catch (err) {
      flashStatus(err.message, true);
    }
  }

  function findTab(filePath) {
    return wm.openTabs.find((t) => t.path === filePath) || null;
  }

  function syncActiveTab() {
    if (!wm.activePath) return;
    const existing = findTab(wm.activePath);
    if (existing) {
      existing.savedContent = wm.savedContent;
      existing.draftContent = wm.draftContent;
      existing.isBinary = wm.isBinary;
      existing.truncated = wm.truncated;
      existing.viewMode = wm.viewMode;
      existing.meta = wm.activeMeta;
      existing.displayName = wm.activeMeta?.displayName || '';
    } else {
      wm.openTabs.push({
        path: wm.activePath,
        savedContent: wm.savedContent,
        draftContent: wm.draftContent,
        isBinary: wm.isBinary,
        truncated: wm.truncated,
        viewMode: wm.viewMode,
        meta: wm.activeMeta,
        displayName: wm.activeMeta?.displayName || '',
      });
    }
  }

  function applyTab(tab) {
    if (!tab) {
      wm.activePath = '';
      wm.activeMeta = null;
      wm.savedContent = '';
      wm.draftContent = '';
      wm.isBinary = false;
      wm.truncated = false;
      wm.viewMode = 'source';
      return;
    }
    wm.activePath = tab.path;
    wm.activeMeta = tab.meta || null;
    wm.savedContent = tab.savedContent;
    wm.draftContent = tab.draftContent;
    wm.isBinary = tab.isBinary;
    wm.truncated = tab.truncated;
    wm.viewMode = tab.viewMode;
  }

  function selectTab(filePath) {
    if (wm.activePath === filePath) return;
    syncActiveTab();
    const target = findTab(filePath);
    if (!target) return;
    applyTab(target);
    render(true);
  }

  function closeTab(filePath, { force = false } = {}) {
    const idx = wm.openTabs.findIndex((t) => t.path === filePath);
    if (idx < 0) return;
    const tab = wm.openTabs[idx];
    const isDirty = filePath === wm.activePath
      ? (!wm.isBinary && wm.draftContent !== wm.savedContent)
      : (!tab.isBinary && tab.draftContent !== tab.savedContent);
    if (!force && isDirty && !window.confirm(`Discard unsaved changes to ${filePath}?`)) return;
    if (wm.activePath === filePath) syncActiveTab();
    wm.openTabs.splice(idx, 1);
    if (wm.activePath === filePath) {
      const next = wm.openTabs[Math.min(idx, wm.openTabs.length - 1)] || null;
      applyTab(next);
    }
    render(true);
  }

  function flashStatus(msg, isErr = false) {
    wm.statusMsg = isErr ? '' : msg;
    wm.error = isErr ? msg : '';
    renderBanner();
    if (!isErr) {
      setTimeout(() => {
        if (wm.statusMsg === msg) {
          wm.statusMsg = '';
          renderBanner();
        }
      }, 2200);
    }
  }

  function renderBanner() {
    const text = wm.error || wm.statusMsg;
    banner.hidden = !text;
    banner.className = `wm-banner${wm.error ? ' error' : ''}`;
    banner.textContent = text || '';
  }

  function triggerDownload(filePath) {
    const up = uploadsFolder.findByPath(filePath);
    const a = document.createElement('a');
    a.href = up ? up.previewUrl : getDownloadUrl(filePath, true);
    a.download = up ? up.name : (filePath.split('/').pop() || 'file');
    document.body.append(a);
    a.click();
    a.remove();
  }

  async function ensureDir(dir = '') {
    if (dir === uploadsFolder.UPLOADS_DIR) {
      await uploadsFolder.refresh();
      wm.dirCache.set(uploadsFolder.UPLOADS_DIR, uploadsFolder.getFileEntries());
      if (wm.dirCache.has('')) {
        const rest = (wm.dirCache.get('') || []).filter((e) => !e.isUploadsRoot);
        wm.dirCache.set('', [uploadsFolder.getDirEntry(), ...rest]);
      }
      render();
      return;
    }
    wm.loadingTree = true;
    if (dir === '' && !wm.dirCache.has('')) render();
    try {
      const [data] = await Promise.all([
        listDir(dir, ''),
        dir === '' ? uploadsFolder.refresh() : Promise.resolve(),
      ]);
      const entries = Array.isArray(data.entries) ? data.entries : [];
      if (dir === '') {
        wm.dirCache.set(uploadsFolder.UPLOADS_DIR, uploadsFolder.getFileEntries());
        wm.dirCache.set('', [uploadsFolder.getDirEntry(), ...entries.filter((e) => e.path !== uploadsFolder.UPLOADS_DIR)]);
      } else {
        wm.dirCache.set(dir, entries);
      }
    } catch (err) {
      flashStatus(err.message, true);
    } finally {
      wm.loadingTree = false;
      render();
    }
  }

  async function toggleDir(dir) {
    if (wm.expandedDirs.has(dir)) {
      wm.expandedDirs.delete(dir);
      render();
      return;
    }
    wm.expandedDirs.add(dir);
    if (!wm.dirCache.has(dir)) await ensureDir(dir);
    else render();
  }

  function handleSearch(raw) {
    wm.query = String(raw || '').trim();
    if (wm.query && wm.activePath) { syncActiveTab(); applyTab(null); }
    if (searchTimer) clearTimeout(searchTimer);
    if (!wm.query) {
      wm.searchResults = [];
      render();
      return;
    }
    searchTimer = setTimeout(async () => {
      try {
        const [data] = await Promise.all([
          listDir('', wm.query),
          uploadsFolder.refresh(),
        ]);
        const wsHits = Array.isArray(data.entries) ? data.entries : [];
        const upHits = uploadsFolder.search(wm.query);
        wm.searchResults = [...upHits, ...wsHits];
        render();
      } catch (err) {
        flashStatus(err.message, true);
      }
    }, 160);
  }

  async function openFile(filePath, { resetView = true } = {}) {
    wm.error = '';
    if (typeof window !== 'undefined' && window.innerWidth <= 860) {
      wm.treeOpen = false;
    }
    syncActiveTab();
    const alreadyOpen = findTab(filePath);
    if (alreadyOpen && resetView) {
      applyTab(alreadyOpen);
      render(true);
      return;
    }

    // Virtual Uploads/ directory entries (images, PDFs, or text files from /api/uploads)
    if (isUploadVirtualPath(filePath)) {
      const entry = uploadsFolder.findByPath(filePath);
      if (!entry) {
        flashStatus('Uploaded file not found or expired.', true);
        return;
      }
      wm.activePath = filePath;
      wm.activeMeta = {
        displayName: entry.name,
        previewUrl: entry.previewUrl,
        uploadKind: entry.uploadKind,
        size: entry.size,
        isUpload: true,
        uploadId: entry.uploadId,
      };
      if (entry.uploadKind === 'image' || entry.uploadKind === 'pdf' || entry.uploadKind === 'document' || entry.uploadKind === 'archive') {
        wm.isBinary = true;
        wm.truncated = false;
        wm.savedContent = '';
        wm.draftContent = '';
        wm.viewMode = 'preview';
        syncActiveTab();
        render();
        return;
      }
      try {
        const text = await uploadsFolder.readTextContent(entry);
        wm.isBinary = false;
        wm.truncated = false;
        wm.savedContent = text;
        wm.draftContent = text;
        wm.viewMode = isPreviewable(entry.name) && !isHtmlFile(entry.name) ? 'preview' : 'source';
        syncActiveTab();
        render(true);
      } catch (err) {
        flashStatus(err.message, true);
      }
      return;
    }

    if (isImageFile(filePath) || isPdfFile(filePath) || isDocumentOrArchiveFile(filePath)) {
      wm.activePath = filePath;
      const uKind = isPdfFile(filePath)
        ? 'pdf'
        : (isImageFile(filePath)
          ? 'image'
          : (getFileExt(filePath) === 'zip' ? 'archive' : 'document'));
      wm.activeMeta = {
        displayName: filePath.split('/').pop() || filePath,
        previewUrl: getDownloadUrl(filePath, false),
        uploadKind: uKind,
        size: 0,
        isUpload: false,
      };
      wm.isBinary = true;
      wm.truncated = false;
      wm.savedContent = '';
      wm.draftContent = '';
      wm.viewMode = 'preview';
      syncActiveTab();
      render();
      return;
    }
    try {
      // Load workspace .ipynb notebooks via raw download route (up to 10 MB)
      // instead of /api/tool/file-raw's 200 KB cap so notebooks with plots parse cleanly.
      let data;
      if (isNotebookFile(filePath)) {
        const res = await fetch(getDownloadUrl(filePath, false), { cache: 'no-store' });
        if (!res.ok) {
          flashStatus(`File not found: ${filePath}`, true);
          return;
        }
        data = { exists: true, path: filePath, truncated: false, content: await res.text() };
      } else {
        data = await readFileRaw(filePath);
      }
      if (!data.exists) {
        flashStatus(`File not found: ${filePath}`, true);
        return;
      }
      wm.activePath = data.path || filePath;
      wm.activeMeta = null;
      wm.isBinary = false;
      wm.truncated = Boolean(data.truncated);
      wm.savedContent = String(data.content || '');
      wm.draftContent = wm.savedContent;
      if (resetView) {
        wm.viewMode = isPreviewable(wm.activePath) && !isHtmlFile(wm.activePath) ? 'preview' : 'source';
      }
      syncActiveTab();
      render(true);
      if (wm.truncated) flashStatus('File exceeds 200 KB; download to inspect full content.', true);
    } catch (err) {
      flashStatus(err.message, true);
    }
  }

  async function handleSave() {
    if (!wm.activePath || wm.isBinary || wm.saving || wm.activeMeta?.isUpload) return;
    wm.saving = true;
    render();
    try {
      await saveFile(wm.activePath, wm.draftContent);
      wm.savedContent = wm.draftContent;
      syncActiveTab();
      ctx.bus.emit('file:saved', { path: wm.activePath });
      flashStatus(`Saved ${wm.activePath}`);
      const parent = wm.activePath.includes('/') ? wm.activePath.slice(0, wm.activePath.lastIndexOf('/')) : '';
      ensureDir(parent);
    } catch (err) {
      flashStatus(err.message, true);
    } finally {
      wm.saving = false;
      render();
    }
  }

  async function handleNewFile() {
    const raw = window.prompt('New file path (relative to workspace):', wm.cwd && !isUploadVirtualPath(wm.cwd) ? `${wm.cwd}/` : '');
    const rel = String(raw || '').trim().replace(/^\/+/, '');
    if (!rel) return;
    try {
      await saveFile(rel, '');
      wm.dirCache.clear();
      await ensureDir('');
      await openFile(rel, { resetView: false });
      wm.viewMode = 'source';
      render(true);
      editor.setEditing(true);
    } catch (err) {
      flashStatus(err.message, true);
    }
  }

  async function handleDelete(filePath) {
    const up = uploadsFolder.findByPath(filePath);
    const label = up ? `Uploads/${up.name}` : filePath;
    if (!window.confirm(`Delete ${label}?`)) return;
    try {
      if (up) {
        await uploadsFolder.remove(up.uploadId);
        if (findTab(filePath)) closeTab(filePath, { force: true });
        else if (wm.activePath === filePath) applyTab(null);
        await ensureDir(uploadsFolder.UPLOADS_DIR);
        flashStatus(`Deleted ${label}`);
        return;
      }
      await deleteFile(filePath);
      if (wm.selected === filePath) wm.selected = '';
      if (findTab(filePath)) closeTab(filePath, { force: true });
      else if (wm.activePath === filePath) applyTab(null);
      const parent = filePath.includes('/') ? filePath.slice(0, filePath.lastIndexOf('/')) : '';
      wm.dirCache.delete(parent);
      await ensureDir(parent);
      flashStatus(`Deleted ${filePath}`);
    } catch (err) {
      flashStatus(err.message, true);
    }
  }

  function toolbarState(mode, entries, sel) {
    const hasFile = Boolean(wm.activePath);
    const dirty = wm.draftContent !== wm.savedContent;
    return {
    mode,
    cwd: wm.cwd,
    filePath: wm.activePath,
    displayName: wm.activeMeta?.displayName || '',
    count: entries.length,
    canBack: wm.hist.length > 0,
    canForward: wm.fwd.length > 0,
    navOpen: wm.treeOpen,
    pane: wm.pane,
    sortKey: wm.sortKey,
    sortDir: wm.sortDir,
    viewStyle: wm.viewStyle,
    dirty,
    saving: wm.saving,
    isBinary: wm.isBinary,
    hasTarget: hasFile || Boolean(sel),
    canRename: hasFile ? !wm.activeMeta?.isUpload : Boolean(sel && sel.type === 'file' && !sel.isUpload),
    canDownload: hasFile || Boolean(sel && sel.type === 'file'),
    canDelete: hasFile || Boolean(sel && sel.type === 'file'),
    canOpenBrowser: hasFile ? true : true,
    };
  }

  function render(resetEditorMode = false) {
    const touched = getTouchedFiles(getState());
    const dirty = wm.draftContent !== wm.savedContent;

    const hasFile = Boolean(wm.activePath);
    const effectiveName = wm.activeMeta?.displayName || wm.activePath;
    const htmlActive = hasFile && !wm.activeMeta?.isUpload && isHtmlFile(wm.activePath);
    const isMediaBinary = Boolean(
      wm.activeMeta?.uploadKind === 'image'
      || wm.activeMeta?.uploadKind === 'pdf'
      || wm.activeMeta?.uploadKind === 'document'
      || wm.activeMeta?.uploadKind === 'archive',
    );
    const canPreview = hasFile && (isMediaBinary || isPreviewable(effectiveName));
    const showPreview = hasFile && ((!canPreview || wm.isBinary) ? wm.isBinary : wm.viewMode === 'preview');

    panel.classList.toggle('tree-open', wm.treeOpen);
    panel.classList.toggle('has-pane', wm.pane && !hasFile && !wm.query);
    const mode = hasFile ? 'file' : 'browse';
    const entries = entriesOfView();
    const sel = hasFile ? null : selectedEntry();
    const htmlTarget = hasFile ? htmlActive : Boolean(sel && sel.type === 'file' && !sel.isUpload && isHtmlFile(sel.path));
    const cwdName = wm.cwd ? wm.cwd.split('/').pop() : 'Workspace';
    fileTabs.update({ tabs: wm.openTabs, activePath: wm.activePath, browseLabel: cwdName });
    toolbar.update(toolbarState(mode, entries, sel));
    renderBanner();
    tree.update(wm, touched);

    browseWrap.hidden = hasFile;
    fab.hidden = hasFile || Boolean(wm.query);
    status.hidden = false;
    if (!hasFile) {
      editor.el.hidden = true;
      preview.el.hidden = true;
      modePill.hidden = true;
      list.update(wm, entries, touched, {
        loading: wm.loadingTree && !wm.query && !wm.dirCache.has(wm.cwd),
        searching: Boolean(wm.query),
      });
      pane.el.hidden = !(wm.pane && !wm.query);
      const imgUrl = sel && sel.type === 'file' ? (sel.previewUrl || (isImageFile(sel.path) ? getDownloadUrl(sel.path, false) : '')) : '';
      pane.update(sel, { isHtml: htmlTarget, imageUrl: imgUrl });
      const files = entries.filter((e) => e.type === 'file').length;
      status.textContent = wm.query
        ? `${entries.length} result${entries.length === 1 ? '' : 's'}`
        : `${entries.length} item${entries.length === 1 ? '' : 's'}${sel ? `   ·   1 selected` : ''}${files ? '' : ''}`;
      ctx.setTitle(wm.cwd ? `${cwdName} — Files` : 'Files');
      return;
    }
    status.textContent = `${effectiveName}${dirty ? '   ·   Unsaved changes' : ''}`;

    if (!canPreview || wm.isBinary) {
      wm.viewMode = wm.isBinary ? 'preview' : 'source';
    }
    const modeShowPreview = wm.viewMode === 'preview';
    previewTab.classList.toggle('active', modeShowPreview);
    sourceTab.classList.toggle('active', !modeShowPreview);

    ctx.setTitle(`${effectiveName.split('/').pop()}${dirty ? ' •' : ''} — Files`);
    modePill.hidden = !(canPreview && !wm.isBinary);
    previewTab.textContent = htmlActive ? 'Open in Browser' : 'Preview';
    editor.el.hidden = modeShowPreview;
    preview.el.hidden = !modeShowPreview;

    if (modeShowPreview) {
      preview.update({
        path: wm.activePath,
        content: wm.draftContent,
        displayName: wm.activeMeta?.displayName || '',
        previewUrl: wm.activeMeta?.previewUrl || '',
        uploadKind: wm.activeMeta?.uploadKind || '',
        size: wm.activeMeta?.size || 0,
      });
    } else {
      editor.update({ path: effectiveName, content: wm.draftContent, dirty, resetMode: resetEditorMode });
    }
  }

  async function openUpload(att) {
    if (!att) return;
    const rawUrl = typeof att.previewUrl === 'string' ? att.previewUrl : '';
    const uploadId = att.id || (rawUrl.startsWith('/api/uploads/') ? rawUrl.slice('/api/uploads/'.length).split(/[?#]/)[0] : '');
    wm.error = '';
    if (typeof window !== 'undefined') wm.treeOpen = window.innerWidth >= 861;
    if (!uploadId) {
      flashStatus('Uploaded file not found or expired.', true);
      render();
      return;
    }
    render();
    const dirPromise = ensureDir('');
    await uploadsFolder.refresh();
    wm.dirCache.set(uploadsFolder.UPLOADS_DIR, uploadsFolder.getFileEntries());
    await openFile(`${uploadsFolder.UPLOADS_DIR}/${uploadId}`);
    void dirPromise;
  }

  function hasUnsavedChanges() {
    syncActiveTab();
    return wm.openTabs.some((t) => !t.isBinary && t.draftContent !== t.savedContent);
  }

  function handleParams(p = {}) {
    if (p.upload) openUpload(p.upload);
    else if (p.path) openFile(p.path);
    if (p.action === 'new') handleNewFile();
    if (p.browseAll) {
      selectBrowse();
      toolbar.focusSearch();
    }
  }

  // Initial paint, then act on whatever the desktop opened us with.
  ensureDir('');
  render();
  handleParams(ctx.params);

  return {
    onParams: handleParams,
    refresh() { if (!wm.activePath) render(); },
    openFile,
    openUpload,
    newFile: handleNewFile,
    /** Window manager asks before closing so unsaved edits are never lost silently. */
    canClose() {
      return !hasUnsavedChanges() || window.confirm('Discard unsaved changes in Files?');
    },
    onClose() {
      ctx.services.registerHtmlFiles?.(null);
    },
  };
}
