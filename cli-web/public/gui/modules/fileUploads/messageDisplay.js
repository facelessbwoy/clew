/**
 * Manus-style sent attachment renderer displayed OUTSIDE (directly above) the
 * right-aligned user text bubble:
 * - Images: crisp rounded photo card (single) or horizontal scrollable square
 *   thumbnail row (multiple, hidden scrollbar). Tap opens full-size lightbox.
 *   Gracefully degrades to a sleek "Image · Expired" card if 404 after redeploy.
 * - Files: sleek rounded cards with solid color-coded icon tile, filename, and
 *   "Category · Size" subtitle linking to /api/uploads/:id.
 */
import { formatBytes } from './validator.js';
import { getFileVisual, openImageLightbox } from './fileCardIcons.js';

function createSentFileCard(att, { expired = false, onOpenFile = null } = {}) {
  const vis = getFileVisual(att.name, att.kind);
  const isLinkable = !expired && typeof att.previewUrl === 'string' && att.previewUrl.startsWith('/api/uploads/');
  const card = document.createElement(isLinkable ? 'a' : 'div');
  card.className = `msg-file-card${expired ? ' is-expired' : ''}${isLinkable && onOpenFile ? ' is-clickable' : ''}`;
  card.title = expired
    ? `${att.name} (unavailable)`
    : `${onOpenFile ? 'Open in Workspace Viewer · ' : ''}${att.name}${att.size ? ` (${formatBytes(att.size)})` : ''}`;
  if (isLinkable) {
    card.href = att.previewUrl;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    if (typeof onOpenFile === 'function') {
      card.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onOpenFile(att);
      });
    }
  }

  const tile = document.createElement('div');
  tile.className = `upl-icon-tile ${vis.cls}`;
  tile.innerHTML = vis.svg;

  const meta = document.createElement('div');
  meta.className = 'upl-card-meta';
  const nameEl = document.createElement('span');
  nameEl.className = 'upl-card-name';
  nameEl.textContent = att.name;
  const subEl = document.createElement('span');
  subEl.className = 'upl-card-sub';
  subEl.textContent = expired
    ? `${vis.category} · Unavailable`
    : (att.size ? `${vis.category} · ${formatBytes(att.size)}` : vis.category);
  meta.append(nameEl, subEl);

  card.append(tile, meta);
  return card;
}

export function renderMessageAttachments(attachments, { onOpenFile = null } = {}) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  const images = [];
  const files = [];
  for (const att of attachments) {
    if (!att || !att.name) continue;
    const isLinkable = typeof att.previewUrl === 'string' && att.previewUrl.startsWith('/api/uploads/');
    if (att.kind === 'image' && isLinkable) images.push(att);
    else files.push(att);
  }

  if (images.length === 0 && files.length === 0) return null;

  const wrap = document.createElement('div');
  wrap.className = 'msg-user-atts';

  if (images.length > 0) {
    const imgRow = document.createElement('div');
    imgRow.className = `msg-att-images${images.length === 1 ? ' is-single' : ' is-multi'}`;

    for (const att of images) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'msg-att-img-btn';
      btn.title = `${att.name}${att.size ? ` (${formatBytes(att.size)})` : ''}`;
      btn.setAttribute('aria-label', `Preview ${att.name}`);

      const img = document.createElement('img');
      img.className = 'msg-att-photo';
      img.src = att.previewUrl;
      img.alt = att.name;
      img.loading = 'lazy';
      img.onerror = () => {
        btn.replaceWith(createSentFileCard(att, { expired: true }));
      };

      btn.addEventListener('click', () => openImageLightbox(att.previewUrl, att.name));
      btn.append(img);
      imgRow.append(btn);
    }

    wrap.append(imgRow);
  }

  if (files.length > 0) {
    const fileCol = document.createElement('div');
    fileCol.className = 'msg-att-files';
    for (const att of files) {
      fileCol.append(createSentFileCard(att, { onOpenFile }));
    }
    wrap.append(fileCol);
  }

  return wrap;
}
