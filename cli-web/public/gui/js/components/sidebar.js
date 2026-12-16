/**
 * Session inspector & CLI-to-GUI event mapping sidebar (collapsible drawer on mobile).
 */
const EVENT_MAP = [
  ['system:init', 'Header & Tools'],
  ['thinking_delta', 'Thinking Card'],
  ['text_delta', 'Markdown Reply'],
  ['tool_use', 'Tool Card (input)'],
  ['tool_result', 'Tool Card (output)'],
  ['control_request', 'Allow / Deny Card'],
  ['result', 'Usage & Cost'],
  ['buddy', 'Buddy Pill'],
];

function makeRow(label, value) {
  const row = document.createElement('div');
  row.className = 'sb-row';
  const l = document.createElement('span');
  l.className = 'sb-label';
  l.textContent = label;
  const v = document.createElement('span');
  v.className = 'sb-val';
  v.textContent = value;
  v.title = value;
  row.append(l, v);
  return row;
}

export function mountSidebar(root) {
  return {
    update(state) {
      root.innerHTML = '';

      // 1. Session metadata
      const secSession = document.createElement('div');
      secSession.className = 'sb-section';
      const h1 = document.createElement('div');
      h1.className = 'sb-heading';
      h1.textContent = 'Session';
      const card1 = document.createElement('div');
      card1.className = 'sb-card';
      card1.append(
        makeRow('Status', state.busy ? 'streaming' : state.connection),
        makeRow('Provider', state.session.provider || 'anthropic'),
        makeRow('Model', state.session.model || 'default'),
        makeRow('Mode', state.session.permissionMode || 'default'),
        makeRow('Key', state.session.hasApiKey ? 'configured' : 'missing'),
        makeRow('Workspace', state.session.cwd || 'connecting…'),
      );
      secSession.append(h1, card1);

      // 2. Usage / cost
      const secUsage = document.createElement('div');
      secUsage.className = 'sb-section';
      const h2 = document.createElement('div');
      h2.className = 'sb-heading';
      h2.textContent = 'Usage';
      const card2 = document.createElement('div');
      card2.className = 'sb-card';
      card2.append(
        makeRow('Turns', String(state.usage.turns)),
        makeRow('Tokens in/out', `${state.usage.inputTokens} / ${state.usage.outputTokens}`),
        makeRow('Est. cost', `$${state.usage.totalCostUsd.toFixed(4)}`),
        makeRow('Last turn', state.usage.lastDurationMs ? `${state.usage.lastDurationMs} ms` : '—'),
      );
      secUsage.append(h2, card2);

      // 3. Available tools from system:init
      const secTools = document.createElement('div');
      secTools.className = 'sb-section';
      const h3 = document.createElement('div');
      h3.className = 'sb-heading';
      h3.textContent = `Tools (${state.session.tools.length})`;
      const toolsBox = document.createElement('div');
      toolsBox.className = 'sb-tools';
      if (state.session.tools.length === 0) {
        const empty = document.createElement('span');
        empty.className = 'sb-chip';
        empty.textContent = 'loads on first turn';
        toolsBox.append(empty);
      } else {
        for (const t of state.session.tools) {
          const chip = document.createElement('span');
          chip.className = 'sb-chip';
          chip.textContent = t;
          toolsBox.append(chip);
        }
      }
      secTools.append(h3, toolsBox);

      // 4. Event mapping legend (scaffolding map)
      const secMap = document.createElement('div');
      secMap.className = 'sb-section';
      const h4 = document.createElement('div');
      h4.className = 'sb-heading';
      h4.textContent = 'CLI → GUI Map';
      const mapList = document.createElement('div');
      mapList.className = 'sb-map-list';
      for (const [src, dst] of EVENT_MAP) {
        const item = document.createElement('div');
        item.className = 'sb-map-item';
        const s = document.createElement('span');
        s.className = 'sb-map-src';
        s.textContent = src;
        const d = document.createElement('span');
        d.className = 'sb-map-dst';
        d.textContent = dst;
        item.append(s, d);
        mapList.append(item);
      }
      secMap.append(h4, mapList);

      root.append(secSession, secUsage, secTools, secMap);
    },
  };
}
