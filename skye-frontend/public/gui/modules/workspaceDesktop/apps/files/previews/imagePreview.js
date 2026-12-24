/**
 * Dedicated image preview helper for the Workspace Manager.
 * Works for both workspace images (/api/workspace/download) and uploaded images (/api/uploads/:id).
 * Includes zoom controls (− / Fit / 100% / +), dimensions readout, transparency checkerboard,
 * and safe Open/Download actions.
 */
import { formatBytes } from '../../../services/fileIcons.js';

export function createImagePreview({ src, name, size = 0 }) {
  const wrap = document.createElement('div');
  wrap.className = 'wm-img-viewer';

  const bar = document.createElement('div');
  bar.className = 'wm-media-bar';

  const meta = document.createElement('div');
  meta.className = 'wm-media-meta';
  const titleEl = document.createElement('span');
  titleEl.className = 'wm-media-name';
  titleEl.textContent = name || 'Image';
  titleEl.title = name || '';
  const infoEl = document.createElement('span');
  infoEl.className = 'wm-media-info';
  infoEl.textContent = size > 0 ? formatBytes(size) : 'Loading…';
  meta.append(titleEl, infoEl);

  const controls = document.createElement('div');
  controls.className = 'wm-media-controls';

  let zoom = 'fit'; // 'fit' | number (0.25 .. 4)

  const mkBtn = (label, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wm-media-btn';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  };

  const zoomOutBtn = mkBtn('−', 'Zoom out', () => {
    const cur = typeof zoom === 'number' ? zoom : 1;
    zoom = Math.max(0.25, Math.round((cur - 0.25) * 100) / 100);
    applyZoom();
  });
  const fitBtn = mkBtn('Fit', 'Fit to viewport', () => {
    zoom = 'fit';
    applyZoom();
  });
  const oneBtn = mkBtn('100%', 'Actual size', () => {
    zoom = 1;
    applyZoom();
  });
  const zoomInBtn = mkBtn('+', 'Zoom in', () => {
    const cur = typeof zoom === 'number' ? zoom : 1;
    zoom = Math.min(4, Math.round((cur + 0.25) * 100) / 100);
    applyZoom();
  });

  const openLink = document.createElement('a');
  openLink.className = 'wm-media-btn wm-media-link';
  openLink.href = src;
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  openLink.textContent = 'Open';
  openLink.title = 'Open image in new tab';

  controls.append(zoomOutBtn, fitBtn, oneBtn, zoomInBtn, openLink);
  bar.append(meta, controls);

  const stage = document.createElement('div');
  stage.className = 'wm-img-stage';

  const img = document.createElement('img');
  img.src = src;
  img.alt = name || 'Preview image';
  img.className = 'wm-img-el is-fit';

  const applyZoom = () => {
    fitBtn.classList.toggle('active', zoom === 'fit');
    oneBtn.classList.toggle('active', zoom === 1);
    if (zoom === 'fit') {
      img.classList.add('is-fit');
      img.style.width = '';
      img.style.maxWidth = '';
      img.style.maxHeight = '';
    } else {
      img.classList.remove('is-fit');
      const natW = img.naturalWidth || 400;
      img.style.width = `${Math.round(natW * zoom)}px`;
      img.style.maxWidth = 'none';
      img.style.maxHeight = 'none';
    }
  };

  img.addEventListener('load', () => {
    const dims = `${img.naturalWidth}×${img.naturalHeight}`;
    infoEl.textContent = size > 0 ? `${dims} · ${formatBytes(size)}` : dims;
    applyZoom();
  });

  img.addEventListener('error', () => {
    stage.innerHTML = '';
    const err = document.createElement('div');
    err.className = 'wm-empty-pane';
    err.textContent = 'Could not load image preview. It may have expired or been deleted.';
    stage.append(err);
    infoEl.textContent = 'Unavailable';
  });

  stage.append(img);
  wrap.append(bar, stage);
  applyZoom();
  return wrap;
}
