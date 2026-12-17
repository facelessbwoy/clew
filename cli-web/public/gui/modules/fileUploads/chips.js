/**
 * Pending attachment chip strip & inline validation notice rendered inside the composer.
 */
import { formatBytes, shortKindBadge } from './validator.js';

const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';
const FILE_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';

export function createChipsView({ onRemove, onDismissError }) {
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
      const chip = document.createElement('div');
      chip.className = `upl-chip kind-${item.kind}${item.status === 'error' ? ' is-error' : ''}${item.status === 'uploading' ? ' is-uploading' : ''}`;
      chip.title = item.error || `${item.name} (${formatBytes(item.size)})`;

      const thumb = document.createElement('div');
      thumb.className = 'upl-chip-thumb';
      if (item.kind === 'image' && (item.thumbUrl || item.previewUrl)) {
        const img = document.createElement('img');
        img.src = item.thumbUrl || item.previewUrl;
        img.alt = item.name;
        img.loading = 'lazy';
        thumb.append(img);
      } else {
        const kb = shortKindBadge(item.name, item.kind);
        if (kb) {
          const badge = document.createElement('span');
          badge.className = `upl-kind-badge ${kb.cls}`;
          badge.textContent = kb.label;
          thumb.append(badge);
        } else {
          thumb.innerHTML = FILE_ICON;
        }
      }

      const meta = document.createElement('div');
      meta.className = 'upl-chip-meta';
      const nameEl = document.createElement('span');
      nameEl.className = 'upl-chip-name';
      nameEl.textContent = item.name;
      const subEl = document.createElement('span');
      subEl.className = 'upl-chip-sub';
      if (item.status === 'uploading') {
        subEl.textContent = item.progress > 0 ? `Uploading ${item.progress}%` : 'Uploading…';
      } else if (item.status === 'error') {
        subEl.textContent = 'Failed';
      } else {
        subEl.textContent = formatBytes(item.size);
      }
      meta.append(nameEl, subEl);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'upl-chip-rm';
      rmBtn.setAttribute('aria-label', `Remove ${item.name}`);
      rmBtn.innerHTML = X_ICON;
      rmBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemove(item.localId);
      });

      chip.append(thumb, meta, rmBtn);

      if (item.status === 'uploading') {
        const bar = document.createElement('div');
        bar.className = 'upl-chip-progress';
        const fill = document.createElement('div');
        fill.className = 'upl-chip-progress-fill';
        fill.style.width = `${Math.max(8, item.progress || 0)}%`;
        bar.append(fill);
        chip.append(bar);
      }

      stripEl.append(chip);
    }
  }

  return { stripEl, errorEl, render, renderError };
}
