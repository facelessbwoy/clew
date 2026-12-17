/**
 * Manus-style sent attachment renderer displayed OUTSIDE (directly above) the
 * right-aligned user text bubble in ONE single horizontally scrollable row
 * (scrollbar hidden) for images, files, or any mix of both:
 * - Single image only: crisp rounded photo card.
 * - Multiple images only: square rounded thumbnail row.
 * - Mixed images + files (or files): uniform single row pairing compact square
 *   image tiles (~60px) with solid color-coded file cards.
 * Tapping an image opens the full-size lightbox (or degrades to an
 * "Image · Unavailable" card if 404 after redeploy). Tapping a file card opens
 * it in Workspace Manager Viewer (preserving Ctrl/Cmd/middle-click fallback).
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

  const items = [];
  let imageCount = 0;
  let fileCount = 0;
  for (const att of attachments) {
    if (!att || !att.name) continue;
    const isLinkable = typeof att.previewUrl === 'string' && att.previewUrl.startsWith('/api/uploads/');
    const isImage = att.kind === 'image' && isLinkable;
    if (isImage) imageCount += 1;
    else fileCount += 1;
    items.push({ att, isImage });
  }

  if (items.length === 0) return null;

  const wrap = document.createElement('div');
  let modeClass = 'is-mixed';
  if (imageCount === 1 && fileCount === 0) modeClass = 'is-single-image';
  else if (imageCount > 1 && fileCount === 0) modeClass = 'is-images-only';
  else if (imageCount === 0) modeClass = 'is-files-only';
  wrap.className = `msg-user-atts ${modeClass}`;

  for (const { att, isImage } of items) {
    if (isImage) {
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
        wrap.classList.remove('is-single-image', 'is-images-only');
        wrap.classList.add('is-mixed');
        btn.replaceWith(createSentFileCard(att, { expired: true }));
      };

      btn.addEventListener('click', () => openImageLightbox(att.previewUrl, att.name));
      btn.append(img);
      wrap.append(btn);
    } else {
      wrap.append(createSentFileCard(att, { onOpenFile }));
    }
  }

  return wrap;
}
