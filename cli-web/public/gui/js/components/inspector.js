/**
 * Compact Session / Tools / Event-Map modal opened from the top-right folder
 * icon or the sidebar's "Tools & skills" action.
 */
import { ICONS } from './icons.js';

const EVENT_MAP = [
  ['system:init', 'Header & Tools'],
  ['thinking_delta', 'Thought for Xs'],
  ['text_delta', 'Markdown Reply'],
  ['tool_use', 'Mapped Tool Row'],
  ['tool_result', 'Row Output / Err'],
  ['control_request', 'Allow / Deny Card'],
  ['result', 'Worked for Xs & Cost'],
  ['buddy', 'Buddy Micro-strip'],
];

function makeRow(label, value) {
  const row = document.createElement('div');
  row.className = 'ins-row';
  const l = document.createElement('span');
  l.className = 'ins-label';
  l.textContent = label;
  const v = document.createElement('span');
  v.className = 'ins-val';
  v.textContent = value;
  v.title = value;
  row.append(l, v);
  return row;
}

export function mountInspector(root, { getState, onClose }) {
  function setOpen(open) {
    root.hidden = !open;
    if (open) render(getState());
  }

  function render(state) {
    root.innerHTML = '';

    const dialog = document.createElement('div');
    dialog.className = 'settings-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Workspace & Tools');

    const head = document.createElement('div');
    head.className = 'settings-head';
    const title = document.createElement('h2');
    title.className = 'settings-title';
    title.textContent = 'Workspace & Tools';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hdr-icon-btn';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.innerHTML = ICONS.close;
    closeBtn.addEventListener('click', onClose);
    head.append(title, closeBtn);

    const body = document.createElement('div');
    body.className = 'settings-body';

    const secSession = document.createElement('div');
    secSession.className = 'ins-section';
    secSession.innerHTML = '<div class="ins-heading">Session</div>';
    const c1 = document.createElement('div');
    c1.className = 'ins-card';
    c1.append(
      makeRow('Status', state.busy ? 'streaming' : state.connection),
      makeRow('Provider', state.session.provider || 'anthropic'),
      makeRow('Model', state.session.model || 'default'),
      makeRow('Mode', state.session.permissionMode || 'default'),
      makeRow('API key', state.session.hasApiKey ? 'configured' : 'missing'),
      makeRow('Workspace', state.session.cwd || 'connecting…'),
    );
    secSession.append(c1);

    const secUsage = document.createElement('div');
    secUsage.className = 'ins-section';
    secUsage.innerHTML = '<div class="ins-heading">Usage</div>';
    const c2 = document.createElement('div');
    c2.className = 'ins-card';
    c2.append(
      makeRow('Turns', String(state.usage.turns)),
      makeRow('Tokens in / out', `${state.usage.inputTokens} / ${state.usage.outputTokens}`),
      makeRow('Est. cost', `$${state.usage.totalCostUsd.toFixed(4)}`),
      makeRow('Last turn', state.usage.lastDurationMs ? `${state.usage.lastDurationMs} ms` : '—'),
    );
    secUsage.append(c2);

    const secTools = document.createElement('div');
    secTools.className = 'ins-section';
    const h3 = document.createElement('div');
    h3.className = 'ins-heading';
    h3.textContent = `Loaded tools (${state.session.tools.length})`;
    const toolsBox = document.createElement('div');
    toolsBox.className = 'ins-tools';
    if (!state.session.tools.length) {
      const chip = document.createElement('span');
      chip.className = 'ins-chip';
      chip.textContent = 'loads on first turn';
      toolsBox.append(chip);
    } else {
      for (const t of state.session.tools) {
        const chip = document.createElement('span');
        chip.className = 'ins-chip';
        chip.textContent = t;
        toolsBox.append(chip);
      }
    }
    secTools.append(h3, toolsBox);

    const secMap = document.createElement('div');
    secMap.className = 'ins-section';
    secMap.innerHTML = '<div class="ins-heading">CLI → GUI Event Map</div>';
    const mapList = document.createElement('div');
    mapList.className = 'ins-map-list';
    for (const [src, dst] of EVENT_MAP) {
      const row = document.createElement('div');
      row.className = 'ins-map-item';
      const s = document.createElement('span');
      s.className = 'ins-map-src';
      s.textContent = src;
      const d = document.createElement('span');
      d.className = 'ins-map-dst';
      d.textContent = dst;
      row.append(s, d);
      mapList.append(row);
    }
    secMap.append(mapList);

    body.append(secSession, secUsage, secTools, secMap);
    dialog.append(head, body);
    root.append(dialog);
  }

  root.addEventListener('click', (e) => {
    if (e.target === root) onClose();
  });

  return { setOpen, refresh: () => { if (!root.hidden) render(getState()); } };
}
