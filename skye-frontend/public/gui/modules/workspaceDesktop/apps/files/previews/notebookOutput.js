/**
 * GitHub-style Jupyter Notebook cell output renderer.
 * - ANSI SGR color rendering for streams and error tracebacks (XSS-safe)
 * - Auto-height Shadow DOM rendering for sanitized HTML / pandas DataFrames
 *   (matches dark & light themes seamlessly without fixed-height white boxes)
 * - Raster & SVG image display with click-to-toggle zoom fit
 * - JSON syntax highlighting, Markdown outputs, LaTeX/plain text, collapse toggle
 */
import { highlightCode } from '../../../../../js/components/syntax.js';
import { renderNotebookMarkdown } from './notebookMarkdown.js';

const SAFE_IMG_MIMES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
const ANSI_TOKEN_RE = /\x1b\[([0-9;]*)m/g;
const ANSI_OTHER_RE = /\x1b\[[0-9;]*[A-LN-Za-z]/g;

const ANSI_FG = {
  30: '#6e7681', 31: '#f85149', 32: '#3fb950', 33: '#d29922',
  34: '#58a6ff', 35: '#bc8cff', 36: '#39c5cf', 37: '#c9d1d9',
  90: '#8b949e', 91: '#ff7b72', 92: '#56d364', 93: '#e3b341',
  94: '#79c0ff', 95: '#d2a8ff', 96: '#56d4dd', 97: '#f0f6fc',
};

const TALL_OUTPUT_LINES = 22;

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function joinSource(src) {
  if (Array.isArray(src)) return src.join('');
  return typeof src === 'string' ? src : '';
}

function renderAnsiHtml(raw) {
  const cleaned = String(raw || '').replace(ANSI_OTHER_RE, '');
  const parts = [];
  let cursor = 0;
  let open = false;
  let fg = '';
  let bold = false;
  let dim = false;

  const closeSpan = () => {
    if (open) {
      parts.push('</span>');
      open = false;
    }
  };
  const openSpan = () => {
    const styles = [];
    if (fg) styles.push(`color:${fg}`);
    if (bold) styles.push('font-weight:600');
    if (dim) styles.push('opacity:0.75');
    if (styles.length > 0) {
      parts.push(`<span style="${styles.join(';')}">`);
      open = true;
    }
  };

  let m;
  ANSI_TOKEN_RE.lastIndex = 0;
  while ((m = ANSI_TOKEN_RE.exec(cleaned)) !== null) {
    if (m.index > cursor) parts.push(esc(cleaned.slice(cursor, m.index)));
    cursor = m.index + m[0].length;
    const codes = m[1] ? m[1].split(';').map((n) => Number(n) || 0) : [0];
    closeSpan();
    for (const c of codes) {
      if (c === 0) { fg = ''; bold = false; dim = false; }
      else if (c === 1) bold = true;
      else if (c === 2) dim = true;
      else if (c === 22) { bold = false; dim = false; }
      else if (c === 39) fg = '';
      else if (ANSI_FG[c]) fg = ANSI_FG[c];
    }
    openSpan();
  }
  if (cursor < cleaned.length) parts.push(esc(cleaned.slice(cursor)));
  closeSpan();
  return parts.join('');
}

const DISALLOWED_TAGS = new Set([
  'script', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'applet', 'link', 'meta', 'base', 'form', 'input', 'button', 'textarea', 'select',
]);

function sanitizeRichHtml(rawHtml) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(String(rawHtml || ''), 'text/html');
  const styles = [];

  doc.querySelectorAll('style').forEach((st) => {
    const css = String(st.textContent || '');
    // Strip @import / expression / url(http...) inside scoped style blocks
    if (!/@import|expression\s*\(|javascript:/i.test(css)) {
      styles.push(css.replace(/url\s*\([^)]*\)/gi, 'none'));
    }
    st.remove();
  });

  const walk = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType !== 1) continue;
      const tag = child.tagName.toLowerCase();
      if (DISALLOWED_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        const val = String(attr.value || '').trim();
        if (name.startsWith('on')) {
          child.removeAttribute(attr.name);
        } else if ((name === 'href' || name === 'src' || name === 'action') && /^\s*(?:javascript|vbscript):/i.test(val)) {
          child.removeAttribute(attr.name);
        } else if (name === 'src' && /^data:/i.test(val) && !/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);/i.test(val)) {
          child.removeAttribute(attr.name);
        } else if (name === 'href' && /^https?:\/\//i.test(val)) {
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        }
      }
      walk(child);
    }
  };
  walk(doc.body);

  return { html: doc.body.innerHTML, styles: styles.join('\n') };
}

