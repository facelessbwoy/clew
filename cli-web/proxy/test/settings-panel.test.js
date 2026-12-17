'use strict';

// Settings sheet tests: claude.ai-style sectioned panel with instant apply.
// Uses a minimal DOM stub (same approach as gui-markdown tool-card tests).

const assert = require('node:assert/strict');
const { test } = require('node:test');

function makeEl(tag) {
  const classSet = new Set();
  const el = {
    tagName: String(tag).toUpperCase(),
    children: [],
    attrs: {},
    listeners: {},
    style: {},
    _text: '',
    className: '',
    hidden: false,
    type: '',
    value: '',
    placeholder: '',
    spellcheck: true,
    autocomplete: '',
    password: '',
    get textContent() {
      if (el._text) return el._text;
      return el.children.map((c) => (c && c.textContent) || '').join('');
    },
    set textContent(v) {
      el._text = String(v);
      el.children = [];
    },
    innerHTML: '',
    append(...nodes) {
      for (const n of nodes) if (n) el.children.push(n);
      return el;
    },
    appendChild(n) {
      el.children.push(n);
      return n;
    },
    addEventListener(ev, fn) {
      (el.listeners[ev] ||= []).push(fn);
    },
    setAttribute(k, v) {
      el.attrs[k] = String(v);
    },
    getAttribute(k) {
      return el.attrs[k];
    },
    removeAttribute(k) {
      delete el.attrs[k];
    },
    get firstChild() {
      return el.children[0] || null;
    },
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        const on = force === undefined ? !classSet.has(c) : Boolean(force);
        if (on) classSet.add(c);
        else classSet.delete(c);
        return on;
      },
      contains: (c) => classSet.has(c),
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
  };
  return el;
}

function walk(el, out = []) {
  out.push(el);
  for (const c of el.children || []) walk(c, out);
  return out;
}

const DEFAULT_PREFS = {
  theme: 'dark',
  provider: 'anthropic',
  reasoningEffort: 'high',
  permissionMode: 'default',
  model: '',
  notifyFinished: false,
  notifyPermission: false,
};

test('settings panel renders claude.ai-style sections with live controls', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevNotif = globalThis.Notification;

  const docListeners = {};
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: (ev, fn) => {
      (docListeners[ev] ||= []).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  globalThis.fetch = async () => ({ json: async () => ({ providers: [] }) });
  globalThis.Notification = { permission: 'granted', requestPermission: async () => 'granted' };

  try {
    const { mountSettingsPanel } = await import('../../public/gui/js/views/settings-panel.js');
    const root = makeEl('div');
    root.hidden = true;

    const themeCalls = [];
    const prefCalls = [];
    const modeCalls = [];
    let closed = 0;
    let openedMemory = 0;

    const panel = mountSettingsPanel(root, {
      getPrefs: () => ({ ...DEFAULT_PREFS }),
      onThemePreview: (t) => themeCalls.push(t),
      onPrefsChange: (patch, opts) => prefCalls.push({ patch, opts: opts || {} }),
      onModeChange: (m) => modeCalls.push(m),
      onOpenMemory: () => { openedMemory += 1; },
      onClose: () => { closed += 1; },
    });

    panel.setOpen(true);
    assert.equal(root.hidden, false, 'sheet opens');

    const all = walk(root);
    const texts = all.map((e) => e.textContent).filter(Boolean);
    const joined = texts.join(' | ');

    // Sections (claude.ai layout)
    for (const sec of ['Appearance', 'Typography', 'Model', 'Notifications', 'Memory', 'API access']) {
      assert.ok(joined.includes(sec), `section "${sec}" present — got: ${joined.slice(0, 300)}`);
    }
    // Rows
    for (const label of [
      'Theme', 'Text size', 'Font', 'Provider', 'Reasoning effort', 'Permission mode', 'Model override',
      'Finished responses', 'Permission requests', 'API key', 'Memory (CLAUDE.md)',
    ]) {
      assert.ok(joined.includes(label), `row "${label}" present`);
    }

    // Memory manager button opens the memory dialog
    const openMem = all.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Open memory manager');
    assert.ok(openMem, 'memory manager button present');
    openMem.listeners.click[0]();
    assert.equal(openedMemory, 1, 'onOpenMemory fired');
    // RAM-only badge + descriptions
    assert.ok(joined.includes('RAM only'), 'RAM only badge present');
    assert.ok(all.some((e) => e.className === 'set-desc'), 'descriptions present');
    // No Account section (user mgmt not implemented)
    assert.ok(!joined.includes('Account'), 'no account settings');
    // No Apply/reload footer
    assert.ok(!joined.includes('Apply & reconnect'), 'no apply button — instant apply');
    // Both header nav buttons exist
    assert.equal(all.filter((e) => e.className.includes('hdr-icon-btn')).length, 2, 'back + close buttons');

    // Switch toggles call onPrefsChange instantly (Notification granted)
    const switches = all.filter((e) => e.className === 'set-switch');
    assert.equal(switches.length, 2, 'two notification switches');
    assert.equal(switches[0].getAttribute('role'), 'switch');
    assert.equal(switches[0].getAttribute('aria-checked'), 'false', 'defaults off');

    await switches[0].listeners.click[0]();
    assert.deepEqual(prefCalls.at(-1), { patch: { notifyFinished: true }, opts: {} });
    assert.equal(switches[0].getAttribute('aria-checked'), 'true');

    await switches[0].listeners.click[0]();
    assert.deepEqual(prefCalls.at(-1), { patch: { notifyFinished: false }, opts: {} });

    // Theme segmented control → onThemePreview (instant, saved by main.js)
    const segBtns = all.filter((e) => e.className.includes('theme-seg-btn'));
    assert.equal(segBtns.length, 3);
    segBtns[1].listeners.click[0](); // Dark
    assert.deepEqual(themeCalls, ['dark']);

    // Escape closes the sheet (no cselect open)
    assert.ok(docListeners.keydown && docListeners.keydown.length > 0, 'escape handler bound');
    docListeners.keydown[0]({ key: 'Escape' });
    assert.equal(root.hidden, true, 'escape closes');
    assert.equal(closed, 1, 'onClose fired');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevNotif === undefined) delete globalThis.Notification;
    else globalThis.Notification = prevNotif;
  }
});

