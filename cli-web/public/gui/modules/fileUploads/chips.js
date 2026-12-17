/**
 * Manus-style pending attachment strip inside the composer:
 * - Images: compact rounded square thumbnail tile with floating circular × badge
 * - Files: sleek rounded card with solid color-coded icon tile, filename, and
 *   "Category · Size" subtitle (or upload % / Failed status)
 * Single horizontal scrollable row with hidden scrollbar on mobile & desktop.
 */
import { formatBytes } from './validator.js';
import { getFileVisual, openImageLightbox } from './fileCardIcons.js';

const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

export function createChipsView({ onRemove, onDismissError, onOpenFile = null }) {
  const stripEl = document.createElement('div');
  stripEl.className = 'upl-chip-strip';
  stripEl.setAttribute('aria-label', 'Attached files');
  stripEl.hidden = true;

  const errorEl = document.createElement('div');
  errorEl.className = 'upl-error-bar';
  errorEl.setAttribute('role', 'alert');
  errorEl.hidden = true;

  function renderError(message) {
    if (!message) {
      errorEl.hidden = true;
      errorEl.innerHTML = '';
      return;
    }
    errorEl.hidden = false;
    errorEl.innerHTML = '';
    const msg = document.createElement('span');
    msg.className = 'upl-error-text';
    msg.textContent = message;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'upl-error-close';
    closeBtn.setAttribute('aria-label', 'Dismiss upload error');
    closeBtn.innerHTML = X_ICON;
    closeBtn.addEventListener('click', () => onDismissError());
    errorEl.append(msg, closeBtn);
  }

  function render(items) {
    stripEl.innerHTML = '';
    if (!items || items.length === 0) {
      stripEl.hidden = true;
      return;
    }
    stripEl.hidden = false;

    for (const item of items) {
      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.setAttribute('aria-label', `Remove ${item.name}`);
      rmBtn.innerHTML = X_ICON;
      rmBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemove(item.localId);
      });

      // Image thumbnail tile (Manus style: square rounded photo + corner × badge)
      if (item.kind === 'image' && (item.thumbUrl || item.previewUrl)) {
        const tile = document.createElement('div');
        tile.className = `upl-img-tile${item.status === 'error' ? ' is-error' : ''}${item.status === 'uploading' ? ' is-uploading' : ''}`;
        tile.title = item.error || `${item.name} (${formatBytes(item.size)})`;

        const img = document.createElement('img');
        img.src = item.thumbUrl || item.previewUrl;
        img.alt = item.name;
        img.loading = 'lazy';
        img.addEventListener('click', () => openImageLightbox(item.thumbUrl || item.previewUrl, item.name));
        tile.append(img);

        if (item.status === 'uploading') {
          const ov = document.createElement('div');
          ov.className = 'upl-img-overlay';
          ov.textContent = item.progress > 0 ? `${item.progress}%` : '…';
          tile.append(ov);
        } else if (item.status === 'error') {
          const ov = document.createElement('div');
          ov.className = 'upl-img-overlay is-err';
          ov.textContent = '!';
          tile.append(ov);
        }

        rmBtn.className = 'upl-img-rm';
        tile.append(rmBtn);
        stripEl.append(tile);
        continue;
      }

      // Non-image file card (Manus style: solid icon tile + filename + Category · Size)
      const vis = getFileVisual(item.name, item.kind);
      const canOpen = item.status === 'ready' && Boolean(item.serverId) && typeof onOpenFile === 'function';
      const card = document.createElement('div');
      card.className = `upl-file-card kind-${item.kind}${item.status === 'error' ? ' is-error' : ''}${item.status === 'uploading' ? ' is-uploading' : ''}${canOpen ? ' is-clickable' : ''}`;
      card.title = item.error || `${canOpen ? 'Open in Workspace Viewer · ' : ''}${item.name} (${formatBytes(item.size)})`;
      if (canOpen) {
        card.setAttribute('role', 'button');
        card.tabIndex = 0;
        const openItem = () => onOpenFile({
          id: item.serverId,
          name: item.name,
          kind: item.kind,
          mimeType: item.mimeType,
          size: item.size,
          previewUrl: item.previewUrl,
        });
        card.addEventListener('click', openItem);
        card.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openItem();
          }
        });
      }

      const iconTile = document.createElement('div');
      iconTile.className = `upl-icon-tile ${vis.cls}`;
      iconTile.innerHTML = vis.svg;

      const meta = document.createElement('div');
      meta.className = 'upl-card-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'upl-card-name';
      nameEl.textContent = item.name;
      const subEl = document.createElement('span');
      subEl.className = 'upl-card-sub';
      if (item.status === 'uploading') {
        subEl.textContent = item.progress > 0 ? `Uploading · ${item.progress}%` : 'Uploading…';
      } else if (item.status === 'error') {
        subEl.textContent = `${vis.category} · Failed`;
      } else {
        subEl.textContent = `${vis.category} · ${formatBytes(item.size)}`;
      }
      meta.append(nameEl, subEl);

      rmBtn.className = 'upl-card-rm';
      card.append(iconTile, meta, rmBtn);

      if (item.status === 'uploading') {
        const bar = document.createElement('div');
        bar.className = 'upl-chip-progress';
        const fill = document.createElement('div');
        fill.className = 'upl-chip-progress-fill';
        fill.style.width = `${Math.max(8, item.progress || 0)}%`;
        bar.append(fill);
        card.append(bar);
      }

      stripEl.append(card);
    }
  }

  return { stripEl, errorEl, render, renderError };
}
