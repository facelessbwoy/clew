/**
 * Single source of truth for file upload validation.
 * Supports:
 * - Images: .png, .jpg, .jpeg, .gif, .webp (magic-byte verified; native API image block <= 3.75 MB)
 * - PDFs: .pdf (%PDF- verified; native API document block <= 3 MB on Anthropic, else @path)
 * - Jupyter Notebooks: .ipynb (JSON w/ cells[] verified; passed as @path)
 * - Office/ebook/archive containers (NO server extraction — passed untouched as @path for CLI tools):
 *   .docx, .xlsx, .pptx, .epub, .odt, .ods, .odp, .zip (ZIP PK magic-byte verified)
 * - Text/code: anything NOT in remaining BLOCKED_BINARY_EXTENSIONS passing 8 KB binary buffer check
 */
'use strict';

const path = require('path');

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB per file (user constraint)
const MAX_FILES_PER_MESSAGE = 10;             // 10 files per message (user constraint)

// Anthropic API limits (mirrored from skye-backend/src/constants/apiLimits.ts)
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

const NOTEBOOK_EXTENSIONS = new Set(['.ipynb']);

const DOCUMENT_MIME_BY_EXT = {
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.epub': 'application/epub+zip',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.odp': 'application/vnd.oasis.opendocument.presentation',
};
const DOCUMENT_EXTENSIONS = new Set(Object.keys(DOCUMENT_MIME_BY_EXT));
const ARCHIVE_EXTENSIONS = new Set(['.zip']);

