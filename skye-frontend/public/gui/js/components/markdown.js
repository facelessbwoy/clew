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

// ── LaTeX math (vendored KaTeX — window.katex, loaded by index.html) ────────
// The source is segmented first so fenced/inline code is never treated as
// math, math segments render through KaTeX, and prose goes through
// markdown-it exactly as before. Unclosed delimiters stay literal text.

const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$/g;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})[^`\n]*\n[\s\S]*?\n {0,3}\1`*(?=\n|$)/gm;

function splitMath(text) {
  const out = [];
  let pos = 0;
  let m;
  MATH_RE.lastIndex = 0;
  while ((m = MATH_RE.exec(text)) !== null) {
    if (m.index > pos) out.push({ tex: null, text: text.slice(pos, m.index) });
    const tex = m[1] ?? m[2] ?? m[3] ?? m[4];
    out.push({ tex: String(tex).trim(), display: Boolean(m[1] || m[2]) });
    pos = m.index + m[0].length;
  }
  if (pos < text.length) out.push({ tex: null, text: text.slice(pos) });
  return out;
}

function renderMath(tex, display) {
  try {
    return globalThis.katex.renderToString(tex, {
      displayMode: display,
      throwOnError: false, // invalid tex renders an error span, never throws
      trust: false,
      strict: false,
    });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function renderWithMath(raw) {
  // 1. Fenced code blocks become their own segments (rendered by markdown-it
  //    with the normal fence rules — math never scans inside them).
  const pieces = [];
  let pos = 0;
  let m;
  FENCE_RE.lastIndex = 0;
  while ((m = FENCE_RE.exec(raw)) !== null) {
    if (m.index > pos) pieces.push({ fence: false, src: raw.slice(pos, m.index) });
    pieces.push({ fence: true, src: m[0] });
    pos = m.index + m[0].length;
  }
  if (pos < raw.length) pieces.push({ fence: false, src: raw.slice(pos) });

  return pieces.map((piece) => {
    if (piece.fence) return md.render(piece.src);
    // 2. Stash inline code spans so `$…$` inside backticks stays literal.
    const codes = [];
    const stashed = piece.src.replace(/(`+)([\s\S]*?)\1/g, (all) => {
      codes.push(all);
      return `\u0000${codes.length - 1}\u0000`;
    });
    const restore = (html) => (codes.length
      ? html.replace(/\u0000(\d+)\u0000/g, (_, i) => md.render(codes[Number(i)]))
      : html);
    // 3. Split prose on math delimiters; render each part appropriately.
    return splitMath(stashed).map((seg) => (seg.tex !== null
      ? renderMath(seg.tex, seg.display)
      : restore(md.render(seg.text)))).join('');
  }).join('');
}

export function renderMarkdown(source) {
  const raw = String(source || '').replace(/\r\n/g, '\n');
  if (!globalThis.katex || !/[$\\]/.test(raw)) return md.render(raw);
  return renderWithMath(raw);
}
