/**
 * Shared Manus-style file-type icon tiles, category labels, and in-app image
 * lightbox used by both composer attachment chips and sent chat messages.
 */
import { getExtLower } from './validator.js';

const CODE_EXTS = new Set([
  '.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp',
  '.cs', '.php', '.sh', '.bash', '.zsh', '.sql', '.graphql', '.json', '.jsonl',
  '.yaml', '.yml', '.toml', '.xml', '.html', '.htm', '.css', '.scss', '.less', '.svg',
]);

const ICONS = {
  zip: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6a2 2 0 0 1 2-2h5l2 2h5a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6z"/><path d="M12 6v2M12 10v2M12 14v2"/><rect x="10.5" y="16" width="3" height="2" rx="0.6" fill="currentColor" stroke="none"/></svg>',
  pdf: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 14h2.5a1.5 1.5 0 0 0 0-3H8v6M14 11h2M14 14h1.5M14 17h0"/></svg>',
  nb: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M12 8h4M12 12h4M12 16h2.5"/></svg>',
  slides: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20l4-4 4 4M12 16v4"/></svg>',
  table: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/></svg>',
  doc: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  code: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/></svg>',
  text: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/></svg>',
};

export function getFileVisual(filename, kind = 'text') {
  const ext = getExtLower(filename);
  if (kind === 'archive' || ext === '.zip') {
    return { category: 'Archive', cls: 'tile-zip', svg: ICONS.zip };
  }
  if (kind === 'pdf' || ext === '.pdf') {
    return { category: 'PDF', cls: 'tile-pdf', svg: ICONS.pdf };
  }
  if (kind === 'notebook' || ext === '.ipynb') {
    return { category: 'Notebook', cls: 'tile-nb', svg: ICONS.nb };
  }
  if (ext === '.pptx' || ext === '.odp') {
    return { category: 'Presentation', cls: 'tile-ppt', svg: ICONS.slides };
  }
  if (ext === '.xlsx' || ext === '.ods' || ext === '.csv' || ext === '.tsv') {
    return { category: 'Spreadsheet', cls: 'tile-xls', svg: ICONS.table };
  }
  if (ext === '.docx' || ext === '.odt') {
    return { category: 'Document', cls: 'tile-doc', svg: ICONS.doc };
  }
  if (ext === '.epub') {
    return { category: 'Book', cls: 'tile-epub', svg: ICONS.book };
  }
  if (kind === 'image') {
    return { category: 'Image', cls: 'tile-img', svg: ICONS.image };
  }
  if (CODE_EXTS.has(ext)) {
    return { category: 'Code', cls: 'tile-code', svg: ICONS.code };
  }
  if (ext === '.md' || ext === '.markdown') {
    return { category: 'Markdown', cls: 'tile-text', svg: ICONS.text };
  }
  if (ext === '.txt') {
    return { category: 'Text', cls: 'tile-doc', svg: ICONS.doc };
  }
  return { category: ext ? ext.slice(1).toUpperCase() : 'File', cls: 'tile-text', svg: ICONS.text };
}

let activeLightbox = null;

export function openImageLightbox(src, title = 'Image preview') {
  if (!src) return;
  if (activeLightbox) {
    try { activeLightbox.close(); } catch {}
  }

  const overlay = document.createElement('div');
  overlay.className = 'upl-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', title);

  const bar = document.createElement('div');
  bar.className = 'upl-lightbox-bar';
  const lbl = document.createElement('span');
  lbl.className = 'upl-lightbox-title';
  lbl.textContent = title;
  const actions = document.createElement('div');
  actions.className = 'upl-lightbox-actions';
  const dl = document.createElement('a');
  dl.className = 'upl-lightbox-btn';
  dl.href = src;
  dl.download = title || 'image';
  dl.textContent = 'Download';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'upl-lightbox-btn';
  closeBtn.textContent = 'Close';
  actions.append(dl, closeBtn);
  bar.append(lbl, actions);

  const stage = document.createElement('div');
  stage.className = 'upl-lightbox-stage';
  const img = document.createElement('img');
  img.className = 'upl-lightbox-img';
  img.src = src;
  img.alt = title;
  stage.append(img);

  overlay.append(bar, stage);
  document.body.append(overlay);

  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (activeLightbox && activeLightbox.overlay === overlay) activeLightbox = null;
  };

  closeBtn.addEventListener('click', close);
  stage.addEventListener('click', (e) => {
    if (e.target === stage) close();
  });
  document.addEventListener('keydown', onKey);
  activeLightbox = { overlay, close };
}
