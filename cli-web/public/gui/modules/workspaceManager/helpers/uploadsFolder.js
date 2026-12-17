/**
 * Workspace Manager helper for the virtual `Uploads/` directory.
 * Fetches user-uploaded files from GET /api/uploads and exposes them as tree
 * entries without leaking server temp paths into the workspace UI.
 */
export const UPLOADS_DIR = 'Uploads';

export function isUploadVirtualPath(relPath) {
  return relPath === UPLOADS_DIR || String(relPath || '').startsWith(`${UPLOADS_DIR}/`);
}

export function createUploadsFolder() {
  let files = [];
  let loaded = false;

  const toEntry = (f) => ({
    name: f.name,
    path: `${UPLOADS_DIR}/${f.id}`,
    type: 'file',
    size: Number(f.size || 0),
    mtimeMs: Number(f.createdAt || 0),
    isUpload: true,
    uploadId: f.id,
    uploadKind: f.kind || 'text',
    mimeType: f.mimeType || '',
    previewUrl: f.previewUrl || `/api/uploads/${f.id}`,
  });

  async function refresh() {
    try {
      const res = await fetch('/api/uploads', { cache: 'no-store' });
      if (!res.ok) return files;
      const data = await res.json().catch(() => ({}));
      files = Array.isArray(data.files) ? data.files : [];
      loaded = true;
    } catch {
      // keep previous list on transient network error
    }
    return files;
  }

  function getDirEntry() {
    return {
      name: UPLOADS_DIR,
      path: UPLOADS_DIR,
      type: 'dir',
      isUploadsRoot: true,
      count: files.length,
    };
  }

  function getFileEntries() {
    return files.map(toEntry);
  }

  function findByPath(relPath) {
    if (!isUploadVirtualPath(relPath) || relPath === UPLOADS_DIR) return null;
    const id = relPath.slice(UPLOADS_DIR.length + 1);
    const f = files.find((item) => item.id === id);
    return f ? toEntry(f) : null;
  }

  function search(query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    return files
      .filter((f) => `${UPLOADS_DIR}/${f.name}`.toLowerCase().includes(q))
      .map(toEntry);
  }

  async function remove(uploadId) {
    const res = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}`, { method: 'DELETE' });
    if (!res.ok) throw new Error(`Failed to delete upload (${res.status})`);
    files = files.filter((f) => f.id !== uploadId);
  }

  async function readTextContent(entry) {
    const res = await fetch(entry.previewUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error(`File not found or expired (${res.status})`);
    return res.text();
  }

  return {
    UPLOADS_DIR,
    isLoaded: () => loaded,
    refresh,
    getDirEntry,
    getFileEntries,
    findByPath,
    search,
    remove,
    readTextContent,
  };
}
