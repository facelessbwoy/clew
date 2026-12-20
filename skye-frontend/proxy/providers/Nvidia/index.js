'use strict';

const {
  DEFAULT_MODEL,
  DEFAULT_MAX_TOKENS,
  HOSTED_MAX_TOKENS_CAP,
  getBaseUrl,
  getApiKey,
  getDefaultModel,
  resolveModel,
  transformRequest,
  normalizeEffort,
} = require('./transform');

module.exports = {
  id: 'nim',
  label: 'NVIDIA NIM',
  type: 'openai-compat',
  apiKeyEnv: 'NVIDIA_API_KEY',
  get defaultModel() {
    return getDefaultModel();
  },
  fallbackModel: DEFAULT_MODEL,
  defaultMaxTokens: DEFAULT_MAX_TOKENS,
  maxTokensCap: HOSTED_MAX_TOKENS_CAP,
  supportsVision: true,
  supportsParallelTools: true,
  supportsReasoningEffort: true,
  reasoningEfforts: ['high', 'low', 'none'],
  defaultReasoningEffort: 'high',
  reasoningField: 'reasoning_content',
  echoReasoningInHistory: false,
  allowAnonymous: false,
  quirks: {
    downgradeForcedEmptyArgTool: true,
    sendChatTemplateThinking: true,
  },
  getBaseUrl,
  getApiKey,
  resolveModel,
  normalizeEffort,
  transformRequest,
};
