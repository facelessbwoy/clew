'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { test } = require('node:test');

const { setRuntimeKey, clearRuntimeKey } = require('../key-store');
const { createProxyHandler } = require('../router');
const {
  findWebSearchTool,
  extractSearchQuery,
  filterByDomains,
  buildTavilyPayload,
  executeTavilySearch,
  buildFirecrawlPayload,
  resolveFirecrawlConfig,
  executeFirecrawlSearch,
  resolveProviderOrder,
  nextProviderOrder,
  resetWebSearchRotation,
  executeSearchRotating,
  buildSearchAnthropicMessage,
  handleWebSearchRequest,
} = require('../web-search');

// Tests that mock Tavily-shaped responses pin the rotation to Tavily only;
// round-robin behavior gets its own dedicated tests below.
function pinProviders(value) {
  const prev = process.env.WEB_SEARCH_PROVIDERS;
  if (value === undefined) delete process.env.WEB_SEARCH_PROVIDERS;
  else process.env.WEB_SEARCH_PROVIDERS = value;
  resetWebSearchRotation();
  return () => {
    if (prev === undefined) delete process.env.WEB_SEARCH_PROVIDERS;
    else process.env.WEB_SEARCH_PROVIDERS = prev;
    resetWebSearchRotation();
  };
}

function parseSse(raw) {
  const events = [];
  for (const chunk of String(raw || '').split('\n\n')) {
    const lines = chunk.trim().split('\n');
    let event = '';
    let data = '';
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (event && data) {
      events.push({ event, data: JSON.parse(data) });
    }
  }
  return events;
}

function makeMockRes() {
  const chunks = [];
  let statusCode = 0;
  let headers = {};
  return {
    writableEnded: false,
    destroyed: false,
    writeHead(code, hdrs = {}) {
      statusCode = code;
      headers = hdrs;
    },
    write(chunk) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
    },
    end(chunk) {
      if (chunk !== undefined) this.write(chunk);
      this.writableEnded = true;
    },
    get statusCode() { return statusCode; },
    get headers() { return headers; },
    get body() { return Buffer.concat(chunks).toString('utf8'); },
  };
}

test('findWebSearchTool detects web_search_20250305 and ignores custom tools', () => {
  assert.equal(findWebSearchTool({ tools: [{ name: 'Bash', input_schema: {} }] }), null);
  const ws = findWebSearchTool({
    tools: [
      { name: 'Read', input_schema: {} },
      { type: 'web_search_20250305', name: 'web_search', max_uses: 8, allowed_domains: ['nodejs.org'] },
    ],
  });
  assert.equal(ws?.type, 'web_search_20250305');
  assert.deepEqual(ws?.allowed_domains, ['nodejs.org']);
});

test('extractSearchQuery strips WebSearchTool prompt wrapper', () => {
  const q = extractSearchQuery({
    messages: [
      { role: 'user', content: 'Perform a web search for the query: Node.js 22 release notes' },
    ],
  });
  assert.equal(q, 'Node.js 22 release notes');
});

test('buildTavilyPayload maps domain filters and clamps max_results', () => {
  const payload = buildTavilyPayload('react 19 docs', {
    max_uses: 25,
    allowed_domains: ['https://www.react.dev/reference', 'docs.python.org'],
    blocked_domains: ['spam.example.com'],
  });
  assert.equal(payload.query, 'react 19 docs');
  assert.equal(payload.max_results, 10);
  assert.equal(payload.include_answer, true);
  assert.deepEqual(payload.include_domains, ['react.dev', 'docs.python.org']);
  assert.deepEqual(payload.exclude_domains, ['spam.example.com']);
});

test('filterByDomains handles subdomains and blocked precedence', () => {
  const hits = [
    { url: 'https://docs.python.org/3/' },
    { url: 'https://bad.python.org/x' },
    { url: 'https://example.org/y' },
  ];
  const filtered = filterByDomains(hits, ['python.org'], ['bad.python.org']);
  assert.deepEqual(filtered.map((h) => h.url), ['https://docs.python.org/3/']);
});

