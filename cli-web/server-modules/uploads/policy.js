/**
 * Single source of truth for file upload validation.
 * Strictly mirrors clew-code's supported file types:
 * - Images: clew-code/src/tools/FileReadTool/FileReadTool.ts (IMAGE_EXTENSIONS)
 *   and clew-code/src/utils/imageResizer.ts (magic bytes)
 * - PDFs: application/pdf (%PDF- magic header)
 * - Text/code: anything NOT in clew-code/src/constants/files.ts BINARY_EXTENSIONS
 *   and passing the 8 KB null-byte / non-printable binary buffer check.
 */
'use strict';

const path = require('path');

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file (user constraint)
const MAX_FILES_PER_MESSAGE = 10;             // 10 files per message (user constraint)

// Anthropic API limits (mirrored from clew-code/src/constants/apiLimits.ts)
const IMAGE_MAX_BASE64_BYTES = 5 * 1024 * 1024;
const IMAGE_TARGET_RAW_BYTES = Math.floor((IMAGE_MAX_BASE64_BYTES * 3) / 4); // 3.75 MB
const PDF_INLINE_MAX_BYTES = 3 * 1024 * 1024; // PDF_EXTRACT_SIZE_THRESHOLD (3 MB)
const BINARY_CHECK_SIZE = 8192;

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const IMAGE_MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

// Mirrors clew-code/src/constants/files.ts BINARY_EXTENSIONS exactly.
const BINARY_EXTENSIONS = new Set([
  // Images (only IMAGE_EXTENSIONS above are allowed)
  '.png', '.jpg', '.jpeg', '.gif', '.bmp', '.ico', '.webp', '.tiff', '.tif',
  // Videos
  '.mp4', '.mov', '.avi', '.mkv', '.webm', '.wmv', '.flv', '.m4v', '.mpeg', '.mpg',
  // Audio
  '.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.wma', '.aiff', '.opus',
  // Archives
  '.zip', '.tar', '.gz', '.bz2', '.7z', '.rar', '.xz', '.z', '.tgz', '.iso',
  // Executables / binaries
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.a', '.obj', '.lib', '.app', '.msi', '.deb', '.rpm',
  // Documents (only .pdf is allowed)
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
  // Fonts
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  // Bytecode / VM artifacts
  '.pyc', '.pyo', '.class', '.jar', '.war', '.ear', '.node', '.wasm', '.rlib',
  // Database files
  '.sqlite', '.sqlite3', '.db', '.mdb', '.idx',
  // Design / 3D
  '.psd', '.ai', '.eps', '.sketch', '.fig', '.xd', '.blend', '.3ds', '.max',
  // Flash
  '.swf', '.fla',
  // Lock / profiling data
  '.lockb', '.dat', '.data',
]);

// Common text/code extensions surfaced to the OS file picker accept attribute
// (text validation itself rejects BINARY_EXTENSIONS + binary buffers, allowing any text/code file).
const COMMON_TEXT_EXTENSIONS = [
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.yaml', '.yml',
  '.toml', '.xml', '.svg', '.html', '.htm', '.css', '.scss', '.less',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp',
  '.cs', '.php', '.sh', '.bash', '.zsh', '.sql', '.graphql', '.env', '.ini', '.conf', '.log', '.diff', '.patch',
];

const BLOCKED_BINARY_EXTENSIONS = Array.from(BINARY_EXTENSIONS).filter(
  (ext) => ext !== '.pdf' && !IMAGE_EXTENSIONS.has(ext),
);

function getExtLower(filename) {
  const base = path.basename(String(filename || ''));
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

function sanitizeFilename(rawName) {
  const stripped = String(rawName || '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[\\/]+/g, '_')
    .trim();
  const base = path.basename(stripped || 'upload');
  const safe = base.replace(/^\.+/, '') || 'upload';
  if (safe.length <= 160) return safe;
  const ext = getExtLower(safe);
  const stem = safe.slice(0, safe.length - ext.length).slice(0, Math.max(1, 160 - ext.length));
  return `${stem}${ext}`;
}

/**
 * Magic-byte image detector matching clew-code/src/utils/imageResizer.ts.
 * Unlike imageResizer.ts, returns null (strict rejection) when signature does not match.
 */
function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a or GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38
    && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
    && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

function isPdfBuffer(buf) {
  if (!buf || buf.length < 5) return false;
  return buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d; // %PDF-
}

/**
 * Mirrors clew-code/src/constants/files.ts binary buffer check:
 * rejects buffers containing null bytes or >30% non-printable control characters.
 */
function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, BINARY_CHECK_SIZE);
  if (len === 0) return false;
  let nonPrintable = 0;
  for (let i = 0; i < len; i += 1) {
    const b = buf[i];
    if (b === 0) return true;
    // Allow tab (9), LF (10), CR (13), and printable bytes >= 32 (plus UTF-8 continuation/lead bytes >= 128)
    if (b < 32 && b !== 9 && b !== 10 && b !== 13) nonPrintable += 1;
  }
  return nonPrintable / len > 0.3;
}

