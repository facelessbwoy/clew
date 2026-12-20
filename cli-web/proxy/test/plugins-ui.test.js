'use strict';

// Plugins UI tests (PR #61):
// 1. Filter bottom-sheet component (Verified / Community, claude.ai style)
// 2. Full mount: infinite-scroll sentinel replaces "Show more",
//    filter sheet toggles Verified/Community result sets.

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
    disabled: false,
    get textContent() {
      if (el._text) return el._text;
      if (el.children.length) return el.children.map((c) => (c && c.textContent) || '').join('');
      // innerHTML-only elements (icon+label buttons) expose tag-stripped markup
      return String(el._html || '').replace(/<[^>]*>/g, '');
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

function fakeCatalog() {
  const plugins = [];
  for (let i = 0; i < 100; i++) {
    plugins.push({
      pluginId: `p${i}`,
      name: `plug-${i}`,
      displayName: `Plugin ${i}`,
      description: 'Test connector for the suite',
      kind: 'connector',
      verified: i % 2 === 0,
      installed: false,
      installs: 1000 - i,
      authorName: 'tester',
      category: i % 4 < 2 ? 'development' : 'design',
      marketplaceName: 'main',
      sourceLabel: 'main',
      tags: [],
      iconUrls: [],
      officialAuthor: false,
      installSupported: true,
      components: ['Connector'],
    });
  }
  return {
    plugins,
    installedCount: 0,
    categories: [
      { name: 'development', label: 'Development', count: 50 },
      { name: 'design', label: 'Design', count: 50 },
    ],
    marketplaces: [],
    officialSources: [],
    mcpServers: [],
  };
}

function withDom(fn) {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (t) => makeEl(t),
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prevDoc === undefined) delete globalThis.document;
      else globalThis.document = prevDoc;
    });
}

test('filter sheet: Verified / Community rows with active check + callbacks', () =>
  withDom(async () => {
    const { renderFilterSheet } = await import(
      '../../public/gui/modules/pluginsManager/components/filterSheet.js'
    );
    const picks = [];
    let closed = false;
    const bd = renderFilterSheet({
      officialOnly: true,
      communityOnly: false,
      onPick: (id) => picks.push(id),
      onClose: () => { closed = true; },
    });
    assert.equal(bd.className, 'pl-sheet-backdrop');
    const all = walk(bd);
    const items = all.filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'));
    assert.equal(items.length, 2, 'two menu rows');
    assert.equal(items[0].textContent, 'Verified');
    assert.equal(items[1].textContent, 'Community');
    assert.match(String(items[0].className), /is-active/, 'Verified active');
    assert.ok(!String(items[1].className).includes('is-active'), 'Community inactive');
    assert.equal(items[0].attrs['aria-checked'], 'true');
    assert.equal(items[1].attrs['aria-checked'], 'false');
    assert.ok(
      all.some((e) => e.className === 'pl-sheet-check'),
      'active row shows the check icon'
    );

    items[1].listeners.click[0]();
    assert.deepEqual(picks, ['community']);
    bd.listeners.click[0]({ target: bd });
    assert.equal(closed, true, 'backdrop click closes');
  }));

