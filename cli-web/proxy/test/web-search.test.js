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
  buildSearchAnthropicMessage,
  handleWebSearchRequest,
} = require('../web-search');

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
});

test('proxy router intercepts web_search_20250305 via TAVILY_API_URL loopback server', async () => {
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
