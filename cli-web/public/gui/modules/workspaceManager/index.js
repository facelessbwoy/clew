/**
 * Workspace Viewer module (`modules/workspaceManager/`).
 * Opened from the folder icon in the top-right header. Shows workspace files,
 * highlights files created/edited/read by Claude Code, and provides a line-numbered
 * syntax-highlighted editor + safe Preview/Source pill toggle.
 */
import { createEditor } from './editor.js';
import { createFileTree } from './fileTree.js';
import { deleteFile, getDownloadUrl, listDir, readFileRaw, saveFile } from './helpers/api.js';
import { getFileBadge, isImageFile, isPreviewable } from './helpers/fileIcons.js';
import { getTouchedFiles } from './helpers/touchedFiles.js';
import { createPreview } from './preview.js';
import { createToolbar } from './toolbar.js';

export function mountWorkspaceManager(root, { getState, onClose }) {
  const wm = {
    open: false,
    treeOpen: typeof window !== 'undefined' ? window.innerWidth >= 861 : true,
    loadingTree: false,
    dirCache: new Map(), // relDir -> entry[]
    expandedDirs: new Set(),
    query: '',
    searchResults: [],
    activePath: '',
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
  previewTab.addEventListener('click', () => { wm.viewMode = 'preview'; render(); });
  sourceTab.addEventListener('click', () => { wm.viewMode = 'source'; render(); });
  modePill.append(previewTab, sourceTab);

  const editor = createEditor({
    onChange: (next) => {
      wm.draftContent = next;
      toolbar.update({
        hasFile: Boolean(wm.activePath),
        isBinary: wm.isBinary,
        dirty: wm.draftContent !== wm.savedContent,
        saving: wm.saving,
        treeOpen: wm.treeOpen,
      });
    },
    onSave: () => handleSave(),
  });

  const preview = createPreview();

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
    onToggleTree: () => {
      wm.treeOpen = !wm.treeOpen;
      render();
    },
    onSave: () => handleSave(),
    onDownload: () => wm.activePath && triggerDownload(wm.activePath),
    onClose: () => onClose(),
  });

  main.append(banner, homePane, editor.el, preview.el, modePill);
  body.append(tree.el, main);
  panel.append(toolbar.el, body);
  root.innerHTML = '';
  root.append(panel);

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
    const a = document.createElement('a');
    a.href = getDownloadUrl(filePath, true);
    a.download = filePath.split('/').pop() || 'file';
    document.body.append(a);
    a.click();
    a.remove();
  }

  async function ensureDir(dir = '') {
    wm.loadingTree = true;
    if (dir === '' && !wm.dirCache.has('')) render();
    try {
      const data = await listDir(dir, '');
      wm.dirCache.set(dir, Array.isArray(data.entries) ? data.entries : []);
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
        const data = await listDir('', wm.query);
        wm.searchResults = Array.isArray(data.entries) ? data.entries : [];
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
    if (isImageFile(filePath)) {
      wm.activePath = filePath;
      wm.isBinary = true;
      wm.savedContent = '';
      wm.draftContent = '';
      wm.viewMode = 'preview';
      render();
      return;
    }
    try {
      const data = await readFileRaw(filePath);
      if (!data.exists) {
        flashStatus(`File not found: ${filePath}`, true);
        return;
      }
      wm.activePath = data.path || filePath;
      wm.isBinary = false;
      wm.truncated = Boolean(data.truncated);
      wm.savedContent = String(data.content || '');
      wm.draftContent = wm.savedContent;
      if (resetView) {
        wm.viewMode = isPreviewable(wm.activePath) ? 'preview' : 'source';
      }
      render(true);
      if (wm.truncated) flashStatus('File exceeds 200 KB; download to inspect full content.', true);
    } catch (err) {
      flashStatus(err.message, true);
    }
  }

  async function handleSave() {
    if (!wm.activePath || wm.isBinary || wm.saving) return;
    wm.saving = true;
    render();
    try {
      await saveFile(wm.activePath, wm.draftContent);
      wm.savedContent = wm.draftContent;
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
    if (!window.confirm(`Delete ${filePath}?`)) return;
    try {
      await deleteFile(filePath);
      if (wm.activePath === filePath) {
        wm.activePath = '';
        wm.savedContent = '';
        wm.draftContent = '';
      }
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

    panel.classList.toggle('tree-open', wm.treeOpen);
    toolbar.update({
      hasFile: Boolean(wm.activePath),
      isBinary: wm.isBinary,
      dirty,
      saving: wm.saving,
      treeOpen: wm.treeOpen,
    });
    renderBanner();
    tree.update(wm, touched);

    const hasFile = Boolean(wm.activePath);
    homePane.hidden = hasFile;
    if (!hasFile) {
      editor.el.hidden = true;
      preview.el.hidden = true;
      modePill.hidden = true;
      renderHome(touched);
      return;
    }

    const canPreview = isPreviewable(wm.activePath);
    if (!canPreview || wm.isBinary) {
      wm.viewMode = wm.isBinary ? 'preview' : 'source';
    }
    const showPreview = wm.viewMode === 'preview';
    editor.el.hidden = showPreview;
    preview.el.hidden = !showPreview;
    modePill.hidden = !(canPreview && !wm.isBinary);
    previewTab.classList.toggle('active', showPreview);
    sourceTab.classList.toggle('active', !showPreview);

    if (showPreview) {
      preview.update({ path: wm.activePath, content: wm.draftContent });
    } else {
      editor.update({ path: wm.activePath, content: wm.draftContent, dirty, resetMode: resetEditorMode });
    }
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
      if (wm.open && !wm.activePath) render();
    },
    openFile,
  };
}