test('notification switch requests browser permission when default', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevNotif = globalThis.Notification;

  const requests = [];
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  globalThis.fetch = async () => ({ json: async () => ({ providers: [] }) });
  globalThis.Notification = {
    permission: 'default',
    requestPermission: async () => {
      requests.push('asked');
      return 'granted';
    },
  };

  try {
    const { mountSettingsPanel } = await import('../../public/gui/js/views/settings-panel.js');
    const root = makeEl('div');
    const prefCalls = [];
    const panel = mountSettingsPanel(root, {
      getPrefs: () => ({ ...DEFAULT_PREFS }),
      onThemePreview: () => {},
      onPrefsChange: (patch, opts) => prefCalls.push({ patch, opts: opts || {} }),
      onModeChange: () => {},
      onClose: () => {},
    });
    panel.setOpen(true);

    const sw = walk(root).find((e) => e.className === 'set-switch');
    await sw.listeners.click[0]();
    assert.deepEqual(requests, ['asked'], 'permission requested once');
    assert.equal(prefCalls.length, 1, 'saved only after grant');
    assert.equal(prefCalls[0].patch.notifyFinished, true);
    assert.equal(sw.getAttribute('aria-checked'), 'true');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevNotif === undefined) delete globalThis.Notification;
    else globalThis.Notification = prevNotif;
  }
});

test('notification switch stays off when browser permission denied', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevNotif = globalThis.Notification;

  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  globalThis.fetch = async () => ({ json: async () => ({ providers: [] }) });
  globalThis.Notification = { permission: 'denied', requestPermission: async () => 'denied' };

  try {
    const { mountSettingsPanel } = await import('../../public/gui/js/views/settings-panel.js');
    const root = makeEl('div');
    const prefCalls = [];
    const panel = mountSettingsPanel(root, {
      getPrefs: () => ({ ...DEFAULT_PREFS }),
      onThemePreview: () => {},
      onPrefsChange: (patch) => prefCalls.push(patch),
      onModeChange: () => {},
      onClose: () => {},
    });
    panel.setOpen(true);

    const sw = walk(root).find((e) => e.className === 'set-switch');
    await sw.listeners.click[0]();
    assert.equal(prefCalls.length, 0, 'nothing saved when denied');
    assert.equal(sw.getAttribute('aria-checked'), 'false', 'switch stays off');
    const status = walk(root).find((e) => e.className === 'settings-status err');
    assert.ok(status, 'error status shown');
    assert.ok(status.textContent.includes('blocked'), 'explains blocked permission');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevNotif === undefined) delete globalThis.Notification;
    else globalThis.Notification = prevNotif;
  }
});
