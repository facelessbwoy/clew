'use strict';

// GUI markdown + WebSearch result presenter tests (ESM components under
// skye-frontend/public/gui are loaded via Node's module-syntax detection).

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

test('renderMarkdown (vendored markdown-it) renders full CommonMark + chat breaks', async () => {
  const { renderMarkdown } = await import('../../public/gui/js/components/markdown.js');

  const basics = renderMarkdown('# Head\n\n**bold** and [link](https://a.com) and bare https://b.dev');
  assert.match(basics, /<h1>Head<\/h1>/);
  assert.match(basics, /<strong>bold<\/strong>/);
  assert.match(basics, /<a href="https:\/\/a\.com" target="_blank" rel="noopener noreferrer">link<\/a>/);
  assert.match(basics, /<a href="https:\/\/b\.dev"/); // linkify

  const breaks = renderMarkdown('one\ntwo');
  assert.match(breaks, /one<br>/); // chat-style single-newline breaks

  const table = renderMarkdown('| a |\n|---|\n| 1 |');
  assert.match(table, /<table>/);
  assert.match(table, /<td>1<\/td>/);

  const lists = renderMarkdown('1. first\n2. second\n\n- x');
  assert.match(lists, /<ol>/);
  assert.match(lists, /<ul>/);

  const xss = renderMarkdown('<script>alert(1)</script><img src=x onerror=alert(2)>');
  assert.ok(!xss.includes('<script>'), 'raw script must be escaped');
  assert.ok(!xss.includes('<img'), 'raw img must be escaped');
  assert.match(xss, /&lt;script&gt;/);

  const fence = renderMarkdown('```js\nconst a = 1;\n```');
  assert.match(fence, /md-code-wrap/); // Clew's copyable code chrome
  assert.match(fence, /md-copy-btn/);
  assert.match(fence, /tok-kw/); // syntax highlighting preserved

  const bad = renderMarkdown('[click](javascript:alert(1))');
  assert.ok(!bad.includes('href="javascript:'), 'javascript: href must never be emitted (stays literal text)');
});

test('parseWebSearchResult extracts query, links (bracket-safe) and prose', async () => {
  const { parseWebSearchResult } = await import('../../public/gui/js/components/search-results.js');

  const raw = [
    'Web search results for query: "iPhone 18 price Uganda release date 2027"',
    '',
    'Links: [{"title":"Cashify Blog","url":"https://www.cashify.in/samsung-galaxy-s27"},{"title":"Weird ] title","url":"https://www.theverge.com/x"}]',
    '',
    'Some **prose** summary.',
    '',
    'Links: [{"title":"Second batch","url":"https://example.com/2"}]',
    '',
    'REMINDER: You MUST include the sources above in your response to the user using markdown hyperlinks.',
  ].join('\n');

  const r = parseWebSearchResult(raw);
  assert.equal(r.query, 'iPhone 18 price Uganda release date 2027');
  assert.equal(r.links.length, 3);
  assert.equal(r.links[0].title, 'Cashify Blog');
  assert.equal(r.links[1].title, 'Weird ] title'); // ']' inside a string must not truncate
  assert.equal(r.links[2].url, 'https://example.com/2');
  assert.match(r.prose, /Some \*\*prose\*\* summary\./);
  assert.ok(!r.prose.includes('REMINDER:'), 'REMINDER must be stripped');
  assert.ok(!r.prose.includes('Links:'), 'Links payloads must be stripped');
  assert.ok(!r.prose.includes('Web search results for query'), 'header must be stripped');
});

