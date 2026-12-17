/**
 * Full Jupyter Notebook (.ipynb) viewer helper for the Workspace Manager.
 * Renders markdown cells (safe markdown.js), syntax-highlighted code cells
 * with In [N] execution counts + copy buttons, and rich outputs:
 * - stdout / stderr streams
 * - execute_result / display_data (PNG/JPEG/GIF/WebP, SVG as <img>, JSON, text/plain, sandboxed HTML)
 * - error tracebacks (ANSI-stripped)
 */
import { renderMarkdown } from '../../../js/components/markdown.js';
import { highlightCode } from '../../../js/components/syntax.js';
import { formatBytes } from './fileIcons.js';

const ANSI_RE = /\x1b\[[0-9;]*[A-Za-z]/g;
const SAFE_IMG_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

function joinSource(src) {
  if (Array.isArray(src)) return src.join('');
  return typeof src === 'string' ? src : '';
}

function stripAnsi(text) {
  return String(text || '').replace(ANSI_RE, '');
}

function renderOutput(out) {
  if (!out || typeof out !== 'object') return null;

  if (out.output_type === 'stream') {
    const pre = document.createElement('pre');
    const isErr = out.name === 'stderr';
    pre.className = `wm-nb-out-stream${isErr ? ' is-stderr' : ''}`;
    pre.textContent = stripAnsi(joinSource(out.text));
    return pre;
  }

  if (out.output_type === 'error') {
    const box = document.createElement('pre');
    box.className = 'wm-nb-out-error';
    const tb = Array.isArray(out.traceback) && out.traceback.length > 0
      ? out.traceback.map(stripAnsi).join('\n')
      : `${out.ename || 'Error'}: ${out.evalue || ''}`;
    box.textContent = tb;
    return box;
  }

  if (out.output_type === 'execute_result' || out.output_type === 'display_data') {
    const data = out.data && typeof out.data === 'object' ? out.data : {};
    const holder = document.createElement('div');
    holder.className = 'wm-nb-out-data';

    if (out.output_type === 'execute_result' && out.execution_count != null) {
      const gutter = document.createElement('span');
      gutter.className = 'wm-nb-out-count';
      gutter.textContent = `Out [${out.execution_count}]:`;
      holder.append(gutter);
    }

    const body = document.createElement('div');
    body.className = 'wm-nb-out-body';

    let rendered = false;
    for (const mime of SAFE_IMG_MIMES) {
      if (data[mime]) {
        const b64 = joinSource(data[mime]).replace(/\s+/g, '');
        const img = document.createElement('img');
        img.className = 'wm-nb-out-img';
        img.src = `data:${mime};base64,${b64}`;
        img.alt = 'Notebook output image';
        body.append(img);
        rendered = true;
        break;
      }
    }

    if (!rendered && data['image/svg+xml']) {
      const svgText = joinSource(data['image/svg+xml']);
      const img = document.createElement('img');
      img.className = 'wm-nb-out-img';
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
      img.alt = 'Notebook SVG output';
      body.append(img);
      rendered = true;
    }

    if (!rendered && data['text/html']) {
      const html = joinSource(data['text/html']);
      const frame = document.createElement('iframe');
      frame.className = 'wm-nb-out-html';
      frame.setAttribute('sandbox', '');
      frame.setAttribute('title', 'Notebook HTML output');
      frame.srcdoc = `<!doctype html><html><head><style>body{margin:6px;font:13px/1.45 -apple-system,system-ui,sans-serif;color:#111;background:#fff;overflow-x:auto;}table{border-collapse:collapse;}th,td{border:1px solid #d0d0d0;padding:4px 8px;text-align:left;}</style></head><body>${html}</body></html>`;
      body.append(frame);
      rendered = true;
    }

    if (!rendered && data['application/json'] !== undefined) {
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-out-text';
      let txt = '';
      try {
        txt = JSON.stringify(data['application/json'], null, 2);
      } catch {
        txt = String(data['application/json']);
      }
      pre.innerHTML = `<code>${highlightCode(txt, 'json')}</code>`;
      body.append(pre);
      rendered = true;
    }

    if (!rendered && data['text/plain'] !== undefined) {
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-out-text';
      pre.textContent = stripAnsi(joinSource(data['text/plain']));
      body.append(pre);
      rendered = true;
    }

    if (!rendered) return null;
    holder.append(body);
    return holder;
  }

  return null;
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
  const codeCount = nb.cells.filter((c) => c?.cell_type === 'code').length;
  const mdCount = nb.cells.filter((c) => c?.cell_type === 'markdown').length;

  const bar = document.createElement('div');
  bar.className = 'wm-media-bar';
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
  kernelPill.textContent = kernelLabel;
  controls.append(kernelPill);
  if (downloadSrc) {
    const dl = document.createElement('a');
    dl.className = 'wm-media-btn wm-media-link';
    dl.href = downloadSrc;
    dl.download = name || 'notebook.ipynb';
    dl.textContent = 'Download';
    controls.append(dl);
  }
  bar.append(left, controls);

  const list = document.createElement('div');
  list.className = 'wm-nb-cells';

  if (nb.cells.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'wm-empty-pane';
    empty.textContent = 'This notebook has no cells.';
    list.append(empty);
  }

  nb.cells.forEach((cell, idx) => {
    if (!cell || typeof cell !== 'object') return;
    const type = cell.cell_type || 'raw';
    const srcText = joinSource(cell.source);

    const cellEl = document.createElement('section');
    cellEl.className = `wm-nb-cell is-${type}`;

    if (type === 'markdown') {
      const md = document.createElement('div');
      md.className = 'wm-nb-md msg-text';
      md.innerHTML = renderMarkdown(srcText);
      cellEl.append(md);
    } else if (type === 'code') {
      const codeRow = document.createElement('div');
      codeRow.className = 'wm-nb-code-row';

      const gutter = document.createElement('div');
      gutter.className = 'wm-nb-gutter';
      gutter.textContent = cell.execution_count != null ? `[${cell.execution_count}]` : '[ ]';

      const codeWrap = document.createElement('div');
      codeWrap.className = 'wm-nb-code-wrap';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'wm-nb-copy-btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => {
        if (navigator.clipboard) navigator.clipboard.writeText(srcText).catch(() => {});
        copyBtn.textContent = 'Copied';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
      });

      const pre = document.createElement('pre');
      pre.className = 'wm-nb-code-pre';
      pre.innerHTML = `<code>${highlightCode(srcText, lang)}</code>`;

      codeWrap.append(copyBtn, pre);
      codeRow.append(gutter, codeWrap);
      cellEl.append(codeRow);

      if (Array.isArray(cell.outputs) && cell.outputs.length > 0) {
        const outsWrap = document.createElement('div');
        outsWrap.className = 'wm-nb-outputs';
        for (const out of cell.outputs) {
          const outEl = renderOutput(out);
          if (outEl) outsWrap.append(outEl);
        }
        if (outsWrap.childElementCount > 0) cellEl.append(outsWrap);
      }
    } else {
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-raw-pre';
      pre.textContent = srcText;
      cellEl.append(pre);
    }

    cellEl.dataset.cellIndex = String(idx);
    list.append(cellEl);
  });

  wrap.append(bar, list);
  return wrap;
}
