'use strict';

const crypto = require('crypto');
const { getRuntimeKey } = require('./key-store');
const { estimateInputTokens, estimateTextTokens } = require('./tokens');
const { makeMessageId, writeSseEvent } = require('./sse');

const DEFAULT_TAVILY_API_URL = 'https://api.tavily.com';
const DEFAULT_FIRECRAWL_API_URL = 'https://api.firecrawl.dev';
const DEFAULT_MAX_RESULTS = 8;
const DEFAULT_TIMEOUT_MS = 20000;
const MAX_SNIPPET_CHARS = 320;
const MAX_ANSWER_CHARS = 4000;

// Round-robin rotation across search providers so no single free tier
// (Tavily keyless/Researcher, Firecrawl free/keyless) absorbs every request.
const SUPPORTED_SEARCH_PROVIDERS = ['tavily', 'firecrawl'];
let rotationCursor = 0;

function makeServerToolUseId() {
  return `srvtoolu_${crypto.randomBytes(10).toString('hex')}`;
}

function findWebSearchTool(anthropicReq) {
  const tools = Array.isArray(anthropicReq?.tools) ? anthropicReq.tools : [];
  for (const t of tools) {
    if (!t || typeof t !== 'object') continue;
    const type = typeof t.type === 'string' ? t.type : '';
    const name = typeof t.name === 'string' ? t.name : '';
    if (type === 'web_search_20250305' || (name === 'web_search' && type.startsWith('web_search'))) {
      return t;
    }
  }
  return null;
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((block) => {
      if (typeof block === 'string') return block;
      if (block && block.type === 'text' && typeof block.text === 'string') return block.text;
      return '';
    })
    .filter(Boolean)
    .join('\n')
    .trim();
}

function extractSearchQuery(anthropicReq) {
  const messages = Array.isArray(anthropicReq?.messages) ? anthropicReq.messages : [];
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== 'user') continue;
    const raw = extractTextFromContent(msg.content).trim();
    if (!raw) continue;
    // Matches skye-backend/src/tools/WebSearchTool/WebSearchTool.ts:266 prompt wrapper
    const stripped = raw.replace(/^perform a web search for the query:\s*/i, '').trim();
    return stripped || raw;
  }
  return '';
}

function normalizeDomainList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const raw = String(item || '').trim().toLowerCase();
    if (!raw) continue;
    let host = raw;
    try {
      host = raw.includes('://') ? new URL(raw).hostname.toLowerCase() : raw.replace(/\/.*$/, '');
    } catch {
      host = raw.replace(/\/.*$/, '');
    }
    host = host.replace(/^www\./, '').replace(/\.$/, '');
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
  }
  return out;
}