function renderHtmlOutput(rawHtml) {
  const host = document.createElement('div');
  host.className = 'wm-nb-out-html-host';
  const { html, styles } = sanitizeRichHtml(rawHtml);

  const shadowCss = `
    :host { display: block; overflow-x: auto; font: 12.5px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: var(--nb-fg, #e6edf3); }
    .nb-html-inner { display: block; min-width: 0; overflow-x: auto; }
    table { border-collapse: collapse; margin: 4px 0; font-size: 12px; width: auto; max-width: 100%; }
    th, td { border: 1px solid var(--nb-border, #30363d); padding: 5px 10px; text-align: right; vertical-align: top; white-space: nowrap; }
    thead th { background: var(--nb-subtle, #161b22); font-weight: 600; color: var(--nb-fg, #e6edf3); }
    tbody tr:nth-child(even) td { background: var(--nb-zebra, rgba(128, 128, 128, 0.06)); }
    tbody tr:hover td { background: var(--nb-hover, rgba(128, 128, 128, 0.12)); }
    tbody th { background: var(--nb-subtle, #161b22); font-weight: 600; text-align: left; }
    p { margin: 4px 0; }
    a { color: var(--nb-link, #58a6ff); }
    img { max-width: 100%; height: auto; border-radius: 4px; }
    ${styles}
  `;

  if (typeof host.attachShadow === 'function') {
    const shadow = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = shadowCss;
    const inner = document.createElement('div');
    inner.className = 'nb-html-inner';
    inner.innerHTML = html;
    shadow.append(st, inner);
  } else {
    host.innerHTML = html;
  }
  return host;
}

function wrapCollapsible(el, lineCount) {
  if (lineCount <= TALL_OUTPUT_LINES) return el;
  const box = document.createElement('div');
  box.className = 'wm-nb-out-collapsible';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'wm-nb-out-toggle';
  let expanded = false;
  const sync = () => {
    box.classList.toggle('is-expanded', expanded);
    toggle.textContent = expanded ? 'Collapse output' : `Show all ${lineCount} lines`;
  };
  toggle.addEventListener('click', () => {
    expanded = !expanded;
    sync();
  });
  sync();
  box.append(el, toggle);
  return box;
}

export function renderNotebookOutput(out) {
  if (!out || typeof out !== 'object') return null;

  const row = document.createElement('div');
  row.className = 'wm-nb-out-row';

  const gutter = document.createElement('div');
  gutter.className = 'wm-nb-out-gutter';

  const body = document.createElement('div');
  body.className = 'wm-nb-out-body';

  if (out.output_type === 'stream') {
    const isErr = out.name === 'stderr';
    row.classList.add(isErr ? 'is-stderr' : 'is-stream');
    gutter.textContent = isErr ? 'stderr' : '';
    const txt = joinSource(out.text);
    const pre = document.createElement('pre');
    pre.className = `wm-nb-out-stream${isErr ? ' is-stderr' : ''}`;
    pre.innerHTML = renderAnsiHtml(txt);
    body.append(wrapCollapsible(pre, txt.split('\n').length));
    row.append(gutter, body);
    return row;
  }

  if (out.output_type === 'error') {
    row.classList.add('is-error');
    gutter.textContent = '';
    const box = document.createElement('div');
    box.className = 'wm-nb-out-error';
    const hdr = document.createElement('div');
    hdr.className = 'wm-nb-err-head';
    hdr.textContent = `${out.ename || 'Error'}${out.evalue ? `: ${out.evalue}` : ''}`;
    const tbRaw = Array.isArray(out.traceback) && out.traceback.length > 0
      ? out.traceback.join('\n')
      : '';
    box.append(hdr);
    if (tbRaw) {
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-err-tb';
      pre.innerHTML = renderAnsiHtml(tbRaw);
      box.append(pre);
    }
    body.append(box);
    row.append(gutter, body);
    return row;
  }

  if (out.output_type === 'execute_result' || out.output_type === 'display_data') {
    const data = out.data && typeof out.data === 'object' ? out.data : {};
    if (out.output_type === 'execute_result' && out.execution_count != null) {
      gutter.textContent = `Out[${out.execution_count}]:`;
      gutter.classList.add('has-count');
    }

    let rendered = false;

    if (data['text/html']) {
      body.append(renderHtmlOutput(joinSource(data['text/html'])));
      rendered = true;
    }

    if (!rendered) {
      for (const mime of SAFE_IMG_MIMES) {
        if (!data[mime]) continue;
        const b64 = joinSource(data[mime]).replace(/\s+/g, '');
        const img = document.createElement('img');
        img.className = 'wm-nb-out-img';
        img.src = `data:${mime};base64,${b64}`;
        img.alt = 'Notebook output image';
        img.title = 'Tap to toggle full size';
        img.addEventListener('click', () => img.classList.toggle('is-zoomed'));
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
      img.addEventListener('click', () => img.classList.toggle('is-zoomed'));
      body.append(img);
      rendered = true;
    }

    if (!rendered && data['text/markdown']) {
      const md = document.createElement('div');
      md.className = 'wm-nb-md';
      md.innerHTML = renderNotebookMarkdown(joinSource(data['text/markdown']));
      body.append(md);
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
      body.append(wrapCollapsible(pre, txt.split('\n').length));
      rendered = true;
    }

    if (!rendered && (data['text/plain'] !== undefined || data['text/latex'] !== undefined)) {
      const txt = joinSource(data['text/plain'] ?? data['text/latex']);
      const pre = document.createElement('pre');
      pre.className = 'wm-nb-out-text';
      pre.innerHTML = renderAnsiHtml(txt);
      body.append(wrapCollapsible(pre, txt.split('\n').length));
      rendered = true;
    }

    if (!rendered) return null;
    row.append(gutter, body);
    return row;
  }

  return null;
}
