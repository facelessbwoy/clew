'use strict';

const { getRuntimeKey } = require('../../key-store');

const DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl-120b-a12b';
const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MAX_TOKENS = 16384;
const HOSTED_MAX_TOKENS_CAP = 131072;
const ALLOWED_EFFORTS = new Set(['high', 'low', 'none']);

function normalizeEffort(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (ALLOWED_EFFORTS.has(s)) return s;
  return 'high';
}

function getDefaultModel() {
  const envModel = String(process.env.NIM_DEFAULT_MODEL || '').trim();
  return envModel || DEFAULT_MODEL;
}

function getBaseUrl() {
  const envUrl = String(process.env.NIM_UPSTREAM_BASE_URL || '').trim();
  if (!envUrl) return DEFAULT_BASE_URL;
  try {
    const parsed = new URL(envUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return DEFAULT_BASE_URL;
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_BASE_URL;
  }
}

function getApiKey() {
  return getRuntimeKey('nim') || String(process.env.NVIDIA_API_KEY || '').trim();
}

function resolveModel(requestedModel, ctx = {}) {
  if (ctx.overrideModel) return ctx.overrideModel;
  const req = String(requestedModel || '').trim();
  const fallback = getDefaultModel();
  if (!req || req === 'default') return fallback;
  // Map Anthropic model aliases / Claude IDs that Claude Code sends internally
  if (/^(haiku|sonnet|opus)$/i.test(req) || /^claude-/i.test(req)) {
    return fallback;
  }
  return req;
}

function transformRequest(openaiReq, _anthropicReq, ctx = {}) {
  const effort = normalizeEffort(ctx.reasoningEffort);

  // Clamp completion budget to the hosted NVIDIA NIM cap (131,072 tokens)
  const requestedMax = Number(openaiReq.max_tokens);
  if (!Number.isFinite(requestedMax) || requestedMax <= 0) {
    openaiReq.max_tokens = DEFAULT_MAX_TOKENS;
  } else {
    openaiReq.max_tokens = Math.min(Math.floor(requestedMax), HOSTED_MAX_TOKENS_CAP);
  }

  // Apply Nemotron 3.5 Super VL reasoning controls cleanly
  if (effort === 'none') {
    openaiReq.reasoning_effort = 'none';
    openaiReq.chat_template_kwargs = { enable_thinking: false };
  } else if (effort === 'low') {
    openaiReq.reasoning_effort = 'low';
    openaiReq.chat_template_kwargs = { enable_thinking: true, medium_effort: true };
  } else {
    openaiReq.reasoning_effort = 'high';
    openaiReq.chat_template_kwargs = { enable_thinking: true };
  }

  // Avoid passing unsupported temperature + top_p conflict when both omitted
  if (openaiReq.temperature === undefined && openaiReq.top_p === undefined) {
    openaiReq.temperature = 1;
    openaiReq.top_p = 0.95;
  }

  // Note: NVIDIA hosted NIM may return `model: "private/nvidia/nemotron-3.5-super-120b-a12b"`
  // without `-vl`. We deliberately never validate strict equality against the echoed model.
  return openaiReq;
}

module.exports = {
  DEFAULT_MODEL,
  DEFAULT_BASE_URL,
  DEFAULT_MAX_TOKENS,
  HOSTED_MAX_TOKENS_CAP,
  ALLOWED_EFFORTS,
  normalizeEffort,
  getDefaultModel,
  getBaseUrl,
  getApiKey,
  resolveModel,
  transformRequest,
};
