/**
 * Editorial transcript renderer matching Skye's chronological action flow:
 * - Right-aligned user pill with Edit / Copy icons underneath
 * - Assistant turn with Skye spark + "Skye Agent" header
 * - Interleaved prose and collapsible work groups rendered in exact emission order
 * - Trailing chevron-right (>) on every collapsible action row ("Thought for 3s >")
 * - Live spinning verb anchored at the bottom of the current action along the thread rail
 */
import { renderAskUserCard } from './ask-user-card.js';
import { ICONS } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { renderPermissionCard } from './permission-card.js';
import { SPINNER_FRAMES } from './spinner-verbs.js';
import { renderThinkingCard } from './thinking-card.js';
import { renderToolCard } from './tool-card.js';
import { renderMessageAttachments } from '../../modules/fileUploads/messageDisplay.js';
import { renderMessageSkills } from '../../modules/skillsMenu/chipView.js';

/** Centered "———— You stopped this response ————" divider. */
function makeStopDivider(text) {
  const el = document.createElement('div');
  el.className = 'stop-divider';
  const left = document.createElement('span');
  left.className = 'stop-line';
  const label = document.createElement('span');
  label.className = 'stop-text';
  label.textContent = text;
  const right = document.createElement('span');
  right.className = 'stop-line';
  el.append(left, label, right);
  return el;
}

const TOOL_COUNTS = {
  Read: { done: 'Read', active: 'Reading', sg: 'file', pl: 'files' },
  Write: { done: 'Wrote', active: 'Writing', sg: 'file', pl: 'files' },
  Edit: { done: 'Edited', active: 'Editing', sg: 'file', pl: 'files' },
  NotebookEdit: { done: 'Edited', active: 'Editing', sg: 'notebook', pl: 'notebooks' },
  Bash: { done: 'Ran', active: 'Running', sg: 'command', pl: 'commands' },
  Grep: { done: 'Searched', active: 'Searching', sg: 'pattern', pl: 'patterns' },
  Glob: { done: 'Found', active: 'Finding', sg: 'path', pl: 'paths' },
  WebFetch: { done: 'Fetched', active: 'Fetching', sg: 'page', pl: 'pages' },
  WebSearch: { done: 'Searched the web', active: 'Searching web', sg: 'time', pl: 'times' },
};

function fmtSecs(ms) {
  if (!ms || ms < 500) return '';
  return `${Math.max(1, Math.round(ms / 1000))}s`;
}

const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'NotebookEdit']);

function getToolFilePath(b) {
  if (!b || b.type !== 'tool_use' || !FILE_TOOLS.has(b.name)) return '';
  const inp = b.input && typeof b.input === 'object' ? b.input : null;
  const p = inp && (inp.file_path || inp.path);
  return p ? String(p).trim() : '';
}

function dedupeWorkBlocks(blocks) {
  const out = [];
  const fileSlot = new Map(); // `${name}:${filePath}` -> index in out
  for (const b of blocks) {
    const filePath = getToolFilePath(b);
    if (!filePath) {
      out.push(b);
      continue;
    }
    const key = `${b.name}:${filePath}`;
    const existingIdx = fileSlot.get(key);
    if (existingIdx === undefined) {
      fileSlot.set(key, out.length);
      out.push({ ...b, repeatCount: 1 });
    } else {
      const prev = out[existingIdx];
      const nextStatus = (prev.status === 'running' || b.status === 'running')
        ? 'running'
        : (prev.status === 'err' || b.status === 'err') ? 'err' : 'ok';
      // Keep latest block payload/id toggleable while displaying cumulative count (e.g. 3×)
      out[existingIdx] = {
        ...b,
        open: Boolean(prev.open || b.open),
        isError: Boolean(prev.isError || b.isError),
        status: nextStatus,
        repeatCount: (prev.repeatCount || 1) + 1,
      };
    }
  }
  return out;
}

