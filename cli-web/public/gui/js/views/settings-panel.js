/**
 * Claude.ai-style Settings sheet:
 * - Header: back ‹ | centered title | × close (Escape also closes)
 * - Sectioned rows: label + muted description + control beneath, hairline dividers
 * - Sections: Appearance · Model · Notifications · API access (no Account — no user mgmt yet)
 * - EVERY preference applies immediately — no Apply button, no page reload.
 *   Connection-affecting changes (provider/effort/model) save + transparently
 *   reconnect the websocket from main.js; permission mode switches live over
 *   the existing control channel.
 */
import { closeAllCustomSelects, createCustomSelect } from '../components/custom-select.js';
import { ICONS } from '../components/icons.js';

export function mountSettingsPanel(root, { getPrefs, onThemePreview, onPrefsChange, onModeChange, onOpenMemory, onClose }) {
  let open = false;
  let prefs = { ...getPrefs() };

  function setOpen(next) {
    open = Boolean(next);
    closeAllCustomSelects();
    root.hidden = !open;
    if (open) render();
  }

  function close() {
    closeAllCustomSelects();
    open = false;
    root.hidden = true;
    if (onClose) onClose();
  }

  // Escape closes the sheet (unless a select menu is consuming the Escape).
  document.addEventListener('keydown', (e) => {
    if (!open || e.key !== 'Escape') return;
    if (document.querySelector('.cselect.is-open')) return;
    close();
  });

  async function fetchProviders() {
    try {
      const res = await fetch('/api/providers');
      const data = await res.json();
      return Array.isArray(data.providers) ? data.providers : [];
    } catch {
      return [];
    }
  }

  function commit(patch, opts) {
    prefs = { ...prefs, ...patch };
    if (onPrefsChange) onPrefsChange(patch, opts || {});
  }

  function section(title) {
    const s = document.createElement('section');
    s.className = 'set-section';
    if (title) {
      const h = document.createElement('h3');
      h.className = 'set-section-title';
      h.textContent = title;
      s.append(h);
    }
    return s;
  }

  function row({ label, desc, badge, control }) {
    const r = document.createElement('div');
    r.className = 'set-row';
    const head = document.createElement('div');
    head.className = 'set-row-head';
    const lab = document.createElement('div');
    lab.className = 'set-label';
    lab.textContent = label;
    if (badge) {
      const b = document.createElement('span');
      b.className = 'set-badge';
      b.textContent = badge;
      lab.append(b);
    }
    head.append(lab);
    if (desc) {
      const d = document.createElement('div');
      d.className = 'set-desc';
      d.textContent = desc;
      head.append(d);
    }
    r.append(head);
    if (control) r.append(control);
    return r;
  }

  function makeSwitch(key, { onChange } = {}) {
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'set-switch';
    sw.setAttribute('role', 'switch');
    const paint = () => sw.setAttribute('aria-checked', String(Boolean(prefs[key])));
    paint();
    sw.addEventListener('click', async () => {
      const want = !prefs[key];
      if (want && typeof Notification !== 'undefined') {
        if (Notification.permission === 'denied') {
          if (onChange) onChange('denied');
          paint();
          return;
        }
        if (Notification.permission === 'default') {
          let perm = 'denied';
          try {
            perm = await Notification.requestPermission();
          } catch {
            perm = 'denied';
          }
          if (perm !== 'granted') {
            if (onChange) onChange('denied');
            paint();
            return;
          }
        }
      }
      prefs[key] = want;
      commit({ [key]: want });
      paint();
      if (onChange) onChange(want ? 'on' : 'off');
    });
    return sw;
  }

  async function render() {
    prefs = { ...getPrefs() };
    root.innerHTML = '';

    const dialog = document.createElement('div');
    dialog.className = 'settings-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Settings');

    /* ---------- header: back | title | close ---------- */
    const head = document.createElement('div');
    head.className = 'settings-head';
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'hdr-icon-btn settings-nav';
    backBtn.innerHTML = ICONS.chevRight;
    backBtn.setAttribute('aria-label', 'Close settings');
    backBtn.addEventListener('click', close);
    const title = document.createElement('h2');
    title.className = 'settings-title';
    title.textContent = 'Settings';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'hdr-icon-btn';
    closeBtn.innerHTML = ICONS.close;
    closeBtn.setAttribute('aria-label', 'Close settings');
    closeBtn.addEventListener('click', close);
    head.append(backBtn, title, closeBtn);

    const body = document.createElement('div');
    body.className = 'settings-body';
    const status = document.createElement('div');
    status.className = 'settings-status';
    function setStatus(kind, text) {
      status.className = `settings-status${kind ? ` ${kind}` : ''}`;
      status.textContent = text || '';
    }

    /* ---------- Appearance ---------- */
    const secApp = section('Appearance');
    const themeSeg = document.createElement('div');
    themeSeg.className = 'theme-seg';
    const themeOpts = [
      { id: 'light', label: 'Light', icon: ICONS.sun },
      { id: 'dark', label: 'Dark', icon: ICONS.moon },
      { id: 'system', label: 'System', icon: ICONS.monitor },
    ];
    const segBtns = themeOpts.map((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `theme-seg-btn${prefs.theme === t.id ? ' active' : ''}`;
      b.innerHTML = `${t.icon}<span>${t.label}</span>`;
      b.addEventListener('click', () => {
        prefs.theme = t.id;
        segBtns.forEach((btn, i) => btn.classList.toggle('active', themeOpts[i].id === t.id));
        if (onThemePreview) onThemePreview(t.id);
      });
      themeSeg.append(b);
      return b;
    });
    secApp.append(row({
      label: 'Theme',
      desc: 'Applies instantly across the app.',
      control: themeSeg,
    }));

    /* ---------- Typography ---------- */
    const secType = section('Typography');
    const textSizeSelect = createCustomSelect({
      label: 'Text size',
      value: prefs.textSize || 'auto',
      options: [
        { value: 'sm', label: 'Small', hint: 'Compact transcript text' },
        { value: 'auto', label: 'Default', hint: 'Claude-style standard size' },
        { value: 'lg', label: 'Large', hint: 'Bigger, easier reading' },
        { value: 'xl', label: 'Extra large', hint: 'Maximum size' },
      ],
      onChange: (val) => {
        commit({ textSize: val });
        setStatus('', 'Text size updated.');
      },
    });
    secType.append(row({
      label: 'Text size',
      desc: 'Scales chat messages instantly.',
      control: textSizeSelect.el,
    }));

    const fontSelect = createCustomSelect({
      label: 'Font',
      value: prefs.uiFont || 'anthropic',
      options: [
        { value: 'anthropic', label: 'Anthropic', hint: 'Anthropic Sans + Serif headings' },
        { value: 'system', label: 'System', hint: 'Device UI font' },
        { value: 'mono', label: 'Monospace', hint: 'Code-style everywhere' },
      ],
      onChange: (val) => {
        commit({ uiFont: val });
        setStatus('', 'Font updated.');
      },
    });
    secType.append(row({
      label: 'Font',
      desc: 'Typeface stack for the whole interface.',
      control: fontSelect.el,
    }));

    /* ---------- Model ---------- */
    const secModel = section('Model');
    const provSelect = createCustomSelect({
      label: 'Provider',
      value: prefs.provider,
      options: [
        { value: 'anthropic', label: 'Anthropic', hint: 'Direct native API' },
        { value: 'nim', label: 'NVIDIA NIM', hint: 'Hosted Nemotron 3.5 VL bridge' },
      ],
      onChange: (val) => {
        keyInput.value = '';
        syncProviderFields();
        updateKeyHint();
        commit({ provider: val }, { reconnect: true });
        setStatus('', 'Applied — reconnecting…');
      },
    });
    secModel.append(row({
      label: 'Provider',
      desc: 'Where messages are sent.',
      control: provSelect.el,
    }));

    const effortSelect = createCustomSelect({
      label: 'Reasoning effort',
      value: prefs.reasoningEffort,
      options: [
        { value: 'high', label: 'High', hint: 'Full reasoning (default)' },
        { value: 'low', label: 'Low', hint: 'Faster medium effort' },
        { value: 'none', label: 'Off', hint: 'Disable thinking tokens' },
      ],
      onChange: (val) => {
        commit({ reasoningEffort: val }, { reconnect: true });
        setStatus('', 'Applied — reconnecting…');
      },
    });
    const effortRow = row({
      label: 'Reasoning effort',
      desc: 'How much thinking the model does (NVIDIA NIM).',
      control: effortSelect.el,
    });
    secModel.append(effortRow);

    const modeSelect = createCustomSelect({
      label: 'Permission mode',
      value: prefs.permissionMode,
      options: [
        { value: 'auto', label: 'Auto mode', hint: 'Auto-approve actions (still asks questions)' },
        { value: 'default', label: 'Manual', hint: 'Ask before edits and tools' },
        { value: 'acceptEdits', label: 'Accept edits', hint: 'Auto-approve file edits' },
        { value: 'plan', label: 'Plan', hint: 'Read-only planning mode' },
        { value: 'bypassPermissions', label: 'Bypass all', hint: 'Skip all permission prompts' },
        { value: 'dontAsk', label: 'Don’t ask', hint: 'Deny unapproved actions' },
      ],
      onChange: (val) => {
        prefs.permissionMode = val;
        if (onModeChange) onModeChange(val);
        setStatus('', 'Permission mode updated.');
      },
    });
    secModel.append(row({
      label: 'Permission mode',
      desc: 'How carefully tools and edits are confirmed. Applies live.',
      control: modeSelect.el,
    }));

    const modelInput = document.createElement('input');
    modelInput.className = 'field-input';
    modelInput.value = prefs.model || '';
    modelInput.spellcheck = false;
    modelInput.addEventListener('change', () => {
      const val = modelInput.value.trim();
      if (val === (prefs.model || '')) return;
      commit({ model: val }, { reconnect: true });
      setStatus('', 'Applied — reconnecting…');
    });
    secModel.append(row({
      label: 'Model override',
      desc: 'Optional custom model id. Applied when the field is committed (Enter or tap away).',
      control: modelInput,
    }));

    function syncProviderFields() {
      const isNim = prefs.provider === 'nim';
      effortRow.hidden = !isNim;
      modelInput.placeholder = isNim
        ? 'nvidia/nemotron-3.5-super-vl-120b-a12b'
        : 'Leave blank for Anthropic default';
      keyInput.placeholder = isNim ? 'nvapi-…' : 'sk-ant-…';
    }

    /* ---------- Notifications ---------- */
    const secNotif = section('Notifications');
    const notifSupported = typeof Notification !== 'undefined';
    const permNote = document.createElement('div');
    permNote.className = 'set-note';
    if (!notifSupported) {
      permNote.textContent = 'Browser notifications are not supported in this browser.';
    } else if (Notification.permission === 'denied') {
      permNote.textContent = 'Notifications are blocked — allow them for this site in your browser settings.';
    } else {
      permNote.textContent = 'Uses your browser’s notification permission.';
    }

    secNotif.append(row({
      label: 'Finished responses',
      desc: 'Get a notification when a reply finishes, even while this tab is in the background.',
      control: makeSwitch('notifyFinished', {
        onChange: (ev) => {
          if (ev === 'denied') {
            setStatus('err', 'Notifications are blocked — allow them for this site in your browser settings.');
          } else if (ev === 'on') {
            setStatus('ok', 'You’ll be notified when replies finish.');
          } else {
            setStatus('', 'Finished-response notifications off.');
          }
        },
      }),
    }));
    secNotif.append(row({
      label: 'Permission requests',
      desc: 'Get a notification when Clew asks a question or waits for tool permission.',
      control: makeSwitch('notifyPermission', {
        onChange: (ev) => {
          if (ev === 'denied') {
            setStatus('err', 'Notifications are blocked — allow them for this site in your browser settings.');
          } else if (ev === 'on') {
            setStatus('ok', 'You’ll be notified about questions and permissions.');
          } else {
            setStatus('', 'Permission notifications off.');
          }
        },
      }),
    }));
    secNotif.append(permNote);

    /* ---------- Memory ---------- */
    const secMem = section('Memory');
    const openMemBtn = document.createElement('button');
    openMemBtn.type = 'button';
    openMemBtn.className = 'btn-flat';
    openMemBtn.textContent = 'Open memory manager';
    openMemBtn.addEventListener('click', () => {
      if (onOpenMemory) onOpenMemory();
    });
    secMem.append(row({
      label: 'Memory (CLAUDE.md)',
      desc: 'Import memories from other assistants — including Codex’s AGENTS.md, mapped automatically — or export this workspace’s memory.',
      control: openMemBtn,
    }));

    /* ---------- API access ---------- */
    const secKey = section('API access');
    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.className = 'field-input';
    keyInput.autocomplete = 'off';
    keyInput.spellcheck = false;

    const keyRow = document.createElement('div');
    keyRow.className = 'btn-row';
    const saveKeyBtn = document.createElement('button');
    saveKeyBtn.type = 'button';
    saveKeyBtn.className = 'btn-flat primary';
    saveKeyBtn.textContent = 'Save key';
    const testBtn = document.createElement('button');
    testBtn.type = 'button';
    testBtn.className = 'btn-flat';
    testBtn.textContent = 'Test';
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-flat';
    clearBtn.textContent = 'Clear';
    keyRow.append(saveKeyBtn, testBtn, clearBtn);

    let providersCache = [];
    function updateKeyHint() {
      const p = providersCache.find((x) => x.id === prefs.provider);
      if (!p) return;
      setStatus('', p.keyConfigured
        ? `${p.label}: key ready (${p.keyHint || p.keySource})`
        : `${p.label}: no API key configured`);
    }
    fetchProviders().then((list) => {
      providersCache = list;
      updateKeyHint();
    });

    saveKeyBtn.addEventListener('click', async () => {
      const apiKey = keyInput.value.trim();
      if (!apiKey) {
        setStatus('err', 'Enter an API key first.');
        return;
      }
      const res = await fetch('/api/providers/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: prefs.provider, apiKey }),
      });
      const data = await res.json();
      if (data.ok) {
        keyInput.value = '';
        setStatus('ok', `Saved ${data.keyHint} in RAM.`);
        providersCache = await fetchProviders();
      } else {
        setStatus('err', data.error || 'Failed to save key.');
      }
    });

    testBtn.addEventListener('click', async () => {
      setStatus('', 'Testing provider…');
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: prefs.provider }),
      });
      const data = await res.json();
      setStatus(data.ok ? 'ok' : 'err', data.ok
        ? `OK (${data.latencyMs ?? 0}ms${data.modelCount ? `, ${data.modelCount} models` : ''})`
        : (data.error || 'Provider check failed.'));
    });

    clearBtn.addEventListener('click', async () => {
      await fetch(`/api/providers/key?provider=${encodeURIComponent(prefs.provider)}`, { method: 'DELETE' });
      providersCache = await fetchProviders();
      updateKeyHint();
      setStatus('', 'Key cleared from RAM.');
    });

    const keyStack = document.createElement('div');
    keyStack.className = 'set-key-stack';
    keyStack.append(keyInput, keyRow);
    secKey.append(row({
      label: 'API key',
      badge: 'RAM only',
      desc: 'Stored in server RAM for the selected provider — cleared when the server restarts.',
      control: keyStack,
    }));

    syncProviderFields();

    body.append(secApp, secType, secModel, secNotif, secMem, secKey, status);
    dialog.append(head, body);
    root.append(dialog);
  }

  // Click on the scrim (outside the dialog) closes.
  root.addEventListener('click', (e) => {
    if (e.target === root) close();
  });

  return { setOpen };
}