function extForMime(mime) {
  switch (mime) {
    case 'image/png': return '.png';
    case 'image/jpeg': return '.jpg';
    case 'image/gif': return '.gif';
    case 'image/webp': return '.webp';
    case 'application/pdf': return '.pdf';
    default: return '';
  }
}

function validateUploadMeta({ name, size }) {
  const safeName = sanitizeFilename(name);
  const ext = getExtLower(safeName);

  if (typeof size === 'number' && Number.isFinite(size)) {
    if (size <= 0) {
      return { ok: false, status: 400, error: `"${safeName}" is empty.` };
    }
    if (size > MAX_FILE_SIZE_BYTES) {
      return { ok: false, status: 413, error: `"${safeName}" exceeds the 10 MB per-file limit.` };
    }
  }

  if (ext && BINARY_EXTENSIONS.has(ext) && ext !== '.pdf' && !IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 415,
      error: `Unsupported file type (${ext}). Supported: PNG, JPG, GIF, WebP, PDF, and plain text/code files.`,
    };
  }

  return { ok: true, name: safeName, ext };
}

function validateUploadContent({ name, buffer }) {
  const safeName = sanitizeFilename(name);
  const ext = getExtLower(safeName);

  if (!buffer || buffer.length === 0) {
    return { ok: false, status: 400, error: `"${safeName}" is empty.` };
  }
  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    return { ok: false, status: 413, error: `"${safeName}" exceeds the 10 MB per-file limit.` };
  }

  // Strictly enforce supported image formats via magic bytes
  if (IMAGE_EXTENSIONS.has(ext)) {
    const sniffed = sniffImageMime(buffer);
    if (!sniffed) {
      return {
        ok: false,
        status: 415,
        error: `"${safeName}" is not a valid PNG, JPEG, GIF, or WebP image.`,
      };
    }
    return {
      ok: true,
      name: safeName,
      kind: 'image',
      mimeType: sniffed,
      ext: extForMime(sniffed) || ext,
      size: buffer.length,
    };
  }

  // Strictly enforce PDF via %PDF- magic header
  if (ext === '.pdf') {
    if (!isPdfBuffer(buffer)) {
      return {
        ok: false,
        status: 415,
        error: `"${safeName}" is not a valid PDF file.`,
      };
    }
    return {
      ok: true,
      name: safeName,
      kind: 'pdf',
      mimeType: 'application/pdf',
      ext: '.pdf',
      size: buffer.length,
    };
  }

  // Reject all other known binary extensions
  if (ext && BINARY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 415,
      error: `Unsupported file type (${ext}). Supported: PNG, JPG, GIF, WebP, PDF, and plain text/code files.`,
    };
  }

  // Even for extensionless / .txt files, reject binary contents
  if (isBinaryBuffer(buffer)) {
    return {
      ok: false,
      status: 415,
      error: `"${safeName}" contains binary data and is not supported. Supported: PNG, JPG, GIF, WebP, PDF, and plain text/code files.`,
    };
  }

  return {
    ok: true,
    name: safeName,
    kind: 'text',
    mimeType: 'text/plain; charset=utf-8',
    ext: ext && /^\.[a-z0-9]{1,12}$/.test(ext) ? ext : '.txt',
    size: buffer.length,
  };
}

function getPublicPolicy() {
  const imageExts = Array.from(IMAGE_EXTENSIONS);
  const acceptList = [...imageExts, '.pdf', ...COMMON_TEXT_EXTENSIONS];
  return {
    maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
    maxFilesPerMessage: MAX_FILES_PER_MESSAGE,
    imageTargetRawBytes: IMAGE_TARGET_RAW_BYTES,
    pdfInlineMaxBytes: PDF_INLINE_MAX_BYTES,
    imageExtensions: imageExts,
    imageMimeTypes: Object.values(IMAGE_MIME_BY_EXT).filter((v, i, a) => a.indexOf(v) === i),
    pdfExtensions: ['.pdf'],
    blockedExtensions: BLOCKED_BINARY_EXTENSIONS,
    acceptAttr: acceptList.join(','),
  };
}

module.exports = {
  MAX_FILE_SIZE_BYTES,
  MAX_FILES_PER_MESSAGE,
  IMAGE_MAX_BASE64_BYTES,
  IMAGE_TARGET_RAW_BYTES,
  PDF_INLINE_MAX_BYTES,
  IMAGE_EXTENSIONS,
  BINARY_EXTENSIONS,
  sanitizeFilename,
  getExtLower,
  sniffImageMime,
  isPdfBuffer,
  isBinaryBuffer,
  validateUploadMeta,
  validateUploadContent,
  getPublicPolicy,
};
