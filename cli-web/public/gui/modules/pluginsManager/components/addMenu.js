/**
 * Add menu bottom-sheet / popover & real sub-dialogs matching screenshots:
 * - 045815: Upload plugin | Add custom connector | Create a plugin | Create with Claude | Add marketplace
 * - 045836: Add marketplace choice (Browse Anthropic sources | Add from a repository)
 * - 045851 / 045910: Add from a repository (owner/repo or Git URL, pill toggle switch, live Will add URL)
 * ZERO native OS <select> menus — uses reusable createCustomSelect() everywhere.
 */
import { ICONS } from '../../../js/components/icons.js';
import { createCustomSelect } from '../../../js/components/custom-select.js';
import { PLUGIN_ICONS, createSwitchToggle } from '../helpers/format.js';

function makeDialogShell(titleText, onClose) {
  const backdrop = document.createElement('div');
  backdrop.className = 'pl-sub-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'pl-sub-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', titleText);

  const head = document.createElement('div');
  head.className = 'pl-sub-head';
  const title = document.createElement('h3');
  title.className = 'pl-sub-title';
  title.textContent = titleText;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'hdr-icon-btn';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = ICONS.close;
  close.addEventListener('click', onClose);
  head.append(title, close);
  modal.append(head);
  backdrop.append(modal);
  return { backdrop, modal };
}

export function renderAddMenuSheet({ onPick, onClose }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'pl-sheet-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const sheet = document.createElement('div');
  sheet.className = 'pl-add-sheet';
  sheet.setAttribute('role', 'menu');

  const handle = document.createElement('div');
  handle.className = 'pl-sheet-handle';
  sheet.append(handle);

  const items = [
    ['upload', PLUGIN_ICONS.upload, 'Upload plugin'],
    ['connector', PLUGIN_ICONS.link, 'Add custom connector'],
    ['create', ICONS.edit, 'Create a plugin'],
    ['create-claude', ICONS.chatBubble, 'Create with Claude'],
    ['marketplace', PLUGIN_ICONS.globeNet, 'Add marketplace'],
  ];

  for (const [id, icon, label] of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pl-sheet-item';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = `${icon}<span>${label}</span>`;
    b.addEventListener('click', () => onPick(id));
    sheet.append(b);
  }

  backdrop.append(sheet);
  return backdrop;
}

export function renderMarketplaceChoiceModal({ onBrowseOfficial, onAddRepo, onClose }) {
  const { backdrop, modal } = makeDialogShell('Add marketplace', onClose);
  const body = document.createElement('div');
  body.className = 'pl-sub-body';

  const makeChoice = (icon, title, sub, handler) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pl-choice-card';
    const ic = document.createElement('span');
    ic.className = 'pl-choice-icon';
    ic.innerHTML = icon;
    const txt = document.createElement('div');
    txt.className = 'pl-choice-txt';
    const t = document.createElement('div');
    t.className = 'pl-choice-title';
    t.textContent = title;
    const s = document.createElement('div');
    s.className = 'pl-choice-sub';
    s.textContent = sub;
    txt.append(t, s);
    btn.append(ic, txt);
    btn.addEventListener('click', handler);
    return btn;
  };

  body.append(
    makeChoice(
      PLUGIN_ICONS.books,
      'Browse Anthropic sources',
      'Curated marketplaces of plugins from Anthropic and partners',
      onBrowseOfficial,
    ),
    makeChoice(
      PLUGIN_ICONS.gitBranch,
      'Add from a repository',
      'Sync a plugin marketplace from a GitHub repository or Git URL',
      onAddRepo,
    ),
  );

  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'pl-btn-secondary pl-btn-block';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', onClose);
  body.append(cancel);
  modal.append(body);
  return backdrop;
}

function previewRepoUrl(raw) {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (/^(https?:\/\/|git@)/i.test(v)) return v;
  if (/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(v)) return `https://github.com/${v}`;
  return v;
}

