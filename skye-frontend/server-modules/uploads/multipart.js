/**
 * Minimal zero-dependency RFC 2046 multipart/form-data single-file parser.
 * Allows standard browser FormData uploads to pass cleanly through reverse
 * proxies and mobile carrier networks while preserving exact binary bytes.
 */
'use strict';

function extractBoundary(contentType) {
  const s = String(contentType || '');
  if (!/^multipart\/form-data\s*;/i.test(s)) return null;
  const m = s.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const raw = m ? (m[1] || m[2] || '').trim() : '';
  return raw || null;
}

function decodeContentDispositionFilename(headersText) {
  // Prefer RFC 5987 UTF-8 filename* when present
  const star = headersText.match(/filename\*\s*=\s*UTF-8''([^;\r\n]+)/i);
  if (star && star[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      return star[1].trim();
    }
  }
  const quoted = headersText.match(/filename\s*=\s*"((?:\\.|[^"\\])*)"/i);
  if (quoted && quoted[1] !== undefined) {
    return quoted[1].replace(/\\(.)/g, '$1');
  }
  const bare = headersText.match(/filename\s*=\s*([^;\r\n]+)/i);
  if (bare && bare[1]) return bare[1].trim();
  return '';
}

function parseMultipartSingleFile(bodyBuffer, boundary) {
  if (!Buffer.isBuffer(bodyBuffer) || !boundary) {
    return { ok: false, error: 'Invalid multipart upload request.' };
  }

  const sep = Buffer.from(`--${boundary}`, 'latin1');
  const headerBreak = Buffer.from('\r\n\r\n', 'latin1');
  let pos = bodyBuffer.indexOf(sep);

  while (pos >= 0) {
    let partStart = pos + sep.length;
    // Closing boundary "--boundary--"
    if (bodyBuffer[partStart] === 0x2d && bodyBuffer[partStart + 1] === 0x2d) {
      break;
    }
    if (bodyBuffer[partStart] === 0x0d && bodyBuffer[partStart + 1] === 0x0a) {
      partStart += 2;
    } else if (bodyBuffer[partStart] === 0x0a) {
      partStart += 1;
    }

    const nextBoundary = bodyBuffer.indexOf(sep, partStart);
    if (nextBoundary < 0) {
      return { ok: false, error: 'Incomplete multipart upload body.' };
    }

    const hdrEnd = bodyBuffer.indexOf(headerBreak, partStart);
    if (hdrEnd < 0 || hdrEnd >= nextBoundary) {
      pos = nextBoundary;
      continue;
    }

    const headersText = bodyBuffer.slice(partStart, hdrEnd).toString('utf8');
    const filename = decodeContentDispositionFilename(headersText);
    const isFilePart = /name\s*=\s*"?file"?/i.test(headersText) || Boolean(filename);

    let contentStart = hdrEnd + headerBreak.length;
    let contentEnd = nextBoundary;
    // Strip the single CRLF (or LF) preceding the next boundary delimiter
    if (contentEnd >= contentStart + 2 && bodyBuffer[contentEnd - 2] === 0x0d && bodyBuffer[contentEnd - 1] === 0x0a) {
      contentEnd -= 2;
    } else if (contentEnd >= contentStart + 1 && bodyBuffer[contentEnd - 1] === 0x0a) {
      contentEnd -= 1;
    }

    if (isFilePart) {
      return {
        ok: true,
        filename,
        buffer: bodyBuffer.slice(contentStart, contentEnd),
      };
    }

    pos = nextBoundary;
  }

  return { ok: false, error: 'No file found in multipart upload.' };
}

module.exports = { extractBoundary, parseMultipartSingleFile };
