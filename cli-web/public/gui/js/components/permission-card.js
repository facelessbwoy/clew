/**
 * Interactive Allow / Deny prompt card mapped to `control_request` -> `control_response`.
 */
export function renderPermissionCard(item, onDecision) {
  const card = document.createElement('div');
  card.className = `perm-card${item.resolution ? ' resolved' : ''}`;

  const title = document.createElement('div');
  title.className = 'perm-title';
  const left = document.createElement('span');
  left.textContent = item.resolution
    ? `${item.toolName} — ${item.resolution === 'allow' ? 'allowed' : 'denied'}`
    : `Permission requested: ${item.toolName}`;
  title.append(left);
  card.append(title);

  const pre = document.createElement('pre');
  pre.className = 'tool-pre';
  pre.textContent = JSON.stringify(item.input || {}, null, 2);
  card.append(pre);

  if (!item.resolution) {
    const actions = document.createElement('div');
    actions.className = 'perm-actions';

    const allowBtn = document.createElement('button');
    allowBtn.type = 'button';
    allowBtn.className = 'perm-btn allow';
    allowBtn.textContent = 'Allow';
    allowBtn.addEventListener('click', () => onDecision(item, true));

    const denyBtn = document.createElement('button');
    denyBtn.type = 'button';
    denyBtn.className = 'perm-btn deny';
    denyBtn.textContent = 'Deny';
    denyBtn.addEventListener('click', () => onDecision(item, false));

    actions.append(allowBtn, denyBtn);
    card.append(actions);
  }
  return card;
}