function hostnameMatches(hostname, domain) {
  const h = String(hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  const d = String(domain || '').toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  if (!h || !d) return false;
  return h === d || h.endsWith(`.${d}`);
}

function filterByDomains(hits, allowedDomains, blockedDomains) {
  const allowed = normalizeDomainList(allowedDomains);
  const blocked = normalizeDomainList(blockedDomains);
  return hits.filter((hit) => {
    let host = '';
    try {
      host = new URL(hit.url).hostname;
    } catch {
      return false;
    }
    if (blocked.some((d) => hostnameMatches(host, d))) return false;
    if (allowed.length > 0 && !allowed.some((d) => hostnameMatches(host, d))) return false;
    return true;
  });
}

function buildTavilyPayload(query, searchTool = {}) {
  const envDepth = String(process.env.TAVILY_SEARCH_DEPTH || '').trim().toLowerCase();
  const searchDepth = envDepth === 'advanced' ? 'advanced' : 'basic';
  const rawMax = Number(process.env.TAVILY_MAX_RESULTS || searchTool.max_uses || DEFAULT_MAX_RESULTS);
  const maxResults = Math.max(1, Math.min(10, Number.isFinite(rawMax) ? Math.floor(rawMax) : DEFAULT_MAX_RESULTS));

  const payload = {
    query: String(query || '').trim(),
    search_depth: searchDepth,
    max_results: maxResults,
    include_answer: true,
    include_raw_content: false,
  };

  const allowed = normalizeDomainList(searchTool.allowed_domains);
  const blocked = normalizeDomainList(searchTool.blocked_domains);
  if (allowed.length > 0) payload.include_domains = allowed;
  if (blocked.length > 0) payload.exclude_domains = blocked;
  return payload;
}

function resolveTavilyConfig() {
  const apiKey = String(getRuntimeKey('tavily') || process.env.TAVILY_API_KEY || '').trim();
  const baseUrl = String(process.env.TAVILY_API_URL || DEFAULT_TAVILY_API_URL).trim().replace(/\/+$/, '');
  return {
    apiKey,
    baseUrl,
    mode: apiKey ? 'api_key' : 'keyless',
  };
}

function resolveFirecrawlConfig() {
  const apiKey = String(getRuntimeKey('firecrawl') || process.env.FIRECRAWL_API_KEY || '').trim();
  const baseUrl = String(process.env.FIRECRAWL_API_URL || DEFAULT_FIRECRAWL_API_URL).trim().replace(/\/+$/, '');
  return {
    apiKey,
    baseUrl,
    mode: apiKey ? 'api_key' : 'keyless',
  };
}

// Firecrawl bills search as 2 credits per 10 results; capping every query at 5
// results halves the result volume so 2 queries ≈ the same credits as 1 uncapped
// query (2 credits), stretching the 1,000 free monthly credits much further.
const FIRECRAWL_MAX_LIMIT = 5;

function buildFirecrawlPayload(query, searchTool = {}) {
  const rawMax = Number(process.env.FIRECRAWL_MAX_RESULTS || searchTool.max_uses || FIRECRAWL_MAX_LIMIT);
  const limit = Math.max(1, Math.min(FIRECRAWL_MAX_LIMIT, Number.isFinite(rawMax) ? Math.floor(rawMax) : FIRECRAWL_MAX_LIMIT));

  const payload = {
    query: String(query || '').trim(),
    limit,
    sources: [{ type: 'web' }],
  };

  const allowed = normalizeDomainList(searchTool.allowed_domains);
  const blocked = normalizeDomainList(searchTool.blocked_domains);
  // Firecrawl v2/search uses camelCase domain filters.
  if (allowed.length > 0) payload.includeDomains = allowed;
  if (blocked.length > 0) payload.excludeDomains = blocked;
  return payload;
}

// Resolve the round-robin attempt order for one request. The cursor advances
// every request so successive searches rotate across configured providers;
// if the chosen provider fails, the remaining providers are tried in order.
function resolveProviderOrder() {
  const raw = String(process.env.WEB_SEARCH_PROVIDERS || '').trim();
  const list = (raw || 'tavily,firecrawl')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((p) => SUPPORTED_SEARCH_PROVIDERS.includes(p));
  const order = [...new Set(list)];
  return order.length > 0 ? order : [...SUPPORTED_SEARCH_PROVIDERS];
}

function nextProviderOrder() {
  const order = resolveProviderOrder();
  const start = ((rotationCursor % order.length) + order.length) % order.length;
  rotationCursor += 1;
  return [...order.slice(start), ...order.slice(0, start)];
}

function resetWebSearchRotation() {
  rotationCursor = 0;
}

function mapHttpErrorCode(status) {
  if (status === 429) return 'too_many_requests';
  if (status === 400 || status === 422) return 'invalid_input';
  return 'unavailable';
}

function formatSnippet(raw) {
  let clean = String(raw || '');
  if (!clean) return '';
  // Scraped content often carries literal escapes (JSON blobs, escaped MD) —
  // turn them back into real characters before anything renders them.
  clean = clean
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\([[\]{}()])/g, '$1');
  // Drop fenced code blocks entirely — code blobs are display junk in a snippet.
  clean = clean.replace(/```[\s\S]*?(?:```|$)/g, ' ');
  // Line cleanup: heading markers and markdown table separator rows.
  clean = clean
    .split('\n')
    .map((line) => line
      .replace(/^\s*#{1,6}\s*/, '')
      .replace(/^\s*\|?[\s:|-]*[-:][\s:|-]*$/, ''))
    .join('\n');
  // Bold/heading markers mid-line become literal junk once squashed to one line.
  clean = clean.replace(/\*\*([^*]+)\*\*/g, '$1');
  clean = clean.replace(/(^|\s)#{1,6}\s+/g, '$1');
  // Squashed table separator runs (e.g. "||-|-|-|-||") are display junk.
  clean = clean.replace(/(?:\|\s*-\s*){2,}/g, ' ').replace(/(?:\|\s*){2,}/g, '|');
  clean = clean.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > MAX_SNIPPET_CHARS ? `${clean.slice(0, MAX_SNIPPET_CHARS - 1)}…` : clean;
}

async function executeTavilySearch({ query, searchTool, signal, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const cleanQuery = String(query || '').trim();
  if (cleanQuery.length < 2) {
    return {
      ok: false,
      query: cleanQuery,
      mode: resolveTavilyConfig().mode,
      status: 400,
      errorCode: 'invalid_input',
      message: 'Search query must be at least 2 characters.',
    };
  }
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      query: cleanQuery,
      mode: resolveTavilyConfig().mode,
      status: 500,
      errorCode: 'unavailable',
      message: 'Server runtime does not expose fetch().',
    };
  }

  const cfg = resolveTavilyConfig();
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  } else {
    // Per Tavily REST API docs (tavily.com/agent-setup/SKILL.md Path E):
    // keyless /search requests omit the API key and send X-Tavily-Access-Mode: keyless.
    headers['X-Tavily-Access-Mode'] = 'keyless';
  }

  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort(signal?.reason || 'aborted');
  if (signal) {
    if (signal.aborted) {
      return {
        ok: false,
        query: cleanQuery,
        mode: cfg.mode,
        status: 499,
        errorCode: 'unavailable',
        message: 'Search request aborted.',
      };
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);

  try {
    const res = await fetchImpl(`${cfg.baseUrl}/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildTavilyPayload(cleanQuery, searchTool)),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      let detail = `Tavily search returned HTTP ${res.status}`;
      try {
        const text = await res.text();
        if (text) {
          try {
            const parsed = JSON.parse(text);
            if (parsed?.detail?.error) detail = String(parsed.detail.error);
            else if (typeof parsed?.detail === 'string') detail = parsed.detail;
            else if (parsed?.error) detail = String(parsed.error);
            else if (parsed?.message) detail = String(parsed.message);
          } catch {
            detail = text.slice(0, 240);
          }
        }
      } catch {
        // ignore body read errors
      }
      if (cfg.mode === 'keyless' && (res.status === 401 || res.status === 403 || res.status === 429)) {
        detail += ' (Tavily keyless mode may be rate-limited or restricted — set TAVILY_API_KEY for reliable production search.)';
      }
      return {
        ok: false,
        query: cleanQuery,
        mode: cfg.mode,
        status: res.status,
        errorCode: mapHttpErrorCode(res.status),
        message: detail,
      };
    }

    const data = await res.json();
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    const normalizedHits = [];
    const snippets = [];
    const seenUrls = new Set();

    for (const r of rawResults) {
      const url = String(r?.url || '').trim();
      if (!url || !/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
      seenUrls.add(url);
      const title = String(r?.title || url).trim().slice(0, 240);
      const hit = {
        type: 'web_search_result',
        title,
        url,
        encrypted_content: '',
      };
      if (typeof r?.published_date === 'string' && r.published_date.trim()) {
        hit.page_age = r.published_date.trim();
      }
      normalizedHits.push(hit);
      const snip = formatSnippet(r?.content);
      if (snip) snippets.push({ url, title, snippet: snip });
    }

    const filteredHits = filterByDomains(
      normalizedHits,
      searchTool?.allowed_domains,
      searchTool?.blocked_domains,
    );
    const allowedUrls = new Set(filteredHits.map((h) => h.url));
    const filteredSnippets = snippets.filter((s) => allowedUrls.has(s.url));

    const answer = typeof data?.answer === 'string'
      ? data.answer.trim().slice(0, MAX_ANSWER_CHARS)
      : '';

    return {
      ok: true,
      query: cleanQuery,
      mode: cfg.mode,
      status: 200,
      answer,
      hits: filteredHits,
      snippets: filteredSnippets,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError' && ctrl.signal.reason === 'timeout';
    const isCallerAbort = Boolean(signal?.aborted);
    return {
      ok: false,
      query: cleanQuery,
      mode: cfg.mode,
      status: isCallerAbort ? 499 : (isTimeout ? 504 : 502),
      errorCode: 'unavailable',
      message: isCallerAbort
        ? 'Search request aborted.'
        : (isTimeout
          ? `Tavily search timed out after ${timeoutMs}ms.`
          : `Tavily search failed: ${err?.message || String(err)}`),
    };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

// Firecrawl v2/search (https://docs.firecrawl.dev/api-reference/endpoint/search):
// POST {baseUrl}/v2/search with { query, limit, sources, includeDomains, excludeDomains }.
// Auth: Authorization: Bearer <key> when configured; keyless requests must OMIT the
// header entirely (an empty Bearer token returns 401). Free tier: 1,000 credits/mo,
// search = 2 credits per 10 results, 10 req/min; keyless is capped per IP/day.
async function executeFirecrawlSearch({ query, searchTool, signal, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const cleanQuery = String(query || '').trim();
  if (cleanQuery.length < 2) {
    return {
      ok: false,
      query: cleanQuery,
      mode: resolveFirecrawlConfig().mode,
      status: 400,
      errorCode: 'invalid_input',
      message: 'Search query must be at least 2 characters.',
    };
  }
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      query: cleanQuery,
      mode: resolveFirecrawlConfig().mode,
      status: 500,
      errorCode: 'unavailable',
      message: 'Server runtime does not expose fetch().',
    };
  }

  const cfg = resolveFirecrawlConfig();
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }
  // Keyless: omit Authorization completely (per Firecrawl rate-limits docs).

  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort(signal?.reason || 'aborted');
  if (signal) {
    if (signal.aborted) {
      return {
        ok: false,
        query: cleanQuery,
        mode: cfg.mode,
        status: 499,
        errorCode: 'unavailable',
        message: 'Search request aborted.',
      };
    }
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort('timeout'), timeoutMs);

  try {
    const res = await fetchImpl(`${cfg.baseUrl}/v2/search`, {
      method: 'POST',
      headers,
      body: JSON.stringify(buildFirecrawlPayload(cleanQuery, searchTool)),
      signal: ctrl.signal,
    });

    if (!res.ok) {
      let detail = `Firecrawl search returned HTTP ${res.status}`;
      try {
        const text = await res.text();
        if (text) {
          try {
            const parsed = JSON.parse(text);
            if (parsed?.error) detail = String(parsed.error);
            else if (typeof parsed?.message === 'string') detail = parsed.message;
            else if (typeof parsed?.detail === 'string') detail = parsed.detail;
          } catch {
            detail = text.slice(0, 240);
          }
        }
      } catch {
        // ignore body read errors
      }
      if (cfg.mode === 'keyless' && (res.status === 401 || res.status === 403 || res.status === 429)) {
        detail += ' (Firecrawl keyless mode may be rate-limited — set FIRECRAWL_API_KEY for the 1,000 free monthly credits.)';
      }
      return {
        ok: false,
        query: cleanQuery,
        mode: cfg.mode,
        status: res.status,
        errorCode: mapHttpErrorCode(res.status),
        message: detail,
      };
    }

    const data = await res.json();
    const rawResults = Array.isArray(data?.data?.web) ? data.data.web : [];
    const normalizedHits = [];
    const snippets = [];
    const seenUrls = new Set();

    for (const r of rawResults) {
      const url = String(r?.url || '').trim();
      if (!url || !/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
      seenUrls.add(url);
      const title = String(r?.title || url).trim().slice(0, 240);
      const hit = {
        type: 'web_search_result',
        title,
        url,
        encrypted_content: '',
      };
      const age = typeof r?.publishedDate === 'string' && r.publishedDate.trim()
        ? r.publishedDate.trim()
        : (typeof r?.metadata?.publishedDate === 'string' ? r.metadata.publishedDate.trim() : '');
      if (age) hit.page_age = age;
      normalizedHits.push(hit);
      const snip = formatSnippet(r?.description || r?.markdown);
      if (snip) snippets.push({ url, title, snippet: snip });
    }

    const filteredHits = filterByDomains(
      normalizedHits,
      searchTool?.allowed_domains,
      searchTool?.blocked_domains,
    );
    const allowedUrls = new Set(filteredHits.map((h) => h.url));
    const filteredSnippets = snippets.filter((s) => allowedUrls.has(s.url));

    return {
      ok: true,
      query: cleanQuery,
      mode: cfg.mode,
      status: 200,
      answer: '',
      hits: filteredHits,
      snippets: filteredSnippets,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError' && ctrl.signal.reason === 'timeout';
    const isCallerAbort = Boolean(signal?.aborted);
    return {
      ok: false,
      query: cleanQuery,
      mode: cfg.mode,
      status: isCallerAbort ? 499 : (isTimeout ? 504 : 502),
      errorCode: 'unavailable',
      message: isCallerAbort
        ? 'Search request aborted.'
        : (isTimeout
          ? `Firecrawl search timed out after ${timeoutMs}ms.`
          : `Firecrawl search failed: ${err?.message || String(err)}`),
    };
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

// Round-robin executor: rotate starting provider per request (rate-limit spread),
// then fail over to the remaining providers if the chosen one errors.
async function executeSearchRotating({ query, searchTool, signal, fetchImpl, timeoutMs } = {}) {
  const order = nextProviderOrder();
  const attempts = [];
  let lastFailure = null;

  for (const provider of order) {
    if (signal?.aborted) break;
    const exec = provider === 'firecrawl' ? executeFirecrawlSearch : executeTavilySearch;
    const result = await exec({ query, searchTool, signal, fetchImpl, timeoutMs });
    if (result.ok) {
      return { ...result, provider, attempts };
    }
    attempts.push({ provider, status: result.status, errorCode: result.errorCode });
    // Caller abort / invalid input won't improve by retrying another provider.
    if (result.status === 499 || result.errorCode === 'invalid_input') {
      lastFailure = { ...result, provider, attempts };
      break;
    }
    lastFailure = { ...result, provider, attempts };
  }

  if (!lastFailure) {
    return {
      ok: false,
      query: String(query || '').trim(),
      mode: 'keyless',
      status: 499,
      errorCode: 'unavailable',
      message: 'Search request aborted.',
      provider: order[0],
      attempts,
    };
  }
  return lastFailure;
}

function formatSummaryText(result) {
  if (!result.ok) {
    return `Web search failed (${result.errorCode}): ${result.message}`;
  }
  const sections = [];
  if (result.answer) {
    sections.push(result.answer);
  }
  if (result.snippets?.length > 0) {
    const lines = result.snippets
      .slice(0, 8)
      .map((s) => {
        // Title becomes the bullet's bold label — strip markdown meta chars
        // so a stray '*' or '#' can't break the surrounding emphasis.
        const title = String(s.title || '')
          .replace(/[*`#]/g, '')
          .replace(/\s+/g, ' ')
          .trim();
        return `- **${title || s.url}**: ${s.snippet}`;
      });
    sections.push(lines.join('\n'));
  } else if (!result.answer && result.hits.length === 0) {
    sections.push(`No search results found for "${result.query}".`);
  }
  return sections.join('\n\n').trim();
}

