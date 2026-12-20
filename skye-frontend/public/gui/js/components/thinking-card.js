/**
 * Collapsible "Thought for Xs >" block with lightbulb icon and trailing chevron.
 * The live spinning verb sits at the bottom of the thread rail rather than here.
 */
import { ICONS } from './icons.js';

function formatSeconds(ms) {
  if (!ms || ms < 500) return '';
  const s = Math.max(1, Math.round(ms / 1000));
  return `${s}s`;
}

export function renderThinkingCard(block, onToggle) {
  const card = document.createElement('div');
  card.className = `think-card${block.open ? ' open' : ''}`;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'think-toggle';
  btn.setAttribute('aria-expanded', String(Boolean(block.open)));

  const icon = document.createElement('span');
  icon.className = 'think-icon';
  icon.innerHTML = ICONS.bulb;

  const label = document.createElement('span');
  if (block.streaming) {
    label.textContent = 'Thinking…';
  } else {
    const dur = formatSeconds(block.durationMs);
    label.textContent = dur ? `Thought for ${dur}` : 'Thought';
  }

  const chev = document.createElement('span');
  chev.className = 'think-chev';
  chev.innerHTML = ICONS.chevRight;

  btn.append(icon, label, chev);
  btn.addEventListener('click', () => onToggle(block.id));
  card.append(btn);

  if (block.open) {
    const body = document.createElement('div');
    body.className = `think-body${block.streaming ? ' stream-cursor' : ''}`;
    if (block.id) body.setAttribute('data-think-id', block.id);
    body.textContent = block.text || '…';
    card.append(body);
  }
  return card;
}
