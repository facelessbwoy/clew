/**
 * Client-side strict upload pre-validator.
 * Mirrors cli-web/server-modules/uploads/policy.js (and refreshes from GET /api/uploads/policy).
 * Note: server-side magic-byte and binary-buffer checks remain authoritative.
 */
export const DEFAULT_POLICY = {
  maxFileSizeBytes: 10 * 1024 * 1024,
  maxFilesPerMessage: 10,
  imageTargetRawBytes: Math.floor((5 * 1024 * 1024 * 3) / 4),
  pdfInlineMaxBytes: 3 * 1024 * 1024,
  imageExtensions: ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
  pdfExtensions: ['.pdf'],
  blockedExtensions: [
    '.bmp', '.ico', '.tiff', '.tif',
    '.mp4', '.mov', '.avi', '.mkv', '.webm', '.wmv', '.flv', '.m4v', '.mpeg', '.mpg',
    '.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.wma', '.aiff', '.opus',
    '.zip', '.tar', '.gz', '.bz2', '.7z', '.rar', '.xz', '.z', '.tgz', '.iso',
    '.exe', '.dll', '.so', '.dylib', '.bin', '.o', '.a', '.obj', '.lib', '.app', '.msi', '.deb', '.rpm',
    '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.ods', '.odp',
    '.ttf', '.otf', '.woff', '.woff2', '.eot',
    '.pyc', '.pyo', '.class', '.jar', '.war', '.ear', '.node', '.wasm', '.rlib',
    '.sqlite', '.sqlite3', '.db', '.mdb', '.idx',
    '.psd', '.ai', '.eps', '.sketch', '.fig', '.xd', '.blend', '.3ds', '.max',
    '.swf', '.fla', '.lockb', '.dat', '.data',
  ],
  acceptAttr: '.png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.md,.csv,.json,.jsonl,.yaml,.yml,.toml,.xml,.svg,.html,.css,.js,.mjs,.cjs,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.swift,.c,.cc,.cpp,.h,.cs,.php,.sh,.sql,.log,.diff,.patch',
};

export function getExtLower(filename) {
  const s = String(filename || '');
  const dot = s.lastIndexOf('.');
  if (dot <= 0) return '';
  return s.slice(dot).toLowerCase();
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function classifyFileKind(file, policy = DEFAULT_POLICY) {
  const ext = getExtLower(file?.name);
  if ((policy.imageExtensions || DEFAULT_POLICY.imageExtensions).includes(ext)) return 'image';
  if ((policy.pdfExtensions || DEFAULT_POLICY.pdfExtensions).includes(ext)) return 'pdf';
  return 'text';
}

export function validateBatch(files, existingCount, policy = DEFAULT_POLICY) {
  const maxBytes = policy.maxFileSizeBytes || DEFAULT_POLICY.maxFileSizeBytes;
  const maxFiles = policy.maxFilesPerMessage || DEFAULT_POLICY.maxFilesPerMessage;
  const blocked = new Set(policy.blockedExtensions || DEFAULT_POLICY.blockedExtensions);

  const accepted = [];
  const errors = [];
  let slotsLeft = Math.max(0, maxFiles - existingCount);

  for (const file of files) {
    const name = file?.name || 'file';
    const ext = getExtLower(name);

    if (slotsLeft <= 0) {
      errors.push(`Maximum ${maxFiles} files per message reached ("${name}" skipped).`);
      continue;
    }
    if (!file || typeof file.size !== 'number' || file.size <= 0) {
      errors.push(`"${name}" is empty.`);
      continue;
    }
    if (file.size > maxBytes) {
      errors.push(`"${name}" (${formatBytes(file.size)}) exceeds the 10 MB limit.`);
      continue;
    }
    if (ext && blocked.has(ext)) {
      errors.push(`"${name}" (${ext}) is not supported. Allowed: PNG, JPG, GIF, WebP, PDF, and text/code files.`);
      continue;
    }

    accepted.push(file);
    slotsLeft -= 1;
  }

  return { accepted, errors };
}
