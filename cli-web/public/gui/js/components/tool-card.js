/**
 * Semantic tool-call mapper: maps Claude Code tool names to crisp icons,
 * tense-aware action verbs (Writing… -> Wrote / Running… -> Ran),
 * and expandable JSON/output.
 */
import { ICONS } from './icons.js';

const TOOL_MAP = {
  Read: { icon: ICONS.file, active: 'Reading…', done: 'Read', fail: 'Read' },
  Write: { icon: ICONS.file, active: 'Writing…', done: 'Wrote', fail: 'Write' },
  Edit: { icon: ICONS.edit, active: 'Editing…', done: 'Edited', fail: 'Edit' },
  NotebookEdit: { icon: ICONS.edit, active: 'Editing notebook…', done: 'Edited notebook', fail: 'Edit notebook' },
  Bash: { icon: ICONS.terminal, active: 'Running…', done: 'Ran', fail: 'Run' },
  Grep: { icon: ICONS.search, active: 'Searching…', done: 'Searched', fail: 'Search' },
  Glob: { icon: ICONS.search, active: 'Finding…', done: 'Found', fail: 'Find' },
  WebFetch: { icon: ICONS.globe, active: 'Fetching…', done: 'Fetched', fail: 'Fetch' },
  WebSearch: { icon: ICONS.globe, active: 'Searching web…', done: 'Searched web', fail: 'Web search' },
};

function shortPath(p) {
  const s = String(p || '');
  const parts = s.split('/').filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : s;
}

function summarizeInput(name, input, inputRaw) {
  if (input && typeof input === 'object') {
    if (input.file_path) return shortPath(input.file_path);
    if (input.path) return shortPath(input.path);
    if (input.command) return String(input.command);
    if (input.pattern) return String(input.pattern);
    if (input.query) return String(input.query);
    if (input.url) return String(input.url);
    const keys = Object.keys(input);
    if (keys.length) return keys.slice(0, 3).join(', ');
  }
  if (inputRaw) return inputRaw.slice(0, 80);
  return name === 'Tool' ? '…' : '';
}

export function getToolVerb(name, status) {
  const entry = TOOL_MAP[name];
  if (entry) {
    if (status === 'running') return entry.active;
    if (status === 'err') return entry.fail;
    return entry.done;
  }
  return status === 'running' ? `Running ${name}…` : name;
}

export function renderToolCard(block, onToggle) {
  const mapping = TOOL_MAP[block.name] || { icon: ICONS.wrench };
  const classes = ['tool-card'];
  if (block.open) classes.push('open');
  if (block.status === 'err') classes.push('error');

  const card = document.createElement('div');
  card.className = classes.join(' ');

  const head = document.createElement('button');
  head.type = 'button';
  head.className = 'tool-head';
  head.setAttribute('aria-expanded', String(Boolean(block.open)));

  const icon = document.createElement('span');
  icon.className = 'tool-icon';
  icon.innerHTML = mapping.icon;

  const verb = document.createElement('span');
  verb.className = 'tool-verb';
  verb.textContent = getToolVerb(block.name, block.status);

  const summary = document.createElement('span');
  summary.className = 'tool-summary';
  summary.textContent = summarizeInput(block.name, block.input, block.inputRaw);

  const count = Number(block.repeatCount || 1);
  let countEl = null;
  if (count > 1) {
    countEl = document.createElement('span');
    countEl.className = 'tool-count';
    countEl.textContent = `${count}×`;
  }

  const status = document.createElement('span');
  status.className = `tool-status ${block.status === 'err' ? 'err' : block.status === 'ok' ? 'ok' : 'running'}`;
  status.textContent = block.status === 'err' ? 'err' : block.status === 'ok' ? '✓' : '…';

  const chev = document.createElement('span');
  chev.className = 'tool-chev';
  chev.innerHTML = ICONS.chevRight;

  if (countEl) head.append(icon, verb, summary, countEl, status, chev);
  else head.append(icon, verb, summary, status, chev);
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
