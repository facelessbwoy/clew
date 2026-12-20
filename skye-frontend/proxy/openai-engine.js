'use strict';

const { translateTools, normalizeToolChoice } = require('./schema');
const { estimateInputTokens, estimateTextTokens } = require('./tokens');
const {
  AnthropicSseTranslator,
  consumeOpenAiSseStream,
  mapStopReason,
  makeMessageId,
} = require('./sse');

function stringifyToolResultContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : JSON.stringify(content);
  const parts = [];
  for (const block of content) {
    if (!block) continue;
    if (typeof block === 'string') {
      parts.push(block);
    } else if (block.type === 'text') {
      parts.push(String(block.text || ''));
    } else if (block.type === 'image') {
      parts.push('[image result omitted]');
    } else {
      parts.push(JSON.stringify(block));
    }
  }
  return parts.join('\n');
}

function flattenSystemPrompt(system) {
  if (typeof system === 'string') return system.trim();
  if (!Array.isArray(system)) return '';
  return system
    .map((block) => {
      if (typeof block === 'string') return block;
      if (block && block.type === 'text') return String(block.text || '');
      return '';
    })
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

function translateUserContentBlock(block, supportsVision) {
  if (!block) return null;
  if (typeof block === 'string') return { type: 'text', text: block };
  if (block.type === 'text') {
    return { type: 'text', text: String(block.text || '') };
  }
  if (block.type === 'image' && block.source) {
    if (!supportsVision) {
      return { type: 'text', text: '[image omitted: active model does not support vision]' };
    }
    if (block.source.type === 'base64' && block.source.data) {
      const mediaType = block.source.media_type || 'image/png';
      return {
        type: 'image_url',
        image_url: { url: `data:${mediaType};base64,${block.source.data}` },
      };
    }
    if (block.source.type === 'url' && block.source.url) {
      return {
        type: 'image_url',
        image_url: { url: String(block.source.url) },
      };
    }
  }
  return null;
}

function translateMessages(anthropicReq, provider) {
  const out = [];
  const systemText = flattenSystemPrompt(anthropicReq.system);
  if (systemText) {
    out.push({ role: 'system', content: systemText });
  }

  const messages = Array.isArray(anthropicReq.messages) ? anthropicReq.messages : [];
  for (const msg of messages) {
    if (!msg || !msg.role) continue;

    if (msg.role === 'user') {
      if (typeof msg.content === 'string') {
        out.push({ role: 'user', content: msg.content });
        continue;
      }
      if (!Array.isArray(msg.content)) continue;

      const toolMessages = [];
      const userParts = [];
      let hasNonText = false;

      for (const block of msg.content) {
        if (block && block.type === 'tool_result') {
          let resultText = stringifyToolResultContent(block.content);
          if (block.is_error && resultText && !/^error[:\s]/i.test(resultText)) {
            resultText = `Error: ${resultText}`;
          }
          toolMessages.push({
            role: 'tool',
            tool_call_id: String(block.tool_use_id || ''),
            content: resultText,
          });
          continue;
        }
        const part = translateUserContentBlock(block, provider.supportsVision !== false);
        if (!part) continue;
        if (part.type !== 'text') hasNonText = true;
        userParts.push(part);
      }

      // OpenAI requires role:"tool" messages immediately after assistant tool_calls
      for (const tm of toolMessages) out.push(tm);

      if (userParts.length > 0) {
        if (!hasNonText) {
          out.push({ role: 'user', content: userParts.map((p) => p.text).join('\n') });
        } else {
          out.push({ role: 'user', content: userParts });
        }
      }
      continue;
    }

    if (msg.role === 'assistant') {
      if (typeof msg.content === 'string') {
        out.push({ role: 'assistant', content: msg.content });
        continue;
      }
      if (!Array.isArray(msg.content)) continue;

      const textParts = [];
      const toolCalls = [];
      const reasoningParts = [];

      for (const block of msg.content) {
        if (!block) continue;
        if (block.type === 'text' && block.text) {
          textParts.push(String(block.text));
        } else if (block.type === 'thinking' && block.thinking && provider.echoReasoningInHistory) {
          reasoningParts.push(String(block.thinking));
        } else if (block.type === 'tool_use') {
          toolCalls.push({
            id: String(block.id || ''),
            type: 'function',
            function: {
              name: String(block.name || ''),
              arguments: JSON.stringify(block.input && typeof block.input === 'object' ? block.input : {}),
            },
          });
        }
      }

      const assistantMsg = { role: 'assistant' };
      const joinedText = textParts.join('');
      assistantMsg.content = toolCalls.length > 0 ? (joinedText || null) : joinedText;
      if (toolCalls.length > 0) assistantMsg.tool_calls = toolCalls;
      if (reasoningParts.length > 0) {
        assistantMsg[provider.reasoningField || 'reasoning_content'] = reasoningParts.join('');
      }
      out.push(assistantMsg);
    }
  }

  return out;
}

function buildOpenAiRequest(anthropicReq, provider, ctx = {}) {
  const requestedModel = String(anthropicReq.model || '');
  const resolvedModel = typeof provider.resolveModel === 'function'
    ? provider.resolveModel(requestedModel, ctx)
    : (requestedModel || provider.defaultModel);

  const defaultMax = Number(provider.defaultMaxTokens || 8192);
  const maxCap = Number(provider.maxTokensCap || 131072);
  const rawMax = Number(anthropicReq.max_tokens);
  const maxTokens = Number.isFinite(rawMax) && rawMax > 0
    ? Math.min(Math.floor(rawMax), maxCap)
    : defaultMax;

  const openaiReq = {
    model: resolvedModel,
    messages: translateMessages(anthropicReq, provider),
    max_tokens: maxTokens,
    stream: Boolean(anthropicReq.stream),
  };

  if (openaiReq.stream) {
    openaiReq.stream_options = { include_usage: true };
  }

  if (typeof anthropicReq.temperature === 'number' && Number.isFinite(anthropicReq.temperature)) {
    openaiReq.temperature = anthropicReq.temperature;
  }
  if (typeof anthropicReq.top_p === 'number' && Number.isFinite(anthropicReq.top_p)) {
    openaiReq.top_p = anthropicReq.top_p;
  }
  if (Array.isArray(anthropicReq.stop_sequences) && anthropicReq.stop_sequences.length > 0) {
    openaiReq.stop = anthropicReq.stop_sequences.map(String);
  }

  const tools = translateTools(anthropicReq.tools);
  if (tools.length > 0) {
    openaiReq.tools = tools;
    if (provider.supportsParallelTools !== false) {
      openaiReq.parallel_tool_calls = true;
    }
    const choice = normalizeToolChoice(anthropicReq.tool_choice, anthropicReq.tools, provider.quirks);
    if (choice !== undefined) {
      openaiReq.tool_choice = choice;
    }
  }

  if (typeof provider.transformRequest === 'function') {
    provider.transformRequest(openaiReq, anthropicReq, ctx);
  }

  return { openaiReq, resolvedModel, requestedModel: requestedModel || resolvedModel };
}

function translateOpenAiResponse(json, opts = {}) {
  const choice = Array.isArray(json && json.choices) && json.choices[0];
  const msg = (choice && choice.message) || {};
  const content = [];
  const reasoningField = opts.reasoningField || 'reasoning_content';
  const includeThinking = opts.includeThinking !== false;
  const reasoning = msg[reasoningField] ?? msg.reasoning_content ?? msg.reasoning;

  if (includeThinking && typeof reasoning === 'string' && reasoning.length > 0) {
    content.push({
      type: 'thinking',
      thinking: reasoning,
      signature: `nim_sig_${makeMessageId()}`,
    });
  }

  if (typeof msg.content === 'string' && msg.content.length > 0) {
    content.push({ type: 'text', text: msg.content });
  }

  const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  for (const tc of toolCalls) {
    let parsedInput = {};
    const rawArgs = tc && tc.function ? tc.function.arguments : '';
    if (typeof rawArgs === 'string' && rawArgs.trim()) {
      try {
        parsedInput = JSON.parse(rawArgs);
      } catch {
        parsedInput = { _raw: rawArgs };
      }
    } else if (rawArgs && typeof rawArgs === 'object') {
      parsedInput = rawArgs;
    }
    content.push({
      type: 'tool_use',
      id: String((tc && tc.id) || `call_${content.length}`),
      name: String((tc && tc.function && tc.function.name) || 'tool'),
      input: parsedInput,
    });
  }

  if (content.length === 0) {
    content.push({ type: 'text', text: '' });
  }

  const stopReason = mapStopReason(choice && choice.finish_reason, toolCalls.length > 0);
  const inputTokens = json && json.usage && Number.isFinite(json.usage.prompt_tokens)
    ? json.usage.prompt_tokens
    : Math.max(1, Number(opts.estimatedInputTokens || 1));
  const outputTokens = json && json.usage && Number.isFinite(json.usage.completion_tokens)
    ? json.usage.completion_tokens
    : Math.max(1, estimateTextTokens(content));

  return {
    id: makeMessageId(),
    type: 'message',
    role: 'assistant',
    model: opts.requestedModel || (json && json.model) || 'unknown',
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    },
  };
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Error('aborted'));
    const timer = setTimeout(resolve, ms);
    if (signal) {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new Error('aborted'));
      };
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

