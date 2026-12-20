/**
 * HTTP route handlers for /api/uploads:
 * - GET    /api/uploads/policy
 * - GET    /api/uploads         (list active uploads for Workspace Uploads/)
 * - POST   /api/uploads         (accepts both multipart/form-data and raw binary body)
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
const { extractBoundary, parseMultipartSingleFile } = require('./multipart');

const MULTIPART_OVERHEAD_BYTES = 256 * 1024;
const MAX_DRAIN_BYTES = MAX_FILE_SIZE_BYTES + 2 * 1024 * 1024;

function decodeHeaderFilename(rawHeader, queryName) {
  const candidate = queryName || rawHeader || '';
  try {
    return decodeURIComponent(String(candidate));
  } catch {
    return String(candidate);
  }
}

function drainRequest(req, maxBytes = MAX_DRAIN_BYTES) {
  return new Promise((resolve) => {
    if (req.complete || req.readableEnded || req.destroyed) return resolve();
    let drained = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 4000);
    req.on('data', (chunk) => {
      drained += chunk.length;
      if (drained >= maxBytes) {
        req.pause();
        finish();
      }
    });
    req.on('end', finish);
    req.on('error', finish);
    req.on('close', finish);
    req.resume();
  });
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

function logUploadFailure(status, detail) {
  console.warn(`[uploads] POST /api/uploads -> ${status} (${detail})`);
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
      const contentType = String(req.headers['content-type'] || '');
      const boundary = extractBoundary(contentType);
      const headerName = decodeHeaderFilename(req.headers['x-file-name'], url.searchParams.get('name'));
      const contentLengthHeader = Number(req.headers['content-length']);
      const declaredSize = Number.isFinite(contentLengthHeader) && contentLengthHeader >= 0
        ? contentLengthHeader
        : undefined;
      const bodyLimit = boundary ? MAX_FILE_SIZE_BYTES + MULTIPART_OVERHEAD_BYTES : MAX_FILE_SIZE_BYTES;

      if (headerName) {
        const metaCheck = validateUploadMeta({
          name: headerName,
          size: boundary && declaredSize !== undefined
            ? (declaredSize > bodyLimit ? declaredSize : undefined)
            : declaredSize,
        });
        if (!metaCheck.ok) {
          await drainRequest(req);
          logUploadFailure(metaCheck.status || 415, `meta name=${metaCheck.name || headerName} size=${declaredSize}`);
          sendJson(res, metaCheck.status || 415, { ok: false, error: metaCheck.error });
          return true;
        }
      } else if (declaredSize !== undefined && declaredSize > bodyLimit) {
        await drainRequest(req);
        logUploadFailure(413, `declaredSize=${declaredSize} limit=${bodyLimit}`);
        sendJson(res, 413, { ok: false, error: 'File exceeds the 10 MB per-file limit.' });
        return true;
      }

      let rawBody;
      try {
        rawBody = await readBinaryBody(req, bodyLimit);
      } catch (err) {
        await drainRequest(req);
        const st = err.statusCode || 400;
        logUploadFailure(st, `body=${err.message} ct=${contentType}`);
        sendJson(res, st, { ok: false, error: err.message || 'Upload failed' });
        return true;
      }

      let fileName = headerName;
      let fileBuffer = rawBody;
      if (boundary) {
        const parsed = parseMultipartSingleFile(rawBody, boundary);
        if (!parsed.ok) {
          logUploadFailure(400, `multipart=${parsed.error} bytes=${rawBody.length}`);
          sendJson(res, 400, { ok: false, error: parsed.error });
          return true;
        }
        fileName = fileName || parsed.filename || 'upload';
        fileBuffer = parsed.buffer;
      }

      const contentCheck = validateUploadContent({ name: fileName, buffer: fileBuffer });
      if (!contentCheck.ok) {
        logUploadFailure(contentCheck.status || 415, `content name=${fileName} bytes=${fileBuffer.length} err=${contentCheck.error}`);
        sendJson(res, contentCheck.status || 415, { ok: false, error: contentCheck.error });
        return true;
      }

      try {
        const saved = store.save({
          name: contentCheck.name,
          kind: contentCheck.kind,
          mimeType: contentCheck.mimeType,
          ext: contentCheck.ext,
          buffer: fileBuffer,
        });
        sendJson(res, 201, { ok: true, file: saved });
      } catch (err) {
        logUploadFailure(500, `store=${err.message}`);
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