test('executeTavilySearch uses keyless header when no API key is configured', async () => {
  const prevKey = process.env.TAVILY_API_KEY;
  delete process.env.TAVILY_API_KEY;
  clearRuntimeKey('tavily');

  let seenHeaders = null;
  let seenBody = null;
  const mockFetch = async (_url, init) => {
    seenHeaders = init.headers;
    seenBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        answer: 'Node 22 is LTS.',
        results: [
          { title: 'Node.js Releases', url: 'https://nodejs.org/en/about/previous-releases', content: 'Node.js 22 details', published_date: '2026-10-01' },
          { title: 'Blocked', url: 'https://blocked.example.com/p', content: 'ignore' },
        ],
      }),
    };
  };

  try {
    const out = await executeTavilySearch({
      query: 'Node 22 LTS',
      searchTool: { blocked_domains: ['blocked.example.com'] },
      fetchImpl: mockFetch,
    });
    assert.equal(out.ok, true);
    assert.equal(out.mode, 'keyless');
    assert.equal(seenHeaders.Authorization, undefined);
    assert.equal(seenHeaders['X-Tavily-Access-Mode'], 'keyless');
    assert.equal(seenBody.query, 'Node 22 LTS');
    assert.equal(out.hits.length, 1);
    assert.equal(out.hits[0].title, 'Node.js Releases');
    assert.equal(out.hits[0].page_age, '2026-10-01');
  } finally {
    if (prevKey !== undefined) process.env.TAVILY_API_KEY = prevKey;
  }
});

test('executeTavilySearch prefers RAM runtime key and maps 429 cleanly', async () => {
  const prevKey = process.env.TAVILY_API_KEY;
  delete process.env.TAVILY_API_KEY;
  setRuntimeKey('tavily', 'tvly-test-runtime-key-12345');
  let seenAuth = '';
  const mockFetch = async (_url, init) => {
    seenAuth = init.headers.Authorization;
    return { ok: false, status: 429, text: async () => JSON.stringify({ detail: 'Rate limit exceeded' }) };
  };
  try {
    const out = await executeTavilySearch({ query: 'latest ai news', fetchImpl: mockFetch });
    assert.equal(seenAuth, 'Bearer tvly-test-runtime-key-12345');
    assert.equal(out.ok, false);
    assert.equal(out.mode, 'api_key');
    assert.equal(out.errorCode, 'too_many_requests');
    assert.match(out.message, /Rate limit exceeded/);
  } finally {
    clearRuntimeKey('tavily');
    if (prevKey !== undefined) process.env.TAVILY_API_KEY = prevKey;
  }
});

test('handleWebSearchRequest emits Anthropic-shaped SSE blocks and JSON responses', async () => {
  const unpin = pinProviders('tavily');
  try {
  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      answer: 'Current stable release info.',
      results: [{ title: 'Example Docs', url: 'https://docs.example.com/v1', content: 'Snippet text.' }],
    }),
  });

  const sseRes = makeMockRes();
  await handleWebSearchRequest({
    res: sseRes,
    anthropicReq: {
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      stream: true,
      messages: [{ role: 'user', content: 'Perform a web search for the query: example docs' }],
      tools: [{ type: 'web_search_20250305', name: 'web_search' }],
    },
    searchTool: { type: 'web_search_20250305', name: 'web_search' },
    fetchImpl: mockFetch,
  });
  assert.equal(sseRes.statusCode, 200);
  const events = parseSse(sseRes.body);
  assert.equal(events[0].event, 'message_start');
  const startBlocks = events.filter((e) => e.event === 'content_block_start').map((e) => e.data.content_block);
  assert.deepEqual(startBlocks.map((b) => b.type), ['server_tool_use', 'web_search_tool_result', 'text']);
  assert.equal(startBlocks[1].content[0].url, 'https://docs.example.com/v1');
  const msgDelta = events.find((e) => e.event === 'message_delta');
  assert.equal(msgDelta.data.usage.server_tool_use.web_search_requests, 1);

  const jsonRes = makeMockRes();
  await handleWebSearchRequest({
    res: jsonRes,
    anthropicReq: {
      model: 'test-model',
      stream: false,
      messages: [{ role: 'user', content: 'example docs' }],
    },
    searchTool: { type: 'web_search_20250305', name: 'web_search' },
    fetchImpl: mockFetch,
  });
  const parsed = JSON.parse(jsonRes.body);
  assert.equal(parsed.stop_reason, 'end_turn');
  assert.equal(parsed.content[1].type, 'web_search_tool_result');
  assert.equal(parsed.content[1].content[0].title, 'Example Docs');
  } finally {
    unpin();
  }
});

