'use strict';

// Welcome/empty state + header folder-visibility tests (PR #57).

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
    title: '',
    get textContent() {
      if (el._text) return el._text;
      return el.children.map((c) => (c && c.textContent) || '').join('');
    },
    set textContent(v) {
      el._text = String(v);
      el.children = [];
    },
    _html: '',
    get innerHTML() {
      return el._html;
    },
    set innerHTML(v) {
      el._html = String(v);
      if (el._html === '') el.children = [];
    },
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
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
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
  };
  return el;
}

function walk(el, out = []) {
  out.push(el);
  for (const c of el.children || []) walk(c, out);
  return out;
}

test('welcome screen: sans greeting, no mark/subtitle, 5 icon chips in grid order', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  try {
    const { mountTranscript } = await import('../../public/gui/js/components/transcript.js');
    const root = makeEl('div');
    const starters = [];
    const tx = mountTranscript(root, {
      onStarter: (s) => starters.push(s),
      onEditPrompt: () => {},
      onToggleWorked: () => {},
      onToggleBlock: () => {},
      onPermissionDecision: () => {},
      onOpenAttachment: () => {},
    });

    tx.update({ items: [] });
    const all = walk(root);

    // Greeting present, no brand mark, no technical subtitle
    const title = all.find((e) => e.className === 'tx-empty-title');
    assert.ok(title, 'greeting rendered');
    assert.equal(title.textContent, 'How can I help?');
    assert.ok(!all.some((e) => e.className === 'tx-empty-mark'), 'asterisk mark removed');
    assert.ok(!all.some((e) => e.className === 'tx-empty-sub'), 'subtitle removed');

    // 5 chips, screenshot order, each with icon + label
    const chips = all.filter((e) => e.className === 'tx-starter');
    assert.equal(chips.length, 5, 'five starter chips');
    const labels = chips.map((c) => walk(c).find((e) => e.tagName === 'SPAN' && e.className !== 'tx-starter-icon')?.textContent);
    assert.deepEqual(labels, ['Build a website', 'Write or edit', 'Search the web', 'Plan a project', 'Ask a question']);
    for (const chip of chips) {
      const icon = walk(chip).find((e) => e.className === 'tx-starter-icon');
      assert.ok(icon, 'chip has icon');
      assert.match(String(icon.innerHTML), /<svg/, 'icon is an svg');
    }

    // Clicking fills the composer with the PROMPT, not the label
    chips[0].listeners.click[0]();
    chips[4].listeners.click[0]();
    assert.deepEqual(starters, [
      'Build a simple responsive website',
      'Explain how /proxy/nim works',
    ]);

    // Non-empty timeline renders items instead of welcome
    tx.update({ items: [{ id: 'u1', kind: 'user', text: 'hi' }] });
    assert.ok(!walk(root).some((e) => e.className === 'tx-empty'), 'welcome hidden once chat is active');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('header hides the folder button while no chat is active', async () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  try {
    const { mountHeader } = await import('../../public/gui/js/components/header.js');
    const root = makeEl('div');
    const hdr = mountHeader(root, {
      onToggleSidebar: () => {},
      onOpenInspector: () => {},
      onOpenSettings: () => {},
      onNewSession: () => {},
      onRenameActive: () => {},
    });
    const folder = walk(root).find((e) => String(e.className).includes('hdr-folder-btn'));
    assert.ok(folder, 'folder button exists');

    const base = {
      sidebarOpen: false,
      busy: false,
      connection: 'live',
      activeTitle: 'New chat',
      session: { model: 'default', provider: 'anthropic', permissionMode: 'auto' },
    };
    hdr.update({ ...base, items: [] });
    assert.equal(folder.hidden, true, 'hidden on welcome screen');

    hdr.update({ ...base, items: [{ id: 'u1', kind: 'user', text: 'hi' }] });
    assert.equal(folder.hidden, false, 'visible once a chat is active');

    hdr.update({ ...base, items: [] });
    assert.equal(folder.hidden, true, 'hidden again on new chat');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