test('parseWebSearchResult tolerates malformed output', async () => {
  const { parseWebSearchResult } = await import('../../public/gui/js/components/search-results.js');

  const noLinks = parseWebSearchResult('Web search error: too_many_requests');
  assert.equal(noLinks.links.length, 0);
  assert.equal(noLinks.prose, 'Web search error: too_many_requests');

  const empty = parseWebSearchResult('');
  assert.equal(empty.links.length, 0);
  assert.equal(empty.prose, '');

  const noResults = parseWebSearchResult('Web search results for query: "q"\n\nNo links found.\n\nREMINDER: x');
  assert.equal(noResults.links.length, 0);
  assert.equal(noResults.prose, '');

  const badJson = parseWebSearchResult('Links: [{"title":"x","url":"https://a.com"');
  assert.equal(badJson.links.length, 0); // truncated JSON -> tolerated, not thrown
  assert.ok(badJson.prose.length >= 0);
});

test('parseWebSearchResult only accepts http(s) URLs', async () => {
  const { parseWebSearchResult } = await import('../../public/gui/js/components/search-results.js');
  const r = parseWebSearchResult('Links: [{"title":"evil","url":"javascript:alert(1)"},{"title":"ok","url":"https://ok.com"}]');
  assert.equal(r.links.length, 1);
  assert.equal(r.links[0].url, 'https://ok.com');
});