async function fetchWithRetry(url, init, signal) {
  const retryStatuses = new Set([429, 502, 503, 504]);
  const maxAttempts = 3;
  let lastRes = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, { ...init, signal });
    if (!retryStatuses.has(res.status) || attempt === maxAttempts) {
      return res;
    }
    lastRes = res;
    // Drain body so socket can be reused cleanly
    try { await res.text(); } catch {}
    const retryAfter = Number(res.headers.get('retry-after'));
    const delayMs = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(3000, retryAfter * 1000)
      : Math.min(2000, 300 * Math.pow(2, attempt - 1));
    await sleep(delayMs, signal);
  }
  return lastRes;
}

function mapHttpErrorType(status) {
  if (status === 401 || status === 403) return 'authentication_error';
  if (status === 404) return 'not_found_error';
  if (status === 429) return 'rate_limit_error';
  if (status >= 400 && status < 500) return 'invalid_request_error';
  return 'api_error';
}

async function parseUpstreamError(res) {
  let message = `Upstream returned HTTP ${res.status}`;
  try {
    const text = await res.text();
    if (text) {
      try {
        const json = JSON.parse(text);
        if (json && json.error && typeof json.error === 'object' && json.error.message) {
          message = String(json.error.message);
        } else if (json && typeof json.error === 'string') {
          message = json.error;
        } else if (json && json.detail) {
          message = String(json.detail);
        } else {
          message = text.slice(0, 400);
        }
      } catch {
        message = text.slice(0, 400);
      }
    }
  } catch {
    // keep default
  }
  return {
    type: 'error',
    error: {
      type: mapHttpErrorType(res.status),
      message,
    },
  };
}

