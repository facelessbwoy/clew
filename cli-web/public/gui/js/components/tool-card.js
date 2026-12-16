/**
 * Structured Tool Use + Tool Result card.
 * Keeps summaries readable (file path / command / query) with expandable JSON & output.
 */
function summarizeInput(name, input, inputRaw) {
  if (input && typeof input === 'object') {
    if (input.file_path) return String(input.file_path);
    if (input.path) return String(input.path);
    if (input.command) return String(input.command);
    if (input.pattern) return String(input.pattern);
    if (input.query) return String(input.query);
    if (input.url) return String(input.url);
    const keys = Object.keys(input);
    if (keys.length) return keys.slice(0, 3).join(', ');
  }
  if (inputRaw) return inputRaw.slice(0, 80);
  return name === 'Tool' ? '…' : 'working…';
}

export function renderToolCard(block, onToggle) {
  const statusCls = block.status === 'err' ? 'error' : block.status === 'ok' ? 'done' : '';
  const card = document.createElement('div');
  card.className = `tool-card ${statusCls}`.trim();

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'tool-head';
  head.setAttribute('aria-expanded', String(Boolean(block.open)));

  const badge = document.createElement('span');
  badge.className = 'tool-badge';
  badge.textContent = block.name;

  const summary = document.createElement('span');
  summary.className = 'tool-summary';
  summary.textContent = summarizeInput(block.name, block.input, block.inputRaw);

  const status = document.createElement('span');
  status.className = `tool-status ${block.status === 'err' ? 'err' : block.status === 'ok' ? 'ok' : 'running'}`;
  status.textContent = block.status === 'err' ? 'error' : block.status === 'ok' ? 'done' : 'running';

  head.append(badge, summary, status);
  head.addEventListener('click', () => onToggle(block.id));
  card.append(head);

  if (block.open) {
    const body = document.createElement('div');
    body.className = 'tool-body';

    const inLabel = document.createElement('div');
    inLabel.className = 'tool-sublabel';
    inLabel.textContent = 'Input';
    const inPre = document.createElement('pre');
    inPre.className = 'tool-pre';
    inPre.textContent = block.input
      ? JSON.stringify(block.input, null, 2)
      : (block.inputRaw || '{}');
    body.append(inLabel, inPre);

    if (block.resultText || block.status !== 'running') {
      const outLabel = document.createElement('div');
      outLabel.className = 'tool-sublabel';
      outLabel.textContent = block.isError ? 'Error' : 'Result';
      const outPre = document.createElement('pre');
      outPre.className = `tool-pre${block.isError ? ' error' : ''}`;
      outPre.textContent = block.resultText || '(empty output)';
      body.append(outLabel, outPre);
    }
    card.append(body);
  }
  return card;
}