test('renderToolCard: WebSearch/WebFetch show labeled inputs and rich results (no raw JSON)', async () => {
  // Minimal DOM stub — enough for tool-card's createElement/append flow.
  function makeEl(tag) {
    return {
      tagName: String(tag).toUpperCase(), children: [], attrs: {}, _text: '',
      className: '', type: '', href: '', target: '', rel: '', alt: '', loading: '', src: '',
      textContent: '', innerHTML: '', listeners: {},
      append(...nodes) {
        for (const n of nodes) {
          if (n == null) continue;
          if (n.__isFrag) this.children.push(...n.children);
          else this.children.push(n);
        }
        return this;
      },
      appendChild(n) { this.children.push(n); return n; },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k]; },
      remove() { this._removed = true; },
      get firstChild() { return this.children[0] || null; },
    };
  }
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (t) => makeEl(t),
    createDocumentFragment: () => { const f = makeEl('#f'); f.__isFrag = true; return f; },
    createTextNode: (t) => ({ __text: t }),
  };
  try {
    const { renderToolCard } = await import('../../public/gui/js/components/tool-card.js');
    const walk = (el, out = []) => { out.push(el); for (const c of el.children || []) walk(c, out); return out; };

    // WebSearch: "Query:" input row + favicon result rows, no raw JSON anywhere
    const wsCard = renderToolCard({
      id: 'b1', type: 'tool_use', name: 'WebSearch', status: 'ok', open: true,
      input: { query: 'iPhone 18 price Uganda release date 2027' },
      resultText: 'Web search results for query: "iPhone 18 price Uganda release date 2027"\n\nLinks: [{"title":"Cashify Blog","url":"https://www.cashify.in/samsung-galaxy-s27"}]\n\nNot announced yet.\n\nREMINDER: x',
      isError: false,
    }, () => {});
    const all = walk(wsCard);
    const keys = all.filter((e) => e.className === 'tool-kv-key').map((e) => e.textContent);
    assert.deepEqual(keys, ['Query:']);
    assert.equal(all.filter((e) => e.className === 'search-result-row').length, 1);
    assert.ok(!all.some((e) => e.className === 'tool-pre' && String(e.textContent).includes('Links:')), 'no raw Links JSON');
    assert.ok(!all.some((e) => e.className === 'tool-pre' && String(e.textContent).includes('{')), 'no raw input JSON');
    // RESULT shows links only — the rest of the tool response is the model's context
    assert.ok(!all.some((e) => e.className === 'search-results-caption'), 'query caption must not render');
    assert.ok(!all.some((e) => e.className === 'search-results-prose'), 'prose/payload must not render');
    assert.ok(!all.some((e) => String(e.textContent).includes('Not announced yet')), 'tool response text must not render');
    assert.ok(all.some((e) => e.className === 'tool-sublabel' && e.textContent === 'Result'),
      'single hit must label the section Result');
    const { getToolVerb } = await import('../../public/gui/js/components/tool-card.js');
    assert.equal(getToolVerb('WebSearch', 'ok'), 'Searched the web');

    // WebFetch: "Url:"/"Prompt:" rows + markdown-rendered result (headings, tables)
    const wfCard = renderToolCard({
      id: 'b2', type: 'tool_use', name: 'WebFetch', status: 'ok', open: true,
      input: { url: 'https://benchgen.com/models/x', prompt: 'Extract benchmark scores.' },
      resultText: '## Beam 1.0\n\n- **AIME** = 97.7%\n\n| M | S |\n|---|---|\n| AIME | 97.7 |',
      isError: false,
    }, () => {});
    const all2 = walk(wfCard);
    assert.deepEqual(all2.filter((e) => e.className === 'tool-kv-key').map((e) => e.textContent), ['Url:', 'Prompt:']);
    const md = all2.find((e) => e.className === 'tool-md');
    assert.ok(md, 'tool-md container present');
    assert.match(md.innerHTML, /<h2>/);
    assert.match(md.innerHTML, /<table>/);
    assert.ok(!all2.some((e) => e.className === 'tool-pre' && String(e.textContent).includes('"url"')), 'no raw input JSON');

    // Error case still uses the error <pre>
    const errCard = renderToolCard({
      id: 'b3', type: 'tool_use', name: 'WebSearch', status: 'err', open: true,
      input: { query: 'q' }, resultText: 'Web search failed (too_many_requests): rate limited', isError: true,
    }, () => {});
    assert.ok(walk(errCard).some((e) => String(e.className).includes('tool-pre') && String(e.className).includes('error')));

    // Other tools (Bash) keep their existing $ command display
    const bashCard = renderToolCard({
      id: 'b4', type: 'tool_use', name: 'Bash', status: 'ok', open: true,
      input: { command: 'ls -la' }, resultText: 'file.txt',
    }, () => {});
    assert.ok(walk(bashCard).some((e) => e.className === 'tool-pre' && e.textContent === '$ ls -la'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('renderMarkdown wraps tables in scrollable .md-table-wrap (rounded, hidden scrollbar)', async () => {
  const { renderMarkdown } = await import('../../public/gui/js/components/markdown.js');
  const html = renderMarkdown('| a | b |\n|---|---|\n| 1 | 2 |');
  assert.match(html, /<div class="md-table-wrap"><table>/);
  assert.match(html, /<\/table><\/div>/);
  assert.match(html, /<td>1<\/td>/);
});

test('parseWebSearchResult normalizes malformed extracted markdown in prose', async () => {
  const { parseWebSearchResult } = await import('../../public/gui/js/components/search-results.js');
  const B = String.fromCharCode(92); // backslash, escape-proof test construction
  const NL = String.fromCharCode(10);

  const raw = [
    'Web search results for query: "gemini api"',
    '',
    'Links: [{"title":"Release notes","url":"https://a.example/1"}]',
    '',
    '- **Introducing mid-conversation instructions:** # Introducing mid-conversation instructions ## How it works ```py from google import genai client = genai.Client() ``` trailing text.',
    '- **Deprecations:** link | Model | Release date ||-|-|-|-|| gemini-4-live | December 2, 2026',
    '- **Escapes:** tools = ' + B + '[' + B + '{' + B + '"type' + B + '": ' + B + '"function' + B + '"}' + B + ']' + ' done' + B + 'n' + 'next',
    '',
    'REMINDER: x',
  ].join(NL);

  const r = parseWebSearchResult(raw);
  assert.equal(r.links.length, 1);
  assert.ok(!r.prose.includes('```'), 'fences dropped');
  assert.ok(!r.prose.includes(B + 'n') && !r.prose.includes(B + '"'), 'literal escapes unescaped');
  assert.ok(!r.prose.includes('-|-|-'), 'table separator run removed');
  assert.ok(!/#\s|\s#/.test(r.prose), 'heading markers stripped');
  assert.ok(r.prose.includes('trailing text.'), 'content after fence kept');
  assert.ok(r.prose.includes('December 2, 2026'), 'table text kept as plain pipes');
  assert.ok(r.prose.includes('[{"type": "function"}]'), 'escapes readable');
  assert.ok(r.prose.includes('done' + NL + 'next'), 'escaped newline became a real line break');
});

test('WebSearch wording is "Searched the web" everywhere', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'js', 'components', p), 'utf8');
  const card = read('tool-card.js');
  assert.ok(card.includes("done: 'Searched the web'"), 'tool-card verb missing');
  assert.ok(!card.includes("done: 'Searched web'"), 'old verb must be gone');
  const transcript = read('transcript.js');
  assert.ok(transcript.includes("done: 'Searched the web'"), 'group summary verb missing');
  assert.ok(!transcript.includes("done: 'Searched web'"), 'old group verb must be gone');
});

test('WebSearch section label pluralizes and caps results at 5 with scroll', async () => {
  // Minimal DOM stub (same pattern as the card test above)
  function makeEl(tag) {
    return {
      tagName: String(tag).toUpperCase(), children: [], attrs: {},
      className: '', type: '', href: '', target: '', rel: '', alt: '', loading: '', src: '',
      textContent: '', innerHTML: '', listeners: {},
      append(...nodes) {
        for (const n of nodes) {
          if (n == null) continue;
          if (n.__isFrag) this.children.push(...n.children);
          else this.children.push(n);
        }
        return this;
      },
      appendChild(n) { this.children.push(n); return n; },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      setAttribute(k, v) { this.attrs[k] = v; },
      getAttribute(k) { return this.attrs[k]; },
      remove() { this._removed = true; },
      get firstChild() { return this.children[0] || null; },
    };
  }
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (t) => makeEl(t),
    createDocumentFragment: () => { const f = makeEl('#f'); f.__isFrag = true; return f; },
    createTextNode: (t) => ({ __text: t }),
  };
  try {
    const { renderToolCard } = await import('../../public/gui/js/components/tool-card.js');
    const links = Array.from({ length: 7 }, (_, i) => ({ title: `Result ${i + 1}`, url: `https://site${i}.com/x` }));
    const card = renderToolCard({
      id: 'b9', type: 'tool_use', name: 'WebSearch', status: 'ok', open: true,
      input: { query: 'q' },
      resultText: `Web search results for query: "q"\n\nLinks: ${JSON.stringify(links)}\n\nREMINDER: x`,
      isError: false,
    }, () => {});
    const walk = (el, out = []) => { out.push(el); for (const c of el.children || []) walk(c, out); return out; };
    const all = walk(card);
    assert.ok(all.some((e) => e.className === 'tool-sublabel' && e.textContent === 'Results'),
      'multiple hits must label the section Results');
    assert.equal(all.filter((e) => e.className === 'search-result-row').length, 7);
    const region = all.find((e) => e.className === 'search-results');
    assert.ok(region && region.attrs['data-scroll-id'] === 'b9',
      'search results region must carry the block id for scroll restore');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  const cardsCss = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'styles', 'cards.css'), 'utf8');
  assert.ok(/\.search-results \{[^}]*max-height: calc\(5 \* 56px\)[^}]*overflow-y: auto/s.test(cardsCss),
    'results section must cap at ~5 rows and scroll');

  // Streaming re-renders wipe the DOM — tool-card scroll positions must be
  // snapshotted and restored (same pattern as agent/think bodies).
  const transcriptSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'js', 'components', 'transcript.js'), 'utf8');
  const snapCount = (transcriptSrc.match(/\.search-results\[data-scroll-id\]/g) || []).length;
  assert.ok(snapCount >= 2, 'transcript must snapshot AND restore tool-card scroll regions');
  assert.ok(transcriptSrc.includes('toolScrolls'), 'tool scroll map missing');
});

