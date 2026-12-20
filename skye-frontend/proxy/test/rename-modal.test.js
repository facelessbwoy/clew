'use strict';

// Rename-chat custom modal (PR #72): native window.prompt is gone from the
// chat-rename path; a .gui-modal-root dialog replaces it.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const GUI = path.join(__dirname, '..', '..', 'public', 'gui');

function read(rel) {
  return fs.readFileSync(path.join(GUI, rel), 'utf8');
}

test('main.js no longer uses window.prompt for rename', () => {
  const main = read('js/main.js');
  assert.ok(!main.includes('window.prompt'), 'window.prompt must be gone from main.js');
  assert.match(main, /await promptRename\(/, 'renameChat awaits promptRename');
  assert.match(main, /import \{ promptRename \} from '\.\/components\/rename-modal\.js'/);
});

test('rename-modal component: dialog semantics + promise contract', () => {
  const src = read('js/components/rename-modal.js');
  assert.match(src, /export function promptRename/);
  assert.match(src, /role", 'dialog'|role="dialog"|setAttribute\('role', 'dialog'\)/);
  assert.match(src, /aria-modal', 'true'/);
  assert.match(src, /Escape/);
  assert.match(src, /input\.select\(\)/, 'prefilled title is selected like the native prompt');
  assert.match(src, /new Promise/);
  assert.match(src, /isComposing/, 'IME Enter must not confirm');
});

test('rename-modal matches the reference shape (header ×, hint, label, stacked buttons)', () => {
  const src = read('js/components/rename-modal.js');
  assert.match(src, /className = 'rn-head'/, 'header row with title + close');
  assert.match(src, /Use \$\{MIN_LEN\} to \$\{MAX_LEN\} characters/, 'helper line');
  assert.match(src, /maxLength = MAX_LEN/, 'input capped at 100');
  assert.match(src, /'Chat name'/, 'field label');
  assert.match(src, /mkBtn\('Rename', 'rn-btn rn-btn-primary'/, 'Rename = primary, stacked first');
  assert.match(src, /mkBtn\('Cancel', 'rn-btn rn-btn-outline'/, 'Cancel = outline, below');
  assert.match(src, /okBtn\.disabled/, 'Rename disabled while invalid');
  const css = read('styles/controls.css');
  assert.match(css, /\.rn-actions \{[^}]*flex-direction: column/s, 'buttons stack vertically');
  assert.match(css, /\.rn-btn \{[^}]*width: 100%/s, 'buttons are full-width');
});

test('rename dialog stays a compact card (mobile full-screen sheet excluded)', () => {
  const css = read('styles/controls.css');
  assert.match(
    css,
    /\.settings-dialog\.rn-dialog \{[^}]*height: auto[^}]*\}/s,
    'high-specificity override beats the ≤860px full-screen .settings-dialog sheet rule',
  );
  assert.match(
    css,
    /\.gui-modal-root:has\(\.settings-dialog\.rn-dialog\) \{[^}]*padding: 14px/s,
    'root keeps its gutter for the rename dialog',
  );
  assert.match(css, /width: min\(640px, 100%\)/, 'card sized like the reference modal');
  const mobile = read('styles/mobile/base.css');
  assert.match(mobile, /\.settings-dialog \{[^}]*height: 100%/s,
    'full-screen sheet rule still exists for Settings (renamed must opt out, not delete it)');
});

test('index.html mounts the rename modal root', () => {
  const html = read('index.html');
  assert.match(html, /id="gui-rename-root" hidden/);
});

test('controls.css styles the dialog (imported via base.css)', () => {
  const css = read('styles/controls.css');
  for (const sel of ['.rn-dialog', '.rn-input', '.rn-actions', '.rn-btn-primary']) {
    assert.ok(css.includes(sel), `missing ${sel}`);
  }
  const base = read('styles/base.css');
  assert.match(base, /@import url\("controls\.css\?v=\d+"\)/, 'controls.css still imported');
});