export function renderAddRepoModal({ onSync, onClose }) {
  const { backdrop, modal } = makeDialogShell('Add marketplace', onClose);
  const form = document.createElement('form');
  form.className = 'pl-sub-body';

  const warn = document.createElement('div');
  warn.className = 'pl-info-banner';
  warn.innerHTML = `${PLUGIN_ICONS.shield}<span>Only add marketplaces you trust, because third-party owners control their plugins and can change them later.</span>`;

  const label = document.createElement('label');
  label.className = 'pl-field-label';
  label.textContent = 'URL';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'pl-input';
  input.placeholder = 'owner/repo or https://github.com/org/repo.git';
  input.autocomplete = 'off';
  input.spellcheck = false;

  const hint = document.createElement('div');
  hint.className = 'pl-field-hint';
  hint.innerHTML = 'A GitHub <code>owner/repo</code> or a Git repository URL.';

  const toggleRow = document.createElement('div');
  toggleRow.className = 'pl-toggle-row';
  const toggleTxt = document.createElement('div');
  const tt = document.createElement('div');
  tt.className = 'pl-toggle-title';
  tt.textContent = 'Sync automatically';
  const ts = document.createElement('div');
  ts.className = 'pl-toggle-sub';
  ts.textContent = 'Keep plugins up to date when the repository changes on GitHub.';
  toggleTxt.append(tt, ts);
  const sw = createSwitchToggle({ checked: true, ariaLabel: 'Sync automatically' });
  toggleRow.append(toggleTxt, sw.el);

  const preview = document.createElement('div');
  preview.className = 'pl-repo-preview';
  preview.hidden = true;

  const errEl = document.createElement('div');
  errEl.className = 'pl-form-err';
  errEl.hidden = true;

  const syncBtn = document.createElement('button');
  syncBtn.type = 'submit';
  syncBtn.className = 'pl-btn-primary pl-btn-block';
  syncBtn.textContent = 'Sync';
  syncBtn.disabled = true;

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pl-btn-secondary pl-btn-block';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onClose);

  const updatePreview = () => {
    const val = input.value.trim();
    syncBtn.disabled = !val;
    const url = previewRepoUrl(val);
    if (url) {
      preview.hidden = false;
      preview.innerHTML = 'Will add <code></code>';
      preview.querySelector('code').textContent = url;
    } else {
      preview.hidden = true;
    }
  };
  input.addEventListener('input', updatePreview);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = input.value.trim();
    if (!val) return;
    errEl.hidden = true;
    syncBtn.disabled = true;
    syncBtn.textContent = 'Syncing…';
    try {
      await onSync({ source: val, autoUpdate: sw.isChecked() });
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message || 'Failed to add marketplace.';
      syncBtn.disabled = false;
      syncBtn.textContent = 'Sync';
    }
  });

  form.append(warn, label, input, hint, toggleRow, preview, errEl, syncBtn, cancelBtn);
  modal.append(form);
  if (typeof input.focus === 'function') setTimeout(() => input.focus(), 40);
  return backdrop;
}