test('proxy router intercepts web_search_20250305 via TAVILY_API_URL loopback server', async () => {
  const unpin = pinProviders('tavily');
  const prevUrl = process.env.TAVILY_API_URL;
  const prevKey = process.env.TAVILY_API_KEY;
  delete process.env.TAVILY_API_KEY;
  let tavilySawHeader = '';
  const tavilySrv = http.createServer((req, res) => {
    tavilySawHeader = req.headers['x-tavily-access-mode'] || '';
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        answer: `Answer for ${parsed.query}`,
        results: [{ title: 'Live Hit', url: 'https://live.example.com/result', content: 'Live snippet' }],
      }));
    });
  });

  await new Promise((r) => tavilySrv.listen(0, '127.0.0.1', r));
  const tavilyPort = tavilySrv.address().port;
  process.env.TAVILY_API_URL = `http://127.0.0.1:${tavilyPort}`;

  const proxyToken = 'test-proxy-token-secret';
  const proxyHandler = createProxyHandler({ proxyToken });
  const appSrv = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const handled = await proxyHandler(req, res, pathname);
    if (!handled) { res.writeHead(404); res.end('nope'); }
  });
  await new Promise((r) => appSrv.listen(0, '127.0.0.1', r));
  const appPort = appSrv.address().port;

  try {
    const resp = await fetch(`http://127.0.0.1:${appPort}/proxy/nim/effort/high/v1/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${proxyToken}`,
      },
      body: JSON.stringify({
        model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        stream: true,
        messages: [{ role: 'user', content: 'Perform a web search for the query: Kampala weather today' }],
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }],
      }),
    });
    assert.equal(resp.status, 200);
    const events = parseSse(await resp.text());
    assert.equal(tavilySawHeader, 'keyless');
    const resultBlock = events.find(
      (e) => e.event === 'content_block_start' && e.data.content_block.type === 'web_search_tool_result'
    );
    assert.equal(resultBlock.data.content_block.content[0].url, 'https://live.example.com/result');
  } finally {
    appSrv.close();
    tavilySrv.close();
    unpin();
    if (prevUrl === undefined) delete process.env.TAVILY_API_URL;
    else process.env.TAVILY_API_URL = prevUrl;
    if (prevKey !== undefined) process.env.TAVILY_API_KEY = prevKey;
  }
});

test('buildSearchAnthropicMessage surfaces error cleanly on failure', () => {
  const msg = buildSearchAnthropicMessage({
    query: 'broken query',
    result: { ok: false, errorCode: 'too_many_requests', message: 'Rate limited' },
    requestedModel: 'm1',
    inputTokens: 42,
  });
  assert.equal(msg.content[1].content.type, 'web_search_tool_result_error');
  assert.equal(msg.content[1].content.error_code, 'too_many_requests');
  assert.match(msg.content[2].text, /Rate limited/);
});

test('buildFirecrawlPayload maps camelCase domain filters and hard-caps limit at 5', () => {
  const payload = buildFirecrawlPayload('kampala news today', {
    max_uses: 25,
    allowed_domains: ['https://www.monitor.co.ug', 'observer.ug'],
    blocked_domains: ['spam.example.com'],
  });
  assert.equal(payload.query, 'kampala news today');
  // Firecrawl credit optimization: never more than 5 results per query,
  // even when max_uses (or FIRECRAWL_MAX_RESULTS) requests more.
  assert.equal(payload.limit, 5);
  assert.deepEqual(payload.sources, [{ type: 'web' }]);
  assert.deepEqual(payload.includeDomains, ['monitor.co.ug', 'observer.ug']);
  assert.deepEqual(payload.excludeDomains, ['spam.example.com']);
  assert.equal(payload.include_domains, undefined);
});

