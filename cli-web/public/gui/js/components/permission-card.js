/**
 * Dynamic permission card driven directly by Claude Code's real `can_use_tool` payload:
 * - Renders real diffs for Write (via /api/tool/file-raw), Edit, and MultiEdit inputs
 * - Shows clean command block for Bash and key/value params for other tools (+ collapsible Raw JSON)
 * - Builds action options dynamically from `permission_suggestions[]` (updatedPermissions)
 * - Supports inline input editing (updatedInput / Amend), deny feedback message, and interrupt
 */
import { renderDiffView } from './diff-view.js';
import { ICONS } from './icons.js';

const filePreviewCache = new Map(); // `${reqId}:${path}` -> { status, exists, content, truncated }
const draftStateMap = new Map(); // reqId -> { rawOpen, amendOpen, amendText, denyOpen, denyMsg }

const DEST_LABELS = {
  session: 'this session',
  localSettings: 'local settings',
  projectSettings: 'project settings',
  userSettings: 'user settings',
  cliArg: 'CLI arg',
};

const MODE_LABELS = {
  acceptEdits: 'Allow all edits',
  bypassPermissions: 'Bypass all permissions',
  default: 'Use default prompts',
  plan: 'Switch to plan mode',
  dontAsk: 'Don’t ask again',
};

function getDraft(reqId) {
  let d = draftStateMap.get(reqId);
  if (!d) {
    d = { rawOpen: false, amendOpen: false, amendText: '', denyOpen: false, denyMsg: '' };
    draftStateMap.set(reqId, d);
  }
  return d;
}

function baseName(p) {
  const parts = String(p || '').split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || String(p || '');
}

function formatRule(rule) {
  if (!rule || !rule.toolName) return '';
  return rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName;
}

function formatSuggestionLabel(sug) {
  if (!sug || typeof sug !== 'object') return 'Apply suggested rule';
  const dest = DEST_LABELS[sug.destination] || sug.destination || '';
  const suffix = dest ? ` (${dest})` : '';

  switch (sug.type) {
    case 'setMode': {
      const base = MODE_LABELS[sug.mode] || `Set mode to ${sug.mode}`;
      return `${base}${suffix}`;
    }
    case 'addRules': {
      const list = (sug.rules || []).map(formatRule).filter(Boolean).join(', ');
      const verb = sug.behavior === 'deny' ? 'Always deny' : sug.behavior === 'ask' ? 'Always ask for' : 'Always allow';
      return `${verb}${list ? ` ${list}` : ''}${suffix}`;
    }
    case 'replaceRules': {
      const list = (sug.rules || []).map(formatRule).filter(Boolean).join(', ');
      return `Replace ${sug.behavior || ''} rules${list ? `: ${list}` : ''}${suffix}`;
    }
    case 'removeRules': {
      const list = (sug.rules || []).map(formatRule).filter(Boolean).join(', ');
      return `Remove rule${list ? `: ${list}` : ''}${suffix}`;
    }
    case 'addDirectories': {
      const dirs = (sug.directories || []).join(', ');
      return `Allow access to ${dirs || 'directory'}${suffix}`;
    }
    case 'removeDirectories': {
      const dirs = (sug.directories || []).join(', ');
      return `Remove directory ${dirs || ''}${suffix}`;
    }
    default:
      return `${sug.type || 'Apply permission'}${suffix}`;
  }
}

function detectAmendField(input) {
  if (!input || typeof input !== 'object') return null;
  if (typeof input.command === 'string') return { key: 'command', label: 'command' };
  if (typeof input.content === 'string') return { key: 'content', label: 'content' };
  if (typeof input.new_string === 'string') return { key: 'new_string', label: 'new_string' };
  return null;
}

function buildUpdatedInput(origInput, draft) {
  if (!draft.amendOpen || !draft.amendText) return origInput || {};
  const field = detectAmendField(origInput);
  if (field) {
    return { ...(origInput || {}), [field.key]: draft.amendText };
  }
  try {
    const parsed = JSON.parse(draft.amendText);
    return parsed && typeof parsed === 'object' ? parsed : (origInput || {});
  } catch {
    return origInput || {};
  }
}

