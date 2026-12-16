/**
 * Thin API helper for the Workspace Viewer module (/api/workspace/* & /api/tool/file-raw).
 */
async function readJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export async function listDir(dir = '', query = '') {
  const params = new URLSearchParams();
  if (dir) params.set('dir', dir);
  if (query) params.set('q', query);
  const res = await fetch(`/api/workspace/list?${params.toString()}`);
  return readJson(res);
}

export async function readFileRaw(filePath) {
  const res = await fetch('/api/tool/file-raw', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath }),
  });
  return readJson(res);
}

export async function saveFile(filePath, content) {
  const res = await fetch('/api/workspace/save', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath, content }),
  });
  return readJson(res);
}

export async function deleteFile(filePath) {
  const res = await fetch('/api/workspace/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: filePath }),
  });
  return readJson(res);
}

export function getDownloadUrl(filePath, download = false) {
  const params = new URLSearchParams({ path: filePath });
  if (download) params.set('dl', '1');
  return `/api/workspace/download?${params.toString()}`;
}

export async function listRunningPorts() {
  const res = await fetch('/api/workspace/ports');
  return readJson(res);
}

export function getPreviewFileUrl(relPath) {
  const clean = String(relPath || '').replace(/^\/+/, '');
  const encoded = clean.split('/').map((seg) => encodeURIComponent(seg)).join('/');
  return `/api/preview/file/${encoded}`;
}

export function getPreviewPortUrl(port, subPath = '/') {
  const p = Number(port);
  const sub = String(subPath || '/');
  return `/api/preview/port/${p}${sub.startsWith('/') ? sub : `/${sub}`}`;
}