function summarizeWorkGroup(blocks, { isActive, isLastWork, workedMs }) {
  const deduped = dedupeWorkBlocks(blocks);
  const counts = new Map();
  let thoughtCount = 0;
  let thoughtMs = 0;

  for (const b of deduped) {
    if (b.type === 'thinking') {
      thoughtCount += 1;
      thoughtMs += b.durationMs || 0;
    } else if (b.type === 'tool_use') {
      const rec = counts.get(b.name) || { done: 0, running: 0 };
      if (b.status === 'running') rec.running += 1;
      else rec.done += 1;
      counts.set(b.name, rec);
    }
  }

  const parts = [];
  if (thoughtCount > 0) {
    const tDur = fmtSecs(thoughtMs);
    parts.push(tDur && counts.size === 0 ? `Thought for ${tDur}` : 'Thought');
  }
  for (const [name, rec] of counts.entries()) {
    const spec = TOOL_COUNTS[name];
    if (spec) {
      if (rec.done > 0) {
        parts.push(`${spec.done} ${rec.done} ${rec.done === 1 ? spec.sg : spec.pl}`);
      }
      if (rec.running > 0) {
        parts.push(`${spec.active} ${rec.running} ${rec.running === 1 ? spec.sg : spec.pl}`);
      }
    } else {
      if (rec.done > 0) parts.push(`Used ${name}${rec.done > 1 ? ` ×${rec.done}` : ''}`);
      if (rec.running > 0) parts.push(`Running ${name}${rec.running > 1 ? ` ×${rec.running}` : ''}`);
    }
  }

  let label = parts
    .map((p, idx) => (idx === 0 ? p : p.charAt(0).toLowerCase() + p.slice(1)))
    .join(', ');
  if (!label) label = isActive ? 'Working' : 'Worked';

  if (!isActive && isLastWork) {
    const total = fmtSecs(workedMs);
    if (total && !label.endsWith(total)) label += ` · ${total}`;
  }
  return label;
}

function groupBlocksInOrder(blocks) {
  const segments = [];
  let currentWork = null;
  for (const b of blocks) {
    if (b.type === 'text') {
      if (!b.text && !b.streaming) continue;
      currentWork = null;
      segments.push({ kind: 'text', block: b });
    } else if (b.type === 'thinking' || b.type === 'tool_use') {
      if (!currentWork) {
        currentWork = { kind: 'work', key: b.id, blocks: [] };
        segments.push(currentWork);
      }
      currentWork.blocks.push(b);
    }
  }
  return segments;
}

function makeSpinnerRow(verb, startedAt, threaded = false) {
  const row = document.createElement('div');
  row.className = `spinner-row${threaded ? ' is-threaded' : ''}`;
  const glyph = document.createElement('span');
  glyph.className = 'spinner-glyph';
  glyph.textContent = SPINNER_FRAMES[0];
  const label = document.createElement('span');
  label.className = 'spinner-verb';
  label.textContent = `${verb || 'Thinking'}…`;
  const elapsed = document.createElement('span');
  elapsed.className = 'spinner-elapsed';
  const secs = startedAt ? Math.floor((Date.now() - startedAt) / 1000) : 0;
  elapsed.textContent = secs >= 1 ? `${secs}s` : '';
  row.append(glyph, label, elapsed);
  return row;
}

function copyText(text, btn) {
  if (!navigator.clipboard) return;
  navigator.clipboard.writeText(String(text || '')).then(() => {
    if (!btn) return;
    const prev = btn.textContent;
    btn.title = 'Copied';
    if (btn.classList.contains('md-copy-btn')) {
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = prev; }, 1200);
    }
  }).catch(() => {});
}

const USER_TRUNCATE_CHARS = 260;
const USER_TRUNCATE_LINES = 6;

function shouldTruncateUserText(text) {
  const s = String(text || '');
  return s.length > USER_TRUNCATE_CHARS || s.split('\n').length > USER_TRUNCATE_LINES;
}

