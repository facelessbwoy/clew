/**
 * Sandboxed temporary file store for GUI uploads.
 * Stores each uploaded file with mode 0600 alongside a small .meta.json sidecar,
 * and sweeps expired files automatically so ephemeral hosts don't fill up.
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
const SWEEP_INTERVAL_MS = 15 * 60 * 1000;  // 15 minutes

function createUploadStore({
  baseDir = process.env.CLEW_UPLOADS_DIR || path.join(os.tmpdir(), 'skye-uploads'),
  ttlMs = DEFAULT_TTL_MS,
} = {}) {
  const rootDir = path.resolve(baseDir);

  function ensureDir() {
    fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 });
  }

  function isValidId(id) {
    return typeof id === 'string' && UUID_RE.test(id);
  }

  function metaPath(id) {
    return path.join(rootDir, `${id}.meta.json`);
  }

  function resolveInside(filePath) {
    const abs = path.resolve(filePath);
    if (!abs.startsWith(rootDir + path.sep)) return null;
    return abs;
  }

  function save({ name, kind, mimeType, ext, buffer }) {
    ensureDir();
    const id = crypto.randomUUID();
    const safeExt = typeof ext === 'string' && /^\.[a-z0-9]{1,12}$/i.test(ext) ? ext.toLowerCase() : '';
    const storedName = `${id}${safeExt}`;
    const absPath = resolveInside(path.join(rootDir, storedName));
    if (!absPath) throw new Error('Invalid upload storage path');

    const meta = {
      id,
      name,
      kind,
      mimeType,
      ext: safeExt,
      size: buffer.length,
      storedName,
      path: absPath,
      createdAt: Date.now(),
    };

    fs.writeFileSync(absPath, buffer, { mode: 0o600 });
    fs.writeFileSync(metaPath(id), JSON.stringify(meta), { mode: 0o600 });
    return toPublic(meta);
  }

  function get(id) {
    if (!isValidId(id)) return null;
    const mp = resolveInside(metaPath(id));
    if (!mp || !fs.existsSync(mp)) return null;
    try {
      const meta = JSON.parse(fs.readFileSync(mp, 'utf8'));
      const abs = resolveInside(path.join(rootDir, path.basename(String(meta.storedName || ''))));
      if (!abs || !fs.existsSync(abs)) return null;
      return { ...meta, path: abs };
    } catch {
      return null;
    }
  }

  function readBuffer(id) {
    const meta = get(id);
    if (!meta) return null;
    try {
      return { meta, buffer: fs.readFileSync(meta.path) };
    } catch {
      return null;
    }
  }

  function remove(id) {
    if (!isValidId(id)) return false;
    let removed = false;
    const mp = resolveInside(metaPath(id));
    if (mp && fs.existsSync(mp)) {
      try {
        const meta = JSON.parse(fs.readFileSync(mp, 'utf8'));
        const abs = resolveInside(path.join(rootDir, path.basename(String(meta.storedName || ''))));
        if (abs && fs.existsSync(abs)) fs.unlinkSync(abs);
      } catch {
        // best-effort file unlink
      }
      try {
        fs.unlinkSync(mp);
        removed = true;
      } catch {
        // ignore
      }
    }
    return removed;
  }

  function toPublic(meta) {
    return {
      id: meta.id,
      name: meta.name,
      kind: meta.kind,
      mimeType: meta.mimeType,
      size: meta.size,
      previewUrl: `/api/uploads/${meta.id}`,
      createdAt: meta.createdAt,
    };
  }

  function list() {
    sweepExpired();
    if (!fs.existsSync(rootDir)) return [];
    let entries;
    try {
      entries = fs.readdirSync(rootDir);
    } catch {
      return [];
    }
    const items = [];
    for (const entry of entries) {
      if (!entry.endsWith('.meta.json')) continue;
      const id = entry.slice(0, -'.meta.json'.length);
      const meta = get(id);
      if (meta) items.push(toPublic(meta));
    }
    items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return items;
  }

  function sweepExpired(now = Date.now()) {
    if (!fs.existsSync(rootDir)) return 0;
    let swept = 0;
    let entries;
    try {
      entries = fs.readdirSync(rootDir);
    } catch {
      return 0;
    }
    const cutoff = now - ttlMs;
    for (const entry of entries) {
      if (!entry.endsWith('.meta.json')) continue;
      const mp = resolveInside(path.join(rootDir, entry));
      if (!mp) continue;
      try {
        const meta = JSON.parse(fs.readFileSync(mp, 'utf8'));
        if (!meta.createdAt || meta.createdAt < cutoff) {
          remove(meta.id || entry.slice(0, -'.meta.json'.length));
          swept += 1;
        }
      } catch {
        try {
          fs.unlinkSync(mp);
        } catch {
          // ignore
        }
      }
    }
    return swept;
  }

  ensureDir();
  sweepExpired();
  const timer = setInterval(() => sweepExpired(), SWEEP_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    rootDir,
    isValidId,
    save,
    get,
    list,
    readBuffer,
    remove,
    toPublic,
    sweepExpired,
    stop() {
      clearInterval(timer);
    },
  };
}

module.exports = { createUploadStore, DEFAULT_TTL_MS };
