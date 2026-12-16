/**
 * Safe, zero-dependency markdown renderer returning sanitized HTML.
 * Wraps fenced code blocks with language/line count, syntax highlighting, and Copy button.
 */
import { highlightCode } from './syntax.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(raw) {
  let out = escapeHtml(raw);
  out = out.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return out;
}

function renderCodeBlock(lang, lines) {
  const safeLang = escapeHtml(lang || 'code');
  const lineMeta = lines.length > 10 ? `<span class="md-code-meta">${lines.length} lines</span>` : '';
  const highlighted = highlightCode(lines.join('\n'), lang);
  return `<div class="md-code-wrap"><div class="md-code-head"><span class="md-code-lang">${safeLang}${lineMeta}</span><button type="button" class="md-copy-btn" data-copy-code="1">Copy</button></div><pre><code>${highlighted}</code></pre></div>`;
}

export function renderMarkdown(source) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n');
  const html = [];
  let inCode = false;
  let codeLang = '';
  let codeLines = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    const trimmedStart = line.trimStart();
    if (trimmedStart.startsWith('```')) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLang = trimmedStart.slice(3).trim();
        codeLines = [];
      } else {
        inCode = false;
        html.push(renderCodeBlock(codeLang, codeLines));
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const lvl = heading[1].length;
      html.push(`<h${lvl}>${renderInline(heading[2])}</h${lvl}>`);
      continue;
    }

    if (trimmed.startsWith('> ')) {
      closeList();
      html.push(`<blockquote>${renderInline(trimmed.slice(2))}</blockquote>`);
      continue;
    }

    const bullet = trimmed.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      if (!inList) {
        html.push('<ul>');
        inList = true;
      }
      html.push(`<li>${renderInline(bullet[1])}</li>`);
      continue;
    }

    closeList();
    html.push(`<p>${renderInline(line)}</p>`);
  }

  closeList();
  if (inCode) {
    html.push(renderCodeBlock(codeLang, codeLines));
  }
  return html.join('');
}