test('mapper answers every non-permission control_request (no infinite turn stalls)', async () => {
  const { createEventMapper } = await import('../../public/gui/js/protocol/mapper.js');

  const pushed = [];
  const autoApproved = [];
  const responses = [];
  const store = {
    getState: () => ({ items: [], toolIndex: {}, activeAssistantId: null, activeTurnStartedAt: 0 }),
    pushItem: (it) => pushed.push(it),
    update: () => {},
    mutateItem: () => {},
  };
  const mapper = createEventMapper(store, {
    getPermissionMode: () => 'auto',
    onAutoApprove: (id, payload) => autoApproved.push({ id, payload }),
    onPermissionRequest: () => {},
    onControlResponse: (id, resp) => responses.push({ id, resp }),
    onTurnComplete: () => {},
  });
  const feed = (inner) => mapper.handleServerMessage(JSON.stringify({ type: 'stdout', data: JSON.stringify(inner) }));

  // Non-permission subtypes must be answered immediately — backend sendRequest()
  // has no timeout, so a dropped request stalls the turn forever.
  feed({ type: 'control_request', request_id: 'r1', request: { subtype: 'elicitation', message: 'hi' } });
  feed({ type: 'control_request', request_id: 'r2', request: { subtype: 'hook_callback', callback_id: 'h1' } });
  feed({ type: 'control_request', request_id: 'r3', request: { subtype: 'mcp_message', server_name: 's', message: {} } });
  feed({ type: 'control_request', request_id: 'r4', request: { subtype: 'something_future' } });

  assert.equal(responses.length, 4, 'every non-can_use_tool control_request must be answered');
  assert.deepEqual(responses[0].resp, { action: 'cancel' }); // elicitation schema-valid default
  assert.deepEqual(responses[1].resp, {});                   // hook callback: continue (all fields optional)
  assert.deepEqual(responses[2].resp, { mcp_response: null });
  assert.deepEqual(responses[3].resp, {});
  assert.deepEqual(responses.map((r) => r.id), ['r1', 'r2', 'r3', 'r4']);
  assert.equal(pushed.length, 0, 'non-permission requests must not create permission cards');
  assert.equal(autoApproved.length, 0);

  // can_use_tool keeps its existing flow: auto mode approves, no default reply.
  feed({ type: 'control_request', request_id: 'r5', request: { subtype: 'can_use_tool', tool_name: 'Bash', input: {} } });
  assert.equal(autoApproved.length, 1, 'can_use_tool must still auto-approve in auto mode');
  assert.equal(responses.length, 4, 'can_use_tool must not get the generic default response');

  // Manual mode still pushes a permission card for can_use_tool.
  const manualResponses = [];
  const manualPushed = [];
  const manualMapper = createEventMapper(
    { ...store, pushItem: (it) => manualPushed.push(it) },
    {
      getPermissionMode: () => 'manual',
      onAutoApprove: () => {},
      onPermissionRequest: () => {},
      onControlResponse: (id, resp) => manualResponses.push({ id, resp }),
      onTurnComplete: () => {},
    },
  );
  manualMapper.handleServerMessage(JSON.stringify({
    type: 'stdout',
    data: JSON.stringify({ type: 'control_request', request_id: 'r6', request: { subtype: 'can_use_tool', tool_name: 'Read', input: {} } }),
  }));
  assert.equal(manualPushed.length, 1, 'manual mode must push a permission card');
  assert.equal(manualPushed[0].kind, 'permission');
  assert.equal(manualResponses.length, 0);
});