export function renderAddConnectorModal({ onSubmit, onClose }) {
  const { backdrop, modal } = makeDialogShell('Add custom connector', onClose);
  const form = document.createElement('form');
  form.className = 'pl-sub-body';

  const makeField = (labelText, inputEl, hintText = '') => {
    const grp = document.createElement('div');
    grp.className = 'pl-field-grp';
    const l = document.createElement('label');
    l.className = 'pl-field-label';
    l.textContent = labelText;
    grp.append(l, inputEl);
    if (hintText) {
      const h = document.createElement('div');
      h.className = 'pl-field-hint';
      h.textContent = hintText;
      grp.append(h);
    }
    return grp;
  };

  const nameIn = document.createElement('input');
  nameIn.className = 'pl-input';
  nameIn.placeholder = 'my-mcp-server';
  nameIn.required = true;

  let transport = 'http';
  const urlIn = document.createElement('input');
  urlIn.className = 'pl-input';
  urlIn.placeholder = 'https://example.com/mcp/server';
  const urlGrp = makeField('Connector URL', urlIn, 'Full https:// endpoint of the MCP server.');

  const cmdIn = document.createElement('input');
  cmdIn.className = 'pl-input';
  cmdIn.placeholder = 'npx -y @modelcontextprotocol/server-filesystem .';
  const cmdGrp = makeField('Command', cmdIn, 'Executable and space-separated arguments.');
  cmdGrp.hidden = true;

  const headerIn = document.createElement('input');
  headerIn.className = 'pl-input';
  headerIn.placeholder = 'Authorization: Bearer ... (optional)';
  const hdrGrp = makeField('Header (optional)', headerIn);

  const transSel = createCustomSelect({
    label: 'Transport type',
    value: transport,
    options: [
      { value: 'http', label: 'Remote HTTP (Streamable MCP)', hint: 'Recommended for hosted servers' },
      { value: 'sse', label: 'Remote SSE', hint: 'Legacy Server-Sent Events endpoint' },
      { value: 'stdio', label: 'Local command (stdio)', hint: 'Spawn a local MCP executable' },
    ],
    onChange: (val) => {
      transport = val;
      const isStdio = val === 'stdio';
      urlGrp.hidden = isStdio;
      hdrGrp.hidden = isStdio;
      cmdGrp.hidden = !isStdio;
    },
  });
  transSel.el.classList.add('pl-cselect-full');

  const errEl = document.createElement('div');
  errEl.className = 'pl-form-err';
  errEl.hidden = true;

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'pl-btn-primary pl-btn-block';
  submitBtn.textContent = 'Connect';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pl-btn-secondary pl-btn-block';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onClose);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    const payload = { name: nameIn.value.trim(), transport, scope: 'user' };
    if (transport === 'stdio') {
      const parts = cmdIn.value.trim().split(/\s+/).filter(Boolean);
      payload.command = parts[0] || '';
      payload.args = parts.slice(1);
    } else {
      payload.url = urlIn.value.trim();
      const rawHdr = headerIn.value.trim();
      if (rawHdr && rawHdr.includes(':')) {
        const idx = rawHdr.indexOf(':');
        payload.headers = { [rawHdr.slice(0, idx).trim()]: rawHdr.slice(idx + 1).trim() };
      }
    }
    submitBtn.disabled = true;
    submitBtn.textContent = 'Connecting…';
    try {
      await onSubmit(payload);
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message || 'Failed to connect MCP server.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Connect';
    }
  });

  form.append(
    makeField('Name', nameIn),
    makeField('Transport', transSel.el),
    urlGrp,
    cmdGrp,
    hdrGrp,
    errEl,
    submitBtn,
    cancelBtn,
  );
  modal.append(form);
  if (typeof nameIn.focus === 'function') setTimeout(() => nameIn.focus(), 40);
  return backdrop;
}

export function renderCreatePluginModal({ onSubmit, onClose }) {
  const { backdrop, modal } = makeDialogShell('Create a plugin', onClose);
  const form = document.createElement('form');
  form.className = 'pl-sub-body';

  const makeField = (labelText, el) => {
    const g = document.createElement('div');
    g.className = 'pl-field-grp';
    const l = document.createElement('label');
    l.className = 'pl-field-label';
    l.textContent = labelText;
    g.append(l, el);
    return g;
  };

  const nameIn = document.createElement('input');
  nameIn.className = 'pl-input';
  nameIn.placeholder = 'my-release-checklist';
  nameIn.required = true;

  const descIn = document.createElement('input');
  descIn.className = 'pl-input';
  descIn.placeholder = 'Brief description of what this plugin provides';

  let kind = 'skill';
  let hookEvent = 'PostToolUse';

  const instrArea = document.createElement('textarea');
  instrArea.className = 'pl-input pl-textarea';
  instrArea.placeholder = 'Instructions for Claude when this skill or command runs…';
  const instrGrp = makeField('Instructions', instrArea);

  const hookEvSel = createCustomSelect({
    label: 'Hook event',
    value: hookEvent,
    options: [
      { value: 'PostToolUse', label: 'PostToolUse' },
      { value: 'PreToolUse', label: 'PreToolUse' },
      { value: 'Stop', label: 'Stop' },
      { value: 'SessionStart', label: 'SessionStart' },
    ],
    onChange: (val) => { hookEvent = val; },
  });
  hookEvSel.el.classList.add('pl-cselect-full');

  const hookCmdIn = document.createElement('input');
  hookCmdIn.className = 'pl-input';
  hookCmdIn.placeholder = 'echo "checked"';
  const hookGrp = document.createElement('div');
  hookGrp.className = 'pl-stack-gap';
  hookGrp.hidden = true;
  hookGrp.append(makeField('Hook event', hookEvSel.el), makeField('Shell command', hookCmdIn));

  const mcpUrlIn = document.createElement('input');
  mcpUrlIn.className = 'pl-input';
  mcpUrlIn.placeholder = 'https://example.com/mcp';
  const mcpGrp = makeField('MCP server URL', mcpUrlIn);
  mcpGrp.hidden = true;

  const kindSel = createCustomSelect({
    label: 'Plugin type',
    value: kind,
    options: [
      { value: 'skill', label: 'Skill (SKILL.md)', hint: 'Reusable instructions & workflows' },
      { value: 'command', label: 'Slash command', hint: 'Invoked via /plugin:name' },
      { value: 'hook', label: 'Lifecycle hook', hint: 'Runs on tool/session events' },
      { value: 'connector', label: 'MCP connector', hint: 'Connects an external MCP server' },
    ],
    onChange: (val) => {
      kind = val;
      instrGrp.hidden = val === 'hook' || val === 'connector';
      hookGrp.hidden = val !== 'hook';
      mcpGrp.hidden = val !== 'connector';
    },
  });
  kindSel.el.classList.add('pl-cselect-full');

  const errEl = document.createElement('div');
  errEl.className = 'pl-form-err';
  errEl.hidden = true;

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'pl-btn-primary pl-btn-block';
  submitBtn.textContent = 'Create & install';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pl-btn-secondary pl-btn-block';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onClose);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating…';
    try {
      await onSubmit({
        name: nameIn.value.trim(),
        description: descIn.value.trim(),
        kind,
        instructions: instrArea.value,
        hookEvent,
        hookCommand: hookCmdIn.value.trim(),
        mcpUrl: mcpUrlIn.value.trim(),
      });
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message || 'Failed to create plugin.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Create & install';
    }
  });

  form.append(
    makeField('Name', nameIn),
    makeField('Description', descIn),
    makeField('Type', kindSel.el),
    instrGrp,
    hookGrp,
    mcpGrp,
    errEl,
    submitBtn,
    cancelBtn,
  );
  modal.append(form);
  if (typeof nameIn.focus === 'function') setTimeout(() => nameIn.focus(), 40);
  return backdrop;
}

