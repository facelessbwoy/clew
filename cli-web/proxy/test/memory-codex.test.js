'use strict';

// Memory system: Codex AGENTS.md <-> SKEW.md (legacy CLAUDE.md) mappings + dialog flow.

const assert = require('node:assert/strict');
const { test } = require('node:test');

test('codexToClaude preserves content and stamps provenance', async () => {
  const { codexToClaude, CODEX_FILE, MEMORY_FILE, LEGACY_MEMORY_FILE } = await import('../../public/gui/modules/memory/codex.js');
  assert.equal(CODEX_FILE, 'AGENTS.md');
  assert.equal(MEMORY_FILE, 'SKEW.md');
  assert.equal(LEGACY_MEMORY_FILE, 'CLAUDE.md');

  const agents = '# Project instructions\n\n- Use tabs\n- Run `make test` before commits';
  const out = codexToClaude(agents);
  assert.match(out, /Imported from Codex `AGENTS\.md` on \d{4}-\d{2}-\d{2}/);
  assert.ok(out.includes('- Use tabs'), 'content preserved verbatim');
  assert.ok(out.includes('# Project instructions'), 'heading preserved');
  assert.equal(codexToClaude(''), '', 'empty input -> empty output');
  assert.equal(codexToClaude('   '), '');
});

test('claudeToCodex adds AGENTS.md header and keeps memory intact', async () => {
  const { claudeToCodex } = await import('../../public/gui/modules/memory/codex.js');
  const claude = '# SKEW.md\n\n## Preferences\n\nAlways write tests.';
  const out = claudeToCodex(claude);
  assert.match(out, /^<!-- Exported from Clew memory \(SKEW\.md\) on \d{4}-\d{2}-\d{2} -->/);
  assert.ok(out.includes('## Preferences'));
  assert.ok(out.includes('Always write tests.'));
  // H1 ensured when missing
  const noH1 = claudeToCodex('just some notes');
  assert.ok(noH1.includes('# Agent instructions'));
  assert.equal(claudeToCodex(''), '');
});

test('appendToMemory never overwrites and uses dated sections', async () => {
  const { appendToMemory, MEMORY_FILE } = await import('../../public/gui/modules/memory/codex.js');

  // empty memory -> created with header
  const fresh = appendToMemory('', 'I prefer Python 3.12');
  assert.ok(fresh.startsWith(`# ${MEMORY_FILE}`));
  assert.ok(fresh.includes('## Imported memory —'));
  assert.ok(fresh.includes('I prefer Python 3.12'));

  // existing memory preserved, import appended
  const existing = `# ${MEMORY_FILE}\n\n## Base\n\nExisting rules.`;
  const merged = appendToMemory(existing, 'New fact', { sectionTitle: 'Imported from Codex AGENTS.md' });
  assert.ok(merged.includes('Existing rules.'), 'existing content kept');
  assert.ok(merged.includes('## Imported from Codex AGENTS.md'));
  assert.ok(merged.includes('New fact'));

  // empty incoming -> unchanged
  assert.equal(appendToMemory(existing, '   '), existing.trimEnd());
});

test('EXPORT_PROMPT is a copy-ready memory export instruction', async () => {
  const { EXPORT_PROMPT } = await import('../../public/gui/modules/memory/codex.js');
  assert.match(EXPORT_PROMPT, /Export all of my stored memories/i);
  assert.match(EXPORT_PROMPT, /verbatim/i);
  assert.match(EXPORT_PROMPT, /AGENTS\.md|SKEW\.md/);
  assert.match(EXPORT_PROMPT, /plain Markdown/);
});

// ---------------------------------------------------------------------------
// Memory dialog DOM flow (screenshot-style import steps + export tab)
// ---------------------------------------------------------------------------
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
    disabled: false,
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
    remove() {},
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    select() {},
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

const tick = () => new Promise((r) => setTimeout(r, 5));

