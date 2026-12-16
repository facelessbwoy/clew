/**
 * Collapsible "Thought for Xs" block with lightbulb icon and vertical left rail.
 * Shows Claude Code's live spinner glyph & whimsical verb while streaming.
 */
import { ICONS } from './icons.js';
import { SPINNER_FRAMES } from './spinner-verbs.js';

function formatSeconds(ms) {
  if (!ms || ms < 500) return '';
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s}s`;
}

export function renderThinkingCard(block, onToggle, verb = '') {
  const card = document.createElement('div');
  card.className = `think-card${block.open ? ' open' : ''}`;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'think-toggle';
  btn.setAttribute('aria-expanded', String(Boolean(block.open)));

  const chev = document.createElement('span');
  chev.className = 'think-chev';
  chev.innerHTML = ICONS.chevRight;

  const icon = document.createElement('span');
  if (block.streaming) {
    icon.className = 'spinner-glyph';
    icon.textContent = SPINNER_FRAMES[0];
  } else {
    icon.className = 'think-icon';
    icon.innerHTML = ICONS.bulb;
  }

  const label = document.createElement('span');
  if (block.streaming) {
    label.className = 'spinner-verb';
    label.textContent = `${verb || 'Thinking'}…`;
  } else {
    const dur = formatSeconds(block.durationMs);
    label.textContent = dur ? `Thought for ${dur}` : 'Thought';
  }

  btn.append(chev, icon, label);
  btn.addEventListener('click', () => onToggle(block.id));
  card.append(btn);

  if (block.open) {
    const body = document.createElement('div');
    body.className = `think-body${block.streaming ? ' stream-cursor' : ''}`;
    body.textContent = block.text || '…';
    card.append(body);
  }
  return card;
}
