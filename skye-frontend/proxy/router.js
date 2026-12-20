'use strict';

const crypto = require('crypto');
const { getProxyProvider } = require('./providers');
const { estimateInputTokens } = require('./tokens');
const { handleMessagesRequest, probeProvider } = require('./openai-engine');
const { findWebSearchTool, handleWebSearchRequest } = require('./web-search');

const MAX_PROXY_BODY_BYTES = 25 * 1024 * 1024;
const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function sendJson(res, status, obj) {
  if (res.writableEnded || res.destroyed) return;
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

function isDirectLoopback(req) {
  const remote = req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : '';
  if (!LOOPBACK_ADDRS.has(remote)) return false;
  // Block any request arriving through a reverse proxy (e.g. live preview gateway)
  if (req.headers['x-forwarded-for'] || req.headers['forwarded'] || req.headers['x-real-ip']) {
    return false;
  }
  return true;
}

function extractPresentedToken(req) {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string' && apiKey.trim()) {
    return apiKey.trim();
  }
  return '';
}

function verifyToken(presented, expected) {
  if (!presented || !expected) return false;
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBodyLarge(req, limitBytes = MAX_PROXY_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        const err = new Error('Proxy request body too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (total === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        const err = new Error('Invalid JSON request body');
        err.status = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function parseProxyPath(pathname) {
  // Matches:
  //   /proxy/<provider>/v1/messages
  //   /proxy/<provider>/effort/<effort>/v1/messages
  //   /proxy/<provider>/v1/messages/count_tokens
  //   /proxy/<provider>/effort/<effort>/v1/messages/count_tokens
  //   /proxy/<provider>/v1/models
  //   /proxy/<provider>/health
  const m = pathname.match(/^\/proxy\/([a-z0-9_-]+)(?:\/effort\/(high|low|none))?(\/v1\/.+|\/health)$/i);
  if (!m) return null;
  return {
    providerId: m[1].toLowerCase(),
    effort: m[2] ? m[2].toLowerCase() : null,
    subPath: m[3],
  };
}

function createProxyHandler({ proxyToken }) {
  return async function handleProxyRequest(req, res, pathname) {
    if (!pathname.startsWith('/proxy/')) return false;

    const reqId = crypto.randomBytes(4).toString('hex');
    const startedAt = Date.now();

    // 1. Strict loopback check (reject preview/remote traffic unconditionally)
    if (!isDirectLoopback(req)) {
      sendJson(res, 403, {
        type: 'error',
        error: { type: 'permission_error', message: 'Proxy endpoint is restricted to local loopback requests.' },
      });
      return true;
    }

    // 2. Ephemeral per-boot bearer token check
    const presented = extractPresentedToken(req);
    if (!verifyToken(presented, proxyToken)) {
      sendJson(res, 401, {
        type: 'error',
        error: { type: 'authentication_error', message: 'Invalid or missing proxy session token.' },
      });
      return true;
    }

    const parsed = parseProxyPath(pathname);
    if (!parsed) {
      sendJson(res, 404, {
        type: 'error',
        error: { type: 'not_found_error', message: `Unknown proxy route: ${pathname}` },
      });
      return true;
    }

    const provider = getProxyProvider(parsed.providerId);
    if (!provider) {
      sendJson(res, 404, {
        type: 'error',
        error: { type: 'not_found_error', message: `Unknown proxy provider: ${parsed.providerId}` },
      });
      return true;
    }

    const reasoningEffort = typeof provider.normalizeEffort === 'function'
      ? provider.normalizeEffort(parsed.effort || provider.defaultReasoningEffort)
      : (parsed.effort || 'high');

    if (parsed.subPath === '/health' && req.method === 'GET') {
      const apiKey = typeof provider.getApiKey === 'function'
        ? provider.getApiKey()
        : (process.env[provider.apiKeyEnv] || '');
      sendJson(res, 200, {
        ok: true,
        provider: provider.id,
        defaultModel: provider.defaultModel,
        reasoningEffort,
        keyConfigured: Boolean(apiKey),
      });
      return true;
    }

    if (parsed.subPath === '/v1/models' && req.method === 'GET') {
      const probe = await probeProvider(provider, 8000);
      if (!probe.ok) {
        sendJson(res, probe.status || 502, {
          type: 'error',
          error: { type: 'api_error', message: probe.error || 'Model lookup failed' },
        });
        return true;
      }
      sendJson(res, 200, {
        data: (probe.sampleModels || []).map((id) => ({ id, type: 'model', display_name: id })),
      });
      return true;
    }

    if (parsed.subPath === '/v1/messages/count_tokens' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBodyLarge(req);
      } catch (err) {
        sendJson(res, err.status || 400, {
          type: 'error',
          error: { type: 'invalid_request_error', message: err.message },
        });
        return true;
      }
      const inputTokens = estimateInputTokens(body);
      sendJson(res, 200, { input_tokens: inputTokens });
      return true;
    }

    if (parsed.subPath === '/v1/messages' && req.method === 'POST') {
      let body;
      try {
        body = await readJsonBodyLarge(req);
      } catch (err) {
        sendJson(res, err.status || 400, {
          type: 'error',
          error: { type: 'invalid_request_error', message: err.message },
        });
        return true;
      }

      const abortCtrl = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) {
          abortCtrl.abort();
        }
      };
      req.on('aborted', onClose);
      res.on('close', onClose);

      try {
        // Intercept Anthropic-hosted web_search_20250305 requests and fulfill them
        // server-side via Tavily (API key or keyless mode) before OpenAI translation
        // strips hosted server tools.
        const searchTool = findWebSearchTool(body);
        if (searchTool) {
          await handleWebSearchRequest({
            res,
            anthropicReq: body,
            searchTool,
            signal: abortCtrl.signal,
            onDoneLog: ({ status, query, hits, mode, provider: viaProvider, attempts, errorCode }) => {
              const ms = Date.now() - startedAt;
              const via = viaProvider ? ` via=${viaProvider}` : '';
              const retried = Array.isArray(attempts) && attempts.length > 1
                ? ` tries=[${attempts.map((a) => `${a.provider}:${a.status}`).join(' -> ')}]`
                : '';
              console.log(
                `[proxy/${provider.id}/web-search] ${reqId} mode=${mode}${via}${retried} status=${status} ${ms}ms hits=${hits} query=${JSON.stringify(String(query || '').slice(0, 80))}${errorCode ? ` err=${errorCode}` : ''}`
              );
            },
          });
          return true;
        }
        await handleMessagesRequest({
          res,
          anthropicReq: body,
          provider,
          ctx: { reasoningEffort },
          signal: abortCtrl.signal,
          onDoneLog: ({ status, model, finish, inTok, outTok }) => {
            const ms = Date.now() - startedAt;
            console.log(
              `[proxy/${provider.id}] ${reqId} effort=${reasoningEffort} model=${model} status=${status} ${ms}ms finish=${finish} in=${inTok} out=${outTok}`
            );
          },
        });
      } finally {
        req.off('aborted', onClose);
        res.off('close', onClose);
      }
      return true;
    }

    sendJson(res, 405, {
      type: 'error',
      error: { type: 'invalid_request_error', message: `Unsupported route ${req.method} ${parsed.subPath}` },
    });
    return true;
  };
}

module.exports = {
  createProxyHandler,
  isDirectLoopback,
  parseProxyPath,
  verifyToken,
};
