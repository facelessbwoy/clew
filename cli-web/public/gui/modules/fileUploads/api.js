/**
 * HTTP client for /api/uploads with XHR progress reporting and cancellation.
 */
import { DEFAULT_POLICY } from './validator.js';

export async function fetchUploadPolicy() {
  try {
    const res = await fetch('/api/uploads/policy', { cache: 'no-store' });
    if (!res.ok) return DEFAULT_POLICY;
    const data = await res.json();
    if (!data || data.ok === false) return DEFAULT_POLICY;
    return { ...DEFAULT_POLICY, ...data };
  } catch {
    return DEFAULT_POLICY;
  }
}

export function uploadFile(file, { onProgress, onAbortRef } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads', true);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'upload'));
    if (file.type) xhr.setRequestHeader('X-File-Type', file.type);

    if (typeof onAbortRef === 'function') onAbortRef(() => xhr.abort());

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.ok && body.file) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(body.file);
      } else {
        reject(new Error(body?.error || `Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error(`Network error uploading "${file.name}"`));
    xhr.onabort = () => reject(Object.assign(new Error('Upload canceled'), { aborted: true }));
    xhr.send(file);
  });
}

export async function deleteUploadedFile(id) {
  if (!id) return;
  try {
    await fetch(`/api/uploads/${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    // best effort cleanup; server TTL sweep handles leftovers
  }
}