function writeJson(res, status, obj) {
  if (res.writableEnded || res.destroyed) return;
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function handleMessagesRequest({ res, anthropicReq, provider, ctx, signal, onDoneLog }) {
  const apiKey = typeof provider.getApiKey === 'function'
    ? provider.getApiKey()
    : (process.env[provider.apiKeyEnv] || '');

  if (!apiKey && !provider.allowAnonymous) {
    const status = 401;
    writeJson(res, status, {
      type: 'error',
      error: {
        type: 'authentication_error',
        message: `Missing server environment variable ${provider.apiKeyEnv} for ${provider.label}.`,
      },
    });
    if (onDoneLog) onDoneLog({ status, model: anthropicReq.model || provider.defaultModel, finish: 'missing_key', inTok: 0, outTok: 0 });
    return;
  }

  const baseUrl = (typeof provider.getBaseUrl === 'function' ? provider.getBaseUrl() : provider.baseUrl).replace(/\/+$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  const estimatedInputTokens = estimateInputTokens(anthropicReq);
  const { openaiReq, resolvedModel, requestedModel } = buildOpenAiRequest(anthropicReq, provider, ctx);

  const headers = {
    'Content-Type': 'application/json',
    'Accept': openaiReq.stream ? 'text/event-stream' : 'application/json',
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
  if (typeof provider.transformHeaders === 'function') {
    provider.transformHeaders(headers, ctx);
  }

  let upstreamRes;
  try {
    upstreamRes = await fetchWithRetry(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(openaiReq),
    }, signal);
  } catch (err) {
    if (signal && signal.aborted) {
      if (onDoneLog) onDoneLog({ status: 499, model: resolvedModel, finish: 'aborted', inTok: estimatedInputTokens, outTok: 0 });
      return;
    }
    writeJson(res, 502, {
      type: 'error',
      error: {
        type: 'api_error',
        message: `Failed to reach ${provider.label} upstream: ${err && err.message ? err.message : String(err)}`,
      },
    });
    if (onDoneLog) onDoneLog({ status: 502, model: resolvedModel, finish: 'network_error', inTok: estimatedInputTokens, outTok: 0 });
    return;
  }

  if (!upstreamRes.ok) {
    const errPayload = await parseUpstreamError(upstreamRes);
    writeJson(res, upstreamRes.status, errPayload);
    if (onDoneLog) onDoneLog({ status: upstreamRes.status, model: resolvedModel, finish: 'upstream_error', inTok: estimatedInputTokens, outTok: 0 });
    return;
  }

  const includeThinking = ctx.reasoningEffort !== 'none';

  if (!openaiReq.stream) {
    let json;
    try {
      json = await upstreamRes.json();
    } catch (err) {
      writeJson(res, 502, {
        type: 'error',
        error: { type: 'api_error', message: `Invalid JSON from ${provider.label}: ${err.message}` },
      });
      if (onDoneLog) onDoneLog({ status: 502, model: resolvedModel, finish: 'bad_json', inTok: estimatedInputTokens, outTok: 0 });
      return;
    }
    const anthropicRes = translateOpenAiResponse(json, {
      requestedModel,
      reasoningField: provider.reasoningField,
      includeThinking,
      estimatedInputTokens,
    });
    writeJson(res, 200, anthropicRes);
    if (onDoneLog) {
      onDoneLog({
        status: 200,
        model: resolvedModel,
        finish: anthropicRes.stop_reason,
        inTok: anthropicRes.usage.input_tokens,
        outTok: anthropicRes.usage.output_tokens,
      });
    }
    return;
  }

  // Streaming SSE path
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();

  const translator = new AnthropicSseTranslator(res, {
    requestedModel,
    reasoningField: provider.reasoningField,
    includeThinking,
    estimatedInputTokens,
  });

  try {
    await consumeOpenAiSseStream(
      upstreamRes.body,
      (chunk) => translator.handleChunk(chunk),
      () => {
        // finalize below
      }
    );
    const summary = translator.finish();
    if (!res.writableEnded) res.end();
    if (onDoneLog) {
      onDoneLog({
        status: 200,
        model: resolvedModel,
        finish: summary.stopReason,
        inTok: summary.inputTokens,
        outTok: summary.outputTokens,
      });
    }
  } catch (err) {
    if (signal && signal.aborted) {
      if (!res.writableEnded) res.end();
      if (onDoneLog) onDoneLog({ status: 499, model: resolvedModel, finish: 'aborted', inTok: estimatedInputTokens, outTok: 0 });
      return;
    }
    translator.emitError(err && err.message ? err.message : 'Stream interrupted', 'api_error');
    if (!res.writableEnded) res.end();
    if (onDoneLog) onDoneLog({ status: 502, model: resolvedModel, finish: 'stream_error', inTok: estimatedInputTokens, outTok: 0 });
  }
}

async function probeProvider(provider, timeoutMs = 8000) {
  const start = Date.now();
  const apiKey = typeof provider.getApiKey === 'function'
    ? provider.getApiKey()
    : (process.env[provider.apiKeyEnv] || '');

  if (!apiKey && !provider.allowAnonymous) {
    return {
      ok: false,
      provider: provider.id,
      latencyMs: Date.now() - start,
      keyConfigured: false,
      error: `${provider.apiKeyEnv} is not set on the server.`,
    };
  }

  const baseUrl = (typeof provider.getBaseUrl === 'function' ? provider.getBaseUrl() : provider.baseUrl).replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      signal: ctrl.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const err = await parseUpstreamError(res);
      return {
        ok: false,
        provider: provider.id,
        latencyMs,
        keyConfigured: Boolean(apiKey),
        status: res.status,
        error: err.error.message,
      };
    }
    const json = await res.json();
    const list = Array.isArray(json && json.data) ? json.data : [];
    const sampleModels = list
      .slice(0, 12)
      .map((m) => m && m.id)
      .filter(Boolean);
    return {
      ok: true,
      provider: provider.id,
      latencyMs,
      keyConfigured: Boolean(apiKey),
      modelCount: list.length,
      sampleModels,
      hasDefaultModel: list.some((m) => m && m.id === provider.defaultModel),
    };
  } catch (err) {
    return {
      ok: false,
      provider: provider.id,
      latencyMs: Date.now() - start,
      keyConfigured: Boolean(apiKey),
      error: err && err.name === 'AbortError'
        ? `Timed out after ${timeoutMs}ms`
        : (err && err.message ? err.message : String(err)),
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  translateMessages,
  buildOpenAiRequest,
  translateOpenAiResponse,
  handleMessagesRequest,
  probeProvider,
};