test('executeFirecrawlSearch uses keyless mode (no Authorization header) and maps data.web', async () => {
  const prevKey = process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  clearRuntimeKey('firecrawl');

  let seenHeaders = null;
  let seenUrl = '';
  let seenBody = null;
  const mockFetch = async (url, init) => {
    seenUrl = url;
    seenHeaders = init.headers;
    seenBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        data: {
          web: [
            { title: 'Uganda News', url: 'https://monitor.co.ug/story/1', description: 'Latest headlines snippet' },
            { title: 'Blocked', url: 'https://blocked.example.com/x', description: 'ignore' },
          ],
        },
      }),
    };
  };

  try {
    const out = await executeFirecrawlSearch({
      query: 'uganda news',
      searchTool: { blocked_domains: ['blocked.example.com'] },
      fetchImpl: mockFetch,
    });
    assert.equal(out.ok, true);
    assert.equal(out.mode, 'keyless');
    assert.equal(seenHeaders.Authorization, undefined);
    assert.match(seenUrl, /\/v2\/search$/);
    assert.equal(seenBody.limit, 5);
    assert.equal(seenBody.sources[0].type, 'web');
    assert.equal(out.hits.length, 1);
    assert.equal(out.hits[0].title, 'Uganda News');
    assert.equal(out.snippets[0].snippet, 'Latest headlines snippet');
  } finally {
    if (prevKey !== undefined) process.env.FIRECRAWL_API_KEY = prevKey;
  }
});

test('executeFirecrawlSearch prefers RAM runtime key and maps 429 cleanly', async () => {
  const prevKey = process.env.FIRECRAWL_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  setRuntimeKey('firecrawl', 'fc-test-runtime-key-12345');
  let seenAuth = '';
  const mockFetch = async (_url, init) => {
    seenAuth = init.headers.Authorization;
    return { ok: false, status: 429, text: async () => JSON.stringify({ error: 'Free plan rate limit exceeded' }) };
  };
  try {
    const out = await executeFirecrawlSearch({ query: 'latest tech news', fetchImpl: mockFetch });
    assert.equal(seenAuth, 'Bearer fc-test-runtime-key-12345');
    assert.equal(out.ok, false);
    assert.equal(out.mode, 'api_key');
    assert.equal(out.errorCode, 'too_many_requests');
    assert.match(out.message, /Free plan rate limit exceeded/);
  } finally {
    clearRuntimeKey('firecrawl');
    if (prevKey !== undefined) process.env.FIRECRAWL_API_KEY = prevKey;
  }
});

test('round-robin rotates provider order across requests and honors WEB_SEARCH_PROVIDERS', () => {
  const unpin = pinProviders(undefined); // default: tavily,firecrawl
  try {
    assert.deepEqual(resolveProviderOrder(), ['tavily', 'firecrawl']);
    assert.deepEqual(nextProviderOrder(), ['tavily', 'firecrawl']);
    assert.deepEqual(nextProviderOrder(), ['firecrawl', 'tavily']);
    assert.deepEqual(nextProviderOrder(), ['tavily', 'firecrawl']);
  } finally {
    unpin();
  }

  const unpin2 = pinProviders('firecrawl,tavily');
  try {
    assert.deepEqual(resolveProviderOrder(), ['firecrawl', 'tavily']);
    assert.deepEqual(nextProviderOrder(), ['firecrawl', 'tavily']);
    assert.deepEqual(nextProviderOrder(), ['tavily', 'firecrawl']);
  } finally {
    unpin2();
  }

  const unpin3 = pinProviders('bogus,tavily');
  try {
    assert.deepEqual(resolveProviderOrder(), ['tavily']);
  } finally {
    unpin3();
  }
});

