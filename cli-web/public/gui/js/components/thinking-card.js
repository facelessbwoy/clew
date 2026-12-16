/**
 * Collapsible Thinking / Thoughts block for streaming reasoning_content.
 */
export function renderThinkingCard(block, onToggle) {
  const card = document.createElement('div');
  card.className = `think-card${block.open ? ' open' : ''}`;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'think-toggle';
  btn.setAttribute('aria-expanded', String(Boolean(block.open)));

  const chev = document.createElement('span');
  chev.className = 'think-chev';
  chev.textContent = '▸';

  const label = document.createElement('span');
  label.className = 'think-label';
  label.textContent = block.streaming ? 'Thinking…' : 'Thought';

  const meta = document.createElement('span');
  meta.className = 'think-meta';
  meta.textContent = `${block.text.length} chars`;

  btn.append(chev, label, meta);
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