test('uploads enrichment never silently drops an id-bearing user line', () => {
  const { buildUserMessageLine } = require('../../server-modules/uploads/message-builder.js');

  const base = () => JSON.stringify({
    type: 'user',
    message: { role: 'user', content: '' },
    attachmentIds: ['00000000-0000-4000-8000-000000000000'],
  });

  // Store miss (expired/evicted upload) + image-only message: previously returned
  // null and the server dropped the line → spinner forever.
  const expired = buildUserMessageLine(base(), { store: { readBuffer: () => null }, providerId: 'nim' });
  assert.ok(typeof expired === 'string' && expired.length > 0, 'must never return null for an id-bearing line');
  const parsed = JSON.parse(expired);
  assert.equal(parsed.type, 'user');
  assert.equal(parsed.message.role, 'user');
  assert.match(parsed.message.content, /re-upload/i, 'model must be told the attachment failed');
  assert.ok(!('attachmentIds' in parsed), 'enriched line must not leak attachmentIds to the CLI');

  // Happy path: small image still inlines as a native image block.
  const imageStore = {
    readBuffer: () => ({
      meta: { kind: 'image', mimeType: 'image/png', name: 'a.png', path: '/tmp/a.png' },
      buffer: Buffer.from([1, 2, 3]),
    }),
  };
  const inline = JSON.parse(buildUserMessageLine(base(), { store: imageStore, providerId: 'nim' }));
  assert.equal(inline.message.content[0].type, 'image');
  assert.equal(inline.message.content[0].source.type, 'base64');
  assert.equal(inline.message.content[0].source.media_type, 'image/png');
});


