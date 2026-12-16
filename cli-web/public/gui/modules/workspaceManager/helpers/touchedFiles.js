/**
 * Extracts workspace files touched by Claude Code (Write / Edit / Read) from the active chat.
 * Normalizes paths relative to session.cwd so they link cleanly with /api/workspace/*.
 */
const ACTION_RANK = { write: 3, edit: 2, read: 1 };

function normalizeRelPath(raw, cwd) {
  let p = String(raw || '').trim().replace(/\\/g, '/');
  if (!p) return '';
  const base = String(cwd || '').replace(/\\/g, '/').replace(/\/+$/, '');
  if (base && p.startsWith(base + '/')) {
    return p.slice(base.length + 1);
  }
  if (p.startsWith('/')) {
    return base ? '' : p.replace(/^\/+/, '');
  }
  if (p.startsWith('./')) p = p.slice(2);
  if (p === '..' || p.startsWith('../') || p.includes('/../')) return '';
  return p;
}

export function getTouchedFiles(state) {
  const cwd = state?.session?.cwd || '';
  const map = new Map(); // relPath -> { path, name, action, status, order }
  let order = 0;

  for (const item of state?.items || []) {
    if (item.kind !== 'assistant' || !Array.isArray(item.blocks)) continue;
    for (const b of item.blocks) {
      if (b.type !== 'tool_use') continue;
      let action = '';
      if (b.name === 'Write') action = 'write';
      else if (b.name === 'Edit' || b.name === 'NotebookEdit') action = 'edit';
      else if (b.name === 'Read') action = 'read';
      else continue;

      const raw = b.input && (b.input.file_path || b.input.path);
      const rel = normalizeRelPath(raw, cwd);
      if (!rel) continue;
      order += 1;

      const prev = map.get(rel);
      const name = rel.split('/').pop() || rel;
      if (!prev) {
        map.set(rel, { path: rel, name, action, status: b.status || 'ok', order });
      } else {
        prev.order = order;
        if (ACTION_RANK[action] >= ACTION_RANK[prev.action]) prev.action = action;
        prev.status = b.status || prev.status;
      }
    }
  }

  return [...map.values()].sort((a, b) => b.order - a.order);
}
