/**
 * Lightweight extension/name icon & accent mapper for the Workspace file tree.
 */
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
const PDF_EXTS = new Set(['pdf']);
const PREVIEWABLE_EXTS = new Set(['md', 'markdown', 'html', 'htm', 'json', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif']);

const BADGE_MAP = {
  js: { glyph: 'JS', color: '#e5b567' },
  mjs: { glyph: 'JS', color: '#e5b567' },
  cjs: { glyph: 'JS', color: '#e5b567' },
  jsx: { glyph: '⚛', color: '#61dafb' },
  ts: { glyph: 'TS', color: '#569cd6' },
  tsx: { glyph: 'TS', color: '#569cd6' },
  py: { glyph: 'PY', color: '#7cb7ff' },
  json: { glyph: '{}', color: '#d97757' },
  md: { glyph: 'M↓', color: '#b0aea5' },
  markdown: { glyph: 'M↓', color: '#b0aea5' },
  css: { glyph: '#', color: '#c792ea' },
  html: { glyph: '<>', color: '#e07076' },
  htm: { glyph: '<>', color: '#e07076' },
  pdf: { glyph: 'PDF', color: '#e07076' },
  sh: { glyph: '$', color: '#5cc97d' },
  bash: { glyph: '$', color: '#5cc97d' },
  yml: { glyph: '!', color: '#d4a759' },
  yaml: { glyph: '!', color: '#d4a759' },
  svg: { glyph: '◇', color: '#74c0c0' },
  sql: { glyph: 'DB', color: '#74c0c0' },
  txt: { glyph: '≡', color: '#87867f' },
};

export function getFileExt(filePath) {
  const name = String(filePath || '').split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isImageFile(filePath) {
  return IMAGE_EXTS.has(getFileExt(filePath));
}

export function isPdfFile(filePath) {
  return PDF_EXTS.has(getFileExt(filePath));
}

export function isPreviewable(filePath) {
  return PREVIEWABLE_EXTS.has(getFileExt(filePath));
}

export function getFileBadge(filePath) {
  const ext = getFileExt(filePath);
  if (IMAGE_EXTS.has(ext)) return { glyph: '▣', color: '#5cc97d' };
  return BADGE_MAP[ext] || { glyph: '·', color: '#87867f' };
}

export function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function langFromPath(filePath) {
  const ext = getFileExt(filePath);
  if (ext === 'mjs' || ext === 'cjs') return 'js';
  if (ext === 'markdown') return 'md';
  return ext;
}