function fetchFilePreview(reqId, filePath, targetEl, titleEl) {
  const key = `${reqId}:${filePath}`;
  const cached = filePreviewCache.get(key);
  if (cached && cached.status === 'done') return cached;
  if (!cached && typeof fetch === 'function') {
    filePreviewCache.set(key, { status: 'loading', exists: false, content: '' });
    fetch('/api/tool/file-raw', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: filePath }),
    })
      .then((res) => (res.ok ? res.json() : { exists: false, content: '' }))
      .then((data) => {
        const rec = {
          status: 'done',
          exists: Boolean(data.exists),
          content: String(data.content || ''),
          truncated: Boolean(data.truncated),
        };
        filePreviewCache.set(key, rec);
        if (targetEl.isConnected) {
          targetEl.innerHTML = '';
          if (rec.truncated) {
            targetEl.append(renderDiffView('', targetEl.dataset.proposed || '', { isNewFile: true, label: `${baseName(filePath)} (existing file too large to diff)` }));
          } else {
            targetEl.append(renderDiffView(rec.content, targetEl.dataset.proposed || '', { isNewFile: !rec.exists, label: rec.exists ? baseName(filePath) : `${baseName(filePath)} (new)` }));
          }
          if (titleEl && !titleEl.dataset.customTitle) {
            titleEl.textContent = `${rec.exists ? 'Overwrite' : 'Create'} ${baseName(filePath)}?`;
          }
        }
      })
      .catch(() => {
        filePreviewCache.set(key, { status: 'done', exists: false, content: '' });
      });
  }
  return cached || { status: 'loading', exists: false, content: '' };
}

function buildPreview(item, titleEl) {
  const input = item.input && typeof item.input === 'object' ? item.input : {};
  const wrap = document.createElement('div');
  wrap.className = 'perm-preview';

  // MultiEdit-style array of edits
  if (Array.isArray(input.edits) && input.edits.length > 0) {
    const fileLabel = baseName(input.file_path || '');
    for (const ed of input.edits) {
      wrap.append(renderDiffView(ed.old_string || '', ed.new_string || '', { label: fileLabel || 'Edit' }));
    }
    return wrap;
  }

  // Single Edit-style diff (old_string -> new_string)
  if (typeof input.old_string === 'string' && typeof input.new_string === 'string') {
    const lbl = baseName(input.file_path || '') + (input.replace_all ? ' (replace all)' : '');
    wrap.append(renderDiffView(input.old_string, input.new_string, { label: lbl || 'Edit' }));
    return wrap;
  }

  // File Write-style preview with live overwrite diff via /api/tool/file-raw
  if (typeof input.file_path === 'string' && typeof input.content === 'string') {
    const holder = document.createElement('div');
    holder.dataset.proposed = input.content;
    const cached = fetchFilePreview(item.requestId, input.file_path, holder, titleEl);
    if (cached.status === 'done') {
      if (titleEl && !titleEl.dataset.customTitle) {
        titleEl.textContent = `${cached.exists ? 'Overwrite' : 'Create'} ${baseName(input.file_path)}?`;
      }
      holder.append(renderDiffView(cached.content, input.content, {
        isNewFile: !cached.exists || Boolean(cached.truncated),
        label: cached.exists ? baseName(input.file_path) : `${baseName(input.file_path)} (new)`,
      }));
    } else {
      holder.append(renderDiffView('', input.content, { isNewFile: true, label: baseName(input.file_path) }));
    }
    wrap.append(holder);
    return wrap;
  }

  // Shell command preview
  if (typeof input.command === 'string') {
    if (input.description) {
      const desc = document.createElement('div');
      desc.className = 'perm-meta-line';
      desc.textContent = input.description;
      wrap.append(desc);
    }
    const cmd = document.createElement('pre');
    cmd.className = 'perm-cmd';
    cmd.textContent = `$ ${input.command}`;
    wrap.append(cmd);
    return wrap;
  }

  // Generic structured key/value summary for any other tool (WebSearch, MCP, etc.)
  const entries = Object.entries(input);
  if (entries.length > 0) {
    const kv = document.createElement('div');
    kv.className = 'perm-kv';
    for (const [k, v] of entries) {
      const row = document.createElement('div');
      row.className = 'perm-kv-row';
      const keyEl = document.createElement('span');
      keyEl.className = 'perm-kv-key';
      keyEl.textContent = k;
      const valEl = document.createElement('span');
      valEl.className = 'perm-kv-val';
      valEl.textContent = typeof v === 'string' ? v : JSON.stringify(v);
      row.append(keyEl, valEl);
      kv.append(row);
    }
    wrap.append(kv);
  }
  return wrap;
}

