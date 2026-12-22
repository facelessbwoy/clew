'use strict';

// Skye Plugins storefront + auth policy (PR #73):
//  - marketplace labels rebranded (no "Anthropic" in UI chrome)
//  - 14 Claude-ecosystem plugins hidden from browse
//  - connector Sign-in field declares OAuth via Skye / API key
//  - provider-pinned OAuth clients refused (no foreign consent screens)
//  - stale "Clew" notification/export strings -> Skye

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const GUI = path.join(__dirname, '..', '..', 'public', 'gui');
const FE = path.join(__dirname, '..', '..');

function read(abs) {
  return fs.readFileSync(abs, 'utf8');
}

test('marketplace labels are Skye-branded', () => {
  const api = read(path.join(FE, 'plugins-api.js'));
  assert.match(api, /label: 'Skye Plugins'/);
  assert.match(api, /label: 'Skye Plugins · Workflows'/);
  assert.ok(!api.includes("label: 'Anthropic Official'"), 'old label gone');
  assert.ok(!/description: '[^']*from Anthropic\.'/.test(api), 'no "from Anthropic" descriptions');
  // fetch repos (source of truth) intentionally unchanged
  assert.match(api, /repo: 'anthropics\/claude-plugins-official'/, 'slug/repo kept (immutable)');
});

test('hide list: 14 Claude-ecosystem plugins filtered from browse', () => {
  const api = read(path.join(FE, 'plugins-api.js'));
  const m = api.match(/const HIDDEN_PLUGINS = new Set\(\[([\s\S]*?)\]\);/);
  assert.ok(m, 'HIDDEN_PLUGINS defined');
  const names = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.equal(names.length, 14, `expected 14 hidden, got ${names.length}`);
  for (const n of ['agent-sdk-dev', 'claude-code-setup', 'receipts', 'cwc-makers', 'remember']) {
    assert.ok(names.includes(n), `${n} hidden`);
  }
  const guards = (api.match(/if \(HIDDEN_PLUGINS\.has\(/g) || []).length;
  assert.equal(guards, 2, 'guarded at remote-catalog + local-manifest loops (installed list untouched)');
});

test('connector Sign-in field declares OAuth via Skye / API key', () => {
  const detail = read(path.join(GUI, 'modules/pluginsManager/components/pluginDetail.js'));
  assert.match(detail, /authMode === 'oauth'\) return 'OAuth via Skye'/);
  assert.match(detail, /authMode === 'env'\) return 'API key'/);
  assert.ok(!detail.includes("'API key / env var'"), 'old label gone');
  assert.ok(!detail.includes('back to Clew'), 'stale Clew brand gone');
});

test('provider-pinned OAuth clients are refused (paste-box flow removed)', () => {
  const detail = read(path.join(GUI, 'modules/pluginsManager/components/pluginDetail.js'));
  assert.ok(!detail.includes('pre-registered OAuth client'), 'old paste-instruction note gone');
  assert.match(detail, /approval page would never say Skye — Skye won’t open it/,
    'honest refusal note present');
  // open link + paste box + Complete button only render for automatic (Skye-owned) flows
  assert.match(detail, /if \(isAuto && flow\.showManualFallback\) \{\s*\n\s*cbInput = renderPasteBox\(\);/,
    'paste box gated on automatic flow');
  assert.match(detail, /if \(isAuto && flow\.showManualFallback\) \{\s*\n\s*const doneBtn/,
    'Complete sign-in gated on automatic flow');
});

test('catalog UI strings carry no Anthropic chrome', () => {
  const files = [
    'modules/pluginsManager/index.js',
    'modules/pluginsManager/components/addMenu.js',
    'modules/pluginsManager/components/marketplacesSheet.js',
  ];
  for (const rel of files) {
    const src = read(path.join(GUI, rel));
    assert.ok(!src.includes('Browse Anthropic'), rel);
    assert.ok(!src.includes('Loading Anthropic'), rel);
    assert.ok(!src.includes('Official Anthropic'), rel);
    assert.ok(!src.includes('Anthropic plugin sources'), rel);
  }
  const add = read(path.join(GUI, 'modules/pluginsManager/components/addMenu.js'));
  assert.match(add, /Browse Skye Plugins/);
  const sheet = read(path.join(GUI, 'modules/pluginsManager/components/marketplacesSheet.js'));
  assert.match(sheet, /Skye verified sources/);
  assert.match(sheet, /Auto-synced/, 'official mode hides the anthropics/ repo line');
});

test('stale Clew strings replaced with Skye', () => {
  const notifP = read(path.join(GUI, 'modules/notifications/permission.js'));
  const notifF = read(path.join(GUI, 'modules/notifications/finished.js'));
  const codex = read(path.join(GUI, 'modules/memory/codex.js'));
  const settings = read(path.join(GUI, 'js/views/settings-panel.js'));
  assert.match(notifP, /title: 'Skye'/);
  assert.match(notifF, /title: 'Skye'/);
  assert.match(codex, /Exported from Skye memory/);
  assert.match(settings, /when Skye asks a question/);
  for (const src of [notifP, notifF, codex, settings]) {
    assert.ok(!src.includes("'Clew'"), 'no Clew titles left');
  }
});