export function renderUploadPluginModal({ onSubmit, onClose }) {
  const { backdrop, modal } = makeDialogShell('Upload plugin', onClose);
  const form = document.createElement('form');
  form.className = 'pl-sub-body';

  const hint = document.createElement('div');
  hint.className = 'pl-field-hint';
  hint.textContent = 'Select a plugin.json manifest, SKILL.md, command markdown, hooks.json, or .mcp.json files.';

  const nameIn = document.createElement('input');
  nameIn.className = 'pl-input';
  nameIn.placeholder = 'Plugin name (optional if plugin.json sets name)';

  const fileIn = document.createElement('input');
  fileIn.type = 'file';
  fileIn.multiple = true;
  fileIn.className = 'pl-file-input';
  fileIn.accept = '.json,.md,.txt,.js,.py,.sh';

  const list = document.createElement('div');
  list.className = 'pl-field-hint';
  fileIn.addEventListener('change', () => {
    const names = [...(fileIn.files || [])].map((f) => f.name);
    list.textContent = names.length ? `${names.length} file(s): ${names.join(', ')}` : '';
  });

  const errEl = document.createElement('div');
  errEl.className = 'pl-form-err';
  errEl.hidden = true;

  const submitBtn = document.createElement('button');
  submitBtn.type = 'submit';
  submitBtn.className = 'pl-btn-primary pl-btn-block';
  submitBtn.textContent = 'Validate & install';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pl-btn-secondary pl-btn-block';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.addEventListener('click', onClose);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawFiles = [...(fileIn.files || [])];
    if (!rawFiles.length) {
      errEl.hidden = false;
      errEl.textContent = 'Select at least one plugin file.';
      return;
    }
    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Uploading…';
    try {
      const files = await Promise.all(rawFiles.map(async (f) => ({
        path: f.webkitRelativePath ? f.webkitRelativePath.replace(/^[^/]+\//, '') : f.name,
        content: await f.text(),
      })));
      await onSubmit({ name: nameIn.value.trim(), files });
    } catch (err) {
      errEl.hidden = false;
      errEl.textContent = err.message || 'Upload failed.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Validate & install';
    }
  });

  form.append(hint, nameIn, fileIn, list, errEl, submitBtn, cancelBtn);
  modal.append(form);
  return backdrop;
}