export function mountTranscript(root, { onStarter, onEditPrompt, onToggleWorked, onToggleBlock, onPermissionDecision, onOpenAttachment }) {
  const inner = document.createElement('div');
  inner.className = 'tx-inner';
  root.innerHTML = '';
  root.append(inner);
  const expandedUserIds = new Set();

  // Delegate code block Copy buttons inside rendered markdown
  function toggleInfoPop(ft, item, state) {
    const open = ft.querySelector('.msg-info-pop');
    if (open) {
      open.remove();
      return;
    }
    const pop = document.createElement('div');
    pop.className = 'msg-info-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Message info');
    const title = document.createElement('div');
    title.className = 'msg-info-title';
    title.textContent = 'Message info';
    pop.append(title);
    const rows = [
      ['Model', state.model || 'default'],
      ['Input', `${(item.footer.inTok || 0).toLocaleString()} tokens`],
      ['Output', `${(item.footer.outTok || 0).toLocaleString()} tokens`],
    ];
    if (item.footer.costUsd) rows.push(['Total', `$${item.footer.costUsd.toFixed(4)}`]);
    for (const [k, v] of rows) {
      const row = document.createElement('div');
      row.className = 'msg-info-row';
      const key = document.createElement('span');
      key.className = 'k';
      key.textContent = k;
      const val = document.createElement('span');
      val.className = 'v';
      val.textContent = v;
      row.append(key, val);
      pop.append(row);
    }
    pop.addEventListener('click', (e) => e.stopPropagation());
    ft.append(pop);
    // keep the card on-screen: footers near the top (first message) would push
    // an above-anchored card over the header / off-screen -> flip it below
    const box = pop.getBoundingClientRect();
    if (box.top < 8) {
      pop.style.bottom = 'auto';
      pop.style.top = 'calc(100% + 6px)';
    }
  }

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const pop = root.querySelector('.msg-info-pop');
    if (pop) pop.remove();
  });

  root.addEventListener('click', (e) => {
    const openPop = e.target.closest && e.target.closest('.msg-info-pop');
    if (!openPop) {
      const stale = root.querySelector('.msg-info-pop');
      if (stale && !(e.target.closest && e.target.closest('.msg-act-btn'))) stale.remove();
    }
    const btn = e.target.closest && e.target.closest('.md-copy-btn');
    if (!btn) return;
    const wrap = btn.closest('.md-code-wrap');
    const code = wrap && wrap.querySelector('pre code');
    if (code) copyText(code.textContent, btn);
  });

  function renderEmpty() {
    const empty = document.createElement('div');
    empty.className = 'tx-empty';
    const h = document.createElement('h1');
    h.className = 'tx-empty-title';
    h.textContent = 'How can I help?';
    empty.append(h);
    return empty;
  }

  return {
    update(state) {
      const nearBottom = root.scrollHeight - root.scrollTop - root.clientHeight < 100;
      const savedOuterTop = root.scrollTop;

      // Snapshot scroll positions inside open nested cards BEFORE clearing DOM
      // so live token streaming never yanks the user back to the top.
      const agentScrolls = new Map();
      const thinkScrolls = new Map();
      const toolScrolls = new Map();
      if (typeof inner.querySelectorAll === 'function') {
        inner.querySelectorAll('.search-results[data-scroll-id]').forEach((el) => {
          const id = el.getAttribute('data-scroll-id');
          if (!id) return;
          toolScrolls.set(id, {
            scrollTop: el.scrollTop,
            nearBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 28,
          });
        });
        inner.querySelectorAll('.agent-body[data-agent-id]').forEach((el) => {
          const id = el.getAttribute('data-agent-id');
          if (!id) return;
          agentScrolls.set(id, {
            scrollTop: el.scrollTop,
            nearBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 28,
          });
        });
        inner.querySelectorAll('.think-body[data-think-id]').forEach((el) => {
          const id = el.getAttribute('data-think-id');
          if (!id) return;
          thinkScrolls.set(id, {
            scrollTop: el.scrollTop,
            nearBottom: el.scrollHeight - el.scrollTop - el.clientHeight < 28,
          });
        });
      }

      inner.innerHTML = '';

      if (state.items.length === 0) {
        inner.append(renderEmpty());
        return;
      }

      for (const item of state.items) {
        if (item.kind === 'user') {
          const wrap = document.createElement('div');
          wrap.className = 'msg-user-wrap';

          // Render attachments cleanly outside (above) the user text bubble (Manus style)
          const attsEl = renderMessageAttachments(item.attachments, { onOpenFile: onOpenAttachment });
          if (attsEl) wrap.append(attsEl);

          const skillsEl = renderMessageSkills(item.skills);
          const userText = String(item.text || '');
          const isLong = shouldTruncateUserText(userText);
          const itemKey = item.id || userText.slice(0, 48);
          const expanded = expandedUserIds.has(itemKey);

          const bubble = document.createElement('div');
          bubble.className = 'msg-user';
          if (skillsEl) bubble.append(skillsEl);

          const body = document.createElement('div');
          body.className = `msg-user-body${isLong && !expanded ? ' clamped' : ''}`;
          body.textContent = userText;
          if (userText) bubble.append(body);

          if (isLong) {
            bubble.classList.add('truncatable');
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = `msg-user-toggle${expanded ? ' expanded' : ''}`;
            toggle.setAttribute('aria-expanded', String(expanded));
            const lbl = document.createElement('span');
            lbl.textContent = expanded ? 'Show less' : 'Show more';
            const chev = document.createElement('span');
            chev.className = 'msg-user-chev';
            chev.innerHTML = ICONS.chevDown;
            toggle.append(lbl, chev);
            toggle.addEventListener('click', () => {
              const nowOpen = !expandedUserIds.has(itemKey);
              if (nowOpen) expandedUserIds.add(itemKey);
              else expandedUserIds.delete(itemKey);
              body.classList.toggle('clamped', !nowOpen);
              toggle.classList.toggle('expanded', nowOpen);
              toggle.setAttribute('aria-expanded', String(nowOpen));
              lbl.textContent = nowOpen ? 'Show less' : 'Show more';
            });
            bubble.append(toggle);
          }

          const hasBubbleContent = Boolean(skillsEl || userText);

          const acts = document.createElement('div');
          acts.className = 'msg-actions';
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'msg-act-btn';
          editBtn.title = 'Edit prompt';
          editBtn.setAttribute('aria-label', 'Edit prompt');
          editBtn.innerHTML = ICONS.edit;
          editBtn.addEventListener('click', () => onEditPrompt(userText));
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'msg-act-btn';
          copyBtn.title = 'Copy prompt';
          copyBtn.setAttribute('aria-label', 'Copy prompt');
          copyBtn.innerHTML = ICONS.copy;
          copyBtn.addEventListener('click', () => copyText(userText, copyBtn));
          acts.append(editBtn, copyBtn);
          if (hasBubbleContent) wrap.append(bubble);
          wrap.append(acts);
          inner.append(wrap);
        } else if (item.kind === 'notice') {
          if (item.stop) {
            inner.append(makeStopDivider(item.text));
          } else {
            const el = document.createElement('div');
            el.className = `msg-notice${item.level === 'error' ? ' error' : item.level === 'warn' ? ' warn' : ''}`;
            el.textContent = item.text;
            inner.append(el);
          }
        } else if (item.kind === 'permission') {
          if (!item.resolution) {
            if (item.toolName === 'AskUserQuestion' && Array.isArray(item.input?.questions)) {
              inner.append(renderAskUserCard(item, onPermissionDecision));
            } else {
              inner.append(renderPermissionCard(item, onPermissionDecision));
            }
          }
        } else if (item.kind === 'assistant') {
          const wrap = document.createElement('article');
          wrap.className = 'msg-assistant';

          const isActive = item.id === state.activeAssistantId && !item.footer;
          const segments = groupBlocksInOrder(item.blocks);
          const workIndices = [];
          segments.forEach((seg, i) => {
            if (seg.kind === 'work') workIndices.push(i);
          });
          const lastWorkIdx = workIndices.length ? workIndices[workIndices.length - 1] : -1;
          let spinnerPlaced = false;

          segments.forEach((seg, segIdx) => {
            const isLastSeg = segIdx === segments.length - 1;
            const attachSpinner = isActive && state.busy && isLastSeg;

            if (seg.kind === 'text') {
              const txt = document.createElement('div');
              txt.className = `msg-text${seg.block.streaming ? ' stream-cursor' : ''}`;
              txt.innerHTML = renderMarkdown(seg.block.text);
              wrap.append(txt);
              return;
            }

            // Work segment (thinking + tool_use blocks in exact chronological order)
            const singleThinking = seg.blocks.length === 1 && seg.blocks[0].type === 'thinking';
            if (singleThinking) {
              const holder = document.createElement('div');
              holder.className = 'worked-single';
              holder.append(renderThinkingCard(seg.blocks[0], (id) => onToggleBlock(item.id, id)));
              if (attachSpinner) {
                holder.append(makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt, false));
                spinnerPlaced = true;
              }
              wrap.append(holder);
              return;
            }

            const explicitOpen = item.openGroups && Object.prototype.hasOwnProperty.call(item.openGroups, seg.key)
              ? Boolean(item.openGroups[seg.key])
              : null;
            const isOpen = explicitOpen !== null
              ? explicitOpen
              : (attachSpinner || (workIndices.length === 1 && Boolean(item.workedOpen)));

            const group = document.createElement('div');
            group.className = `worked-group${isOpen ? ' open' : ''}`;
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'worked-toggle';
            toggle.setAttribute('aria-expanded', String(isOpen));
            const labelText = summarizeWorkGroup(seg.blocks, {
              isActive: attachSpinner,
              isLastWork: segIdx === lastWorkIdx,
              workedMs: item.workedMs,
            });
            const labelSpan = document.createElement('span');
            labelSpan.textContent = labelText;
            const chev = document.createElement('span');
            chev.className = 'worked-chev';
            chev.innerHTML = ICONS.chevRight;
            toggle.append(labelSpan, chev);
            toggle.addEventListener('click', () => onToggleWorked(item.id, seg.key, isOpen));
            group.append(toggle);

            if (isOpen) {
              const body = document.createElement('div');
              body.className = 'worked-body';
              for (const b of dedupeWorkBlocks(seg.blocks)) {
                if (b.type === 'thinking') {
                  body.append(renderThinkingCard(b, (id) => onToggleBlock(item.id, id)));
                } else {
                  body.append(renderToolCard(
                    b,
                    (id) => onToggleBlock(item.id, id),
                    {
                      onToggleSubBlock: (parentId, subId) => onToggleBlock(item.id, parentId, subId),
                      updateIndex: b.name === 'TodoWrite'
                        ? item.blocks
                            .slice(0, Math.max(item.blocks.indexOf(b), 0))
                            .filter((x) => x.name === 'TodoWrite').length
                        : 0,
                    },
                  ));
                }
              }
              group.append(body);
            }
            if (attachSpinner) {
              group.append(makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt, false));
              spinnerPlaced = true;
            }
            wrap.append(group);
          });

          if (isActive && state.busy && !spinnerPlaced) {
            wrap.append(makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt, false));
          }

          if (item.footer) {
            const ft = document.createElement('div');
            ft.className = 'turn-footer';
            const copyReply = document.createElement('button');
            copyReply.type = 'button';
            copyReply.className = 'msg-act-btn';
            copyReply.title = 'Copy reply';
            copyReply.setAttribute('aria-label', 'Copy reply');
            copyReply.innerHTML = ICONS.copy;
            const fullText = item.blocks
              .filter((b) => b.type === 'text' && b.text)
              .map((b) => b.text)
              .join('\n\n');
            copyReply.addEventListener('click', () => copyText(fullText, copyReply));

            const meta = document.createElement('span');
            meta.className = `turn-meta${item.footer.isError ? ' error' : ''}`;
            meta.textContent = item.footer.summary || '';

            const acts = document.createElement('span');
            acts.className = 'turn-acts';
            acts.append(copyReply);

            const hasUsage = item.footer.inTok || item.footer.outTok || item.footer.costUsd;
            if (hasUsage) {
              const infoBtn = document.createElement('button');
              infoBtn.type = 'button';
              infoBtn.className = 'msg-act-btn';
              infoBtn.title = 'Message info';
              infoBtn.setAttribute('aria-label', 'Message info');
              infoBtn.innerHTML = ICONS.info;
              infoBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                toggleInfoPop(ft, item, state);
              });
              acts.append(infoBtn);
            }

            ft.append(acts, meta);
            wrap.append(ft);
            if (item.footer.interrupted) {
              wrap.append(makeStopDivider('You stopped this response'));
            }
          }
          inner.append(wrap);
        }
      }

      if (state.busy && !state.activeAssistantId) {
        const pending = document.createElement('article');
        pending.className = 'msg-assistant';
        pending.append(makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt, false));
        inner.append(pending);
      }

      if (typeof inner.querySelectorAll === 'function' && (agentScrolls.size > 0 || thinkScrolls.size > 0 || toolScrolls.size > 0)) {
        inner.querySelectorAll('.search-results[data-scroll-id]').forEach((el) => {
          const saved = toolScrolls.get(el.getAttribute('data-scroll-id'));
          if (!saved) return;
          el.scrollTop = saved.nearBottom ? el.scrollHeight : saved.scrollTop;
        });
        inner.querySelectorAll('.agent-body[data-agent-id]').forEach((el) => {
          const saved = agentScrolls.get(el.getAttribute('data-agent-id'));
          if (!saved) return;
          el.scrollTop = saved.nearBottom ? el.scrollHeight : saved.scrollTop;
        });
        inner.querySelectorAll('.think-body[data-think-id]').forEach((el) => {
          const saved = thinkScrolls.get(el.getAttribute('data-think-id'));
          if (!saved) return;
          el.scrollTop = saved.nearBottom ? el.scrollHeight : saved.scrollTop;
        });
      }

      if (nearBottom) {
        root.scrollTop = root.scrollHeight;
      } else {
        root.scrollTop = savedOuterTop;
      }
    },
  };
}
