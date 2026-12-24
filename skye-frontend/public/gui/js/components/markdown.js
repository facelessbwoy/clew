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
// Architecture (PR #101): fenced code becomes its own block segment; inside
// prose, inline code and math are stashed as Private-Use-Area placeholders
// (markdown-it's CommonMark pass rewrites NUL → U+FFFD, which destroyed the
// old \u0000 slots and leaked tofu diamonds), then the WHOLE prose block is
// rendered ONCE by markdown-it so lists/paragraphs keep their structure, and
// the slots are substituted back inline. Unclosed delimiters stay literal.

const MATH_RE = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$(?!\s)((?:[^$\n\\]|\\.)+?)(?<!\s)\$/g;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})[^`\n]*\n[\s\S]*?\n {0,3}\1`*(?=\n|$)/gm;
const SLOT_RE = /\uE000(\d+)\uE001/g;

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
  // 1. Fenced code blocks are block-level: render them as their own segments
  //    (math never scans inside them) — structure-safe because a fence is a
  //    block boundary in markdown-it too.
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

    // Slots live per prose piece: {kind:'code'|'math', src|html}.
    const slots = [];
    const stash = (kind, payload) => {
      slots.push(kind === 'code' ? { kind, src: payload } : { kind, html: payload });
      return `\uE000${slots.length - 1}\uE001`;
    };

    // 2. Stash inline code spans — `$…$` inside backticks must stay code.
    const work = piece.src.replace(/(`+)([\s\S]*?)\1/g, (all) => stash('code', all));

    // 3. Replace math delimiters IN PLACE with math slots (code slots inside
    //    a matched tex resolve to their literal content first so katex never
    //    sees placeholder characters). The prose stays one contiguous string.
    let slotted = '';
    pos = 0;
    MATH_RE.lastIndex = 0;
    while ((m = MATH_RE.exec(work)) !== null) {
      slotted += work.slice(pos, m.index);
      const tex = String(m[1] ?? m[2] ?? m[3] ?? m[4]).replace(SLOT_RE, (_, i) => {
        const slot = slots[Number(i)];
        return slot && slot.kind === 'code' ? slot.src.replace(/^`+|`+$/g, '') : '';
      });
      slotted += stash('math', renderMath(tex, Boolean(m[1] || m[2])));
      pos = m.index + m[0].length;
    }
    slotted += work.slice(pos);

    // 4. Render the WHOLE block once — lists and paragraphs keep their
    //    structure because markdown-it never sees the prose split up.
    const html = md.render(slotted);

    // 5. Substitute slots inline: code via renderInline (never a wrapping
    //    <p>), math via its pre-rendered KaTeX html.
    return html.replace(SLOT_RE, (_, i) => {
      const slot = slots[Number(i)];
      if (!slot) return '';
      return slot.kind === 'math' ? slot.html : md.renderInline(slot.src);
    });
  }).join('');
}

export function renderMarkdown(source) {
  const raw = String(source || '').replace(/\r\n/g, '\n');
  if (!globalThis.katex || !/[$\\]/.test(raw)) return md.render(raw);
  return renderWithMath(raw);
}