function buildSearchAnthropicMessage({ query, result, requestedModel, inputTokens, searchToolUseId = makeServerToolUseId() }) {
  const resultContent = result.ok
    ? result.hits
    : { type: 'web_search_tool_result_error', error_code: result.errorCode || 'unavailable' };

  const summaryText = formatSummaryText(result);
  const content = [
    {
      type: 'server_tool_use',
      id: searchToolUseId,
      name: 'web_search',
      input: { query },
    },
    {
      type: 'web_search_tool_result',
      tool_use_id: searchToolUseId,
      content: resultContent,
    },
  ];
  if (summaryText) {
    content.push({
      type: 'text',
      text: summaryText,
    });
  }

  const outputTokens = Math.max(1, estimateTextTokens(content));
  return {
    id: makeMessageId(),
    type: 'message',
    role: 'assistant',
    model: requestedModel || 'web-search-proxy',
    content,
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: {
      input_tokens: Math.max(1, Number(inputTokens || 1)),
      output_tokens: outputTokens,
      server_tool_use: {
        web_search_requests: 1,
      },
    },
  };
}

function emitSearchAnthropicSse(res, message) {
  if (res.writableEnded || res.destroyed) return;
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  writeSseEvent(res, 'message_start', {
    type: 'message_start',
    message: {
      id: message.id,
      type: 'message',
      role: 'assistant',
      model: message.model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: {
        input_tokens: message.usage.input_tokens,
        output_tokens: 1,
      },
    },
  });

  message.content.forEach((block, index) => {
    if (block.type === 'server_tool_use') {
      writeSseEvent(res, 'content_block_start', {
        type: 'content_block_start',
        index,
        content_block: {
          type: 'server_tool_use',
          id: block.id,
          name: block.name,
          input: {},
        },
      });
      writeSseEvent(res, 'content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: {
          type: 'input_json_delta',
          partial_json: JSON.stringify(block.input || {}),
        },
      });
      writeSseEvent(res, 'content_block_stop', { type: 'content_block_stop', index });
      return;
    }

    if (block.type === 'web_search_tool_result') {
      writeSseEvent(res, 'content_block_start', {
        type: 'content_block_start',
        index,
        content_block: block,
      });
      writeSseEvent(res, 'content_block_stop', { type: 'content_block_stop', index });
      return;
    }

    if (block.type === 'text') {
      writeSseEvent(res, 'content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'text', text: '' },
      });
      writeSseEvent(res, 'content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'text_delta', text: String(block.text || '') },
      });
      writeSseEvent(res, 'content_block_stop', { type: 'content_block_stop', index });
    }
  });

  writeSseEvent(res, 'message_delta', {
    type: 'message_delta',
    delta: {
      stop_reason: message.stop_reason || 'end_turn',
      stop_sequence: null,
    },
    usage: {
      output_tokens: message.usage.output_tokens,
      server_tool_use: message.usage.server_tool_use,
    },
  });
  writeSseEvent(res, 'message_stop', { type: 'message_stop' });
  if (!res.writableEnded) res.end();
}