test('executeSearchRotating round-robins: request 1 -> tavily, request 2 -> firecrawl', async () => {
  const unpin = pinProviders(undefined); // default rotation
  const prevTavilyKey = process.env.TAVILY_API_KEY;
  const prevFirecrawlKey = process.env.FIRECRAWL_API_KEY;
  delete process.env.TAVILY_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  clearRuntimeKey('tavily');
  clearRuntimeKey('firecrawl');

  const calls = [];
  const mockFetch = async (url, init) => {
    if (String(url).includes('tavily')) {
      calls.push('tavily');
      return {
        ok: true, status: 200,
        json: async () => ({ answer: 'A', results: [{ title: 'T', url: 'https://t.example.com', content: 'c' }] }),
      };
    }
    calls.push('firecrawl');
    return {
      ok: true, status: 200,
      json: async () => ({ success: true, data: { web: [{ title: 'F', url: 'https://f.example.com', description: 'd' }] } }),
    };
  };

  try {
    const r1 = await executeSearchRotating({ query: 'first query', fetchImpl: mockFetch });
    assert.equal(r1.ok, true);
    assert.equal(r1.provider, 'tavily');
    const r2 = await executeSearchRotating({ query: 'second query', fetchImpl: mockFetch });
    assert.equal(r2.ok, true);
    assert.equal(r2.provider, 'firecrawl');
    assert.deepEqual(calls, ['tavily', 'firecrawl']);
  } finally {
    unpin();
    if (prevTavilyKey !== undefined) process.env.TAVILY_API_KEY = prevTavilyKey;
    if (prevFirecrawlKey !== undefined) process.env.FIRECRAWL_API_KEY = prevFirecrawlKey;
  }
});

test('executeSearchRotating fails over to the next provider when the chosen one 429s', async () => {
  const unpin = pinProviders('tavily,firecrawl');
  const prevTavilyKey = process.env.TAVILY_API_KEY;
  const prevFirecrawlKey = process.env.FIRECRAWL_API_KEY;
  delete process.env.TAVILY_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  clearRuntimeKey('tavily');
  clearRuntimeKey('firecrawl');

  const calls = [];
  const mockFetch = async (url) => {
    if (String(url).includes('tavily')) {
      calls.push('tavily');
      return { ok: false, status: 429, text: async () => JSON.stringify({ detail: 'Rate limit exceeded' }) };
    }
    calls.push('firecrawl');
    return {
      ok: true, status: 200,
      json: async () => ({ success: true, data: { web: [{ title: 'FB', url: 'https://fb.example.com', description: 'fallback snippet' }] } }),
    };
  };

  try {
    const out = await executeSearchRotating({ query: 'fallback probe', fetchImpl: mockFetch });
    assert.equal(out.ok, true);
    assert.equal(out.provider, 'firecrawl');
    assert.deepEqual(calls, ['tavily', 'firecrawl']);
    assert.deepEqual(out.attempts, [{ provider: 'tavily', status: 429, errorCode: 'too_many_requests' }]);
    assert.equal(out.hits[0].url, 'https://fb.example.com');
  } finally {
    unpin();
    if (prevTavilyKey !== undefined) process.env.TAVILY_API_KEY = prevTavilyKey;
    if (prevFirecrawlKey !== undefined) process.env.FIRECRAWL_API_KEY = prevFirecrawlKey;
  }
});

