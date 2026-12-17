/**
 * HTTP route handlers for /api/uploads:
 * - GET    /api/uploads/policy
 * - POST   /api/uploads         (streaming raw binary body + X-File-Name header)
 * - GET    /api/uploads/:id     (sandboxed preview/download with nosniff)
 * - DELETE /api/uploads/:id
 */
'use strict';

const {
  MAX_FILE_SIZE_BYTES,
  getPublicPolicy,
  validateUploadMeta,
  validateUploadContent,
} = require('./policy');

function decodeHeaderFilename(rawHeader, queryName) {
  const candidate = rawHeader || queryName || '';
  try {
    return decodeURIComponent(String(candidate));
  } catch {
    return String(candidate);
  }
}

function readBinaryBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > limitBytes) {
        const err = new Error('File exceeds the 10 MB per-file limit.');
        err.statusCode = 413;
        fail(err);
        req.resume(); // drain cleanly so HTTP 413 can be sent reliably
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });

    req.on('error', fail);
    req.on('aborted', () => fail(Object.assign(new Error('Upload aborted'), { statusCode: 400 })));
  });
}

function createUploadRoutes({ store, sendJson }) {
  async function handleRequest(req, res, pathname, url) {
    if (!pathname.startsWith('/api/uploads')) return false;

    if (pathname === '/api/uploads/policy' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, ...getPublicPolicy() });
      return true;
    }

    if (pathname === '/api/uploads' && req.method === 'GET') {
      sendJson(res, 200, { ok: true, files: store.list() });
      return true;
    }

    if (pathname === '/api/uploads' && req.method === 'POST') {
      const rawName = decodeHeaderFilename(req.headers['x-file-name'], url.searchParams.get('name'));
      const contentLengthHeader = Number(req.headers['content-length']);
      const declaredSize = Number.isFinite(contentLengthHeader) && contentLengthHeader >= 0
        ? contentLengthHeader
        : undefined;

      const metaCheck = validateUploadMeta({ name: rawName, size: declaredSize });
      if (!metaCheck.ok) {
        req.resume();
        sendJson(res, metaCheck.status || 415, { ok: false, error: metaCheck.error });
        return true;
      }

      let buffer;
      try {
        buffer = await readBinaryBody(req, MAX_FILE_SIZE_BYTES);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { ok: false, error: err.message || 'Upload failed' });
        return true;
      }

      const contentCheck = validateUploadContent({ name: rawName, buffer });
      if (!contentCheck.ok) {
        sendJson(res, contentCheck.status || 415, { ok: false, error: contentCheck.error });
        return true;
      }

      try {
        const saved = store.save({
          name: contentCheck.name,
          kind: contentCheck.kind,
          mimeType: contentCheck.mimeType,
          ext: contentCheck.ext,
          buffer,
        });
        sendJson(res, 201, { ok: true, file: saved });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: `Failed to store file: ${err.message}` });
      }
      return true;
    }

    const idMatch = pathname.match(/^\/api\/uploads\/([^/]+)$/);
    if (!idMatch) {
      sendJson(res, 404, { ok: false, error: 'Upload route not found' });
      return true;
    }

    const id = idMatch[1];
    if (!store.isValidId(id)) {
      sendJson(res, 400, { ok: false, error: 'Invalid upload ID' });
      return true;
    }

    if (req.method === 'DELETE') {
      store.remove(id);
      sendJson(res, 200, { ok: true, id });
      return true;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const found = store.readBuffer(id);
      if (!found) {
        sendJson(res, 404, { ok: false, error: 'File not found or expired' });
        return true;
      }
      const { meta, buffer } = found;
      let safeContentType = 'text/plain; charset=utf-8';
      let disp = 'attachment';
      if (meta.kind === 'image' || meta.kind === 'pdf') {
        safeContentType = meta.mimeType;
        disp = 'inline';
      } else if (meta.kind === 'notebook') {
        safeContentType = 'application/json; charset=utf-8';
        disp = 'inline';
      } else if (meta.kind === 'document' || meta.kind === 'archive') {
        safeContentType = meta.mimeType || 'application/octet-stream';
        disp = 'attachment';
      }
      const safeDownloadName = String(meta.name || 'file').replace(/["\r\n]/g, '');

      res.writeHead(200, {
        'Content-Type': safeContentType,
        'Content-Length': buffer.length,
        'Content-Disposition': `${disp}; filename="${safeDownloadName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=300',
      });
      if (req.method === 'HEAD') res.end();
      else res.end(buffer);
      return true;
    }

    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return true;
  }

  return { handleRequest };
}

module.exports = { createUploadRoutes };
