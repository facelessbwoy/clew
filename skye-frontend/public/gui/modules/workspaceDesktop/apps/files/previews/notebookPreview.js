/**
 * GitHub-style Jupyter Notebook (.ipynb) viewer for Workspace Manager.
 * Features:
 * - Clean GitHub header bar (kernel, Python version, cell counts, Outputs toggle, Download)
 * - Centered notebook paper on desktop, crisp full-width stacked cells on mobile
 * - Markdown cells via GFM + attachment resolver (notebookMarkdown.js)
 * - Code cells with In [N]: / Out[N]: gutters, syntax highlighting, execution duration, copy button
 * - Rich outputs via notebookOutput.js (ANSI colors, Shadow DOM pandas tables, zoomable plots)
 */
import { highlightCode } from '../../../../../js/components/syntax.js';
import { formatBytes } from '../../../services/fileIcons.js';
import { renderNotebookMarkdown } from './notebookMarkdown.js';
import { joinSource, renderNotebookOutput } from './notebookOutput.js';

function getExecDurationLabel(cell) {
  const exec = cell?.metadata?.execution;
  if (!exec || typeof exec !== 'object') return '';
  const start = Date.parse(exec['iopub.execute_input'] || exec['iopub.status.busy'] || '');
  const end = Date.parse(exec['shell.execute_reply'] || exec['iopub.status.idle'] || '');
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '';
  const ms = end - start;
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
}

function wireCopyButtons(container) {
  container.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.nb-md-copy');
    if (!btn) return;
    const code = btn.closest('.nb-md-code')?.querySelector('pre code');
    if (!code) return;
    if (navigator.clipboard) navigator.clipboard.writeText(code.textContent || '').catch(() => {});
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = 'Copy'; }, 1200);
  });
}

