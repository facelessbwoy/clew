/**
 * Maps raw Claude Code `--output-format stream-json --include-partial-messages`
 * events (plus /ws/stdio server messages) into structured GUI store mutations.
 * Tracks turn duration (`Worked for Xs`) and thinking duration (`Thought for Xs`).
 */
import { pickSpinnerVerb } from '../components/spinner-verbs.js';

const BUDDY_QUIPS = {
  write: 'Fresh file! Shiny.',
  edit: 'Nice diff!',
  bash: 'Shell obeyed.',
  read: 'Found the lore.',
  error: 'Oof. Check that err.',
  done: 'Clean turn.',
  thinking: 'Hmm, thinking…',
};

function stringifyResultContent(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return content == null ? '' : JSON.stringify(content, null, 2);
  return content
    .map((part) => {
      if (typeof part === 'string') return part;
      if (part && part.type === 'text') return String(part.text || '');
      return JSON.stringify(part, null, 2);
    })
    .join('\n');
}

function safeParseJson(raw) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function createEventMapper(store, { onTurnComplete, onAutoApprove, getPermissionMode } = {}) {
  let lastToolKind = 'done';

  function resolveDisplayPermissionMode(reportedMode, fallbackMode) {
    const active = typeof getPermissionMode === 'function' ? getPermissionMode() : '';
    if (active === 'auto' && (!reportedMode || reportedMode === 'acceptEdits' || reportedMode === 'auto')) {
      return 'auto';
    }
    return reportedMode || fallbackMode;
  }

  function setBuddyQuip(quip) {
    store.update((s) => ({ ...s, buddy: { ...s.buddy, quip } }));
  }

  function updateBlock(itemId, blockId, fn) {
    store.mutateItem(itemId, (item) => ({
      ...item,
      blocks: item.blocks.map((b) => (b.id === blockId ? fn(b) : b)),
    }));
  }

  function handleStreamEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'message_start') {
      store.ensureActiveAssistant();
      if (!store.getState().thinkingVerb) {
        store.update((s) => ({ ...s, thinkingVerb: pickSpinnerVerb() }));
      }
      return;
    }

    if (ev.type === 'content_block_start') {
      // Start total work timer only when the LLM actually begins streaming or invoking tools.
      const asst = store.ensureActiveAssistant({ startWork: true });
      const cb = ev.content_block || {};
      const blockId = store.makeId(cb.type || 'blk');
      let block;
      if (cb.type === 'thinking') {
        block = {
          id: blockId,
          type: 'thinking',
          text: cb.thinking || '',
          startedAt: Date.now(),
          durationMs: 0,
          streaming: true,
          open: true,
        };
        setBuddyQuip(BUDDY_QUIPS.thinking);
      } else if (cb.type === 'tool_use') {
        block = {
          id: blockId,
          type: 'tool_use',
          toolUseId: cb.id || blockId,
          name: cb.name || 'Tool',
          inputRaw: '',
          input: cb.input && Object.keys(cb.input).length ? cb.input : null,
          status: 'running',
          resultText: '',
          isError: false,
          open: false,
        };
        if (cb.name === 'Write' || cb.name === 'NotebookEdit') lastToolKind = 'write';
        else if (cb.name === 'Edit') lastToolKind = 'edit';
        else if (cb.name === 'Bash') lastToolKind = 'bash';
        else if (cb.name === 'Read' || cb.name === 'Grep' || cb.name === 'Glob') lastToolKind = 'read';
      } else {
        block = { id: blockId, type: 'text', text: cb.text || '', streaming: true };
      }

      store.update((s) => {
        const idx = s.items.findIndex((it) => it.id === asst.id);
        if (idx === -1) return s;
        const items = s.items.slice();
        items[idx] = { ...items[idx], blocks: [...items[idx].blocks, block] };
        const toolIndex = block.type === 'tool_use'
          ? { ...s.toolIndex, [block.toolUseId]: { itemId: asst.id, blockId } }
          : s.toolIndex;
        return {
          ...s,
          items,
          activeStreamBlocks: { ...s.activeStreamBlocks, [ev.index]: blockId },
          toolIndex,
        };
      });
      return;
    }

    if (ev.type === 'content_block_delta') {
      const s = store.getState();
      if (!s.activeTurnStartedAt) {
        store.update((cur) => ({ ...cur, activeTurnStartedAt: cur.activeTurnStartedAt || Date.now() }));
      }
      const itemId = s.activeAssistantId;
      const blockId = s.activeStreamBlocks[ev.index];
      if (!itemId || !blockId) return;
      const delta = ev.delta || {};
      if (delta.type === 'text_delta' && delta.text) {
        updateBlock(itemId, blockId, (b) => ({ ...b, text: b.text + delta.text }));
      } else if (delta.type === 'thinking_delta' && delta.thinking) {
        updateBlock(itemId, blockId, (b) => ({ ...b, text: b.text + delta.thinking }));
      } else if (delta.type === 'input_json_delta' && delta.partial_json) {
        updateBlock(itemId, blockId, (b) => ({ ...b, inputRaw: b.inputRaw + delta.partial_json }));
      }
      return;
    }

    if (ev.type === 'content_block_stop') {
      const s = store.getState();
      const itemId = s.activeAssistantId;
      const blockId = s.activeStreamBlocks[ev.index];
      if (!itemId || !blockId) return;
      updateBlock(itemId, blockId, (b) => {
        if (b.type === 'thinking') {
          const durationMs = b.startedAt ? Math.max(0, Date.now() - b.startedAt) : 0;
          return { ...b, streaming: false, open: false, durationMs };
        }
        if (b.type === 'tool_use') {
          const parsed = b.input || safeParseJson(b.inputRaw);
          return { ...b, input: parsed };
        }
        return { ...b, streaming: false };
      });
    }
  }

  function handleAssistantSnapshot(obj) {
    const content = obj.message && Array.isArray(obj.message.content) ? obj.message.content : [];
    const hasWorkOrText = content.some((cb) => cb && (cb.type === 'tool_use' || (cb.type === 'text' && cb.text)));
    const asst = store.ensureActiveAssistant({ startWork: hasWorkOrText });
    for (const cb of content) {
      if (!cb || !cb.type) continue;
      if (cb.type === 'tool_use' && cb.id) {
        const ref = store.getState().toolIndex[cb.id];
        if (ref) {
          updateBlock(ref.itemId, ref.blockId, (b) => ({
            ...b,
            name: cb.name || b.name,
            input: cb.input ?? b.input,
          }));
        } else {
          const blockId = store.makeId('tool');
          store.update((s) => {
            const idx = s.items.findIndex((it) => it.id === asst.id);
            if (idx === -1) return s;
            const items = s.items.slice();
            items[idx] = {
              ...items[idx],
              blocks: [...items[idx].blocks, {
                id: blockId,
                type: 'tool_use',
                toolUseId: cb.id,
                name: cb.name || 'Tool',
                inputRaw: '',
                input: cb.input ?? null,
                status: 'running',
                resultText: '',
                isError: false,
                open: false,
              }],
            };
            return {
              ...s,
              items,
              toolIndex: { ...s.toolIndex, [cb.id]: { itemId: asst.id, blockId } },
            };
          });
        }
      } else if (cb.type === 'text' && cb.text) {
        const cur = store.getState().items.find((it) => it.id === asst.id);
        const hasText = cur && cur.blocks.some((b) => b.type === 'text' && b.text.length > 0);
        if (!hasText) {
          store.mutateItem(asst.id, (it) => ({
            ...it,
            blocks: [...it.blocks, { id: store.makeId('txt'), type: 'text', text: cb.text, streaming: false }],
          }));
        }
      }
    }
  }

  function handleUserMessage(obj) {
    const content = obj.message && Array.isArray(obj.message.content) ? obj.message.content : [];
    for (const block of content) {
      if (!block || block.type !== 'tool_result') continue;
      const ref = store.getState().toolIndex[block.tool_use_id];
      const text = stringifyResultContent(block.content);
      const isErr = Boolean(block.is_error);
      if (isErr) lastToolKind = 'error';
      if (ref) {
        updateBlock(ref.itemId, ref.blockId, (b) => ({
          ...b,
          status: isErr ? 'err' : 'ok',
          isError: isErr,
          resultText: text,
          open: isErr ? true : b.open,
        }));
      }
    }
  }

  function handleResult(obj) {
    const s = store.getState();
    const asstId = s.activeAssistantId;
    const isError = Boolean(obj.is_error || obj.subtype === 'error');
    const inTok = obj.usage?.input_tokens || 0;
    const outTok = obj.usage?.output_tokens || 0;
    const costUsd = Number(obj.total_cost_usd || 0);
    const durationMs = Number(obj.duration_ms || 0);
    const wallMs = s.activeTurnStartedAt ? Math.max(0, Date.now() - s.activeTurnStartedAt) : 0;
    // Prefer elapsed time since the LLM began streaming/calling tools over CLI spawn overhead.
    const workedMs = wallMs || durationMs;

    if (asstId) {
      store.mutateItem(asstId, (it) => {
        const hasToolError = it.blocks.some((b) => b.type === 'tool_use' && b.isError);
        return {
          ...it,
          workedMs,
          workedOpen: hasToolError,
          blocks: it.blocks.map((b) => ({ ...b, streaming: false })),
          footer: {
            durationMs: workedMs,
            costUsd,
            inTok,
            outTok,
            isError,
            summary: isError ? String(obj.result || obj.subtype || 'Turn failed') : '',
          },
        };
      });
    } else if (isError && obj.result) {
      store.pushItem({ kind: 'notice', level: 'error', text: String(obj.result) });
    }

    store.update((cur) => ({
      ...cur,
      busy: false,
      activeAssistantId: null,
      activeTurnStartedAt: 0,
      thinkingVerb: '',
      activeStreamBlocks: {},
      usage: {
        turns: cur.usage.turns + 1,
        inputTokens: cur.usage.inputTokens + inTok,
        outputTokens: cur.usage.outputTokens + outTok,
        totalCostUsd: cur.usage.totalCostUsd + costUsd,
        lastDurationMs: workedMs,
      },
      buddy: {
        ...cur.buddy,
        quip: isError ? BUDDY_QUIPS.error : (BUDDY_QUIPS[lastToolKind] || BUDDY_QUIPS.done),
      },
    }));
    lastToolKind = 'done';
    if (onTurnComplete) onTurnComplete({ isError });
  }

  function handleCliEvent(obj) {
    if (!obj || typeof obj !== 'object') return;
    if (obj.type === 'system' && obj.subtype === 'init') {
      store.update((s) => ({
        ...s,
        session: {
          ...s.session,
          sessionId: obj.session_id || s.session.sessionId,
          model: obj.model || s.session.model,
          cwd: obj.cwd || s.session.cwd,
          permissionMode: resolveDisplayPermissionMode(obj.permissionMode, s.session.permissionMode),
          tools: Array.isArray(obj.tools) ? obj.tools : s.session.tools,
        },
      }));
      return;
    }
    if (obj.type === 'stream_event') {
      handleStreamEvent(obj.event);
      return;
    }
    if (obj.type === 'assistant') {
      handleAssistantSnapshot(obj);
      return;
    }
    if (obj.type === 'user') {
      handleUserMessage(obj);
      return;
    }
    if (obj.type === 'control_request' && obj.request?.subtype === 'can_use_tool') {
      const req = obj.request;
      const activeMode = typeof getPermissionMode === 'function' ? getPermissionMode() : '';
      if (
        activeMode === 'auto'
        && req.tool_name !== 'AskUserQuestion'
        && typeof onAutoApprove === 'function'
      ) {
        onAutoApprove(obj.request_id, {
          behavior: 'allow',
          updatedInput: req.input || {},
        });
        return;
      }
      store.pushItem({
        kind: 'permission',
        requestId: obj.request_id,
        toolUseId: req.tool_use_id || '',
        toolName: req.tool_name || 'Tool',
        title: req.title || '',
        displayName: req.display_name || '',
        description: req.description || '',
        decisionReason: req.decision_reason || '',
        blockedPath: req.blocked_path || '',
        suggestions: Array.isArray(req.permission_suggestions) ? req.permission_suggestions : [],
        input: req.input || {},
        resolution: null,
      });
      return;
    }
    if (obj.type === 'result') {
      handleResult(obj);
    }
  }

  return {
    handleServerMessage(rawText) {
      const msg = safeParseJson(rawText);
      if (!msg || !msg.type) return;
      if (msg.type === 'pong' || msg.type === 'heartbeat') return;
      if (msg.type === 'meta') {
        store.update((s) => ({
          ...s,
          connection: 'live',
          session: {
            ...s.session,
            provider: msg.provider || s.session.provider,
            reasoningEffort: msg.reasoningEffort || s.session.reasoningEffort,
            permissionMode: resolveDisplayPermissionMode(msg.permissionMode, s.session.permissionMode),
            model: msg.model || s.session.model,
            cwd: msg.cwd || s.session.cwd,
            hasApiKey: Boolean(msg.hasApiKey),
          },
        }));
      } else if (msg.type === 'stdout' && msg.data) {
        const parsed = safeParseJson(msg.data);
        if (parsed) handleCliEvent(parsed);
        else store.pushItem({ kind: 'notice', level: 'info', text: String(msg.data) });
      } else if (msg.type === 'stderr' && msg.data) {
        const text = String(msg.data).trim();
        if (text) store.pushItem({ kind: 'notice', level: 'warn', text });
      } else if (msg.type === 'error') {
        store.update((s) => ({ ...s, busy: false, thinkingVerb: '', connection: 'error' }));
        store.pushItem({ kind: 'notice', level: 'error', text: String(msg.message || 'Unknown error') });
      } else if (msg.type === 'exit') {
        store.update((s) => ({
          ...s,
          busy: false,
          activeAssistantId: null,
          activeTurnStartedAt: 0,
          thinkingVerb: '',
          activeStreamBlocks: {},
          connection: 'closed',
        }));
        store.pushItem({
          kind: 'notice',
          level: 'info',
          text: `[CLI exited: code=${msg.code}${msg.signal ? ` signal=${msg.signal}` : ''}]`,
        });
      }
    },
  };
}
