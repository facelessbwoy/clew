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