test('memory dialog: import steps, codex import, add-to-memory, export tab', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevNav = globalThis.navigator;

  const docListeners = {};
  const saves = [];
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: (ev, fn) => {
      (docListeners[ev] ||= []).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    body: makeEl('body'),
    execCommand: () => true,
  };
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/api/workspace/read')) {
      const p = decodeURIComponent(u.split('path=')[1] || '');
      if (p === 'SKEW.md') {
        return { ok: true, json: async () => ({ path: p, content: '# SKEW.md\n\nExisting rules.', missing: false }) };
      }
      if (p === 'AGENTS.md') {
        return { ok: true, json: async () => ({ path: p, content: '# Codex rules\n\n- tabs over spaces', missing: false }) };
      }
      return { ok: true, json: async () => ({ path: p, content: '', missing: true }) };
    }
    if (u.includes('/api/workspace/save')) {
      saves.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ path: JSON.parse(opts.body).path }) };
    }
    return { ok: false, json: async () => ({}) };
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async () => {} } },
    configurable: true,
    writable: true,
  });

  try {
    const { mountMemoryDialog } = await import('../../public/gui/modules/memory/index.js');
    const root = makeEl('div');
    root.hidden = true;
    const dialog = mountMemoryDialog(root);
    dialog.setOpen(true);
    await tick();

    assert.equal(root.hidden, false, 'dialog opens');
    const all = walk(root);
    const joined = all.map((e) => e.textContent).filter(Boolean).join(' | ');
    assert.ok(joined.includes('Memory'), 'title');
    assert.ok(joined.includes('Import') && joined.includes('Export'), 'tabs');
    assert.ok(joined.includes('Copy this prompt into a chat'), 'step 1');
    assert.ok(joined.includes('Paste results below'), 'step 2');
    assert.ok(joined.includes('Import AGENTS.md'), 'step 3 codex mapping');
    assert.ok(joined.includes('Add to memory'), 'add button');
    // numbered step circles (import pane 1-2-3, export pane 1-2)
    const nums = all.filter((e) => e.className === 'mem-step-num').map((e) => e.textContent);
    assert.deepEqual(nums.slice(0, 3), ['1', '2', '3'], 'three numbered steps in import pane');
    assert.deepEqual(nums.slice(3), ['1', '2'], 'two numbered steps in export pane');

    // Add to memory: type -> input enables -> click -> appended
    const paste = all.find((e) => e.className === 'mem-paste');
    const addBtn = all.find((e) => e.className.includes('mem-action') && e.textContent === 'Add to memory');
    assert.ok(paste && addBtn);
    assert.equal(addBtn.disabled, true, 'disabled while empty');
    paste.value = 'My preferred editor is Neovim';
    paste.listeners.input[0]();
    assert.equal(addBtn.disabled, false, 'enabled after typing');
    await addBtn.listeners.click[0]();
    assert.equal(saves.length, 1, 'memory written');
    assert.equal(saves[0].path, 'SKEW.md');
    assert.ok(saves[0].content.includes('Existing rules.'), 'existing memory preserved');
    assert.ok(saves[0].content.includes('My preferred editor is Neovim'), 'import appended');
    assert.ok(saves[0].content.includes('## Imported memory'), 'dated section');

    // Codex import appends mapped AGENTS.md
    const codexBtn = all.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Import AGENTS.md');
    await codexBtn.listeners.click[0]();
    assert.equal(saves.length, 2, 'second write');
    assert.ok(saves[1].content.includes('Imported from Codex AGENTS.md'), 'codex section');
    assert.ok(saves[1].content.includes('tabs over spaces'), 'codex content mapped');

    // Export tab: preview + mapped save
    const tabs = all.filter((e) => String(e.className).split(/\s+/).includes('mem-tab'));
    assert.equal(tabs.length, 2);
    tabs[1].listeners.click[0](); // Export
    await tick();
    const panes = all.filter((e) => e.className === 'mem-pane');
    assert.equal(panes[0].hidden, true, 'import pane hidden');
    assert.equal(panes[1].hidden, false, 'export pane shown');
    const preview = all.find((e) => e.className === 'mem-preview');
    assert.ok(preview.textContent.includes('Existing rules.'), 'preview shows memory');

    const saveAgents = all.find((e) => e.tagName === 'BUTTON' && e.textContent === 'Save AGENTS.md');
    await saveAgents.listeners.click[0]();
    assert.equal(saves.length, 3, 'AGENTS.md written');
    assert.equal(saves[2].path, 'AGENTS.md');
    assert.ok(saves[2].content.includes('Existing rules.'), 'mapped content');
    assert.ok(saves[2].content.includes('Exported from Clew memory'), 'export header');

    // Escape closes
    docListeners.keydown[0]({ key: 'Escape' });
    assert.equal(root.hidden, true, 'escape closes');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true, writable: true });
  }
});

test('memory dialog: legacy CLAUDE.md fallback reads, saves go to SKEW.md', async () => {
  const prevDoc = globalThis.document;
  const prevFetch = globalThis.fetch;
  const prevNav = globalThis.navigator;

  const docListeners = {};
  const saves = [];
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: (ev, fn) => {
      (docListeners[ev] ||= []).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => [],
    body: makeEl('body'),
    execCommand: () => true,
  };
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/api/workspace/read')) {
      const p = decodeURIComponent(u.split('path=')[1] || '');
      if (p === 'SKEW.md') {
        // primary does not exist yet
        return { ok: true, json: async () => ({ path: p, content: '', missing: true }) };
      }
      if (p === 'CLAUDE.md') {
        // legacy file exists and must be picked up by the read fallback
        return { ok: true, json: async () => ({ path: p, content: '# CLAUDE.md\n\nLegacy rules.', missing: false }) };
      }
      return { ok: true, json: async () => ({ path: p, content: '', missing: true }) };
    }
    if (u.includes('/api/workspace/save')) {
      saves.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ path: JSON.parse(opts.body).path }) };
    }
    return { ok: false, json: async () => ({}) };
  };
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async () => {} } },
    configurable: true,
    writable: true,
  });

  try {
    const { mountMemoryDialog } = await import('../../public/gui/modules/memory/index.js');
    const root = makeEl('div');
    root.hidden = true;
    const dialog = mountMemoryDialog(root);
    dialog.setOpen(true);
    await tick();

    const all = walk(root);
    const paste = all.find((e) => e.className === 'mem-paste');
    const addBtn = all.find((e) => e.className.includes('mem-action') && e.textContent === 'Add to memory');
    assert.ok(paste && addBtn, 'dialog controls present');
    paste.value = 'Prefer dark mode';
    paste.listeners.input[0]();
    await addBtn.listeners.click[0]();

    assert.equal(saves.length, 1, 'memory written');
    assert.equal(saves[0].path, 'SKEW.md', 'default write target is SKEW.md');
    assert.ok(saves[0].content.includes('Legacy rules.'), 'legacy CLAUDE.md content preserved');
    assert.ok(saves[0].content.includes('Prefer dark mode'), 'new entry appended');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = prevFetch;
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { value: prevNav, configurable: true, writable: true });
  }
});
