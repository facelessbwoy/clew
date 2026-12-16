/**
 * Editorial transcript renderer matching the screenshot layout:
 * - Right-aligned user pill with Edit / Copy icons underneath
 * - Assistant turn with Anthropic spark + "Claude Code" header
 * - Collapsible "Worked for Xs" group wrapping thinking + mapped tool rows
 * - Clean markdown prose with Copy button on code blocks and turn footer
 */
import { ICONS } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { renderPermissionCard } from './permission-card.js';
import { SPINNER_FRAMES } from './spinner-verbs.js';
import { renderThinkingCard } from './thinking-card.js';
import { renderToolCard } from './tool-card.js';

const STARTERS = [
  'Summarize this repository layout',
  'Explain how /proxy/nim works',
  'List all scripts in cli-web/',
];

function fmtWorked(ms, streaming) {
  if (streaming) return 'Working…';
  if (!ms || ms < 500) return 'Worked';
  const s = Math.max(1, Math.round(ms / 1000));
  return `Worked for ${s}s`;
}

function makeSpinnerRow(verb, startedAt) {
  const row = document.createElement('div');
  row.className = 'spinner-row';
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

export function mountTranscript(root, { onStarter, onEditPrompt, onToggleWorked, onToggleBlock, onPermissionDecision }) {
  const inner = document.createElement('div');
  inner.className = 'tx-inner';
  root.innerHTML = '';
  root.append(inner);

  // Delegate code block Copy buttons inside rendered markdown
  root.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('.md-copy-btn');
    if (!btn) return;
    const wrap = btn.closest('.md-code-wrap');
    const code = wrap && wrap.querySelector('pre code');
    if (code) copyText(code.textContent, btn);
  });

  function renderEmpty() {
    const empty = document.createElement('div');
    empty.className = 'tx-empty';
    const mark = document.createElement('div');
    mark.className = 'tx-empty-mark';
    mark.innerHTML = ICONS.brand;
    const h = document.createElement('h1');
    h.className = 'tx-empty-title';
    h.textContent = 'How can I help?';
    const p = document.createElement('p');
    p.className = 'tx-empty-sub';
    p.textContent = 'Claude Code over /ws/stdio. Thoughts, tool calls, permissions, and replies map cleanly inline.';
    const starters = document.createElement('div');
    starters.className = 'tx-starters';
    for (const s of STARTERS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tx-starter';
      b.textContent = s;
      b.addEventListener('click', () => onStarter(s));
      starters.append(b);
    }
    empty.append(mark, h, p, starters);
    return empty;
  }

  return {
    update(state) {
      const nearBottom = root.scrollHeight - root.scrollTop - root.clientHeight < 100;
      inner.innerHTML = '';

      if (state.items.length === 0) {
        inner.append(renderEmpty());
        return;
      }

      for (const item of state.items) {
        if (item.kind === 'user') {
          const wrap = document.createElement('div');
          wrap.className = 'msg-user-wrap';
          const bubble = document.createElement('div');
          bubble.className = 'msg-user';
          bubble.textContent = item.text;
          const acts = document.createElement('div');
          acts.className = 'msg-actions';
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'msg-act-btn';
          editBtn.title = 'Edit prompt';
          editBtn.setAttribute('aria-label', 'Edit prompt');
          editBtn.innerHTML = ICONS.edit;
          editBtn.addEventListener('click', () => onEditPrompt(item.text));
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'msg-act-btn';
          copyBtn.title = 'Copy prompt';
          copyBtn.setAttribute('aria-label', 'Copy prompt');
          copyBtn.innerHTML = ICONS.copy;
          copyBtn.addEventListener('click', () => copyText(item.text, copyBtn));
          acts.append(editBtn, copyBtn);
          wrap.append(bubble, acts);
          inner.append(wrap);
        } else if (item.kind === 'notice') {
          const el = document.createElement('div');
          el.className = `msg-notice${item.level === 'error' ? ' error' : item.level === 'warn' ? ' warn' : ''}`;
          el.textContent = item.text;
          inner.append(el);
        } else if (item.kind === 'permission') {
          inner.append(renderPermissionCard(item, onPermissionDecision));
        } else if (item.kind === 'assistant') {
          const wrap = document.createElement('article');
          wrap.className = 'msg-assistant';

          const brand = document.createElement('div');
          brand.className = 'asst-brand';
          brand.innerHTML = `${ICONS.brandSm}<span>Claude Code</span>`;
          wrap.append(brand);

          const workBlocks = item.blocks.filter((b) => b.type === 'thinking' || b.type === 'tool_use');
          const textBlocks = item.blocks.filter((b) => b.type === 'text');
          const isActive = item.id === state.activeAssistantId && !item.footer;
          const isStreaming = item.blocks.some((b) => b.streaming) || isActive;

          if (workBlocks.length > 0) {
            const group = document.createElement('div');
            group.className = `worked-group${item.workedOpen ? ' open' : ''}`;
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.className = 'worked-toggle';
            toggle.setAttribute('aria-expanded', String(Boolean(item.workedOpen)));
            if (isActive && state.busy) {
              const g = document.createElement('span');
              g.className = 'spinner-glyph';
              g.textContent = SPINNER_FRAMES[0];
              const v = document.createElement('span');
              v.className = 'spinner-verb';
              v.textContent = `${state.thinkingVerb || 'Working'}…`;
              const el = document.createElement('span');
              el.className = 'spinner-elapsed';
              const secs = state.activeTurnStartedAt ? Math.floor((Date.now() - state.activeTurnStartedAt) / 1000) : 0;
              el.textContent = secs >= 1 ? `${secs}s` : '';
              const ch = document.createElement('span');
              ch.className = 'worked-chev';
              ch.innerHTML = ICONS.chevRight;
              toggle.append(g, v, el, ch);
            } else {
              toggle.innerHTML = `<span>${fmtWorked(item.workedMs, isStreaming && !item.footer)}</span><span class="worked-chev">${ICONS.chevRight}</span>`;
            }
            toggle.addEventListener('click', () => onToggleWorked(item.id));
            group.append(toggle);

            if (item.workedOpen) {
              const body = document.createElement('div');
              body.className = 'worked-body';
              for (const b of workBlocks) {
                if (b.type === 'thinking') {
                  body.append(renderThinkingCard(b, (id) => onToggleBlock(item.id, id), state.thinkingVerb));
                } else {
                  body.append(renderToolCard(b, (id) => onToggleBlock(item.id, id)));
                }
              }
              group.append(body);
            }
            wrap.append(group);
          } else if (isActive && state.busy) {
            wrap.append(makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt));
          }

          for (const b of textBlocks) {
            const txt = document.createElement('div');
            txt.className = `msg-text${b.streaming ? ' stream-cursor' : ''}`;
            txt.innerHTML = renderMarkdown(b.text);
            wrap.append(txt);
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
            const fullText = textBlocks.map((b) => b.text).join('\n\n');
            copyReply.addEventListener('click', () => copyText(fullText, copyReply));

            const meta = document.createElement('span');
            meta.className = `turn-meta${item.footer.isError ? ' error' : ''}`;
            const parts = [];
            if (item.footer.summary) parts.push(item.footer.summary);
            if (item.footer.inTok || item.footer.outTok) {
              parts.push(`${item.footer.inTok}→${item.footer.outTok} tok`);
            }
            if (item.footer.costUsd) parts.push(`$${item.footer.costUsd.toFixed(4)}`);
            meta.textContent = parts.join(' · ');

            ft.append(copyReply, meta);
            wrap.append(ft);
          }
          inner.append(wrap);
        }
      }

      if (state.busy && !state.activeAssistantId) {
        const pending = document.createElement('article');
        pending.className = 'msg-assistant';
        const brand = document.createElement('div');
        brand.className = 'asst-brand';
        brand.innerHTML = `${ICONS.brandSm}<span>Claude Code</span>`;
        pending.append(brand, makeSpinnerRow(state.thinkingVerb, state.activeTurnStartedAt));
        inner.append(pending);
      }

      if (nearBottom) {
        root.scrollTop = root.scrollHeight;
      }
    },
  };
}