test('browse: infinite-scroll sentinel + filter sheet Verified/Community', () =>
  withDom(async () => {
    const prevFetch = globalThis.fetch;
    const catalog = fakeCatalog();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => catalog });
    try {
      const { mountPluginsManager } = await import(
        '../../public/gui/modules/pluginsManager/index.js'
      );
      const root = makeEl('div');
      const mgr = mountPluginsManager(root, {
        onClose: () => {},
        onOpenChange: () => {},
        onPluginsChanged: () => {},
        onCreateWithClaude: () => {},
        mcpAuth: null,
      });
      mgr.setOpen(true);
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));

      // Home view: no manual load-more anywhere
      let all = walk(root);
      assert.ok(
        !all.some((e) => String(e.textContent).includes('Show more')),
        '"Show more" button removed'
      );
      assert.ok(!all.some((e) => String(e.className).includes('pl-load-more')), 'no load-more class');

      // Switch to Connectors → full results list with a tail sentinel
      const seg = all.find(
        (e) => String(e.className).split(/\s+/).includes('pl-seg') && e.textContent === 'Connectors'
      );
      assert.ok(seg, 'Connectors tab exists');
      seg.listeners.click[0]();
      all = walk(root);
      const title = all.find((e) => e.className === 'pl-section-title');
      assert.equal(title.textContent, 'Connectors (100)');
      assert.ok(all.some((e) => e.className === 'pl-load-sentinel'), 'sentinel present at list tail');
      assert.ok(!all.some((e) => String(e.className).includes('pl-load-more')), 'no Show more button');

      const filterBtn = () =>
        walk(root).find(
          (e) => String(e.className).includes('pl-icon-btn') && e.title === 'Filter plugins'
        );

      // Filter button opens the bottom sheet (Verified / Community)
      let fb = filterBtn();
      assert.ok(fb, 'filter button exists');
      fb.listeners.click[0]();
      all = walk(root);
      const rows = all.filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'));
      assert.equal(rows.length, 2, 'sheet has exactly the two screenshot rows');
      assert.deepEqual(rows.map((r) => r.textContent), ['Verified', 'Community']);

      // Pick Verified → only the 50 verified connectors, sheet closes, button active
      rows[0].listeners.click[0]();
      all = walk(root);
      assert.ok(!all.some((e) => e.className === 'pl-sheet-backdrop'), 'sheet closed after pick');
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (50)',
        'Verified filter applied'
      );
      fb = filterBtn();
      assert.match(String(fb.className), /active/, 'filter button shows active state');

      // Pick Community → the other 50
      fb.listeners.click[0]();
      all = walk(root);
      const communityRow = all
        .filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'))
        .find((r) => r.textContent === 'Community');
      communityRow.listeners.click[0]();
      all = walk(root);
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (50)',
        'Community filter applied'
      );

      // Switching to Verified replaces Community; tapping the active row clears the filter
      filterBtn().listeners.click[0]();
      all = walk(root);
      all
        .filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'))
        .find((r) => r.textContent === 'Verified')
        .listeners.click[0]();
      all = walk(root);
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (50)',
        'Verified replaces Community'
      );
      filterBtn().listeners.click[0]();
      all = walk(root);
      all
        .filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'))
        .find((r) => r.textContent === 'Verified')
        .listeners.click[0]();
      all = walk(root);
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (100)',
        'tapping the active row clears the filter'
      );
      assert.ok(!all.some((e) => e.className === 'pl-sheet-backdrop'), 'sheet closed');
      assert.ok(
        !all.some((e) => String(e.className).split(/\s+/).includes('pl-filter-chip')),
        'no chip while no filter is active'
      );

      // Pick Community → chip appears inside the search bar; × clears it
      filterBtn().listeners.click[0]();
      all = walk(root);
      all
        .filter((e) => String(e.className).split(/\s+/).includes('pl-sheet-item'))
        .find((r) => r.textContent === 'Community')
        .listeners.click[0]();
      all = walk(root);
      const chip = all.find((e) => String(e.className).split(/\s+/).includes('pl-filter-chip'));
      assert.ok(chip, 'filter chip shown in the search bar');
      assert.equal(chip.textContent, 'Community', 'chip labels the active filter');
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (50)',
        'filtered plugins loaded automatically'
      );
      chip.listeners.click[0]();
      all = walk(root);
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Connectors (100)',
        'chip × clears the filter and restores all results'
      );
      assert.ok(
        !all.some((e) => String(e.className).split(/\s+/).includes('pl-filter-chip')),
        'chip removed after clearing'
      );
      assert.ok(
        !String(filterBtn().className).includes('active'),
        'filter button inactive after clearing'
      );

      mgr.setOpen(false);
    } finally {
      if (prevFetch === undefined) delete globalThis.fetch;
      else globalThis.fetch = prevFetch;
    }
  }));

