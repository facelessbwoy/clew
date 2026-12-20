'use strict';

function estimateTextTokens(text) {
  if (!text) return 0;
  const s = typeof text === 'string' ? text : JSON.stringify(text);
  if (!s) return 0;
  return Math.max(1, Math.ceil(s.length / 3.8));
}

function estimateBlockTokens(block) {
  if (!block) return 0;
  if (typeof block === 'string') return estimateTextTokens(block);
  if (block.type === 'text') return estimateTextTokens(block.text || '');
  if (block.type === 'thinking') return estimateTextTokens(block.thinking || '');
  if (block.type === 'image') return 1024;
  if (block.type === 'tool_use') {
    return estimateTextTokens(block.name || '') + estimateTextTokens(block.input || {}) + 8;
  }
  if (block.type === 'tool_result') {
    if (typeof block.content === 'string') return estimateTextTokens(block.content) + 6;
    if (Array.isArray(block.content)) {
      return block.content.reduce((sum, item) => sum + estimateBlockTokens(item), 6);
    }
    return 6;
  }
  return estimateTextTokens(block);
}

function estimateInputTokens(body) {
  let total = 3; // base framing overhead
  if (!body || typeof body !== 'object') return total;

  if (typeof body.system === 'string') {
    total += estimateTextTokens(body.system) + 4;
  } else if (Array.isArray(body.system)) {
    for (const block of body.system) {
      total += estimateBlockTokens(block);
    }
    total += 4;
  }

  if (Array.isArray(body.messages)) {
    for (const msg of body.messages) {
      total += 4;
      if (typeof msg.content === 'string') {
        total += estimateTextTokens(msg.content);
      } else if (Array.isArray(msg.content)) {
        for (const block of msg.content) {
          total += estimateBlockTokens(block);
        }
      }
    }
  }

  if (Array.isArray(body.tools) && body.tools.length > 0) {
    total += estimateTextTokens(body.tools) + 8;
  }

  return Math.max(1, total);
}

module.exports = {
  estimateTextTokens,
  estimateBlockTokens,
  estimateInputTokens,
};