export function createNotebookPreview({ content, name, size = 0, downloadSrc = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'wm-nb-viewer';

  let nb;
  try {
    nb = JSON.parse(String(content || ''));
    if (!nb || typeof nb !== 'object' || !Array.isArray(nb.cells)) {
      throw new Error('Missing cells array');
    }
  } catch (err) {
    const errBox = document.createElement('div');
    errBox.className = 'wm-empty-pane';
    errBox.textContent = `Could not parse Jupyter notebook: ${err.message}. Switch to Source to inspect raw JSON.`;
    wrap.append(errBox);
    return wrap;
  }

  const meta = nb.metadata && typeof nb.metadata === 'object' ? nb.metadata : {};
  const kernelLabel = meta.kernelspec?.display_name || meta.kernelspec?.name || meta.language_info?.name || 'python';
  const lang = String(meta.language_info?.name || meta.kernelspec?.language || 'python').toLowerCase();
  const langVersion = meta.language_info?.version ? ` ${meta.language_info.version}` : '';
  const codeCount = nb.cells.filter((c) => c?.cell_type === 'code').length;
  const mdCount = nb.cells.filter((c) => c?.cell_type === 'markdown').length;
  const nbFmt = nb.nbformat ? `nbformat v${nb.nbformat}${nb.nbformat_minor != null ? `.${nb.nbformat_minor}` : ''}` : '';

  const bar = document.createElement('div');
  bar.className = 'wm-media-bar wm-nb-header';

  const left = document.createElement('div');
  left.className = 'wm-media-meta';
  const badge = document.createElement('span');
  badge.className = 'wm-nb-pill';
  badge.textContent = 'IPYNB';
  const titleEl = document.createElement('span');
  titleEl.className = 'wm-media-name';
  titleEl.textContent = name || 'notebook.ipynb';
  titleEl.title = name || '';
  const infoEl = document.createElement('span');
  infoEl.className = 'wm-media-info';
  const summaryParts = [`${nb.cells.length} cells`, `${codeCount} code`];
  if (mdCount > 0) summaryParts.push(`${mdCount} md`);
  if (size > 0) summaryParts.push(formatBytes(size));
  infoEl.textContent = summaryParts.join(' · ');
  left.append(badge, titleEl, infoEl);

  const controls = document.createElement('div');
  controls.className = 'wm-media-controls';

  const kernelPill = document.createElement('span');
  kernelPill.className = 'wm-nb-kernel';
  kernelPill.textContent = `${kernelLabel}${langVersion && !String(kernelLabel).includes(langVersion.trim()) ? langVersion : ''}`;
  if (nbFmt) kernelPill.title = nbFmt;
  controls.append(kernelPill);

  let showOutputs = true;
  const outToggle = document.createElement('button');
  outToggle.type = 'button';
  outToggle.className = 'wm-media-btn active';
  outToggle.textContent = 'Outputs';
  outToggle.title = 'Toggle all cell outputs';
  outToggle.addEventListener('click', () => {
    showOutputs = !showOutputs;
    outToggle.classList.toggle('active', showOutputs);
    wrap.classList.toggle('hide-outputs', !showOutputs);
  });
  controls.append(outToggle);

  if (downloadSrc) {
    const dl = document.createElement('a');
    dl.className = 'wm-media-btn wm-media-link';
    dl.href = downloadSrc;
    dl.download = name || 'notebook.ipynb';
    dl.textContent = 'Download';
    controls.append(dl);
  }
  bar.append(left, controls);

  const scroller = document.createElement('div');
  scroller.className = 'wm-nb-scroll';

  const paper = document.createElement('article');
  paper.className = 'wm-nb-paper';
  wireCopyButtons(paper);

  if (nb.cells.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'wm-empty-pane';
    empty.textContent = 'This notebook has no cells.';
    paper.append(empty);
  }

  nb.cells.forEach((cell, idx) => {
    if (!cell || typeof cell !== 'object') return;
    const type = cell.cell_type || 'raw';
    const srcText = joinSource(cell.source);

    const cellEl = document.createElement('section');
    cellEl.className = `wm-nb-cell is-${type}`;
    cellEl.dataset.cellIndex = String(idx);

    if (type === 'markdown') {
      const md = document.createElement('div');
      md.className = 'wm-nb-md';
      md.innerHTML = renderNotebookMarkdown(srcText, cell.attachments || null);
      cellEl.append(md);
    } else if (type === 'code') {
      const hasOutputs = Array.isArray(cell.outputs) && cell.outputs.length > 0;
      const execLabel = cell.execution_count != null ? `In [${cell.execution_count}]:` : 'In [ ]:';
      const dur = getExecDurationLabel(cell);

      const inputRow = document.createElement('div');
      inputRow.className = 'wm-nb-input-row';

      const gutter = document.createElement('div');
      gutter.className = 'wm-nb-gutter';
      gutter.textContent = execLabel;

      const card = document.createElement('div');
      card.className = 'wm-nb-code-card';

      const cardMeta = document.createElement('div');
      cardMeta.className = 'wm-nb-code-meta';
      const metaLeft = document.createElement('span');
      metaLeft.className = 'wm-nb-code-lang';
      metaLeft.textContent = `${lang}${dur ? ` · ${dur}` : ''}`;
      const mobileIn = document.createElement('span');
      mobileIn.className = 'wm-nb-mobile-in';
      mobileIn.textContent = execLabel;
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'wm-nb-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(srcText).catch(() => {});
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
      });
      cardMeta.append(mobileIn, metaLeft, copyBtn);

      const pre = document.createElement('pre');
      pre.className = 'wm-nb-code-pre';
      pre.innerHTML = `<code>${highlightCode(srcText, lang)}</code>`;

      card.append(cardMeta, pre);
      inputRow.append(gutter, card);
      cellEl.append(inputRow);

      if (hasOutputs) {
        const outsWrap = document.createElement('div');
        outsWrap.className = 'wm-nb-outputs';
        for (const out of cell.outputs) {
          const outEl = renderNotebookOutput(out);
          if (outEl) outsWrap.append(outEl);
        }
        if (outsWrap.childElementCount > 0) cellEl.append(outsWrap);
      }
    } else {
      const rawCard = document.createElement('div');
      rawCard.className = 'wm-nb-raw-card';
      const lbl = document.createElement('div');
      lbl.className = 'wm-nb-raw-label';
      lbl.textContent = 'RAW';
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-raw-pre';
      pre.textContent = srcText;
      rawCard.append(lbl, pre);
      cellEl.append(rawCard);
    }

    paper.append(cellEl);
  });

  scroller.append(paper);
  wrap.append(bar, scroller);
  return wrap;
}
