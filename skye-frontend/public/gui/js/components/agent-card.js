/**
 * Grok-style nested chat card for Skye Agent sub-agents (`Agent` / `Task`).
 * Shows real `input.description` in the header, renders `input.prompt` as a
 * right-aligned user bubble (with frontend collapse for long prompts), streams
 * nested assistant prose + compact tool calls inside card boundaries, and
 * surfaces live task_progress / duration without raw JSON dumps.
 */
import { ICONS } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { renderThinkingCard } from './thinking-card.js';
import { renderToolCard } from './tool-card.js';

const PROMPT_CLAMP_CHARS = 220;
const PROMPT_CLAMP_LINES = 5;
const expandedPrompts = new Set();

export function formatAgentDuration(ms) {
  if (!ms || ms < 500) return '';
  const totalSec = Math.max(1, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

function shouldClampPrompt(text) {
  const s = String(text || '');
  return s.length > PROMPT_CLAMP_CHARS || s.split('\n').length > PROMPT_CLAMP_LINES;
}

let coreyUid = 0;

function makeCoreyMascotSvg(size = 18) {
  // Phase-lock animation delay to wall clock so live DOM re-renders during
  // streaming never reset the 18s head/eye loop back to frame 0%.
  const phaseSec = -((Date.now() % 18000) / 1000);
  const delayStyle = `animation-delay:${phaseSec.toFixed(3)}s`;
  const clipId = `corey-head-clip-${++coreyUid}`;
  return `<svg class="clue-mascot" width="${size}" height="${size}" viewBox="11 11 42 42" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Agent working">
    <defs>
      <clipPath id="${clipId}">
        <circle cx="32" cy="32" r="16.2" />
      </clipPath>
    </defs>
    <g class="clue-corey-head" style="${delayStyle}">
      <circle cx="32" cy="32" r="22" stroke="transparent" stroke-width="0.01" fill="none" />
      <path d="M 32.00 13.20 A 18.80 18.80 0 1 1 32.00 50.80 A 18.80 18.80 0 1 1 32.00 13.20 Z" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
      <g clip-path="url(#${clipId})">
        <g class="clue-corey-left-eye" style="${delayStyle}">
          <ellipse cx="26.2" cy="31.8" rx="2.35" ry="3.1" fill="currentColor" />
        </g>
        <g class="clue-corey-right-eye" style="${delayStyle}">
          <ellipse cx="37.8" cy="31.8" rx="2.35" ry="3.1" fill="currentColor" />
        </g>
      </g>
    </g>
  </svg>`;
}

function buildStatusIcon(status) {
  const ring = document.createElement('span');
  ring.className = `agent-status-ring ${status === 'err' ? 'err' : status === 'ok' ? 'ok' : 'running'}`;
  if (status === 'ok') {
    ring.innerHTML = '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>';
  } else if (status === 'err') {
    ring.innerHTML = '<svg viewBox="0 0 24 24" width="9" height="9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 7v6M12 17h.01"/></svg>';
  } else {
    ring.innerHTML = makeCoreyMascotSvg(18);
  }
  return ring;
}

function computeElapsedMs(block) {
  const usageMs = Number(block.subProgress?.usage?.duration_ms || 0);
  if (usageMs > 0) return usageMs;
  if (block.subStartedAt && block.subEndedAt) {
    return Math.max(0, block.subEndedAt - block.subStartedAt);
  }
  if (block.subStartedAt && block.status === 'running') {
    return Math.max(0, Date.now() - block.subStartedAt);
  }
  return 0;
}

export function renderAgentCard(block, onToggle, onToggleSubBlock) {
  const input = block.input && typeof block.input === 'object' ? block.input : {};
  const description = String(
    input.description
    || block.subDescription
    || input.subagent_type
    || 'Subagent'
  ).trim();
  const promptText = String(input.prompt || block.subPrompt || '').trim();
  const subType = String(input.subagent_type || block.subType || '').trim();
  const subBlocks = Array.isArray(block.subBlocks) ? block.subBlocks : [];
  const elapsedMs = computeElapsedMs(block);
  const durLabel = formatAgentDuration(elapsedMs);
  const toolUsesCount = Number(
    block.subProgress?.usage?.tool_uses
    || subBlocks.filter((sb) => sb.type === 'tool_use').length
    || 0
  );

  const card = document.createElement('div');
  const classes = ['agent-card'];
  if (block.open) classes.push('open');
  if (block.status === 'err') classes.push('error');
  card.className = classes.join(' ');
  if (block.status === 'running') {
    if (block.subStartedAt) card.setAttribute('data-agent-started-at', String(block.subStartedAt));
    if (block.subLastEventAt) card.setAttribute('data-agent-last-event', String(block.subLastEventAt));
    card.setAttribute('data-agent-tools', String(toolUsesCount));
  }

  // Top bar matching Grok subagent sheet header inside the card boundary
  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'agent-head';
  head.setAttribute('aria-expanded', String(Boolean(block.open)));

  const statusRing = buildStatusIcon(block.status);
  const verb = document.createElement('span');
  verb.className = 'agent-verb';
  verb.textContent = block.status === 'running' ? 'Agent' : 'Agent';

  const title = document.createElement('span');
  title.className = 'agent-title';
  title.textContent = description;
  title.title = description;

  head.append(statusRing, verb, title);

  if (subType && subType !== description) {
    const typeChip = document.createElement('span');
    typeChip.className = 'agent-type-chip';
    typeChip.textContent = subType;
    head.append(typeChip);
  }

  if (durLabel || block.status === 'running') {
    const meta = document.createElement('span');
    meta.className = 'agent-meta';
    meta.textContent = durLabel || '';
    head.append(meta);
  } else if (toolUsesCount > 0) {
    const meta = document.createElement('span');
    meta.className = 'agent-meta';
    meta.textContent = `${toolUsesCount}t`;
    head.append(meta);
  }

  const chev = document.createElement('span');
  chev.className = 'agent-chev';
  chev.innerHTML = ICONS.chevDown;
  head.append(chev);

  head.addEventListener('click', () => onToggle(block.id));
  card.append(head);

  if (!block.open) return card;

  // Bounded scrollable mini-chat interface inside the card
  const body = document.createElement('div');
  body.className = 'agent-body';
  body.setAttribute('data-agent-id', block.id || block.toolUseId || description);

  if (promptText) {
    const pWrap = document.createElement('div');
    pWrap.className = 'agent-prompt-wrap';
    const bubble = document.createElement('div');
    bubble.className = 'agent-prompt-bubble';

    const needsClamp = shouldClampPrompt(promptText);
    const key = block.id || block.toolUseId || description;
    const isExpanded = expandedPrompts.has(key);

    const pBody = document.createElement('div');
    pBody.className = `agent-prompt-text${needsClamp && !isExpanded ? ' clamped' : ''}`;
    pBody.textContent = promptText;
    bubble.append(pBody);

    if (needsClamp) {
      bubble.classList.add('truncatable');
      const tgl = document.createElement('button');
      tgl.type = 'button';
      tgl.className = `agent-prompt-toggle${isExpanded ? ' expanded' : ''}`;
      tgl.setAttribute('aria-expanded', String(isExpanded));
      const lbl = document.createElement('span');
      lbl.textContent = isExpanded ? 'Show less' : 'Show more';
      const c = document.createElement('span');
      c.className = 'agent-prompt-chev';
      c.innerHTML = ICONS.chevDown;
      tgl.append(lbl, c);
      tgl.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowOpen = !expandedPrompts.has(key);
        if (nowOpen) expandedPrompts.add(key);
        else expandedPrompts.delete(key);
        pBody.classList.toggle('clamped', !nowOpen);
        tgl.classList.toggle('expanded', nowOpen);
        tgl.setAttribute('aria-expanded', String(nowOpen));
        lbl.textContent = nowOpen ? 'Show less' : 'Show more';
      });
      bubble.append(tgl);
    }

    pWrap.append(bubble);
    body.append(pWrap);
  }

  // Grok-style thought/duration divider row
  const hasThinking = subBlocks.some((sb) => sb.type === 'thinking');
  const statusLineParts = [];
  if (block.status === 'running') {
    statusLineParts.push(durLabel ? `Working · ${durLabel}` : 'Working…');
    if (toolUsesCount > 0) statusLineParts.push(`${toolUsesCount} ${toolUsesCount === 1 ? 'tool' : 'tools'}`);
    const lastEv = Number(block.subLastEventAt || block.subStartedAt || 0);
    if (lastEv && Date.now() - lastEv >= 8000) statusLineParts.push('waiting…');
  } else if (durLabel) {
    statusLineParts.push(`Thought for ${durLabel}`);
  } else if (toolUsesCount > 0) {
    statusLineParts.push(`Used ${toolUsesCount} ${toolUsesCount === 1 ? 'tool' : 'tools'}`);
  }
  if (statusLineParts.length > 0 && !hasThinking) {
    const divider = document.createElement('div');
    divider.className = 'agent-thought-row';
    if (block.status === 'running') divider.setAttribute('data-agent-timer', '1');
    divider.textContent = statusLineParts.join(' · ');
    body.append(divider);
  }

  // Chronological nested chat thread (thinking, prose markdown, nested tool calls)
  const thread = document.createElement('div');
  thread.className = 'agent-thread';

  const toggleSub = (subId) => {
    if (onToggleSubBlock) onToggleSubBlock(block.id, subId);
  };

  let lastTextContent = '';
  for (const sb of subBlocks) {
    if (sb.type === 'thinking') {
      thread.append(renderThinkingCard(sb, toggleSub));
    } else if (sb.type === 'text') {
      if (!sb.text || !sb.text.trim()) continue;
      lastTextContent = sb.text.trim();
      const msg = document.createElement('div');
      msg.className = `msg-text agent-msg-text${sb.streaming ? ' stream-cursor' : ''}`;
      msg.innerHTML = renderMarkdown(sb.text);
      thread.append(msg);
    } else if (sb.type === 'tool_use') {
      const updateIndex = sb.name === 'TodoWrite'
        ? subBlocks
            .slice(0, Math.max(subBlocks.indexOf(sb), 0))
            .filter((x) => x.name === 'TodoWrite').length
        : 0;
      thread.append(renderToolCard(sb, toggleSub, { onToggleSubBlock, updateIndex }));
    }
  }

  // Live progress row if agent is running (skip generic placeholder once live blocks stream)
  if (block.status === 'running') {
    const prog = block.subProgress;
    const isActivelyStreaming = subBlocks.some((sb) => sb.streaming);
    const progText = prog?.summary
      || (prog?.lastToolName ? `Running ${prog.lastToolName}…` : '')
      || (!subBlocks.length ? (prog?.description || 'Subagent is working…') : '');
    if (progText && !isActivelyStreaming) {
      const progRow = document.createElement('div');
      progRow.className = 'agent-progress-row';
      const mascot = document.createElement('span');
      mascot.className = 'agent-mascot-inline';
      mascot.innerHTML = makeCoreyMascotSvg(15);
      const txt = document.createElement('span');
      txt.textContent = progText;
      progRow.append(mascot, txt);
      thread.append(progRow);
    }
  }

  // Final result text (skip if it duplicates the last streamed text block verbatim)
  const rawResult = String(block.resultText || '').trim();
  if (rawResult && rawResult !== lastTextContent) {
    if (block.isError) {
      const errBox = document.createElement('pre');
      errBox.className = 'tool-pre error';
      errBox.textContent = rawResult;
      thread.append(errBox);
    } else {
      const msg = document.createElement('div');
      msg.className = 'msg-text agent-msg-text';
      msg.innerHTML = renderMarkdown(rawResult);
      thread.append(msg);
    }
  } else if (!rawResult && block.status !== 'running' && subBlocks.length === 0) {
    const emptyNote = document.createElement('div');
    emptyNote.className = 'agent-thought-row';
    emptyNote.textContent = '(no output)';
    thread.append(emptyNote);
  }

  if (thread.children.length > 0) {
    body.append(thread);
  }

  card.append(body);
  return card;
}
