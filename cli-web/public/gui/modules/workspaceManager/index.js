/**
 * Workspace Viewer module (`modules/workspaceManager/`).
 * Opened from the folder icon in the top-right header. Shows workspace files,
 * highlights files created/edited/read by Claude Code, and provides a line-numbered
 * syntax-highlighted editor + safe Preview/Source pill toggle.
 */
import { createEditor } from './editor.js';
import { createFileTabs } from './fileTabs.js';
import { createFileTree } from './fileTree.js';
import { deleteFile, getDownloadUrl, listDir, readFileRaw, saveFile } from './helpers/api.js';
import { getFileBadge, getFileExt, isDocumentOrArchiveFile, isImageFile, isNotebookFile, isPdfFile, isPreviewable } from './helpers/fileIcons.js';
import { mountMiniBrowser } from './helpers/miniBrowser/index.js';
import { getTouchedFiles } from './helpers/touchedFiles.js';
import { createUploadsFolder, isUploadVirtualPath } from './helpers/uploadsFolder.js';
import { createPreview } from './preview.js';
import { createToolbar } from './toolbar.js';

export function mountWorkspaceManager(root, { getState, onClose }) {
  const uploadsFolder = createUploadsFolder();

  const wm = {
    open: false,
    browserOpen: false,
    lastBrowserFile: '',
    treeOpen: typeof window !== 'undefined' ? window.innerWidth >= 861 : true,
    loadingTree: false,
    dirCache: new Map(), // relDir -> entry[]
    expandedDirs: new Set(),
    openTabs: [], // [{ path, savedContent, draftContent, isBinary, truncated, viewMode, displayName?, previewUrl?, uploadKind?, size?, isUpload? }]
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
  panel.className = 'wm-overlay';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Workspace viewer');

  const body = document.createElement('div');
  body.className = 'wm-body';

  const main = document.createElement('div');
  main.className = 'wm-main';

  const banner = document.createElement('div');
  banner.className = 'wm-banner';
  banner.hidden = true;

  const homePane = document.createElement('div');
  homePane.className = 'wm-home';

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
  previewTab.addEventListener('click', () => { wm.viewMode = 'preview'; syncActiveTab(); render(); });
  sourceTab.addEventListener('click', () => { wm.browserOpen = false; wm.viewMode = 'source'; syncActiveTab(); render(); });
  modePill.append(previewTab, sourceTab);

  const editor = createEditor({
    onChange: (next) => {
      wm.draftContent = next;
      syncActiveTab();
      toolbar.update({
        hasFile: Boolean(wm.activePath),
        isBinary: wm.isBinary,
        dirty: wm.draftContent !== wm.savedContent,
        saving: wm.saving,
        treeOpen: wm.treeOpen,
      });
      fileTabs.update({ tabs: wm.openTabs, activePath: wm.activePath, hidden: false });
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

  const miniBrowser = mountMiniBrowser({
    onNewFile: () => handleNewFile(),
    onToggleTree: () => {
      wm.treeOpen = !wm.treeOpen;
      render();
    },
    onClose: () => {
      if (wm.activePath && isHtmlFile(wm.activePath) && wm.viewMode === 'preview') {
        wm.browserOpen = false;
        wm.viewMode = 'source';
      } else {
        wm.browserOpen = false;
      }
      render();
    },
    getHtmlFiles: collectHtmlFiles,
    onStatus: (msg, isErr) => flashStatus(msg, isErr),
  });

  const tree = createFileTree({
    onOpenFile: (p) => openFile(p),
    onToggleDir: (dir) => toggleDir(dir),
    onCopyPath: (p) => {
      if (navigator.clipboard) navigator.clipboard.writeText(p).catch(() => {});
      flashStatus(`Copied ${p}`);
    },
    onDownload: (p) => triggerDownload(p),
    onDelete: (p) => handleDelete(p),
  });

  const toolbar = createToolbar({
    onSearch: (q) => handleSearch(q),
    onNewFile: () => handleNewFile(),
    onOpenBrowser: () => {
      wm.browserOpen = true;
      wm.lastBrowserFile = '';
      if (wm.activePath && isHtmlFile(wm.activePath)) {
        wm.viewMode = 'preview';
        wm.lastBrowserFile = wm.activePath;
        miniBrowser.openFile(wm.activePath);
      } else {
        miniBrowser.showEmpty();
        miniBrowser.refreshPorts();
      }
      render();
    },
    onToggleTree: () => {
      wm.treeOpen = !wm.treeOpen;
      render();
    },
    onSave: () => handleSave(),
    onDownload: () => wm.activePath && triggerDownload(wm.activePath),
    onClose: () => onClose(),
  });

  const fileTabs = createFileTabs({
    onSelectTab: (p) => selectTab(p),
    onCloseTab: (p) => closeTab(p),
  });

  main.append(banner, homePane, editor.el, preview.el, miniBrowser.el, modePill);
  body.append(tree.el, main);
  panel.append(toolbar.el, fileTabs.el, body);
  root.innerHTML = '';
  root.append(panel);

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
    wm.browserOpen = false;
    wm.lastBrowserFile = '';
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
    if (wm.activePath === filePath && !wm.browserOpen) return;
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
    if (wm.query) wm.treeOpen = true;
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
      wm.browserOpen = false;
      wm.lastBrowserFile = '';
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
        wm.viewMode = isPreviewable(entry.name) ? 'preview' : 'source';
        syncActiveTab();
        render(true);
      } catch (err) {
        flashStatus(err.message, true);
      }
      return;
    }

    if (isImageFile(filePath) || isPdfFile(filePath) || isDocumentOrArchiveFile(filePath)) {
      wm.browserOpen = false;
      wm.lastBrowserFile = '';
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
        wm.viewMode = isPreviewable(wm.activePath) ? 'preview' : 'source';
        wm.browserOpen = false;
        wm.lastBrowserFile = '';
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
      wm.lastBrowserFile = '';
      syncActiveTab();
      if (isHtmlFile(wm.activePath)) miniBrowser.reloadFile(wm.activePath);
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
    const raw = window.prompt('New file path (relative to workspace):');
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

  function renderHome(touched) {
    homePane.innerHTML = '';
    const sec = document.createElement('div');
    sec.className = 'wm-home-inner';

    const title = document.createElement('div');
    title.className = 'wm-home-heading';
    title.textContent = touched.length ? 'Touched in this chat' : 'Workspace files';
    sec.append(title);

    if (touched.length > 0) {
      for (const f of touched.slice(0, 12)) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'wm-recent-row';
        const badge = getFileBadge(f.path);
        const ic = document.createElement('span');
        ic.className = 'wm-file-badge';
        ic.style.color = badge.color;
        ic.textContent = badge.glyph;
        const name = document.createElement('span');
        name.className = 'wm-recent-name';
        name.textContent = f.path;
        const tag = document.createElement('span');
        tag.className = `wm-recent-tag ${f.action}`;
        tag.textContent = f.action === 'write' ? 'created' : f.action === 'edit' ? 'edited' : 'read';
        row.append(ic, name, tag);
        row.addEventListener('click', () => openFile(f.path));
        sec.append(row);
      }
    } else {
      const empty = document.createElement('p');
      empty.className = 'wm-home-empty';
      empty.textContent = 'Files Claude creates, edits, or reads during this chat appear here automatically.';
      sec.append(empty);
    }

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'wm-home-open';
    openBtn.textContent = 'Browse all files…';
    openBtn.addEventListener('click', () => {
      wm.treeOpen = true;
      render();
      toolbar.focusSearch();
    });
    sec.append(openBtn);
    homePane.append(sec);
  }

  function render(resetEditorMode = false) {
    if (!wm.open) return;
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
    const useMiniBrowser = wm.browserOpen || (htmlActive && showPreview);

    panel.classList.toggle('tree-open', wm.treeOpen);
    panel.classList.toggle('browser-active', useMiniBrowser);
    miniBrowser.setTreeOpen(wm.treeOpen);
    fileTabs.update({
      tabs: wm.openTabs,
      activePath: wm.activePath,
      hidden: useMiniBrowser,
    });
    toolbar.update({
      hasFile,
      isBinary: wm.isBinary,
      dirty,
      saving: wm.saving,
      treeOpen: wm.treeOpen,
    });
    renderBanner();
    tree.update(wm, touched);

    if (wm.browserOpen && (!htmlActive || !showPreview)) {
      homePane.hidden = true;
      editor.el.hidden = true;
      preview.el.hidden = true;
      miniBrowser.el.hidden = false;
      modePill.hidden = true;
      return;
    }

    homePane.hidden = hasFile;
    if (!hasFile) {
      editor.el.hidden = true;
      preview.el.hidden = true;
      miniBrowser.el.hidden = true;
      modePill.hidden = true;
      renderHome(touched);
      return;
    }

    if (!canPreview || wm.isBinary) {
      wm.viewMode = wm.isBinary ? 'preview' : 'source';
    }
    const modeShowPreview = wm.viewMode === 'preview';
    modePill.hidden = !(canPreview && !wm.isBinary);
    previewTab.classList.toggle('active', modeShowPreview);
    sourceTab.classList.toggle('active', !modeShowPreview);

    if (modeShowPreview && htmlActive) {
      editor.el.hidden = true;
      preview.el.hidden = true;
      miniBrowser.el.hidden = false;
      if (wm.lastBrowserFile !== wm.activePath) {
        wm.lastBrowserFile = wm.activePath;
        miniBrowser.openFile(wm.activePath);
      }
      return;
    }

    miniBrowser.el.hidden = true;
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
    wm.open = true;
    root.hidden = false;
    wm.error = '';
    wm.browserOpen = false;
    wm.lastBrowserFile = '';
    if (typeof window !== 'undefined') {
      wm.treeOpen = window.innerWidth >= 861;
    }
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

  return {
    setOpen(open) {
      wm.open = Boolean(open);
      root.hidden = !wm.open;
      if (wm.open) {
        if (typeof window !== 'undefined') {
          wm.treeOpen = window.innerWidth >= 861;
        }
        wm.error = '';
        ensureDir('');
        render();
      }
    },
    refresh() {
      if (wm.open && !wm.activePath && !wm.browserOpen) render();
    },
    openFile,
    openUpload,
    openBrowser(target = '') {
      wm.open = true;
      root.hidden = false;
      wm.browserOpen = true;
      wm.lastBrowserFile = '';
      if (target) miniBrowser.openTarget(target);
      else {
        miniBrowser.showEmpty();
        miniBrowser.refreshPorts();
      }
      ensureDir('');
      render();
    },
  };
}
