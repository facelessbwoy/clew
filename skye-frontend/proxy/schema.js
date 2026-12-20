'use strict';

const STRIP_SCHEMA_KEYS = new Set(['$schema', '$id', '$comment', '$anchor']);

function sanitizeJsonSchema(node) {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeJsonSchema(item));
  }
  if (!node || typeof node !== 'object') {
    return node;
  }
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (STRIP_SCHEMA_KEYS.has(key)) continue;
    out[key] = sanitizeJsonSchema(value);
  }
  return out;
}

function normalizeToolParameters(inputSchema) {
  const cleaned = sanitizeJsonSchema(inputSchema && typeof inputSchema === 'object' ? inputSchema : {});
  if (!cleaned.type) cleaned.type = 'object';
  if (cleaned.type === 'object' && (!cleaned.properties || typeof cleaned.properties !== 'object')) {
    cleaned.properties = {};
  }
  return cleaned;
}

function isEmptyArgTool(tool) {
  if (!tool) return false;
  const schema = tool.input_schema || (tool.function && tool.function.parameters) || {};
  const props = schema.properties;
  return !props || (typeof props === 'object' && Object.keys(props).length === 0);
}

function translateTools(anthropicTools) {
  if (!Array.isArray(anthropicTools) || anthropicTools.length === 0) return [];
  const out = [];
  for (const t of anthropicTools) {
    if (!t || typeof t !== 'object') continue;
    // Skip Anthropic-hosted server tools without an input_schema
    if (t.type && t.type !== 'custom' && !t.input_schema) continue;
    if (!t.name) continue;
    out.push({
      type: 'function',
      function: {
        name: String(t.name),
        ...(t.description ? { description: String(t.description) } : {}),
        parameters: normalizeToolParameters(t.input_schema),
      },
    });
  }
  return out;
}

function normalizeToolChoice(toolChoice, anthropicTools, opts = {}) {
  if (!toolChoice) return undefined;
  const downgradeEmpty = Boolean(opts.downgradeForcedEmptyArgTool);
  const tools = Array.isArray(anthropicTools) ? anthropicTools : [];

  if (typeof toolChoice === 'string') {
    if (toolChoice === 'auto' || toolChoice === 'none') return toolChoice;
    if (toolChoice === 'any') {
      if (downgradeEmpty && tools.some((t) => isEmptyArgTool(t))) {
        return 'auto';
      }
      return 'required';
    }
    return undefined;
  }

  if (typeof toolChoice !== 'object') return undefined;
  if (toolChoice.type === 'auto') return 'auto';
  if (toolChoice.type === 'none') return 'none';
  if (toolChoice.type === 'any') {
    if (downgradeEmpty && tools.some((t) => isEmptyArgTool(t))) {
      return 'auto';
    }
    return 'required';
  }
  if (toolChoice.type === 'tool' && toolChoice.name) {
    const target = tools.find((t) => t && t.name === toolChoice.name);
    if (downgradeEmpty && isEmptyArgTool(target)) {
      return 'auto';
    }
    return {
      type: 'function',
      function: { name: String(toolChoice.name) },
    };
  }
  return undefined;
}

module.exports = {
  sanitizeJsonSchema,
  normalizeToolParameters,
  isEmptyArgTool,
  translateTools,
  normalizeToolChoice,
};
