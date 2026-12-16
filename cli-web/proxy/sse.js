'use strict';

const crypto = require('crypto');
const { estimateTextTokens } = require('./tokens');

function mapStopReason(finishReason, hasToolCalls) {
  if (finishReason === 'tool_calls' || (hasToolCalls && (!finishReason || finishReason === 'stop'))) {
    return 'tool_use';
  }
  if (finishReason === 'length') return 'max_tokens';
  if (finishReason === 'content_filter') return 'stop_sequence';
  if (finishReason === 'stop') return 'end_turn';
  return hasToolCalls ? 'tool_use' : 'end_turn';
}

function makeMessageId() {
  return `msg_${crypto.randomBytes(12).toString('hex')}`;
}

function makeToolCallId(index) {
  return `call_${crypto.randomBytes(8).toString('hex')}_${index}`;
}

function writeSseEvent(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

class AnthropicSseTranslator {
  constructor(res, opts = {}) {
    this.res = res;
    this.messageId = makeMessageId();
    this.requestedModel = opts.requestedModel || opts.model || 'unknown';
    this.reasoningField = opts.reasoningField || 'reasoning_content';
    this.includeThinking = opts.includeThinking !== false;
    this.estimatedInputTokens = Math.max(1, Number(opts.estimatedInputTokens || 1));

    this.started = false;
    this.finished = false;
    this.nextBlockIndex = 0;
    this.openBlock = null; // { index, type: 'thinking'|'text'|'tool_use', tcIndex? }
    this.toolBlocks = new Map(); // tcIndex -> { id, name, argsBuffer, opened, closed, blockIndex }
    this.hasToolCalls = false;
    this.finishReason = null;
    this.outputTextChars = 0;
    this.usage = null;
  }

  ensureStarted() {
    if (this.started) return;
    this.started = true;
    writeSseEvent(this.res, 'message_start', {
      type: 'message_start',
      message: {
        id: this.messageId,
        type: 'message',
        role: 'assistant',
        model: this.requestedModel,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: {
          input_tokens: this.estimatedInputTokens,
          output_tokens: 1,
        },
      },
    });
  }

  closeOpenBlock() {
    if (!this.openBlock) return;
    const block = this.openBlock;
    this.openBlock = null;
    if (block.type === 'thinking') {
      writeSseEvent(this.res, 'content_block_delta', {
        type: 'content_block_delta',
        index: block.index,
        delta: { type: 'signature_delta', signature: `nim_sig_${this.messageId}` },
      });
    } else if (block.type === 'tool_use' && block.tcIndex !== undefined) {
      const state = this.toolBlocks.get(block.tcIndex);
      if (state) state.closed = true;
    }
    writeSseEvent(this.res, 'content_block_stop', {
      type: 'content_block_stop',
      index: block.index,
    });
  }

  emitThinking(deltaText) {
    if (!deltaText || !this.includeThinking) return;
    this.ensureStarted();
    this.outputTextChars += deltaText.length;
    if (!this.openBlock || this.openBlock.type !== 'thinking') {
      this.closeOpenBlock();
      const index = this.nextBlockIndex++;
      this.openBlock = { index, type: 'thinking' };
      writeSseEvent(this.res, 'content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'thinking', thinking: '' },
      });
    }
    writeSseEvent(this.res, 'content_block_delta', {
      type: 'content_block_delta',
      index: this.openBlock.index,
      delta: { type: 'thinking_delta', thinking: deltaText },
    });
  }

  emitText(deltaText) {
    if (deltaText === undefined || deltaText === null || deltaText === '') return;
    this.ensureStarted();
    this.outputTextChars += deltaText.length;
    if (!this.openBlock || this.openBlock.type !== 'text') {
      this.closeOpenBlock();
      const index = this.nextBlockIndex++;
      this.openBlock = { index, type: 'text' };
      writeSseEvent(this.res, 'content_block_start', {
        type: 'content_block_start',
        index,
        content_block: { type: 'text', text: '' },
      });
    }
    writeSseEvent(this.res, 'content_block_delta', {
      type: 'content_block_delta',
      index: this.openBlock.index,
      delta: { type: 'text_delta', text: deltaText },
    });
  }

  handleToolCallDelta(tc) {
    if (!tc || typeof tc !== 'object') return;
    this.ensureStarted();
    this.hasToolCalls = true;
    const tcIndex = Number.isInteger(tc.index) ? tc.index : 0;

    let state = this.toolBlocks.get(tcIndex);
    if (!state) {
      state = {
        id: tc.id || makeToolCallId(tcIndex),
        name: (tc.function && tc.function.name) || '',
        argsBuffer: '',
        opened: false,
        closed: false,
        blockIndex: -1,
      };
      this.toolBlocks.set(tcIndex, state);
    } else {
      if (tc.id && !state.opened) state.id = tc.id;
      if (tc.function && tc.function.name && !state.opened) state.name += tc.function.name;
    }

    const argChunk = tc.function && typeof tc.function.arguments === 'string'
      ? tc.function.arguments
      : '';
    if (argChunk) {
      this.outputTextChars += argChunk.length;
    }

    // Open block immediately once we have a name (or buffer args until name arrives)
    if (!state.opened) {
      if (argChunk) state.argsBuffer += argChunk;
      if (state.name && (!this.openBlock || (this.openBlock.type !== 'tool_use' || this.openBlock.tcIndex === tcIndex))) {
        this.openToolBlock(tcIndex, state);
      }
      return;
    }

    // Already open & active block -> stream fragment straight out
    if (this.openBlock && this.openBlock.type === 'tool_use' && this.openBlock.tcIndex === tcIndex) {
      if (argChunk) {
        writeSseEvent(this.res, 'content_block_delta', {
          type: 'content_block_delta',
          index: state.blockIndex,
          delta: { type: 'input_json_delta', partial_json: argChunk },
        });
      }
      return;
    }

    // Interleaved fragment for a non-active tool block -> buffer cleanly until flush
    if (argChunk) state.argsBuffer += argChunk;
  }

  openToolBlock(tcIndex, state) {
    if (state.opened) return;
    this.closeOpenBlock();
    const index = this.nextBlockIndex++;
    state.opened = true;
    state.blockIndex = index;
    this.openBlock = { index, type: 'tool_use', tcIndex };
    writeSseEvent(this.res, 'content_block_start', {
      type: 'content_block_start',
      index,
      content_block: {
        type: 'tool_use',
        id: state.id || makeToolCallId(tcIndex),
        name: state.name || 'tool',
        input: {},
      },
    });
    if (state.argsBuffer) {
      const pending = state.argsBuffer;
      state.argsBuffer = '';
      writeSseEvent(this.res, 'content_block_delta', {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: pending },
      });
    }
  }

  flushPendingToolBlocks() {
    const ordered = [...this.toolBlocks.entries()].sort((a, b) => a[0] - b[0]);
    for (const [tcIndex, state] of ordered) {
      if (!state.opened) {
        this.openToolBlock(tcIndex, state);
      } else if (state.argsBuffer) {
        if (this.openBlock && this.openBlock.type === 'tool_use' && this.openBlock.tcIndex === tcIndex) {
          const pending = state.argsBuffer;
          state.argsBuffer = '';
          writeSseEvent(this.res, 'content_block_delta', {
            type: 'content_block_delta',
            index: state.blockIndex,
            delta: { type: 'input_json_delta', partial_json: pending },
          });
        } else {
          // Rare interleaved reopen not allowed in Anthropic SSE; emit fresh buffered block only if never closed
          state.argsBuffer = '';
        }
      }
      if (this.openBlock && this.openBlock.type === 'tool_use' && this.openBlock.tcIndex === tcIndex) {
        this.closeOpenBlock();
      }
    }
  }

  handleChunk(chunk) {
    if (!chunk || typeof chunk !== 'object' || this.finished) return;

    if (chunk.error) {
      this.emitError(chunk.error.message || 'Upstream streaming error', chunk.error.type || 'api_error');
      return;
    }

    if (chunk.usage && typeof chunk.usage === 'object') {
      this.usage = chunk.usage;
    }

    const choice = Array.isArray(chunk.choices) && chunk.choices[0];
    if (!choice) return;

    const delta = choice.delta || {};
    const reasoning = delta[this.reasoningField] ?? delta.reasoning_content ?? delta.reasoning;
    if (typeof reasoning === 'string' && reasoning.length > 0) {
      this.emitThinking(reasoning);
    }

    if (typeof delta.content === 'string' && delta.content.length > 0) {
      this.emitText(delta.content);
    }

    if (Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0) {
      for (const tc of delta.tool_calls) {
        this.handleToolCallDelta(tc);
      }
    }

    if (choice.finish_reason) {
      this.finishReason = choice.finish_reason;
    }
  }

  emitError(message, errorType = 'api_error') {
    if (this.finished) return;
    this.finished = true;
    writeSseEvent(this.res, 'error', {
      type: 'error',
      error: { type: errorType, message: String(message || 'Upstream error') },
    });
  }

  finish() {
    if (this.finished) return { stopReason: 'end_turn', inputTokens: this.estimatedInputTokens, outputTokens: 0 };
    this.finished = true;
    this.ensureStarted();
    this.closeOpenBlock();
    this.flushPendingToolBlocks();

    const stopReason = mapStopReason(this.finishReason, this.hasToolCalls);
    const inputTokens = this.usage && Number.isFinite(this.usage.prompt_tokens)
      ? this.usage.prompt_tokens
      : this.estimatedInputTokens;
    const outputTokens = this.usage && Number.isFinite(this.usage.completion_tokens)
      ? this.usage.completion_tokens
      : Math.max(1, estimateTextTokens('x'.repeat(this.outputTextChars)));

    writeSseEvent(this.res, 'message_delta', {
      type: 'message_delta',
      delta: {
        stop_reason: stopReason,
        stop_sequence: null,
      },
      usage: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
      },
    });
    writeSseEvent(this.res, 'message_stop', { type: 'message_stop' });

    return { stopReason, inputTokens, outputTokens };
  }
}

async function consumeOpenAiSseStream(webStream, onChunk, onDone) {
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  const reader = webStream.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIdx;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
        buffer = buffer.slice(newlineIdx + 1);
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') {
          if (onDone) onDone();
          return;
        }
        try {
          onChunk(JSON.parse(payload));
        } catch {
          // Ignore malformed keepalive fragments
        }
      }
    }
    buffer += decoder.decode();
    const trailing = buffer.trim();
    if (trailing && trailing.startsWith('data:')) {
      const payload = trailing.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try {
          onChunk(JSON.parse(payload));
        } catch {
          // ignore
        }
      }
    }
    if (onDone) onDone();
  } finally {
    try { reader.releaseLock(); } catch {}
  }
}

module.exports = {
  mapStopReason,
  makeMessageId,
  writeSseEvent,
  AnthropicSseTranslator,
  consumeOpenAiSseStream,
};
