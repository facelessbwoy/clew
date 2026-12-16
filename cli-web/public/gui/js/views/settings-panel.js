/**
 * In-GUI Settings dialog:
 * - Instant Anthropic theme switcher: Dark (#141413), Light milk white (#faf9f5), System
 * - Custom ARIA selects (no blocking sibling backdrop) for Provider, Effort, Permission mode
 * - RAM-only API key save / test / clear
 */
import { closeAllCustomSelects, createCustomSelect } from '../components/custom-select.js';
import { ICONS } from '../components/icons.js';
import { applyTheme } from '../state/prefs.js';

export function mountSettingsPanel(root, { getPrefs, onThemePreview, onApply, onClose }) {
  function setOpen(open) {
    closeAllCustomSelects();
    root.hidden = !open;
    if (open) render();
  }

  async function fetchProviders() {
    try {
      const res = await fetch('/api/providers');
      const data = await res.json();
      return Array.isArray(data.providers) ? data.providers : [];
    } catch {
      return [];
    }
  }

  function render() {
    const initialPrefs = getPrefs();
    const prefs = { ...initialPrefs };
    root.innerHTML = '';

    const dialog = document.createElement('div');
    dialog.className = 'settings-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Settings');

    const head = document.createElement('div');
    head.className = 'settings-head';
    const title = document.createElement('h2');
    title.className = 'settings-title';
    title.textContent = 'Settings';
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'hdr-icon-btn';
    closeX.innerHTML = ICONS.close;
    closeX.setAttribute('aria-label', 'Close settings');
    closeX.addEventListener('click', () => {
      applyTheme(getPrefs().theme);
      onClose();
    });
    head.append(title, closeX);

    const body = document.createElement('div');
    body.className = 'settings-body';

    const status = document.createElement('div');
    status.className = 'settings-status';

    // Theme switcher (instant live Anthropic Dark / Milk White Light / System)
    const fTheme = document.createElement('div');
    fTheme.className = 'field';
    const lTheme = document.createElement('div');
    lTheme.className = 'field-label';
    lTheme.textContent = 'Theme';
    const seg = document.createElement('div');
    seg.className = 'theme-seg';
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
        applyTheme(t.id);
        if (onThemePreview) onThemePreview(t.id);
        segBtns.forEach((btn, i) => btn.classList.toggle('active', themeOpts[i].id === t.id));
      });
      seg.append(b);
      return b;
    });
    fTheme.append(lTheme, seg);

    const fProv = document.createElement('div');
    fProv.className = 'field';
    const lProv = document.createElement('div');
    lProv.className = 'field-label';
    lProv.textContent = 'Provider';
    const provSelect = createCustomSelect({
      label: 'Provider',
      value: prefs.provider,
      options: [
        { value: 'anthropic', label: 'Anthropic', hint: 'Direct native API' },
        { value: 'nim', label: 'NVIDIA NIM', hint: 'Hosted Nemotron 3.5 VL bridge' },
      ],
      onChange: (val) => {
        prefs.provider = val;
        keyInput.value = '';
        syncProviderFields();
        updateKeyHint();
      },
    });
    fProv.append(lProv, provSelect.el);

    const fEffort = document.createElement('div');
    fEffort.className = 'field';
    const lEffort = document.createElement('div');
    lEffort.className = 'field-label';
    lEffort.textContent = 'Reasoning effort (NIM)';
    const effortSelect = createCustomSelect({
      label: 'Reasoning effort',
      value: prefs.reasoningEffort,
      options: [
        { value: 'high', label: 'High', hint: 'Full reasoning (default)' },
        { value: 'low', label: 'Low', hint: 'Faster medium effort' },
        { value: 'none', label: 'Off', hint: 'Disable thinking tokens' },
      ],
      onChange: (val) => { prefs.reasoningEffort = val; },
    });
    fEffort.append(lEffort, effortSelect.el);

    const fMode = document.createElement('div');
    fMode.className = 'field';
    const lMode = document.createElement('div');
    lMode.className = 'field-label';
    lMode.textContent = 'Permission mode';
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
      onChange: (val) => { prefs.permissionMode = val; },
    });
    fMode.append(lMode, modeSelect.el);

    const fModel = document.createElement('div');
    fModel.className = 'field';
    const lModel = document.createElement('div');
    lModel.className = 'field-label';
    lModel.textContent = 'Model override (optional)';
    const modelInput = document.createElement('input');
    modelInput.className = 'field-input';
    modelInput.value = prefs.model || '';
    fModel.append(lModel, modelInput);

    const fKey = document.createElement('div');
    fKey.className = 'field';
    const lKey = document.createElement('div');
    lKey.className = 'field-label';
    lKey.textContent = 'API key (stored in server RAM only)';
    const keyInput = document.createElement('input');
    keyInput.type = 'password';
    keyInput.className = 'field-input';
    keyInput.autocomplete = 'off';

    function syncProviderFields() {
      const isNim = prefs.provider === 'nim';
      fEffort.hidden = !isNim;
      modelInput.placeholder = isNim
        ? 'nvidia/nemotron-3.5-super-vl-120b-a12b'
        : 'Leave blank for Anthropic default';
      keyInput.placeholder = isNim ? 'nvapi-…' : 'sk-ant-…';
    }
    syncProviderFields();

    const keyRow = document.createElement('div');
    keyRow.className = 'btn-row';
    const saveKeyBtn = document.createElement('button');
    saveKeyBtn.type = 'button';
    saveKeyBtn.className = 'btn-flat';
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
    fKey.append(lKey, keyInput, keyRow);

    let providersCache = [];
    function updateKeyHint() {
      const p = providersCache.find((x) => x.id === prefs.provider);
      if (!p) return;
      status.className = 'settings-status';
      status.textContent = p.keyConfigured
        ? `${p.label}: key ready (${p.keyHint || p.keySource})`
        : `${p.label}: no API key configured`;
    }

    fetchProviders().then((list) => {
      providersCache = list;
      updateKeyHint();
    });

    saveKeyBtn.addEventListener('click', async () => {
      const apiKey = keyInput.value.trim();
      if (!apiKey) {
        status.className = 'settings-status err';
        status.textContent = 'Enter an API key first.';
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
        status.className = 'settings-status ok';
        status.textContent = `Saved ${data.keyHint} in RAM.`;
        providersCache = await fetchProviders();
      } else {
        status.className = 'settings-status err';
        status.textContent = data.error || 'Failed to save key.';
      }
    });

    testBtn.addEventListener('click', async () => {
      status.className = 'settings-status';
      status.textContent = 'Testing provider…';
      const res = await fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: prefs.provider }),
      });
      const data = await res.json();
      status.className = `settings-status ${data.ok ? 'ok' : 'err'}`;
      status.textContent = data.ok
        ? `OK (${data.latencyMs ?? 0}ms${data.modelCount ? `, ${data.modelCount} models` : ''})`
        : (data.error || 'Provider check failed.');
    });

    clearBtn.addEventListener('click', async () => {
      await fetch(`/api/providers/key?provider=${encodeURIComponent(prefs.provider)}`, { method: 'DELETE' });
      providersCache = await fetchProviders();
      updateKeyHint();
    });

    body.append(fTheme, fProv, fEffort, fMode, fModel, fKey, status);

    const foot = document.createElement('div');
    foot.className = 'settings-foot';
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-flat';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', () => {
      applyTheme(getPrefs().theme);
      onClose();
    });
    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'btn-flat primary';
    applyBtn.textContent = 'Apply & reconnect';
    applyBtn.addEventListener('click', () => {
      prefs.model = modelInput.value.trim();
      onApply(prefs);
    });
    foot.append(cancelBtn, applyBtn);

    dialog.append(head, body, foot);
    root.append(dialog);
  }

  root.addEventListener('click', (e) => {
    if (e.target === root) {
      applyTheme(getPrefs().theme);
      onClose();
    }
  });

  return { setOpen };
}
