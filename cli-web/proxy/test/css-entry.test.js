'use strict';

// CSS entry-point guard (PR #60): index.html must load exactly ONE
// stylesheet (styles/base.css), and base.css must @import every app
// stylesheet so nothing drifts back into the HTML or gets orphaned.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const GUI = path.join(__dirname, '..', '..', 'public', 'gui');
const STYLES = path.join(GUI, 'styles');

function listCssFiles(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listCssFiles(full, base, out);
    else if (entry.name.endsWith('.css')) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

test('index.html imports exactly one stylesheet: styles/base.css', () => {
  const html = fs.readFileSync(path.join(GUI, 'index.html'), 'utf8');
  const links = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g)].map((m) => m[0]);
  assert.equal(links.length, 1, `expected 1 stylesheet link, found ${links.length}`);
  assert.match(links[0], /href="\/gui\/styles\/base\.css\?v=\d+"/, 'single link is base.css with a version');
});

test('base.css @imports every stylesheet (shared + mobile + desktop), none orphaned', () => {
  const baseCss = fs.readFileSync(path.join(STYLES, 'base.css'), 'utf8');
  const imports = [...baseCss.matchAll(/@import\s+url\("([^"]+)"\)/g)]
    .map((m) => m[1].replace(/\?v=\d+$/, ''));

  // Every @import target must exist on disk
  for (const rel of imports) {
    assert.ok(fs.existsSync(path.join(STYLES, rel)), `import target exists: ${rel}`);
  }

  // Every stylesheet on disk (except base.css itself) must be imported
  const files = listCssFiles(STYLES).filter((f) => f !== 'base.css');
  const imported = new Set(imports);
  const orphaned = files.filter((f) => !imported.has(f));
  assert.deepEqual(orphaned, [], `orphaned stylesheets not imported by base.css: ${orphaned.join(', ')}`);

  // And no double imports
  assert.equal(imports.length, new Set(imports).size, 'no duplicate @imports');
  assert.equal(imports.length, files.length, 'import count matches file count');
});

test('media-scoped imports keep the exact old link media conditions', () => {
  const baseCss = fs.readFileSync(path.join(STYLES, 'base.css'), 'utf8');
  const mobile = [...baseCss.matchAll(/@import\s+url\("mobile\/([^"?]+)\?v=\d+"\)\s*\(([^)]+)\)/g)];
  const desktop = [...baseCss.matchAll(/@import\s+url\("desktop\/([^"?]+)\?v=\d+"\)\s*\(([^)]+)\)/g)];
  assert.ok(mobile.length > 0 && desktop.length > 0, 'media-scoped imports present');
  for (const [, , cond] of mobile) assert.equal(cond, 'max-width: 860px', 'mobile condition unchanged');
  for (const [, , cond] of desktop) assert.equal(cond, 'min-width: 861px', 'desktop condition unchanged');
});
