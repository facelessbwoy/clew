/**
 * Lightweight line-based unified diff builder and DOM renderer for permission cards.
 * Uses LCS for accurate hunk lines, with context trimming and +/- stats.
 */
function splitLines(text) {
  const s = String(text ?? '');
  if (!s) return [];
  return s.replace(/\r\n/g, '\n').split('\n');
}

export function computeDiffRows(oldText, newText, { context = 3, maxInputLines = 300 } = {}) {
  const a = splitLines(oldText);
  const b = splitLines(newText);

  // Fallback for very large files to avoid O(n*m) memory pressure on mobile.
  if (a.length * b.length > maxInputLines * maxInputLines) {
    const rows = [];
    a.slice(0, 60).forEach((line, i) => rows.push({ type: 'del', oldNo: i + 1, newNo: null, text: line }));
    b.slice(0, 60).forEach((line, i) => rows.push({ type: 'add', oldNo: null, newNo: i + 1, text: line }));
    return { rows, added: b.length, removed: a.length, truncated: true };
  }

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j]
        ? dp[i + 1][j + 1] + 1
        : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw = [];
  let i = 0;
  let j = 0;
  let added = 0;
  let removed = 0;
  while (i < m || j < n) {
    if (i < m && j < n && a[i] === b[j]) {
      raw.push({ type: 'ctx', oldNo: i + 1, newNo: j + 1, text: a[i] });
      i++; j++;
    } else if (i < m && (j === n || dp[i + 1][j] >= dp[i][j + 1])) {
      raw.push({ type: 'del', oldNo: i + 1, newNo: null, text: a[i] });
      removed++; i++;
    } else {
      raw.push({ type: 'add', oldNo: null, newNo: j + 1, text: b[j] });
      added++; j++;
    }
  }

  // Keep only changed lines plus surrounding context window.
  const keep = new Uint8Array(raw.length);
  for (let k = 0; k < raw.length; k++) {
    if (raw[k].type !== 'ctx') {
      const start = Math.max(0, k - context);
      const end = Math.min(raw.length - 1, k + context);
      for (let p = start; p <= end; p++) keep[p] = 1;
    }
  }

  const rows = [];
  let skipping = false;
  for (let k = 0; k < raw.length; k++) {
    if (keep[k]) {
      rows.push(raw[k]);
      skipping = false;
    } else if (!skipping) {
      rows.push({ type: 'gap', oldNo: null, newNo: null, text: '···' });
      skipping = true;
    }
  }
  if (rows.length === 0 && raw.length > 0) {
    return { rows: raw.slice(0, 12), added: 0, removed: 0, truncated: false };
  }
  return { rows, added, removed, truncated: false };
}

export function renderDiffView(oldText, newText, { isNewFile = false, label = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'diff-view';

  let data;
  if (isNewFile) {
    const lines = splitLines(newText);
    data = {
      rows: lines.slice(0, 160).map((text, idx) => ({ type: 'add', oldNo: null, newNo: idx + 1, text })),
      added: lines.length,
      removed: 0,
      truncated: lines.length > 160,
    };
  } else {
    data = computeDiffRows(oldText, newText);
  }

  const head = document.createElement('div');
  head.className = 'diff-head';
  const name = document.createElement('span');
  name.className = 'diff-file';
  name.textContent = label || (isNewFile ? 'New file' : 'Changes');
  const stats = document.createElement('span');
  stats.className = 'diff-stats';
  stats.innerHTML = `<span class="diff-stat-add">+${data.added}</span>`
    + (isNewFile ? '' : ` <span class="diff-stat-del">−${data.removed}</span>`);
  head.append(name, stats);
  wrap.append(head);

  const body = document.createElement('div');
  body.className = 'diff-body';
  for (const row of data.rows) {
    const line = document.createElement('div');
    line.className = `diff-line diff-${row.type}`;
    const ln = document.createElement('span');
    ln.className = 'diff-ln';
    ln.textContent = row.type === 'gap' ? '' : String(row.newNo ?? row.oldNo ?? '');
    const sig = document.createElement('span');
    sig.className = 'diff-sig';
    sig.textContent = row.type === 'add' ? '+' : row.type === 'del' ? '−' : ' ';
    const code = document.createElement('span');
    code.className = 'diff-text';
    code.textContent = row.text;
    line.append(ln, sig, code);
    body.append(line);
  }
  if (data.truncated) {
    const note = document.createElement('div');
    note.className = 'diff-line diff-gap';
    note.textContent = '… diff preview truncated';
    body.append(note);
  }
  wrap.append(body);
  return wrap;
}