// Remaining disallowed binary extensions (excludes supported images, .pdf, .ipynb, docs, and .zip).
const BINARY_EXTENSIONS = new Set([
  // Unsupported images
  '.bmp', '.ico', '.tiff', '.tif',
  // Videos
  '.mp4', '.mov', '.avi', '.mkv', '.webm', '.wmv', '.flv', '.m4v', '.mpeg', '.mpg',
  // Audio
  '.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.wma', '.aiff', '.opus',
  // Unsupported archives
  '.tar', '.gz', '.bz2', '.7z', '.rar', '.xz', '.z', '.tgz', '.iso',
  // Executables / binaries
  '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.a', '.obj', '.lib', '.app', '.msi', '.deb', '.rpm',
  // Legacy non-ZIP Office binaries
  '.doc', '.xls', '.ppt',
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

const COMMON_TEXT_EXTENSIONS = [
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonl', '.yaml', '.yml',
  '.toml', '.xml', '.svg', '.html', '.htm', '.css', '.scss', '.less',
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp',
  '.cs', '.php', '.sh', '.bash', '.zsh', '.sql', '.graphql', '.env', '.ini', '.conf', '.log', '.diff', '.patch',
];

const BLOCKED_BINARY_EXTENSIONS = Array.from(BINARY_EXTENSIONS);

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

function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
    && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38
    && (buf[4] === 0x37 || buf[4] === 0x39) && buf[5] === 0x61) {
    return 'image/gif';
  }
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

function isZipContainer(buf) {
  if (!buf || buf.length < 4) return false;
  // Standard local file header (PK\x03\x04), empty archive (PK\x05\x06), or spanned archive (PK\x07\x08)
  return buf[0] === 0x50 && buf[1] === 0x4b
    && ((buf[2] === 0x03 && buf[3] === 0x04)
      || (buf[2] === 0x05 && buf[3] === 0x06)
      || (buf[2] === 0x07 && buf[3] === 0x08));
}

function isValidNotebookBuffer(buf) {
  if (!buf || buf.length === 0) return false;
  try {
    const parsed = JSON.parse(buf.toString('utf8'));
    return Boolean(parsed && typeof parsed === 'object' && Array.isArray(parsed.cells));
  } catch {
    return false;
  }
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, BINARY_CHECK_SIZE);
  if (len === 0) return false;
  let nonPrintable = 0;
  for (let i = 0; i < len; i += 1) {
    const b = buf[i];
    if (b === 0) return true;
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

const SUPPORTED_SUMMARY = 'PNG, JPG, GIF, WebP, PDF, IPYNB, DOCX, XLSX, PPTX, EPUB, ODT, ODS, ODP, ZIP, and plain text/code files';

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

  if (ext && BINARY_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      status: 415,
      error: `Unsupported file type (${ext}). Supported: ${SUPPORTED_SUMMARY}.`,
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

  if (IMAGE_EXTENSIONS.has(ext)) {
    const sniffed = sniffImageMime(buffer);
    if (!sniffed) {
      return { ok: false, status: 415, error: `"${safeName}" is not a valid PNG, JPEG, GIF, or WebP image.` };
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

  if (ext === '.pdf') {
    if (!isPdfBuffer(buffer)) {
      return { ok: false, status: 415, error: `"${safeName}" is not a valid PDF file.` };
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

  if (NOTEBOOK_EXTENSIONS.has(ext)) {
    if (!isValidNotebookBuffer(buffer)) {
      return { ok: false, status: 415, error: `"${safeName}" is not a valid Jupyter notebook (.ipynb JSON with cells[]).` };
    }
    return {
      ok: true,
      name: safeName,
      kind: 'notebook',
      mimeType: 'application/x-ipynb+json',
      ext: '.ipynb',
      size: buffer.length,
    };
  }

  if (DOCUMENT_EXTENSIONS.has(ext)) {
    if (!isZipContainer(buffer)) {
      return { ok: false, status: 415, error: `"${safeName}" is not a valid ${ext.toUpperCase().slice(1)} document.` };
    }
    return {
      ok: true,
      name: safeName,
      kind: 'document',
      mimeType: DOCUMENT_MIME_BY_EXT[ext] || 'application/octet-stream',
      ext,
      size: buffer.length,
    };
  }

  if (ARCHIVE_EXTENSIONS.has(ext)) {
    if (!isZipContainer(buffer)) {
      return { ok: false, status: 415, error: `"${safeName}" is not a valid ZIP archive.` };
    }
    return {
      ok: true,
      name: safeName,
      kind: 'archive',
      mimeType: 'application/zip',
      ext: '.zip',
      size: buffer.length,
    };
  }

  if (ext && BINARY_EXTENSIONS.has(ext)) {
    return { ok: false, status: 415, error: `Unsupported file type (${ext}). Supported: ${SUPPORTED_SUMMARY}.` };
  }

  if (isBinaryBuffer(buffer)) {
    return { ok: false, status: 415, error: `"${safeName}" contains binary data and is not supported. Supported: ${SUPPORTED_SUMMARY}.` };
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
  const docExts = Array.from(DOCUMENT_EXTENSIONS);
  const nbExts = Array.from(NOTEBOOK_EXTENSIONS);
  const archExts = Array.from(ARCHIVE_EXTENSIONS);
  const acceptList = [...imageExts, '.pdf', ...nbExts, ...docExts, ...archExts, ...COMMON_TEXT_EXTENSIONS];
  return {
    maxFileSizeBytes: MAX_FILE_SIZE_BYTES,
    maxFilesPerMessage: MAX_FILES_PER_MESSAGE,
    imageTargetRawBytes: IMAGE_TARGET_RAW_BYTES,
    pdfInlineMaxBytes: PDF_INLINE_MAX_BYTES,
    imageExtensions: imageExts,
    imageMimeTypes: Object.values(IMAGE_MIME_BY_EXT).filter((v, i, a) => a.indexOf(v) === i),
    pdfExtensions: ['.pdf'],
    notebookExtensions: nbExts,
    documentExtensions: docExts,
    archiveExtensions: archExts,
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
  NOTEBOOK_EXTENSIONS,
  DOCUMENT_EXTENSIONS,
  ARCHIVE_EXTENSIONS,
  BINARY_EXTENSIONS,
  sanitizeFilename,
  getExtLower,
  sniffImageMime,
  isPdfBuffer,
  isZipContainer,
  isValidNotebookBuffer,
  isBinaryBuffer,
  validateUploadMeta,
  validateUploadContent,
  getPublicPolicy,
};
