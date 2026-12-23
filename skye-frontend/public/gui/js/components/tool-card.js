/**
 * Semantic tool-call mapper: maps Skye Agent tool names to crisp icons,
 * tense-aware action verbs (Writing… -> Wrote / Running… -> Ran),
 * and expandable JSON/output.
 */
import { ICONS } from './icons.js';
import { computeDiffRows, renderDiffView } from './diff-view.js';
import { renderAgentCard } from './agent-card.js';
import { renderMarkdown } from './markdown.js';
import { buildSearchResults } from './search-results.js';

const TOOL_MAP = {
  Read: { icon: ICONS.file, active: 'Reading…', done: 'Read', fail: 'Read' },
  Write: { icon: ICONS.file, active: 'Writing…', done: 'Wrote', fail: 'Write' },
  Edit: { icon: ICONS.edit, active: 'Editing…', done: 'Edited', fail: 'Edit' },
  MultiEdit: { icon: ICONS.edit, active: 'Editing…', done: 'Edited', fail: 'Edit' },
  Agent: { icon: ICONS.wrench, active: 'Running agent…', done: 'Agent', fail: 'Agent' },
  Task: { icon: ICONS.wrench, active: 'Running agent…', done: 'Agent', fail: 'Agent' },
  NotebookEdit: { icon: ICONS.edit, active: 'Editing notebook…', done: 'Edited notebook', fail: 'Edit notebook' },
  Bash: { icon: ICONS.terminal, active: 'Running…', done: 'Ran', fail: 'Run' },
  Grep: { icon: ICONS.search, active: 'Searching…', done: 'Searched', fail: 'Search' },
  Glob: { icon: ICONS.search, active: 'Finding…', done: 'Found', fail: 'Find' },
  WebFetch: { icon: ICONS.globe, active: 'Fetching…', done: 'Fetched', fail: 'Fetch' },
  WebSearch: { icon: ICONS.globe, active: 'Searching web…', done: 'Searched web', fail: 'Web search' },
};

function countLines(text) {
  const s = String(text ?? '').replace(/\r\n/g, '\n');
  if (!s) return 0;
  return s.split('\n').length;
}

function getToolDiffStats(name, input) {
  if (!input || typeof input !== 'object') return null;
  if (name === 'Write' && typeof input.content === 'string') {
    return { added: countLines(input.content), removed: 0, showRemoved: false };
  }
  if (name === 'Edit' && (typeof input.old_string === 'string' || typeof input.new_string === 'string')) {
    const diff = computeDiffRows(input.old_string ?? '', input.new_string ?? '');
    return { added: diff.added, removed: diff.removed, showRemoved: true };
  }
  if (name === 'MultiEdit' && Array.isArray(input.edits) && input.edits.length > 0) {
    let added = 0;
    let removed = 0;
    for (const edit of input.edits) {
      if (!edit || typeof edit !== 'object') continue;
      const diff = computeDiffRows(edit.old_string ?? '', edit.new_string ?? '');
      added += diff.added;
      removed += diff.removed;
    }
    return { added, removed, showRemoved: true };
  }
  return null;
}

function buildDiffStatsEl(stats, extraClass = '') {
  const wrap = document.createElement('span');
  wrap.className = `diff-stats${extraClass ? ` ${extraClass}` : ''}`;
  const add = document.createElement('span');
  add.className = 'diff-stat-add';
  add.textContent = `+${stats.added}`;
  wrap.append(add);
  if (stats.showRemoved) {
    const sep = document.createTextNode(' ');
    const del = document.createElement('span');
    del.className = 'diff-stat-del';
    del.textContent = `−${stats.removed}`;
    wrap.append(sep, del);
  }
  return wrap;
}

function shortPath(p) {
  const s = String(p || '');
  const parts = s.split('/').filter(Boolean);
  return parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : s;
}