test('LaTeX math renders via vendored KaTeX; code and prices stay literal', async () => {
  const { renderMarkdown } = await import('../../public/gui/js/components/markdown.js');
  const mod = await import('katex');
  const katex = mod.default || mod;
  const prev = globalThis.katex;
  globalThis.katex = katex;
  try {
    assert.match(renderMarkdown('$$x^2 + y^2 = z^2$$'), /katex/, 'display math renders');
    assert.match(renderMarkdown('speed is $v = d/t$ here'), /katex/, 'inline math renders');
    assert.match(renderMarkdown('\\(a + b\\) and \\[c + d\\]'), /katex/, 'paren delimiters render');

    assert.ok(!renderMarkdown('costs $5 and $10 today').includes('katex'),
      'price text must NOT be treated as math');
    assert.ok(!renderMarkdown('```js\nconst p = "$x$";\n```').includes('katex'),
      'math inside a fence must stay literal');
    assert.ok(!renderMarkdown('use `$x$` inline').includes('katex'),
      'math inside inline code must stay literal');
    assert.ok(!renderMarkdown('unclosed $x stays text').includes('katex'),
      'an unclosed delimiter stays literal text');

    assert.match(renderMarkdown('$$\\definitelyNotTex$$'), /katex/,
      'invalid tex renders an error span, never throws');

    // Structure must survive math segmentation (mobile screenshot bugs):
    // a list item keeps its katex AND its text inside ONE <li>.
    const li = renderMarkdown('- $\\Delta > 0$: two distinct real roots');
    assert.match(li, /<li><span class="katex"[\s\S]*?two distinct real roots[\s\S]*?<\/li>/,
      'math inside a list item must not break the <li> structure');

    // A sentence with inline math stays ONE paragraph, flow intact.
    const flow = renderMarkdown('The discriminant $\\Delta = b^2 - 4ac$ determines the nature:');
    assert.equal((flow.match(/<p>/g) || []).length, 1,
      'inline math must not split the sentence into separate paragraphs');
    assert.match(flow, /<p>The discriminant <span class="katex"[\s\S]*determines the nature:/,
      'text and math must flow inside the same paragraph');

    // Backticked math (the `\u0000`→U+FFFD tofu bug) stays literal code —
    // no placeholder characters of any kind may ever leak into output.
    const backtick = renderMarkdown('For a quadratic equation `$0$` (where `$1$`):');
    assert.match(backtick, /<code>\$0\$<\/code>/, 'backticked math stays code');
    for (const bad of ['\u0000', '\uFFFD', '\uE000', '\uE001']) {
      assert.ok(!backtick.includes(bad), `placeholder ${bad.charCodeAt(0).toString(16)} leaked`);
    }
  } finally {
    if (prev === undefined) delete globalThis.katex;
    else globalThis.katex = prev;
  }
});
