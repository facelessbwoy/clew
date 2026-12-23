/**
 * Clean info & download card for binary office documents (.docx, .xlsx, .pptx, .epub,
 * .odt, .ods, .odp) and archives (.zip) stored untouched on disk for @filepath CLI access.
 */
import { formatBytes, getFileExt } from '../../../services/fileIcons.js';

export function createDocumentCard({ name, size = 0, downloadSrc = '', kind = 'document' }) {
  const wrap = document.createElement('div');
  wrap.className = 'wm-doc-stage';

  const ext = (getFileExt(name) || (kind === 'archive' ? 'zip' : 'file')).toUpperCase();
  const card = document.createElement('div');
  card.className = 'wm-doc-card';

  const badge = document.createElement('div');
  badge.className = `wm-doc-big-badge is-${ext.toLowerCase()}`;
  badge.textContent = ext;

  const title = document.createElement('div');
  title.className = 'wm-doc-title';
  title.textContent = name || 'Document';

  const meta = document.createElement('div');
  meta.className = 'wm-doc-meta';
  const desc = kind === 'archive'
    ? 'Stored untouched as an archive so Skye Agent can inspect or extract it via CLI.'
    : 'Stored untouched so Skye Agent can inspect and process it directly via CLI tools.';
  meta.textContent = size > 0 ? `${formatBytes(size)} · ${desc}` : desc;

  const actions = document.createElement('div');
  actions.className = 'wm-doc-actions';
  if (downloadSrc) {
    const dl = document.createElement('a');
    dl.className = 'wm-pdf-primary-btn';
    dl.href = downloadSrc;
    dl.download = name || 'file';
    dl.textContent = 'Download';
    actions.append(dl);
  }

  card.append(badge, title, meta, actions);
  wrap.append(card);
  return wrap;
}
