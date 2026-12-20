/**
 * Markdown renderer backed by locally vendored markdown-it (no CDN).
 * - XSS-safe: raw HTML is escaped (html:false), links are protocol-validated.
 * - linkify auto-links bare URLs.
 * - Fenced code blocks keep Clew's chrome: language badge, line count,
 *   syntax highlighting (syntax.js) and the Copy button.
 */
import markdownit from '../../vendor/markdown-it.min.mjs';
import { highlightCode } from './syntax.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCodeBlock(lang, lines) {
  const safeLang = escapeHtml(lang || 'code');
  const lineMeta = lines.length > 10 ? `<span class="md-code-meta">${lines.length} lines</span>` : '';
  const highlighted = highlightCode(lines.join('\n'), lang);
  return `<div class="md-code-wrap"><div class="md-code-head"><span class="md-code-lang">${safeLang}${lineMeta}</span><button type="button" class="md-copy-btn" data-copy-code="1">Copy</button></div><pre><code>${highlighted}</code></pre></div>`;
}

const md = markdownit({
  html: false,      // escape any raw HTML in model output (XSS-safe)
  linkify: true,    // auto-link bare URLs
  typographer: false,
  breaks: true,     // single newlines -> <br> (chat-style line breaks)
});

// Fenced code -> Clew's highlighted, copyable block
md.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx];
  const info = String(token.info || '').trim();
  const lang = info.split(/\s+/)[0] || '';
  const codeLines = String(token.content || '').replace(/\n$/, '').split('\n');
  return renderCodeBlock(lang, codeLines);
};

// Indented code blocks get the same chrome
md.renderer.rules.code_block = (tokens, idx) => {
  const codeLines = String(tokens[idx].content || '').replace(/\n$/, '').split('\n');
  return renderCodeBlock('', codeLines);
};

// Tables get a horizontally-scrollable wrapper (rounded corners, hidden
// scrollbar) so wide tables stay readable on narrow/mobile viewports.
md.renderer.rules.table_open = () => '<div class="md-table-wrap"><table>';
md.renderer.rules.table_close = () => '</table></div>';

// External links open in a new tab
const defaultLinkOpen = md.renderer.rules.link_open
  || ((tokens, idx, options, env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  token.attrSet('target', '_blank');
  token.attrSet('rel', 'noopener noreferrer');
  return defaultLinkOpen(tokens, idx, options, env, self);
};

export function renderMarkdown(source) {
  return md.render(String(source || '').replace(/\r\n/g, '\n'));
}
