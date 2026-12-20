/**
 * WebSearch tool-result presenter: parses skye-backend's formatted output
 *   "Web search results for query: \"...\"\n\nLinks: [{title,url},…]\n\nREMINDER: …"
 * and renders it like a search-engine results page — favicon + title + URL —
 * with any accompanying prose rendered as markdown. No raw JSON on screen.
 */
import { renderMarkdown } from './markdown.js';

// Extract every `Links: [...]` JSON array with bracket matching (titles/URLs
// may legitimately contain ']' inside strings, so a naive regex is unsafe).
function extractLinkArrays(text) {
  const links = [];
  let from = 0;
  for (;;) {
    const idx = text.indexOf('Links:', from);
    if (idx === -1) break;
    const start = text.indexOf('[', idx);
    if (start === -1) break;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') {
        inStr = true;
      } else if (ch === '[') {
        depth += 1;
      } else if (ch === ']') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end === -1) break;
    try {
      const arr = JSON.parse(text.slice(start, end + 1));
      if (Array.isArray(arr)) {
        for (const item of arr) {
          if (item && typeof item.url === 'string' && /^https?:\/\//i.test(item.url)) {
            links.push({
              title: String(item.title || item.url).trim(),
              url: item.url,
            });
          }
        }
      }
    } catch {
      // tolerate malformed segments — keep the rest of the output usable
    }
    from = end + 1;
  }
  return links;
}

function normalizeProse(text) {
  let out = String(text || '');
  // Literal escapes from scraped/JSON content → real characters.
  out = out
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\([[\]{}()])/g, '$1');
  // Fenced code blobs in search snippets render as literal backtick junk —
  // drop them (both closed and unterminated fences).
  out = out.replace(/```[\s\S]*?(?:```|$)/g, ' ');
  // Line cleanup: heading markers, markdown table separator rows, and
  // mid-line "# heading" fragments left over from squashed page markdown.
  out = out
    .split('\n')
    .map((line) => line
      .replace(/^\s*#{1,6}\s*/, '')
      .replace(/^\s*\|?[\s:|-]*[-:][\s:|-]*$/, ''))
    .join('\n');
  out = out.replace(/(^|\s)#{1,6}\s+/g, '$1');
  // Squashed table separator runs (e.g. "||-|-|-|-||") are display junk.
  out = out.replace(/(?:\|\s*-\s*){2,}/g, ' ').replace(/(?:\|\s*){2,}/g, '|');
  return out;
}

/**
 * Parse raw WebSearch result text into { query, links, prose }.
 * `prose` is the remaining text (summaries, "No links found.", …) with the
 * header line, Links payloads and the model-facing REMINDER stripped out.
 */
export function parseWebSearchResult(rawText) {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  let query = '';
  const header = text.match(/^Web search results for query:\s*"([^"]*)"/);
  if (header) query = header[1];

  const links = extractLinkArrays(text);

  let prose = text;
  if (header) prose = prose.slice(header[0].length);
  // Remove all Links: [...] payloads (re-scan on the mutated string)
  for (;;) {
    const idx = prose.indexOf('Links:');
    if (idx === -1) break;
    const start = prose.indexOf('[', idx);
    if (start === -1) break;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = start; i < prose.length; i += 1) {
      const ch = prose[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else if (ch === '"') {
        inStr = true;
      } else if (ch === '[') {
        depth += 1;
      } else if (ch === ']') {
        depth -= 1;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end === -1) { prose = prose.slice(0, idx); break; }
    prose = prose.slice(0, idx) + prose.slice(end + 1);
  }
  prose = normalizeProse(prose)
    .replace(/^\s*REMINDER:.*$/gm, '')
    .replace(/^\s*No links found\.\s*$/gim, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { query, links, prose };
}

function faviconUrl(url) {
  try {
    const host = new URL(url).hostname;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
  } catch {
    return '';
  }
}

function hostLabel(url) {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname;
    return `${u.hostname.replace(/^www\./, '')}${path}`;
  } catch {
    return url;
  }
}

function buildResultRow(link) {
  const row = document.createElement('a');
  row.className = 'search-result-row';
  row.href = link.url;
  row.target = '_blank';
  row.rel = 'noopener noreferrer';

  const iconWrap = document.createElement('span');
  iconWrap.className = 'search-result-favicon';
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.src = faviconUrl(link.url);
  img.addEventListener('error', () => {
    // Fallback: letter badge with the hostname's first character
    img.remove();
    const badge = document.createElement('span');
    badge.className = 'search-result-fallback';
    try {
      badge.textContent = (new URL(link.url).hostname.replace(/^www\./, '')[0] || '?').toUpperCase();
    } catch {
      badge.textContent = '?';
    }
    iconWrap.append(badge);
  });
  iconWrap.append(img);

  const body = document.createElement('span');
  body.className = 'search-result-body';
  const title = document.createElement('span');
  title.className = 'search-result-title';
  title.textContent = link.title;
  const urlEl = document.createElement('span');
  urlEl.className = 'search-result-url';
  urlEl.textContent = hostLabel(link.url);
  body.append(title, urlEl);

  row.append(iconWrap, body);
  return row;
}

/**
 * Build a DocumentFragment for a raw WebSearch result string:
 * optional query caption, search-engine style link list, prose as markdown.
 */
export function buildSearchResults(rawText) {
  const { query, links, prose } = parseWebSearchResult(rawText);
  const frag = document.createDocumentFragment();

  if (links.length > 0) {
    const list = document.createElement('div');
    list.className = 'search-results';
    if (query) {
      const cap = document.createElement('div');
      cap.className = 'search-results-caption';
      cap.textContent = `Results for “${query}”`;
      list.append(cap);
    }
    for (const link of links) list.append(buildResultRow(link));
    frag.append(list);
  }

  if (prose) {
    const mdDiv = document.createElement('div');
    mdDiv.className = 'search-results-prose';
    mdDiv.innerHTML = renderMarkdown(prose);
    frag.append(mdDiv);
  }

  if (!links.length && !prose) {
    const empty = document.createElement('div');
    empty.className = 'search-results-prose';
    empty.textContent = '(no output)';
    frag.append(empty);
  }

  return frag;
}
