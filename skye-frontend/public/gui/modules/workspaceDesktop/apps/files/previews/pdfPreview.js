/**
 * In-app PDF page renderer powered by locally vendored pdfjs-dist (/vendor/pdfjs/).
 * Renders high-DPI <canvas> pages directly inside Workspace Manager on BOTH mobile
 * and desktop browsers (no iframe/mobile "Open in PDF reader" fallback).
 */
import { formatBytes } from '../../../services/fileIcons.js';

let pdfjsLibPromise = null;

function loadPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('/vendor/pdfjs/pdf.min.mjs').then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
      return mod;
    });
  }
  return pdfjsLibPromise;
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
  infoEl.textContent = size > 0 ? formatBytes(size) : 'Loading…';
  meta.append(badge, titleEl, infoEl);

  const controls = document.createElement('div');
  controls.className = 'wm-media-controls';

  const mkBtn = (label, title, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wm-media-btn';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', onClick);
    return b;
  };

  let pdfDoc = null;
  let numPages = 0;
  let currentPage = 1;
  let zoomMode = 'fit'; // 'fit' | number (0.5 .. 3)
  let renderToken = 0;
  let pageWraps = [];

  const prevBtn = mkBtn('‹', 'Previous page', () => jumpToPage(currentPage - 1));
  const pageInd = document.createElement('span');
  pageInd.className = 'wm-pdf-page-ind';
  pageInd.textContent = '– / –';
  const nextBtn = mkBtn('›', 'Next page', () => jumpToPage(currentPage + 1));

  const zoomOutBtn = mkBtn('−', 'Zoom out', () => {
    const cur = typeof zoomMode === 'number' ? zoomMode : 1;
    zoomMode = Math.max(0.5, Math.round((cur - 0.25) * 100) / 100);
    syncZoomBtns();
    void renderAllPages();
  });
  const fitBtn = mkBtn('Fit', 'Fit width', () => {
    zoomMode = 'fit';
    syncZoomBtns();
    void renderAllPages();
  });
  const zoomInBtn = mkBtn('+', 'Zoom in', () => {
    const cur = typeof zoomMode === 'number' ? zoomMode : 1;
    zoomMode = Math.min(3, Math.round((cur + 0.25) * 100) / 100);
    syncZoomBtns();
    void renderAllPages();
  });

  const openLink = document.createElement('a');
  openLink.className = 'wm-media-btn wm-media-link';
  openLink.href = src;
  openLink.target = '_blank';
  openLink.rel = 'noopener noreferrer';
  openLink.textContent = 'Open';
  openLink.title = 'Open PDF in new tab';

  const dlLink = document.createElement('a');
  dlLink.className = 'wm-media-btn wm-media-link';
  dlLink.href = downloadSrc || src;
  dlLink.download = name || 'document.pdf';
  dlLink.textContent = 'Download';
  dlLink.title = 'Download PDF';

  controls.append(prevBtn, pageInd, nextBtn, zoomOutBtn, fitBtn, zoomInBtn, openLink, dlLink);
  bar.append(meta, controls);

  const stage = document.createElement('div');
  stage.className = 'wm-pdf-stage wm-pdf-scroll';

  const statusEl = document.createElement('div');
  statusEl.className = 'wm-pdf-status';
  statusEl.textContent = 'Rendering PDF…';
  stage.append(statusEl);

  wrap.append(bar, stage);

  function syncZoomBtns() {
    fitBtn.classList.toggle('active', zoomMode === 'fit');
  }

  function syncPageIndicator() {
    pageInd.textContent = numPages > 0 ? `${currentPage} / ${numPages}` : '– / –';
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = numPages === 0 || currentPage >= numPages;
  }

  function jumpToPage(p) {
    if (!numPages) return;
    const clamped = Math.max(1, Math.min(numPages, p));
    currentPage = clamped;
    syncPageIndicator();
    const target = pageWraps[clamped - 1];
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  stage.addEventListener('scroll', () => {
    if (pageWraps.length === 0) return;
    const stageTop = stage.getBoundingClientRect().top + 48;
    let best = 1;
    for (let i = 0; i < pageWraps.length; i += 1) {
      const rect = pageWraps[i].getBoundingClientRect();
      if (rect.top <= stageTop) best = i + 1;
      else break;
    }
    if (best !== currentPage) {
      currentPage = best;
      syncPageIndicator();
    }
  }, { passive: true });

  async function renderAllPages() {
    if (!pdfDoc) return;
    const myToken = ++renderToken;
    stage.innerHTML = '';
    pageWraps = [];

    const availW = Math.max(240, (stage.clientWidth || wrap.clientWidth || 360) - 24);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

    const list = document.createElement('div');
    list.className = 'wm-pdf-pages';
    stage.append(list);

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      if (myToken !== renderToken) return;
      const page = await pdfDoc.getPage(pageNum);
      if (myToken !== renderToken) return;

      const baseVp = page.getViewport({ scale: 1 });
      const cssScale = zoomMode === 'fit'
        ? Math.max(0.35, Math.min(2.5, availW / baseVp.width))
        : zoomMode;
      const cssVp = page.getViewport({ scale: cssScale });
      const renderVp = page.getViewport({ scale: cssScale * dpr });

      const pWrap = document.createElement('div');
      pWrap.className = 'wm-pdf-page-wrap';
      pWrap.dataset.page = String(pageNum);

      const canvas = document.createElement('canvas');
      canvas.className = 'wm-pdf-page-canvas';
      canvas.width = Math.ceil(renderVp.width);
      canvas.height = Math.ceil(renderVp.height);
      canvas.style.width = `${Math.floor(cssVp.width)}px`;
      canvas.style.height = `${Math.floor(cssVp.height)}px`;

      const lbl = document.createElement('div');
      lbl.className = 'wm-pdf-page-label';
      lbl.textContent = `Page ${pageNum} of ${numPages}`;

      pWrap.append(canvas, lbl);
      list.append(pWrap);
      pageWraps.push(pWrap);

      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
      }
      if (pageNum === 1) {
        currentPage = 1;
        syncPageIndicator();
      }
    }
  }

  async function init() {
    syncZoomBtns();
    syncPageIndicator();
    const myToken = renderToken;
    try {
      const [pdfjsLib, res] = await Promise.all([
        loadPdfJs(),
        fetch(src, { cache: 'no-store' }),
      ]);
      if (!res.ok) throw new Error(`Could not fetch PDF (HTTP ${res.status})`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (myToken !== renderToken) return;

      const loadingTask = pdfjsLib.getDocument({ data: bytes });
      pdfDoc = await loadingTask.promise;
      if (myToken !== renderToken) return;

      numPages = pdfDoc.numPages || 0;
      const pageTxt = `${numPages} page${numPages === 1 ? '' : 's'}`;
      infoEl.textContent = size > 0 ? `${pageTxt} · ${formatBytes(size)}` : pageTxt;
      syncPageIndicator();
      // Wait one frame so stage.clientWidth reflects the mounted viewport cleanly
      requestAnimationFrame(() => {
        if (myToken === renderToken) void renderAllPages();
      });
    } catch (err) {
      stage.innerHTML = '';
      const errBox = document.createElement('div');
      errBox.className = 'wm-pdf-error';
      errBox.textContent = `Unable to render PDF: ${err?.message || 'Unknown error'}.`;
      stage.append(errBox);
      infoEl.textContent = 'Render error';
    }
  }

  void init();
  return wrap;
}