async function handleWebSearchRequest({ res, anthropicReq, searchTool, signal, fetchImpl, onDoneLog } = {}) {
  const query = extractSearchQuery(anthropicReq);
  const inputTokens = estimateInputTokens(anthropicReq);
  const requestedModel = anthropicReq?.model || 'web-search-proxy';
  const result = await executeSearchRotating({ query, searchTool, signal, fetchImpl });

  if (signal?.aborted) {
    if (!res.writableEnded) res.end();
    if (onDoneLog) {
      onDoneLog({
        status: 499,
        query,
        hits: 0,
        mode: result.mode,
        provider: result.provider || '',
        errorCode: 'aborted',
      });
    }
    return;
  }

  const message = buildSearchAnthropicMessage({
    query,
    result,
    requestedModel,
    inputTokens,
  });

  if (anthropicReq?.stream) {
    emitSearchAnthropicSse(res, message);
  } else {
    const body = JSON.stringify(message);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  if (onDoneLog) {
    onDoneLog({
      status: result.status || 200,
      query,
      hits: result.ok ? result.hits.length : 0,
      mode: result.mode,
      provider: result.provider || '',
      attempts: Array.isArray(result.attempts) ? result.attempts : [],
      errorCode: result.ok ? '' : result.errorCode,
    });
  }
}

module.exports = {
  findWebSearchTool,
  extractSearchQuery,
  formatSnippet,
  normalizeDomainList,
  filterByDomains,
  buildTavilyPayload,
  resolveTavilyConfig,
  executeTavilySearch,
  buildFirecrawlPayload,
  resolveFirecrawlConfig,
  executeFirecrawlSearch,
  resolveProviderOrder,
  nextProviderOrder,
  resetWebSearchRotation,
  executeSearchRotating,
  buildSearchAnthropicMessage,
  emitSearchAnthropicSse,
  handleWebSearchRequest,
};
