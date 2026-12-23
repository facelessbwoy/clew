/**
 * Server-side user message enricher for /ws/stdio.
 *
 * Bypasses the 1 MB WebSocket maxPayload by letting the GUI send only tiny
 * `attachmentIds: [...]` UUIDs over WS, then reading the uploaded files from
 * disk right before writing to skye-backend's stdin:
 * - Images <= 3.75 MB raw: native Anthropic base64 `image` block (<= 5 MB base64)
 * - PDFs   <= 3 MB raw (Anthropic provider): native base64 `document` block
 * - Larger images/PDFs (up to 10 MB), non-Anthropic PDFs, and text/code files:
 *   passed as native `@<absPath>` references so skye-backend's FileReadTool handles them.
 */
'use strict';

const {
  MAX_FILES_PER_MESSAGE,
  IMAGE_TARGET_RAW_BYTES,
  PDF_INLINE_MAX_BYTES,
} = require('./policy');

function buildUserMessageLine(rawLine, { store, providerId = 'anthropic' } = {}) {
  if (!store || typeof rawLine !== 'string' || !rawLine.includes('"attachmentIds"')) {
    return rawLine;
  }

  let msg;
  try {
    msg = JSON.parse(rawLine);
  } catch {
    return rawLine;
  }

  if (!msg || msg.type !== 'user' || !Array.isArray(msg.attachmentIds) || msg.attachmentIds.length === 0) {
    return rawLine;
  }

  const ids = msg.attachmentIds
    .filter((id) => typeof id === 'string')
    .slice(0, MAX_FILES_PER_MESSAGE);
  delete msg.attachmentIds;

  const origText = typeof msg.message?.content === 'string' ? msg.message.content : '';
  const blocks = [];
  const pathRefs = [];

  for (const id of ids) {
    const found = store.readBuffer(id);
    if (!found) continue;
    const { meta, buffer } = found;

    if (meta.kind === 'image' && buffer.length <= IMAGE_TARGET_RAW_BYTES) {
      blocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: meta.mimeType,
          data: buffer.toString('base64'),
        },
      });
    } else if (
      meta.kind === 'pdf'
      && providerId === 'anthropic'
      && buffer.length <= PDF_INLINE_MAX_BYTES
    ) {
      blocks.push({
        type: 'document',
        source: {
          type: 'base64',
          media_type: 'application/pdf',
          data: buffer.toString('base64'),
        },
        title: meta.name,
      });
    } else {
      // File path reference for large images/PDFs (> threshold, <= 10 MB),
      // non-Anthropic PDFs, and all text/code files.
      pathRefs.push(meta.path);
    }
  }

  const refBlock = pathRefs.length > 0
    ? pathRefs.map((p) => `@${p}`).join('\n')
    : '';
  const combinedText = [refBlock, origText].filter((s) => Boolean(s && s.trim())).join('\n\n');

  if (blocks.length === 0) {
    if (!combinedText) {
      // Every attachment id missed the store (expired/evicted) and the message
      // had no text. Returning null silently drops the line — the turn never
      // starts and the GUI spinner runs forever. Tell the model instead.
      msg.message = {
        ...(msg.message || {}),
        role: 'user',
        content: 'The attached file could not be loaded — it may have expired. Tell the user to re-upload it.',
      };
      return JSON.stringify(msg);
    }
    msg.message = { ...(msg.message || {}), role: 'user', content: combinedText };
  } else {
    if (combinedText) blocks.push({ type: 'text', text: combinedText });
    msg.message = { ...(msg.message || {}), role: 'user', content: blocks };
  }

  return JSON.stringify(msg);
}

module.exports = { buildUserMessageLine };