test('All tab: Categories section → Show all opens the page module; picking a category filters the list', () =>
  withDom(async () => {
    const prevFetch = globalThis.fetch;
    const catalog = fakeCatalog();
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => catalog });
    try {
      const { mountPluginsManager } = await import(
        '../../public/gui/modules/pluginsManager/index.js'
      );
      const root = makeEl('div');
      const mgr = mountPluginsManager(root, {
        onClose: () => {},
        onOpenChange: () => {},
        onPluginsChanged: () => {},
        onCreateWithClaude: () => {},
        mcpAuth: null,
      });
      mgr.setOpen(true);
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      let all = walk(root);

      // Home ends with a Categories section header + Show all + inline rows
      const catSection = all.find(
        (e) => e.className === 'pl-section' && e.textContent.startsWith('Categories')
      );
      assert.ok(catSection, 'home shows the Categories section');
      const catHead = catSection.children[0];
      const showAll = catHead.children.find(
        (c) => String(c.className).split(/\s+/).includes('pl-show-all-btn')
      );
      assert.ok(showAll, 'Show all button on the Categories header');
      assert.ok(showAll.textContent.includes('Show all'), 'Show all label');
      assert.ok(
        catSection.children[1] &&
          walk(catSection.children[1]).some((e) =>
            String(e.className).split(/\s+/).includes('pl-cat-row')
          ),
        'inline category rows under the header'
      );

      // Show all → separate page module (claude.ai style)
      showAll.listeners.click[0]();
      all = walk(root);
      assert.ok(all.some((e) => e.className === 'pl-cats-page'), 'categories page module rendered');
      const back = all.find((e) => e.className === 'pl-cats-back');
      assert.ok(back, 'back link present');
      assert.ok(back.textContent.includes('Plugins'), '← Plugins back label');
      assert.equal(
        all.find((e) => e.className === 'pl-cats-title').textContent,
        'Categories',
        'large page title'
      );
      assert.equal(
        all.find((e) => e.className === 'pl-cats-topic').textContent,
        'Topic',
        'Topic group label'
      );
      const pageRows = all.filter((e) => e.className === 'pl-cat-row');
      assert.deepEqual(
        pageRows.map((r) => r.textContent),
        ['Development', 'Design'],
        'icon rows list every category'
      );
      assert.ok(all.some((e) => e.className === 'pl-search-input'), 'Search input on page');
      assert.ok(all.some((e) => e.className === 'pl-add-btn'), 'Add ▾ button on page');
      const stickyWrap = all.find((e) =>
        String(e.className).split(/\s+/).includes('pl-cats-sticky')
      );
      assert.ok(stickyWrap, 'sticky header wrapper present');
      assert.ok(
        String(stickyWrap.className).split(/\s+/).includes('pl-sticky-top'),
        'wrapper uses the shared sticky mechanism'
      );
      assert.ok(
        walk(stickyWrap).some((e) => e.className === 'pl-cats-back') &&
          walk(stickyWrap).some((e) => e.className === 'pl-cats-title') &&
          walk(stickyWrap).some((e) =>
            String(e.className).split(/\s+/).includes('pl-cats-toolbar')
          ),
        'back link, title and toolbar live inside the sticky header'
      );
      assert.ok(
        !all.some((e) => String(e.className).includes('pl-icon-btn')),
        'no filter icon button on the categories page'
      );

      // Live search narrows the rows without a full re-render
      const catSearch = all.find((e) => e.className === 'pl-search-input');
      catSearch.value = 'des';
      catSearch.listeners.input[0]();
      all = walk(root);
      let rows = all.filter((e) => e.className === 'pl-cat-row');
      assert.deepEqual(rows.map((r) => r.textContent), ['Design'], 'search narrows the rows');
      catSearch.value = '';
      catSearch.listeners.input[0]();

      // Pick a category → page closes, chip + filtered results on the All tab
      all = walk(root);
      const designRow = all
        .filter((e) => e.className === 'pl-cat-row')
        .find((r) => r.textContent === 'Design');
      designRow.listeners.click[0]();
      all = walk(root);
      assert.ok(!all.some((e) => e.className === 'pl-cats-page'), 'page closed after picking');
      const chip = all.find((e) => String(e.className).split(/\s+/).includes('pl-filter-chip'));
      assert.ok(chip, 'category chip in the search bar');
      assert.equal(chip.textContent, 'Design', 'chip labels the category');
      assert.equal(
        all.find((e) => e.className === 'pl-section-title').textContent,
        'Results (50)',
        'list filtered by category'
      );

      // Chip × clears the category → back home with the Categories section
      chip.listeners.click[0]();
      all = walk(root);
      assert.ok(
        !all.some((e) => String(e.className).split(/\s+/).includes('pl-filter-chip')),
        'category chip cleared'
      );
      assert.ok(
        all.some((e) => e.className === 'pl-cats-inline'),
        'home Categories section visible again after clearing'
      );

      mgr.setOpen(false);
    } finally {
      if (prevFetch === undefined) delete globalThis.fetch;
      else globalThis.fetch = prevFetch;
    }
  }));
