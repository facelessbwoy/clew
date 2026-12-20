'use strict';

const nvidiaProvider = require('./Nvidia');
const { getKeyInfo } = require('../key-store');

// Registry of built-in providers.
// `anthropic` bypasses /proxy/* and uses Skye Agent's native API client directly.
// Additional OpenAI-compatible adapters (e.g. Groq, Google Gemini) can be dropped
// into skye-frontend/proxy/providers/<Name>/ and registered here once verified.
const PROXY_PROVIDERS = {
  [nvidiaProvider.id]: nvidiaProvider,
};

function getProxyProvider(id) {
  const key = String(id || '').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PROXY_PROVIDERS, key)
    ? PROXY_PROVIDERS[key]
    : null;
}

function listProvidersSafe() {
  const antMem = getKeyInfo('anthropic', 'ANTHROPIC_API_KEY');
  const hasAuthToken = !antMem.keyConfigured && Boolean(process.env.ANTHROPIC_AUTH_TOKEN);
  const items = [
    {
      id: 'anthropic',
      label: 'Anthropic',
      type: 'native',
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      defaultModel: '',
      keyConfigured: antMem.keyConfigured || hasAuthToken,
      keySource: antMem.keyConfigured ? antMem.keySource : (hasAuthToken ? 'env' : 'none'),
      keyHint: antMem.keyHint,
      supportsReasoningEffort: false,
      reasoningEfforts: [],
      available: true,
    },
  ];

  for (const p of Object.values(PROXY_PROVIDERS)) {
    const kInfo = getKeyInfo(p.id, p.apiKeyEnv);
    const upstream = typeof p.getBaseUrl === 'function' ? p.getBaseUrl() : p.baseUrl;
    let upstreamHost = '';
    try {
      upstreamHost = new URL(upstream).host;
    } catch {
      upstreamHost = '';
    }
    items.push({
      id: p.id,
      label: p.label,
      type: p.type,
      apiKeyEnv: p.apiKeyEnv,
      defaultModel: p.defaultModel,
      upstreamHost,
      keyConfigured: kInfo.keyConfigured,
      keySource: kInfo.keySource,
      keyHint: kInfo.keyHint,
      supportsReasoningEffort: Boolean(p.supportsReasoningEffort),
      reasoningEfforts: Array.isArray(p.reasoningEfforts) ? p.reasoningEfforts : [],
      defaultReasoningEffort: p.defaultReasoningEffort || 'high',
      supportsVision: Boolean(p.supportsVision),
      maxTokensCap: p.maxTokensCap || 131072,
      available: true,
    });
  }

  return items;
}

module.exports = {
  PROXY_PROVIDERS,
  getProxyProvider,
  listProvidersSafe,
};