test('proxy router round-robins web_search across Tavily and Firecrawl loopback servers', async () => {
  const unpin = pinProviders(undefined);
  const prevTavilyUrl = process.env.TAVILY_API_URL;
  const prevFirecrawlUrl = process.env.FIRECRAWL_API_URL;
  const prevTavilyKey = process.env.TAVILY_API_KEY;
  const prevFirecrawlKey = process.env.FIRECRAWL_API_KEY;
  delete process.env.TAVILY_API_KEY;
  delete process.env.FIRECRAWL_API_KEY;
  clearRuntimeKey('tavily');
  clearRuntimeKey('firecrawl');

  let tavilyHits = 0;
  let firecrawlHits = 0;
  const tavilySrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      tavilyHits += 1;
      const parsed = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        answer: `tavily:${parsed.query}`,
        results: [{ title: 'Tavily Hit', url: 'https://tavily.example.com/r', content: 'from tavily' }],
      }));
    });
  });
  const firecrawlSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      firecrawlHits += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        data: { web: [{ title: 'Firecrawl Hit', url: 'https://firecrawl.example.com/r', description: 'from firecrawl' }] },
      }));
    });
  });

  await new Promise((r) => tavilySrv.listen(0, '127.0.0.1', r));
  await new Promise((r) => firecrawlSrv.listen(0, '127.0.0.1', r));
  process.env.TAVILY_API_URL = `http://127.0.0.1:${tavilySrv.address().port}`;
  process.env.FIRECRAWL_API_URL = `http://127.0.0.1:${firecrawlSrv.address().port}`;

  const proxyToken = 'round-robin-token';
  const proxyHandler = createProxyHandler({ proxyToken });
  const appSrv = http.createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    const handled = await proxyHandler(req, res, pathname);
    if (!handled) { res.writeHead(404); res.end('nope'); }
  });
  await new Promise((r) => appSrv.listen(0, '127.0.0.1', r));
  const appPort = appSrv.address().port;

  const doSearch = async (q) => {
    const resp = await fetch(`http://127.0.0.1:${appPort}/proxy/nim/effort/high/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${proxyToken}` },
      body: JSON.stringify({
        model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
        stream: false,
        messages: [{ role: 'user', content: `Perform a web search for the query: ${q}` }],
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 8 }],
      }),
    });
    assert.equal(resp.status, 200);
    return JSON.parse(await resp.text());
  };

  try {
    const m1 = await doSearch('rotation one');
    const m2 = await doSearch('rotation two');
    assert.equal(m1.content[1].content[0].title, 'Tavily Hit');
    assert.equal(m2.content[1].content[0].title, 'Firecrawl Hit');
    assert.equal(tavilyHits, 1);
    assert.equal(firecrawlHits, 1);
  } finally {
    appSrv.close();
    tavilySrv.close();
    firecrawlSrv.close();
    unpin();
    if (prevTavilyUrl === undefined) delete process.env.TAVILY_API_URL;
    else process.env.TAVILY_API_URL = prevTavilyUrl;
    if (prevFirecrawlUrl === undefined) delete process.env.FIRECRAWL_API_URL;
    else process.env.FIRECRAWL_API_URL = prevFirecrawlUrl;
    if (prevTavilyKey !== undefined) process.env.TAVILY_API_KEY = prevTavilyKey;
    if (prevFirecrawlKey !== undefined) process.env.FIRECRAWL_API_KEY = prevFirecrawlKey;
  }
});

// ---------------------------------------------------------------------------
// formatSnippet sanitization (malformed extracted markdown in search snippets)
// ---------------------------------------------------------------------------
test('formatSnippet strips fences, heading markers and literal escapes', () => {
  const { formatSnippet } = require('../web-search');
  const B = String.fromCharCode(92);
  const NL = String.fromCharCode(10);
  const raw = '# Heading one' + NL + '## Heading two' + NL +
    '```py' + NL + 'from google import genai' + NL + '```' + NL +
    'tools = ' + B + '[' + B + '{' + B + '"type' + B + '": ' + B + '"function' + B + '"}' + B + ']' + ' done' + B + 'n' + 'next';
  const out = formatSnippet(raw);
  assert.ok(!out.includes('```'), 'fences dropped');
  assert.ok(!out.includes('# '), 'heading markers dropped');
  assert.ok(!out.includes(B), 'all literal escapes resolved');
  assert.ok(!out.includes('from google'), 'code blob dropped');
  assert.ok(out.includes('done') && out.includes('next'), 'escaped newline became real break then collapsed');
  assert.ok(out.includes('[{"type": "function"}]'), 'escapes readable');
});

test('formatSnippet removes squashed table separator runs but keeps pipe text', () => {
  const { formatSnippet } = require('../web-search');
  const junk = formatSnippet('link | Model | Release date ||-|-|-|-|| gemini-4-live | December 2, 2026');
  assert.ok(!junk.includes('-|-'), 'separator run removed');
  assert.ok(junk.includes('December 2, 2026'), 'cell text kept');
  const keep = formatSnippet('a | - x | - y | b');
  assert.equal(keep, 'a | - x | - y | b');
});

test('formatSnippet keeps plain text, truncates to 320 and tolerates junk', () => {
  const { formatSnippet } = require('../web-search');
  assert.equal(formatSnippet('Latest headlines snippet'), 'Latest headlines snippet');
  assert.equal(formatSnippet(''), '');
  assert.equal(formatSnippet(null), '');
  assert.equal(formatSnippet('x'.repeat(500)).length, 320);
  assert.ok(formatSnippet('x'.repeat(500)).endsWith('…'));
  assert.equal(formatSnippet('**bold** and more'), 'bold and more');
});
