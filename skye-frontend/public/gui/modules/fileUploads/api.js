/**
 * Resilient HTTP client for /api/uploads.
 *
 * Hardened for mobile browsers (Android Chrome content:// handles) and reverse
 * proxies (Render / HTTP/2):
 * 1. Buffers File bytes into an immutable Blob once before upload so content://
 *    file handles cannot drop mid-stream.
 * 2. Sends standard multipart/form-data via XHR (progress bars + timeout + credentials)
 *    with filename in both `?name=` query param and `X-File-Name` header.
 * 3. Automatically retries transient network/proxy drops (status 0, 408, 429, 502-504)
 *    with exponential backoff, falling back to raw binary `fetch()` on the final attempt.
 */
import { DEFAULT_POLICY } from './validator.js';

const UPLOAD_TIMEOUT_MS = 90000;
const RETRY_DELAYS_MS = [600, 1500];
const RETRYABLE_STATUSES = new Set([0, 408, 429, 502, 503, 504]);

export async function fetchUploadPolicy() {
  try {
    const res = await fetch('/api/uploads/policy', { cache: 'no-store', credentials: 'same-origin' });
    if (!res.ok) return DEFAULT_POLICY;
    const data = await res.json();
    if (!data || data.ok === false) return DEFAULT_POLICY;
    return { ...DEFAULT_POLICY, ...data };
  } catch {
    return DEFAULT_POLICY;
  }
}

function readFileIntoBuffer(file) {
  if (file && typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('Could not read file from device.'));
    reader.readAsArrayBuffer(file);
  });
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Upload canceled'), { aborted: true }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Upload canceled'), { aborted: true }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text || '{}');
  } catch {
    return null;
  }
}

function uploadViaMultipartXhr(bytes, fileName, { onProgress, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error('Upload canceled'), { aborted: true }));
      return;
    }
    const encodedName = encodeURIComponent(fileName);
    const url = `/api/uploads?name=${encodedName}`;
    const form = new FormData();
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    form.append('file', blob, fileName);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader('X-File-Name', encodedName);

    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', onAbort);

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      cleanup();
      const body = safeJsonParse(xhr.responseText);
      if (xhr.status >= 200 && xhr.status < 300 && body?.ok && body.file) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(body.file);
      } else {
        const err = new Error(body?.error || `Upload failed (${xhr.status})`);
        err.status = xhr.status;
        err.retryable = RETRYABLE_STATUSES.has(xhr.status);
        reject(err);
      }
    };

    xhr.ontimeout = () => {
      cleanup();
      const err = new Error(`Upload timed out for "${fileName}"`);
      err.status = 0;
      err.retryable = true;
      reject(err);
    };

    xhr.onerror = () => {
      cleanup();
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      const err = new Error(
        offline
          ? `You appear to be offline — could not upload "${fileName}"`
          : `Connection dropped while uploading "${fileName}"`,
      );
      err.status = 0;
      err.retryable = !offline;
      reject(err);
    };

    xhr.onabort = () => {
      cleanup();
      reject(Object.assign(new Error('Upload canceled'), { aborted: true }));
    };

    xhr.send(form);
  });
}

async function uploadViaRawFetch(bytes, fileName, { onProgress, signal }) {
  const encodedName = encodeURIComponent(fileName);
  const url = `/api/uploads?name=${encodedName}`;
  const timeoutCtrl = new AbortController();
  const timer = setTimeout(() => timeoutCtrl.abort(), UPLOAD_TIMEOUT_MS);
  const onParentAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodedName,
      },
      body: bytes,
      signal: timeoutCtrl.signal,
    });
    const text = await res.text();
    const body = safeJsonParse(text);
    if (res.ok && body?.ok && body.file) {
      if (typeof onProgress === 'function') onProgress(100);
      return body.file;
    }
    const err = new Error(body?.error || `Upload failed (${res.status})`);
    err.status = res.status;
    err.retryable = false;
    throw err;
  } catch (err) {
    if (signal?.aborted) {
      throw Object.assign(new Error('Upload canceled'), { aborted: true });
    }
    if (err?.name === 'AbortError') {
      throw new Error(`Upload timed out for "${fileName}"`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

export async function uploadFile(file, { onProgress, onAbortRef } = {}) {
  const fileName = file?.name || 'upload';
  const controller = new AbortController();
  if (typeof onAbortRef === 'function') onAbortRef(() => controller.abort());

  let bytes;
  try {
    bytes = await readFileIntoBuffer(file);
  } catch (err) {
    if (controller.signal.aborted) {
      throw Object.assign(new Error('Upload canceled'), { aborted: true });
    }
    throw new Error(`Could not read "${fileName}" from your device (${err?.message || 'access error'}).`);
  }

  let lastErr = null;
  const maxXhrAttempts = RETRY_DELAYS_MS.length;

  for (let attempt = 0; attempt < maxXhrAttempts; attempt += 1) {
    try {
      return await uploadViaMultipartXhr(bytes, fileName, { onProgress, signal: controller.signal });
    } catch (err) {
      if (err?.aborted) throw err;
      lastErr = err;
      if (!err?.retryable) throw err;
      console.warn(`[uploads] attempt ${attempt + 1} failed for "${fileName}" (status=${err.status ?? 'n/a'}): ${err.message}`);
      if (typeof onProgress === 'function') onProgress(0);
      await sleep(RETRY_DELAYS_MS[attempt], controller.signal);
    }
  }

  // Final fallback: raw binary POST via fetch()
  try {
    return await uploadViaRawFetch(bytes, fileName, { onProgress, signal: controller.signal });
  } catch (err) {
    if (err?.aborted) throw err;
    console.warn(`[uploads] fetch fallback failed for "${fileName}": ${err?.message || err}`);
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (offline) {
      throw new Error(`You appear to be offline — could not upload "${fileName}".`);
    }
    if (typeof err?.status === 'number' && err.status >= 400) {
      throw err;
    }
    const detail = lastErr?.status ? `HTTP ${lastErr.status}` : 'connection reset';
    throw new Error(`Upload failed for "${fileName}" after retries (${detail}). Please try again.`);
  }
}

export async function deleteUploadedFile(id) {
  if (!id) return;
  try {
    await fetch(`/api/uploads/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' });
  } catch {
    // best effort cleanup; server TTL sweep handles leftovers
  }
}
