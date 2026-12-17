/**
 * Dedicated PDF preview helper for the Workspace Manager.
 * Works for both workspace PDFs (/api/workspace/download) and uploaded PDFs (/api/uploads/:id).
 * Embeds the browser's native PDF renderer with a clean mobile-friendly fallback action card
 * (zero heavy PDF.js bundle bloat).
 */
import { formatBytes } from './fileIcons.js';

function isLikelyMobile() {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

export function createPdfPreview({ src, downloadSrc, name, size = 0 }) {
  const wrap = document.createElement('div');
  wrap.className = 'wm-pdf-viewer';

  const bar = document.createElement('div');
  bar.className = 'wm-media-bar';

  const meta = document.createElement('div');
  meta.className = 'wm-media-meta';
  const badge = document.createElement('span');
  badge.className = 'wm-pdf-pill';
  badge.textContent = 'PDF';
  const titleEl = document.createElement('span');
  titleEl.className = 'wm-media-name';
  titleEl.textContent = name || 'Document.pdf';
  titleEl.title = name || '';
  const infoEl = document.createElement('span');
  infoEl.className = 'wm-media-info';
  infoEl.textContent = size > 0 ? formatBytes(size) : 'PDF document';
  meta.append(badge, titleEl, infoEl);

  const controls = document.createElement('div');
  controls.className = 'wm-media-controls';

  const openLink = document.createElement('a');
  openLink.className = 'wm-media-btn wm-media-link';
  openLink.href = src;
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  openLink.textContent = 'Open';
  openLink.title = 'Open PDF in full browser viewer';

  const dlLink = document.createElement('a');
  dlLink.className = 'wm-media-btn wm-media-link';
  dlLink.href = downloadSrc || src;
  dlLink.download = name || 'document.pdf';
  dlLink.textContent = 'Download';
  dlLink.title = 'Download PDF';

  controls.append(openLink, dlLink);
  bar.append(meta, controls);

  const body = document.createElement('div');
  body.className = 'wm-pdf-stage';

  if (isLikelyMobile()) {
    // Most mobile browsers (Android Chrome / iOS Safari) refuse inline iframe PDF scrolling;
    // present a crisp native-open action card instead of a blank box.
    const card = document.createElement('div');
    card.className = 'wm-pdf-mobile-card';
    const bigBadge = document.createElement('div');
    bigBadge.className = 'wm-pdf-big-badge';
    bigBadge.textContent = 'PDF';
    const cardTitle = document.createElement('div');
    cardTitle.className = 'wm-pdf-card-title';
    cardTitle.textContent = name || 'Document.pdf';
    const cardMeta = document.createElement('div');
    cardMeta.className = 'wm-pdf-card-meta';
    cardMeta.textContent = `${size > 0 ? `${formatBytes(size)} · ` : ''}Tap Open to view pages in your browser PDF reader.`;
    const actions = document.createElement('div');
    actions.className = 'wm-pdf-card-actions';
    const openPrimary = openLink.cloneNode(true);
    openPrimary.className = 'wm-pdf-primary-btn';
    openPrimary.textContent = 'Open PDF';
    const dlSecondary = dlLink.cloneNode(true);
    dlSecondary.className = 'wm-pdf-secondary-btn';
    actions.append(openPrimary, dlSecondary);
    card.append(bigBadge, cardTitle, cardMeta, actions);
    body.append(card);
  } else {
    const frame = document.createElement('iframe');
    frame.className = 'wm-pdf-frame';
    frame.src = src;
    frame.title = `PDF preview of ${name || 'document'}`;
    body.append(frame);
  }

  wrap.append(bar, body);
  return wrap;
}