export function formatPermissionSuggestions(suggestions) {
  return (Array.isArray(suggestions) ? suggestions : []).map(formatSuggestionLabel);
}

export function renderPermissionCard(item, onDecision) {
  const draft = getDraft(item.requestId);
  const input = item.input && typeof item.input === 'object' ? item.input : {};
  const suggestions = Array.isArray(item.suggestions) ? item.suggestions : [];

  const card = document.createElement('div');
  card.className = 'perm-card';

  const header = document.createElement('div');
  header.className = 'perm-header';
  const titleEl = document.createElement('div');
  titleEl.className = 'perm-title';
  const customTitle = item.title || item.displayName || '';
  if (customTitle) {
    titleEl.dataset.customTitle = '1';
    titleEl.textContent = customTitle;
  } else if (typeof input.file_path === 'string' && (typeof input.old_string === 'string' || Array.isArray(input.edits))) {
    titleEl.textContent = `Edit ${baseName(input.file_path)}?`;
  } else if (typeof input.file_path === 'string' && typeof input.content === 'string') {
    titleEl.textContent = `Write ${baseName(input.file_path)}?`;
  } else {
    titleEl.textContent = `Allow ${item.toolName}?`;
  }

  const badge = document.createElement('span');
  badge.className = 'perm-tool-badge';
  badge.textContent = item.toolName;
  header.append(titleEl, badge);
  card.append(header);

  // Real protocol metadata lines (rendered only when provided by Claude Code)
  for (const text of [item.description, item.decisionReason, item.blockedPath ? `Path: ${item.blockedPath}` : '']) {
    if (!text) continue;
    const meta = document.createElement('div');
    meta.className = 'perm-meta-line';
    meta.textContent = text;
    card.append(meta);
  }

  // Rich preview (diff / shell command / key-value params)
  card.append(buildPreview(item, titleEl));

  // Optional inline links: Amend input & Raw JSON
  const utilRow = document.createElement('div');
  utilRow.className = 'perm-util-row';

  const amendToggle = document.createElement('button');
  amendToggle.type = 'button';
  amendToggle.className = 'perm-link-btn';
  amendToggle.textContent = draft.amendOpen ? 'Hide amend' : 'Amend input';
  const amendBox = document.createElement('textarea');
  amendBox.className = 'perm-amend-input';
  amendBox.rows = 5;
  amendBox.hidden = !draft.amendOpen;
  if (!draft.amendText) {
    const field = detectAmendField(input);
    draft.amendText = field ? String(input[field.key] ?? '') : JSON.stringify(input, null, 2);
  }
  amendBox.value = draft.amendText;
  amendBox.addEventListener('input', () => { draft.amendText = amendBox.value; });
  amendToggle.addEventListener('click', () => {
    draft.amendOpen = !draft.amendOpen;
    amendBox.hidden = !draft.amendOpen;
    amendToggle.textContent = draft.amendOpen ? 'Hide amend' : 'Amend input';
    if (draft.amendOpen) amendBox.focus();
  });

  const rawToggle = document.createElement('button');
  rawToggle.type = 'button';
  rawToggle.className = 'perm-link-btn';
  rawToggle.innerHTML = `<span>Raw input</span><span class="perm-chev${draft.rawOpen ? ' open' : ''}">${ICONS.chevRight}</span>`;
  const rawPre = document.createElement('pre');
  rawPre.className = 'tool-pre perm-raw';
  rawPre.hidden = !draft.rawOpen;
  rawPre.textContent = JSON.stringify(input, null, 2);
  rawToggle.addEventListener('click', () => {
    draft.rawOpen = !draft.rawOpen;
    rawPre.hidden = !draft.rawOpen;
    const ch = rawToggle.querySelector ? rawToggle.querySelector('.perm-chev') : null;
    if (ch) ch.className = `perm-chev${draft.rawOpen ? ' open' : ''}`;
  });

  utilRow.append(amendToggle, rawToggle);
  card.append(utilRow, amendBox, rawPre);

  const finish = (result) => {
    draftStateMap.delete(item.requestId);
    onDecision(item, result);
  };

  // Dynamic numbered CLI-style options driven straight from permission_suggestions[]
  const options = document.createElement('div');
  options.className = 'perm-options';
  let optNum = 1;

  const addOption = ({ label, cls, onClick }) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `perm-opt${cls ? ` ${cls}` : ''}`;
    const num = document.createElement('span');
    num.className = 'perm-opt-num';
    num.textContent = `${optNum++}.`;
    const txt = document.createElement('span');
    txt.className = 'perm-opt-label';
    txt.textContent = label;
    btn.append(num, txt);
    btn.addEventListener('click', onClick);
    options.append(btn);
  };

  addOption({
    label: 'Yes',
    cls: 'primary',
    onClick: () => finish({
      behavior: 'allow',
      updatedInput: buildUpdatedInput(input, draft),
      toolUseID: item.toolUseId || undefined,
      decisionClassification: 'user_temporary',
    }),
  });

  for (const sug of suggestions) {
    const rawLabel = formatSuggestionLabel(sug);
    const label = rawLabel ? rawLabel.charAt(0).toLowerCase() + rawLabel.slice(1) : 'apply suggested rule';
    addOption({
      label: `Yes, ${label}`,
      onClick: () => finish({
        behavior: 'allow',
        updatedInput: buildUpdatedInput(input, draft),
        updatedPermissions: [sug],
        toolUseID: item.toolUseId || undefined,
        decisionClassification: 'user_permanent',
      }),
    });
  }

  addOption({
    label: 'No',
    cls: 'danger',
    onClick: () => finish({
      behavior: 'deny',
      message: draft.denyMsg.trim() || 'Denied by user in GUI.',
      toolUseID: item.toolUseId || undefined,
      decisionClassification: 'user_reject',
    }),
  });

  card.append(options);

  // Optional feedback ("No, tell Claude what to do differently") + Deny & stop
  const footRow = document.createElement('div');
  footRow.className = 'perm-foot-row';

  const noteToggle = document.createElement('button');
  noteToggle.type = 'button';
  noteToggle.className = 'perm-link-btn';
  noteToggle.textContent = draft.denyOpen ? 'Cancel note' : 'Deny with note…';

  const stopBtn = document.createElement('button');
  stopBtn.type = 'button';
  stopBtn.className = 'perm-link-btn warn';
  stopBtn.textContent = 'Deny & stop turn';
  stopBtn.addEventListener('click', () => finish({
    behavior: 'deny',
    message: draft.denyMsg.trim() || 'Denied and stopped by user in GUI.',
    interrupt: true,
    toolUseID: item.toolUseId || undefined,
    decisionClassification: 'user_reject',
  }));

  const denyWrap = document.createElement('div');
  denyWrap.className = 'perm-deny-row';
  denyWrap.hidden = !draft.denyOpen;
  const denyInput = document.createElement('input');
  denyInput.type = 'text';
  denyInput.className = 'perm-deny-input';
  denyInput.placeholder = 'Tell Claude what to do differently…';
  denyInput.value = draft.denyMsg;
  denyInput.addEventListener('input', () => { draft.denyMsg = denyInput.value; });
  const denySend = document.createElement('button');
  denySend.type = 'button';
  denySend.className = 'perm-btn deny';
  denySend.textContent = 'Send';
  const sendDenyNote = () => finish({
    behavior: 'deny',
    message: denyInput.value.trim() || 'Denied by user in GUI.',
    toolUseID: item.toolUseId || undefined,
    decisionClassification: 'user_reject',
  });
  denySend.addEventListener('click', sendDenyNote);
  denyInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendDenyNote();
  });
  denyWrap.append(denyInput, denySend);

  noteToggle.addEventListener('click', () => {
    draft.denyOpen = !draft.denyOpen;
    denyWrap.hidden = !draft.denyOpen;
    noteToggle.textContent = draft.denyOpen ? 'Cancel note' : 'Deny with note…';
    if (draft.denyOpen) denyInput.focus();
  });

  footRow.append(noteToggle, stopBtn);
  card.append(footRow, denyWrap);

  return card;
}
