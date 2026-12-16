/**
 * Scrollable transcript renderer composing user bubbles, markdown replies,
 * thinking cards, tool cards, permission cards, and system notices.
 */
import { renderMarkdown } from './markdown.js';
import { renderPermissionCard } from './permission-card.js';
import { renderThinkingCard } from './thinking-card.js';
import { renderToolCard } from './tool-card.js';

const STARTERS = [
  'Summarize this repository layout',
  'Explain how /proxy/nim works',
  'List all scripts in cli-web/',
];

export function mountTranscript(root, { onStarter, onToggleBlock, onPermissionDecision }) {
  const inner = document.createElement('div');
  inner.className = 'tx-inner';
  root.innerHTML = '';
  root.append(inner);

  function renderEmpty() {
    const empty = document.createElement('div');
    empty.className = 'tx-empty';
    const h = document.createElement('h1');
    h.className = 'tx-empty-title';
    h.textContent = 'Talk with Claude Code';
    const p = document.createElement('p');
    p.className = 'tx-empty-sub';
    p.textContent = 'Modular chat view over /ws/stdio stream-json. Every thought, tool call, result, and approval maps to its own component.';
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
    empty.append(h, p, starters);
    return empty;
  }

  return {
    update(state) {
      const nearBottom = root.scrollHeight - root.scrollTop - root.clientHeight < 90;
      inner.innerHTML = '';

      if (state.items.length === 0) {
        inner.append(renderEmpty());
        return;
      }

      for (const item of state.items) {
        if (item.kind === 'user') {
          const el = document.createElement('div');
          el.className = 'msg-user';
          el.textContent = item.text;
          inner.append(el);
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
          for (const block of item.blocks) {
            if (block.type === 'thinking') {
              wrap.append(renderThinkingCard(block, (id) => onToggleBlock(item.id, id)));
            } else if (block.type === 'tool_use') {
              wrap.append(renderToolCard(block, (id) => onToggleBlock(item.id, id)));
            } else {
              const txt = document.createElement('div');
              txt.className = `msg-text${block.streaming ? ' stream-cursor' : ''}`;
              txt.innerHTML = renderMarkdown(block.text);
              wrap.append(txt);
            }
          }
          if (item.footer) {
            const ft = document.createElement('div');
            ft.className = `turn-footer${item.footer.isError ? ' error' : ''}`;
            const parts = [];
            if (item.footer.summary) parts.push(item.footer.summary);
            if (item.footer.durationMs) parts.push(`${item.footer.durationMs}ms`);
            if (item.footer.inTok || item.footer.outTok) {
              parts.push(`${item.footer.inTok}→${item.footer.outTok} tok`);
            }
            if (item.footer.costUsd) parts.push(`$${item.footer.costUsd.toFixed(4)}`);
            ft.textContent = parts.join(' · ') || 'done';
            wrap.append(ft);
          }
          inner.append(wrap);
        }
      }

      if (nearBottom) {
        root.scrollTop = root.scrollHeight;
      }
    },
  };
}