function summarizeInput(name, input, inputRaw) {
  if (input && typeof input === 'object') {
    if ((name === 'Agent' || name === 'Task') && input.description) return String(input.description);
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

const TODO_VERBS = {
  create: { running: 'Creating plan', done: 'Created plan', fail: "Couldn't create plan" },
  update: { running: 'Updating plan', done: 'Updated plan', fail: "Couldn't update plan" },
};

function renderTodoCard(block, updateIndex) {
  const v = updateIndex > 0 ? TODO_VERBS.update : TODO_VERBS.create;
  const card = document.createElement('div');
  card.className = `tool-card todo-card${block.status === 'err' ? ' error' : ''}`;

  // Static header (never clickable, no chevron): icon + tense-aware verb + status
  const head = document.createElement('div');
  head.className = 'tool-head todo-head';
  const icon = document.createElement('span');
  icon.className = 'tool-icon';
  icon.innerHTML = ICONS.checklistRtl;
  const verb = document.createElement('span');
  verb.className = 'tool-verb';
  verb.textContent = block.status === 'running' ? v.running : block.status === 'err' ? v.fail : v.done;
  const status = document.createElement('span');
  status.className = `tool-status ${block.status === 'err' ? 'err' : block.status === 'ok' ? 'ok' : 'running'}`;
  status.textContent = block.status === 'err' ? 'err' : block.status === 'ok' ? '✓' : '…';
  head.append(icon, verb, status);
  card.append(head);

  // Always-visible record: the task list with circular checkboxes
  let todos = block.input && typeof block.input === 'object' ? block.input.todos : null;
  if (!Array.isArray(todos) && block.inputRaw) {
    try {
      const parsed = JSON.parse(block.inputRaw);
      if (parsed && Array.isArray(parsed.todos)) todos = parsed.todos;
    } catch {
      // partial JSON while streaming
    }
  }
  const list = document.createElement('ul');
  list.className = 'todo-list';
  for (const t of Array.isArray(todos) ? todos : []) {
    if (!t || typeof t !== 'object') continue;
    const li = document.createElement('li');
    const st = ['completed', 'in_progress', 'pending'].includes(t.status) ? t.status : 'pending';
    li.className = `todo-item ${st}`;
    const box = document.createElement('span');
    box.className = 'todo-box';
    if (st === 'completed') {
      box.innerHTML = '<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5.2l2 2 4-4.4" /></svg>';
    }
    const text = document.createElement('span');
    text.className = 'todo-text';
    text.textContent = String(t.content || '');
    li.append(box, text);
    list.append(li);
  }
  card.append(list);
  return card;
}

/** Last TodoWrite block across the timeline (drives the composer plan strip). */
export function findLastTodoBlock(items) {
  if (!Array.isArray(items)) return null;
  for (let i = items.length - 1; i >= 0; i--) {
    const blocks = items[i] && items[i].blocks;
    if (!Array.isArray(blocks)) continue;
    for (let j = blocks.length - 1; j >= 0; j--) {
      const b = blocks[j];
      if (b && b.name === 'TodoWrite' && ((b.input && Array.isArray(b.input.todos)) || b.inputRaw)) return b;
    }
  }
  return null;
}

export function renderToolCard(block, onToggle, opts = {}) {
  if (block.name === 'Agent' || block.name === 'Task') {
    return renderAgentCard(block, onToggle, opts.onToggleSubBlock);
  }
  if (block.name === 'TodoWrite') {
    return renderTodoCard(block, opts.updateIndex || 0);
  }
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

  const diffStats = getToolDiffStats(block.name, block.input);
  const count = Number(block.repeatCount || 1);
  const headTail = [];
  if (diffStats) headTail.push(buildDiffStatsEl(diffStats, 'tool-diff-stats'));
  if (count > 1) {
    const countEl = document.createElement('span');
    countEl.className = 'tool-count';
    countEl.textContent = `${count}×`;
    headTail.push(countEl);
  }

  const status = document.createElement('span');
  status.className = `tool-status ${block.status === 'err' ? 'err' : block.status === 'ok' ? 'ok' : 'running'}`;
  status.textContent = block.status === 'err' ? 'err' : block.status === 'ok' ? '✓' : '…';

  const chev = document.createElement('span');
  chev.className = 'tool-chev';
  chev.innerHTML = ICONS.chevRight;

  head.append(icon, verb, summary, ...headTail, status, chev);
  head.addEventListener('click', () => onToggle(block.id));
  card.append(head);

  if (block.open) {
    const body = document.createElement('div');
    body.className = 'tool-body';

    let input = block.input && typeof block.input === 'object' ? block.input : null;
    // Mid-stream the parsed input may not exist yet — try the accumulated raw JSON
    // so WebSearch/WebFetch cards already show Query:/Url: rows while streaming.
    if (!input && (block.name === 'WebSearch' || block.name === 'WebFetch') && block.inputRaw) {
      try {
        const parsed = JSON.parse(block.inputRaw);
        if (parsed && typeof parsed === 'object') input = parsed;
      } catch {
        // partial JSON — keep the generic display until it completes
      }
    }
    if (block.name === 'Bash' && input && typeof input.command === 'string') {
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const inPre = document.createElement('pre');
      inPre.className = 'tool-pre';
      inPre.textContent = `$ ${input.command}`;
      body.append(inLabel, inPre);
    } else if (block.name === 'Write' && input && typeof input.content === 'string') {
      const inRow = document.createElement('div');
      inRow.className = 'tool-sublabel-row';
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      inRow.append(inLabel, buildDiffStatsEl(diffStats, 'tool-diff-stats'));
      const inPre = document.createElement('pre');
      inPre.className = 'tool-pre';
      inPre.textContent = input.content;
      body.append(inRow, inPre);
    } else if (block.name === 'Edit' && input && (typeof input.old_string === 'string' || typeof input.new_string === 'string')) {
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const diffEl = renderDiffView(input.old_string ?? '', input.new_string ?? '', {
        isNewFile: false,
        label: input.file_path ? shortPath(input.file_path) : 'Changes',
      });
      body.append(inLabel, diffEl);
    } else if (block.name === 'MultiEdit' && input && Array.isArray(input.edits) && input.edits.length > 0) {
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const stack = document.createElement('div');
      stack.className = 'tool-diff-stack';
      const baseLabel = input.file_path ? shortPath(input.file_path) : 'Edit';
      input.edits.forEach((edit, idx) => {
        if (!edit || typeof edit !== 'object') return;
        stack.append(renderDiffView(edit.old_string ?? '', edit.new_string ?? '', {
          isNewFile: false,
          label: input.edits.length > 1 ? `${baseLabel} (#${idx + 1})` : baseLabel,
        }));
      });
      body.append(inLabel, stack);
    } else if (block.name === 'WebSearch' && input && typeof input.query === 'string') {
      // Human-readable query row instead of raw JSON
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const kv = document.createElement('div');
      kv.className = 'tool-kv';
      const row = document.createElement('div');
      row.className = 'tool-kv-row';
      const k = document.createElement('span');
      k.className = 'tool-kv-key';
      k.textContent = 'Query:';
      const v = document.createElement('span');
      v.className = 'tool-kv-val';
      v.textContent = input.query;
      row.append(k, v);
      kv.append(row);
      body.append(inLabel, kv);
    } else if (block.name === 'WebFetch' && input && typeof input.url === 'string') {
      // Human-readable Url:/Prompt: rows instead of raw JSON
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const kv = document.createElement('div');
      kv.className = 'tool-kv';
      const addRow = (key, val) => {
        const row = document.createElement('div');
        row.className = 'tool-kv-row';
        const k = document.createElement('span');
        k.className = 'tool-kv-key';
        k.textContent = key;
        const v = document.createElement('span');
        v.className = 'tool-kv-val';
        v.textContent = val;
        row.append(k, v);
        kv.append(row);
      };
      addRow('Url:', input.url);
      if (typeof input.prompt === 'string' && input.prompt) addRow('Prompt:', input.prompt);
      body.append(inLabel, kv);
    } else {
      const inLabel = document.createElement('div');
      inLabel.className = 'tool-sublabel';
      inLabel.textContent = 'Input';
      const inPre = document.createElement('pre');
      inPre.className = 'tool-pre';
      inPre.textContent = block.input
        ? JSON.stringify(block.input, null, 2)
        : (block.inputRaw || '{}');
      body.append(inLabel, inPre);
    }

    if (block.resultText || block.status !== 'running') {
      const outLabel = document.createElement('div');
      outLabel.className = 'tool-sublabel';
      outLabel.textContent = block.isError ? 'Error' : 'Result';
      body.append(outLabel);

      if (block.isError) {
        const outPre = document.createElement('pre');
        outPre.className = 'tool-pre error';
        outPre.textContent = block.resultText || '(empty output)';
        body.append(outPre);
      } else if (block.name === 'WebSearch' && block.resultText) {
        // Search-engine style list with favicons — never raw JSON
        body.append(buildSearchResults(block.resultText));
      } else if (block.name === 'WebFetch' && block.resultText) {
        // Fetched pages are markdown — render them properly
        const mdDiv = document.createElement('div');
        mdDiv.className = 'tool-md';
        mdDiv.innerHTML = renderMarkdown(block.resultText);
        body.append(mdDiv);
      } else {
        const outPre = document.createElement('pre');
        outPre.className = 'tool-pre';
        outPre.textContent = block.resultText || '(empty output)';
        body.append(outPre);
      }
    }
    card.append(body);
  }
  return card;
}
