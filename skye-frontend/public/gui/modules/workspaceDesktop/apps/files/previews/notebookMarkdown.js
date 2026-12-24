/**
 * GitHub-Flavored Markdown renderer for Jupyter Notebook markdown cells.
 * Supports ATX headings h1-h6, GFM pipe tables w/ alignment, ordered & unordered
 * lists, task checkboxes, blockquotes, horizontal rules, fenced code blocks
 * with syntax highlighting + Copy button, LaTeX math styling ($..$ / $$..$$),
 * strikethrough, safe links, and notebook `attachment:<name>` images.
 */
import { highlightCode } from '../../../../../js/components/syntax.js';

function esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveAttachmentSrc(rawUrl, attachments) {
  const url = String(rawUrl || '').trim();
  if (!url) return '';
  if (url.startsWith('attachment:') && attachments && typeof attachments === 'object') {
    const key = url.slice('attachment:'.length);
    const entry = attachments[key];
    if (entry && typeof entry === 'object') {
      const mimes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml'];
      for (const mime of mimes) {
        if (!entry[mime]) continue;
        const raw = Array.isArray(entry[mime]) ? entry[mime].join('') : String(entry[mime]);
        if (mime === 'image/svg+xml') {
          return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(raw)}`;
        }
        return `data:${mime};base64,${raw.replace(/\s+/g, '')}`;
      }
    }
    return '';
  }
  if (/^data:image\/(?:png|jpeg|jpg|gif|webp|svg\+xml);/i.test(url)) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return '';
}

function renderInline(raw, attachments) {
  // Stash inline code and math segments first so emphasis/links don't touch them
  const slots = [];
  const stash = (html) => {
    const token = `\x00S${slots.length}\x00`;
    slots.push(html);
    return token;
  };

  let s = String(raw || '');
  // Inline code: `code`
  s = s.replace(/`([^`\n]+)`/g, (_, code) => stash(`<code class="nb-inline-code">${esc(code)}</code>`));
  // Inline math: $expr$ (avoid currency like "$5 and $10")
  s = s.replace(/(^|[^\\$])\$([^\s$](?:[^$\n]*[^\s$])?)\$/g, (m, pre, expr) => {
    if (/^\d+(?:\.\d+)?$/.test(expr.trim())) return m;
    return `${pre}${stash(`<span class="nb-math-inline">${esc(expr)}</span>`)}`;
  });
  // Images: ![alt](url)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, url) => {
    const resolved = resolveAttachmentSrc(url, attachments);
    if (!resolved) return stash(`<span class="nb-img-missing">[image: ${esc(alt || url)}]</span>`);
    return stash(`<img class="nb-md-img" src="${esc(resolved)}" alt="${esc(alt)}" loading="lazy" />`);
  });
  // Links: [label](url)
  s = s.replace(/\[([^\]]+)\]\(((?:https?:\/\/|#)[^\s)]+)\)/g, (_, label, href) => {
    const isExt = /^https?:\/\//i.test(href);
    const attrs = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
    return stash(`<a href="${esc(href)}"${attrs}>${esc(label)}</a>`);
  });

  s = esc(s);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w_])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>');

  return s.replace(/\x00S(\d+)\x00/g, (_, idx) => slots[Number(idx)] || '');
}

function splitTableRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|')) s = s.slice(0, -1);
  return s.split('|').map((c) => c.trim());
}

function isTableDelimiter(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function parseAligns(line) {
  return splitTableRow(line).map((c) => {
    const left = c.startsWith(':');
    const right = c.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    return 'left';
  });
}

function renderCodeBlock(lang, lines) {
  const safeLang = esc(lang || 'text');
  const highlighted = highlightCode(lines.join('\n'), lang);
  return `<div class="nb-md-code"><div class="nb-md-code-head"><span>${safeLang}</span><button type="button" class="wm-nb-copy-btn nb-md-copy">Copy</button></div><pre><code>${highlighted}</code></pre></div>`;
}

function slugifyHeading(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function renderNotebookMarkdown(source, attachments = null) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = line.trimStart().match(/^(`{3,}|~{3,})(.*)$/);
    if (fence) {
      const marker = fence[1];
      const lang = (fence[2] || '').trim();
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith(marker)) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      html.push(renderCodeBlock(lang, buf));
      continue;
    }

    // Block math $$...$$
    if (trimmed.startsWith('$$')) {
      if (trimmed.length > 4 && trimmed.endsWith('$$')) {
        html.push(`<div class="nb-math-block">${esc(trimmed.slice(2, -2).trim())}</div>`);
        i += 1;
        continue;
      }
      const buf = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().endsWith('$$')) {
        buf.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) {
        const last = lines[i].trim().replace(/\$\$$/, '');
        if (last) buf.push(last);
        i += 1;
      }
      html.push(`<div class="nb-math-block">${esc(buf.join('\n').trim())}</div>`);
      continue;
    }

    // ATX Heading (# to ######)
    const heading = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      const lvl = heading[1].length;
      const slug = slugifyHeading(heading[2]);
      html.push(`<h${lvl} id="nb-${esc(slug)}">${renderInline(heading[2], attachments)}</h${lvl}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      html.push('<hr />');
      i += 1;
      continue;
    }

    // GFM pipe table
    if (line.includes('|') && i + 1 < lines.length && isTableDelimiter(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = parseAligns(lines[i + 1]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const thead = headers.map((h, idx) => `<th style="text-align:${aligns[idx] || 'left'}">${renderInline(h, attachments)}</th>`).join('');
      const tbody = rows.map((row) => `<tr>${headers.map((_, idx) => `<td style="text-align:${aligns[idx] || 'left'}">${renderInline(row[idx] || '', attachments)}</td>`).join('')}</tr>`).join('');
      html.push(`<div class="nb-table-wrap"><table class="nb-md-table"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table></div>`);
      continue;
    }

    // Blockquote (consecutive > lines)
    if (trimmed.startsWith('>')) {
      const buf = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        buf.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      html.push(`<blockquote>${renderNotebookMarkdown(buf.join('\n'), attachments)}</blockquote>`);
      continue;
    }

    // Unordered / task list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*[-*+]\s+/, '');
        const task = itemText.match(/^\[( |x|X)\]\s+(.*)$/);
        if (task) {
          const checked = task[1].toLowerCase() === 'x';
          items.push(`<li class="nb-task-item"><input type="checkbox" disabled${checked ? ' checked' : ''} /> <span>${renderInline(task[2], attachments)}</span></li>`);
        } else {
          items.push(`<li>${renderInline(itemText, attachments)}</li>`);
        }
        i += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\s*\d+[.)]\s+/, '');
        items.push(`<li>${renderInline(itemText, attachments)}</li>`);
        i += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph (join contiguous plain lines)
    const pBuf = [line];
    i += 1;
    while (i < lines.length) {
      const nxt = lines[i];
      const nt = nxt.trim();
      if (
        !nt
        || nt.startsWith('#')
        || nt.startsWith('>')
        || nt.startsWith('```')
        || nt.startsWith('~~~')
        || nt.startsWith('$$')
        || /^(?:---+|\*\*\*+|___+)$/.test(nt)
        || /^\s*[-*+]\s+/.test(nxt)
        || /^\s*\d+[.)]\s+/.test(nxt)
        || (nxt.includes('|') && i + 1 < lines.length && isTableDelimiter(lines[i + 1]))
      ) break;
      pBuf.push(nxt);
      i += 1;
    }
    html.push(`<p>${pBuf.map((l) => renderInline(l, attachments)).join('<br />')}</p>`);
  }

  return html.join('');
}
