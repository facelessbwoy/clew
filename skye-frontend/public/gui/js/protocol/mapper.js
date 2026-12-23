/**
 * Maps raw Skye Agent `--output-format stream-json --include-partial-messages`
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
  interrupted: 'Paused cleanly.',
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

/** Safe, schema-valid replies for non-permission control requests. */
function defaultControlResponse(subtype) {
  if (subtype === 'elicitation') return { action: 'cancel' };
  if (subtype === 'hook_callback') return {};
  if (subtype === 'mcp_message') return { mcp_response: null };
  return {};
}

export function createEventMapper(store, { onTurnComplete, onAutoApprove, getPermissionMode, onPermissionRequest, onControlResponse } = {}) {
  let lastToolKind = 'done';
  let interruptRequested = false;
  let sawInterruptMarker = false;
  // Maps child tool_use_id -> { parentToolUseId, subBlockId } so subagent tool_result
  // events land inside the owning Agent card instead of polluting the main turn.
  const subToolIndex = new Map();
  // Maps parentToolUseId -> Map<blockIndex, subBlockId> for live token-by-token
  // streaming inside Agent cards via stream_event with parent_tool_use_id.
  const subStreamBlocks = new Map();

  function getSubStreamMap(parentId) {
    let map = subStreamBlocks.get(parentId);
    if (!map) {
      map = new Map();
      subStreamBlocks.set(parentId, map);
    }
    return map;
  }

  function handleSubagentStreamEvent(obj) {
    const parentId = obj.parent_tool_use_id;
    const ev = obj.event;
    if (!parentId || !ev || !ev.type) return false;
    const ref = store.getState().toolIndex[parentId];
    if (!ref) return false;

    if (ev.type === 'message_start') {
      subStreamBlocks.set(parentId, new Map());
      const now = Date.now();
      updateBlock(ref.itemId, ref.blockId, (b) => ({
        ...b,
        subStartedAt: b.subStartedAt || now,
        subLastEventAt: now,
        subBlocks: Array.isArray(b.subBlocks) ? b.subBlocks : [],
      }));
      return true;
    }

    if (ev.type === 'content_block_start') {
      const cb = ev.content_block || {};
      const subBlockId = store.makeId(cb.type === 'thinking' ? 'sthink' : cb.type === 'tool_use' ? 'stool' : 'stxt');
      let block;
      if (cb.type === 'thinking') {
        block = {
          id: subBlockId,
          type: 'thinking',
          text: cb.thinking || '',
          startedAt: Date.now(),
          durationMs: 0,
          streaming: true,
          open: true,
        };
      } else if (cb.type === 'tool_use') {
        block = {
          id: subBlockId,
          type: 'tool_use',
          toolUseId: cb.id || subBlockId,
          name: cb.name || 'Tool',
          inputRaw: '',
          input: cb.input && Object.keys(cb.input).length ? cb.input : null,
          status: 'running',
          resultText: '',
          isError: false,
          open: false,
        };
        subToolIndex.set(block.toolUseId, { parentToolUseId: parentId, subBlockId });
      } else {
        block = {
          id: subBlockId,
          type: 'text',
          text: cb.text || '',
          streaming: true,
        };
      }
      getSubStreamMap(parentId).set(ev.index, subBlockId);
      const now = Date.now();
      updateBlock(ref.itemId, ref.blockId, (parent) => ({
        ...parent,
        subStartedAt: parent.subStartedAt || now,
        subLastEventAt: now,
        subBlocks: [...(Array.isArray(parent.subBlocks) ? parent.subBlocks : []), block],
      }));
      return true;
    }

    if (ev.type === 'content_block_delta') {
      const subBlockId = getSubStreamMap(parentId).get(ev.index);
      if (!subBlockId) return true;
      const delta = ev.delta || {};
      const now = Date.now();
      updateBlock(ref.itemId, ref.blockId, (parent) => {
        const nextSub = Array.isArray(parent.subBlocks) ? parent.subBlocks.slice() : [];
        const idx = nextSub.findIndex((sb) => sb.id === subBlockId);
        if (idx === -1) return parent;
        const cur = nextSub[idx];
        if (delta.type === 'text_delta' && delta.text) {
          nextSub[idx] = { ...cur, text: cur.text + delta.text };
        } else if (delta.type === 'thinking_delta' && delta.thinking) {
          nextSub[idx] = { ...cur, text: cur.text + delta.thinking };
        } else if (delta.type === 'input_json_delta' && delta.partial_json) {
          nextSub[idx] = { ...cur, inputRaw: (cur.inputRaw || '') + delta.partial_json };
        } else {
          return parent;
        }
        return { ...parent, subLastEventAt: now, subBlocks: nextSub };
      });
      return true;
    }

    if (ev.type === 'content_block_stop') {
      const subBlockId = getSubStreamMap(parentId).get(ev.index);
      if (!subBlockId) return true;
      const now = Date.now();
      updateBlock(ref.itemId, ref.blockId, (parent) => {
        const nextSub = Array.isArray(parent.subBlocks) ? parent.subBlocks.slice() : [];
        const idx = nextSub.findIndex((sb) => sb.id === subBlockId);
        if (idx === -1) return parent;
        const cur = nextSub[idx];
        if (cur.type === 'thinking') {
          const durationMs = cur.startedAt ? Math.max(0, now - cur.startedAt) : 0;
          nextSub[idx] = { ...cur, streaming: false, open: false, durationMs };
        } else if (cur.type === 'tool_use') {
          nextSub[idx] = { ...cur, input: cur.input || safeParseJson(cur.inputRaw) };
        } else {
          nextSub[idx] = { ...cur, streaming: false };
        }
        return { ...parent, subLastEventAt: now, subBlocks: nextSub };
      });
      return true;
    }

    return true;
  }

  function isAgentName(name) {
    return name === 'Agent' || name === 'Task';
  }

  function handleSubagentSystemEvent(obj) {
    const toolUseId = obj.tool_use_id;
    if (!toolUseId) return;
    const ref = store.getState().toolIndex[toolUseId];
    if (!ref) return;
    if (obj.subtype === 'task_started') {
      updateBlock(ref.itemId, ref.blockId, (b) => ({
        ...b,
        subStartedAt: b.subStartedAt || Date.now(),
        subDescription: obj.description || b.subDescription || '',
        subType: obj.task_type || b.subType || '',
        subPrompt: obj.prompt || b.subPrompt || '',
      }));
    } else if (obj.subtype === 'task_progress') {
      const now = Date.now();
      updateBlock(ref.itemId, ref.blockId, (b) => ({
        ...b,
        subStartedAt: b.subStartedAt || now,
        subLastEventAt: now,
        subProgress: {
          description: obj.description || '',
          summary: obj.summary || '',
          lastToolName: obj.last_tool_name || '',
          usage: obj.usage || null,
        },
      }));
    } else if (obj.subtype === 'task_notification') {
      const failed = obj.status === 'failed' || obj.status === 'stopped';
      updateBlock(ref.itemId, ref.blockId, (b) => ({
        ...b,
        subEndedAt: Date.now(),
        status: b.status === 'running' ? (failed ? 'err' : 'ok') : b.status,
        isError: b.isError || failed,
        subProgress: {
          ...(b.subProgress || {}),
          summary: obj.summary || b.subProgress?.summary || '',
          usage: obj.usage || b.subProgress?.usage || null,
        },
      }));
    }
  }

  function handleSubagentAssistantSnapshot(obj) {
    const parentId = obj.parent_tool_use_id;
    const ref = store.getState().toolIndex[parentId];
    if (!ref) return false;
    const content = obj.message && Array.isArray(obj.message.content) ? obj.message.content : [];
    if (!content.length) return true;
    const msgUuid = obj.uuid || '';

    updateBlock(ref.itemId, ref.blockId, (parent) => {
      const nextSub = Array.isArray(parent.subBlocks) ? parent.subBlocks.slice() : [];
      for (const cb of content) {
        if (!cb || !cb.type) continue;
        if (cb.type === 'tool_use' && cb.id) {
          const existingIdx = nextSub.findIndex((sb) => sb.type === 'tool_use' && sb.toolUseId === cb.id);
          if (existingIdx !== -1) {
            nextSub[existingIdx] = {
              ...nextSub[existingIdx],
              name: cb.name || nextSub[existingIdx].name,
              input: cb.input ?? nextSub[existingIdx].input,
            };
          } else {
            const subBlockId = store.makeId('stool');
            nextSub.push({
              id: subBlockId,
              type: 'tool_use',
              toolUseId: cb.id,
              name: cb.name || 'Tool',
              inputRaw: '',
              input: cb.input ?? null,
              status: 'running',
              resultText: '',
              isError: false,
              open: false,
            });
            subToolIndex.set(cb.id, { parentToolUseId: parentId, subBlockId });
          }
        } else if (cb.type === 'thinking' && cb.thinking) {
          const existingIdx = nextSub.findIndex(
            (sb) => sb.type === 'thinking' && ((msgUuid && sb.msgUuid === msgUuid) || sb.text === cb.thinking),
          );
          if (existingIdx !== -1) {
            nextSub[existingIdx] = { ...nextSub[existingIdx], msgUuid: msgUuid || nextSub[existingIdx].msgUuid, text: cb.thinking, streaming: false };
          } else {
            nextSub.push({
              id: store.makeId('sthink'),
              type: 'thinking',
              msgUuid,
              text: cb.thinking,
              durationMs: 0,
              streaming: false,
              open: false,
            });
          }
        } else if (cb.type === 'text' && cb.text) {
          const existingIdx = nextSub.findIndex(
            (sb) => sb.type === 'text' && ((msgUuid && sb.msgUuid === msgUuid) || sb.text === cb.text),
          );
          if (existingIdx !== -1) {
            nextSub[existingIdx] = { ...nextSub[existingIdx], msgUuid: msgUuid || nextSub[existingIdx].msgUuid, text: cb.text, streaming: false };
          } else {
            nextSub.push({
              id: store.makeId('stxt'),
              type: 'text',
              msgUuid,
              text: cb.text,
              streaming: false,
            });
          }
        }
      }
      const now = Date.now();
      return {
        ...parent,
        subStartedAt: parent.subStartedAt || now,
        subLastEventAt: now,
        subBlocks: nextSub,
      };
    });
    return true;
  }

  function handleSubagentToolResult(block, parentToolUseId) {
    const mapped = subToolIndex.get(block.tool_use_id);
    const resolvedParentId = parentToolUseId || mapped?.parentToolUseId;
    if (!resolvedParentId) return false;
    const parentRef = store.getState().toolIndex[resolvedParentId];
    if (!parentRef) return false;
    const text = stringifyResultContent(block.content);
    const isErr = Boolean(block.is_error);
    updateBlock(parentRef.itemId, parentRef.blockId, (parent) => {
      const nextSub = Array.isArray(parent.subBlocks) ? parent.subBlocks.slice() : [];
      const idx = nextSub.findIndex((sb) => sb.type === 'tool_use' && sb.toolUseId === block.tool_use_id);
      if (idx === -1) return parent;
      nextSub[idx] = {
        ...nextSub[idx],
        status: isErr ? 'err' : 'ok',
        isError: isErr,
        resultText: text,
        open: nextSub[idx].open,
      };
      return { ...parent, subLastEventAt: Date.now(), subBlocks: nextSub };
    });
    return true;
  }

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
          ...(isAgentName(cb.name) ? { subStartedAt: Date.now(), subBlocks: [] } : {}),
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
    if (obj.parent_tool_use_id && handleSubagentAssistantSnapshot(obj)) {
      return;
    }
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
            ...(isAgentName(cb.name || b.name) ? { subStartedAt: b.subStartedAt || Date.now(), subBlocks: b.subBlocks || [] } : {}),
          }));
        } else {
          const blockId = store.makeId('tool');
          const agent = isAgentName(cb.name);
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
                ...(agent ? { subStartedAt: Date.now(), subBlocks: [] } : {}),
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
      if (block && block.type === 'text' && typeof block.text === 'string') {
        const t = block.text.trim();
        if (t === '[Request interrupted by user]' || t === '[Request interrupted by user for tool use]') {
          sawInterruptMarker = true;
        }
        continue;
      }
      if (!block || block.type !== 'tool_result') continue;
      if (handleSubagentToolResult(block, obj.parent_tool_use_id)) {
        continue;
      }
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
          open: b.open,
          ...(isAgentName(b.name) ? { subEndedAt: Date.now() } : {}),
        }));
      }
    }
  }

  function handleResult(obj) {
    const s = store.getState();
    const asstId = s.activeAssistantId;
    const rawError = Boolean(obj.is_error || obj.subtype === 'error');
    const wasInterrupted = Boolean(interruptRequested || sawInterruptMarker);
    interruptRequested = false;
    sawInterruptMarker = false;
    // skye-backend QueryEngine emits subtype="error_during_execution" with is_error=true when
    // a user control_request interrupt leaves "[Request interrupted by user]" as the last
    // message. Treat that as a clean, resumable interruption rather than a crash.
    const interrupted = wasInterrupted && (rawError || obj.subtype === 'error_during_execution');
    const isError = rawError && !interrupted;
    const firstErr = Array.isArray(obj.errors) && obj.errors.length > 0 ? String(obj.errors[0]) : '';
    const inTok = obj.usage?.input_tokens || 0;
    const outTok = obj.usage?.output_tokens || 0;
    const costUsd = Number(obj.total_cost_usd || 0);
    const durationMs = Number(obj.duration_ms || 0);
    const wallMs = s.activeTurnStartedAt ? Math.max(0, Date.now() - s.activeTurnStartedAt) : 0;
    // Prefer elapsed time since the LLM began streaming/calling tools over CLI spawn overhead.
    const workedMs = wallMs || durationMs;

    // A page that reattached mid-turn may have no activeAssistantId yet
    // (fresh store) — attach the footer to the last footer-less assistant card.
    let footerTargetId = asstId;
    if (!footerTargetId) {
      const items = s.items;
      for (let i = items.length - 1; i >= 0; i -= 1) {
        const it = items[i];
        if (it && it.kind === 'assistant' && !it.footer) {
          footerTargetId = it.id;
          break;
        }
      }
    }
    if (footerTargetId) {
      store.mutateItem(footerTargetId, (it) => {
        return {
          ...it,
          workedMs,
          workedOpen: false,
          blocks: it.blocks.map((b) => (
            interrupted && b.type === 'tool_use' && b.status === 'running'
              ? { ...b, streaming: false, status: 'err', resultText: b.resultText || 'Interrupted by user' }
              : { ...b, streaming: false }
          )),
          footer: {
            durationMs: workedMs,
            costUsd,
            inTok,
            outTok,
            isError,
            interrupted,
            summary: interrupted
              ? ''
              : (isError ? String(obj.result || firstErr || obj.subtype || 'Turn failed') : ''),
          },
        };
      });
    } else if (interrupted) {
      store.pushItem({ kind: 'notice', level: 'info', text: 'You stopped this response', stop: true });
    } else if (isError && (obj.result || firstErr)) {
      store.pushItem({ kind: 'notice', level: 'error', text: String(obj.result || firstErr) });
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
        quip: interrupted
          ? BUDDY_QUIPS.interrupted
          : (isError ? BUDDY_QUIPS.error : (BUDDY_QUIPS[lastToolKind] || BUDDY_QUIPS.done)),
      },
    }));
    lastToolKind = 'done';
    if (onTurnComplete) onTurnComplete({ isError, interrupted });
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
    if (obj.type === 'system' && (obj.subtype === 'task_started' || obj.subtype === 'task_progress' || obj.subtype === 'task_notification')) {
      handleSubagentSystemEvent(obj);
      return;
    }
    if (obj.type === 'stream_event') {
      if (obj.parent_tool_use_id && handleSubagentStreamEvent(obj)) {
        return;
      }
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
    if (obj.type === 'control_request' && obj.request?.subtype !== 'can_use_tool') {
      // Elicitation, hook_callback, mcp_message, and any future subtype go to
      // skye-backend's sendRequest(), which has NO timeout: a dropped request
      // leaves the turn waiting forever (spinner never clears). Answer every
      // non-permission request immediately with a schema-valid safe default.
      if (typeof onControlResponse === 'function') {
        onControlResponse(obj.request_id, defaultControlResponse(obj.request?.subtype));
      }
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
      if (typeof onPermissionRequest === 'function') {
        onPermissionRequest({
          requestId: obj.request_id,
          toolName: req.tool_name || 'Tool',
          title: req.title || '',
          displayName: req.display_name || '',
        });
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
    markInterruptRequested() {
      interruptRequested = true;
    },
    clearInterruptRequested() {
      interruptRequested = false;
      sawInterruptMarker = false;
    },
    handleServerMessage(rawText) {
      const msg = safeParseJson(rawText);
      if (!msg || !msg.type) return;
      if (msg.type === 'pong' || msg.type === 'heartbeat') return;
      if (msg.type === 'meta') {
        // Always-on rejoin: meta tells us whether a turn is still running on
        // the server so a reloaded page restores (or clears) the spinner.
        const turnActive = Boolean(msg.turnActive);
        store.update((s) => {
          const next = {
            ...s,
            connection: 'live',
            session: {
              ...s.session,
              sessionId: msg.sessionId || s.session.sessionId,
              provider: msg.provider || s.session.provider,
              reasoningEffort: msg.reasoningEffort || s.session.reasoningEffort,
              permissionMode: resolveDisplayPermissionMode(msg.permissionMode, s.session.permissionMode),
              model: msg.model || s.session.model,
              cwd: msg.cwd || s.session.cwd,
              hasApiKey: Boolean(msg.hasApiKey),
            },
          };
          if (turnActive && !s.busy) {
            next.busy = true;
            next.thinkingVerb = s.thinkingVerb || pickSpinnerVerb();
          } else if (!turnActive && (s.busy || s.activeAssistantId || s.activeTurnStartedAt)) {
            // Server has no turn in flight (it finished or died while we were
            // away) — stop the spinner instead of spinning forever, and drop
            // the restored live card so the next turn starts a fresh one.
            next.busy = false;
            next.thinkingVerb = '';
            next.activeAssistantId = null;
            next.activeTurnStartedAt = 0;
            next.activeStreamBlocks = {};
          }
          return next;
        });
      } else if (msg.type === 'stdout' && msg.data) {
        const parsed = safeParseJson(msg.data);
        if (parsed) handleCliEvent(parsed);
        else store.pushItem({ kind: 'notice', level: 'info', text: String(msg.data) });
      } else if (msg.type === 'stderr' && msg.data) {
        const text = String(msg.data).trim();
        if (text) store.pushItem({ kind: 'notice', level: 'warn', text });
      } else if (msg.type === 'error') {
        interruptRequested = false;
        sawInterruptMarker = false;
        store.update((s) => ({ ...s, busy: false, thinkingVerb: '', connection: 'error' }));
        store.pushItem({ kind: 'notice', level: 'error', text: String(msg.message || 'Unknown error') });
      } else if (msg.type === 'exit') {
        interruptRequested = false;
        sawInterruptMarker = false;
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
