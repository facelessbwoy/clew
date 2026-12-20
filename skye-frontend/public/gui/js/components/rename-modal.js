/**
 * Rename-chat modal (PR #72) — replaces the native window.prompt with an
 * in-app dialog from the existing modal system (.gui-modal-root +
 * .settings-dialog, same family as Settings & Memory).
 *
 * Promise-based: resolves to the raw (untrimmed) input, or null when the
 * user cancels (Cancel button, Escape, overlay tap, or re-entrant open).
 * Trimming + empty-check stay in main.js, exactly as before.
 */

const root = document.getElementById('gui-rename-root');

let open = false;
let resolvePromise = null;
let lastFocus = null;

function onDocumentKeydown(e) {
  if (!open || e.key !== 'Escape') return;
  e.stopPropagation();
  finish(null);
}

function finish(result) {
  if (!open) return;
  open = false;
  root.hidden = true;
  root.innerHTML = '';
  root.onclick = null;
  document.removeEventListener('keydown', onDocumentKeydown);
  const r = resolvePromise;
  resolvePromise = null;
  const focusBack = lastFocus;
  lastFocus = null;
  if (focusBack && typeof focusBack.focus === 'function') {
    try { focusBack.focus(); } catch { /* trigger vanished */ }
  }
  if (r) r(result);
}

function mkBtn(label, className, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Open the rename dialog.
 * @param {string} value pre-filled current title
 * @returns {Promise<string|null>} input value, or null if cancelled
 */
export function promptRename(value = '') {
  if (!root) return Promise.resolve(null);
  if (open) finish(null); // never stack two dialogs

  lastFocus = document.activeElement;
  open = true;
  root.hidden = false;
  root.innerHTML = '';

  const dialog = document.createElement('div');
  dialog.className = 'settings-dialog rn-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-label', 'Rename chat');

  const title = document.createElement('h2');
  title.className = 'rn-title';
  title.textContent = 'Rename chat';

  const input = document.createElement('input');
  input.className = 'rn-input';
  input.type = 'text';
  input.value = value;
  input.setAttribute('aria-label', 'Chat title');
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    finish(input.value);
  });

  const actions = document.createElement('div');
  actions.className = 'rn-actions';
  actions.append(
    mkBtn('Cancel', 'rn-btn', () => finish(null)),
    mkBtn('OK', 'rn-btn rn-btn-primary', () => finish(input.value)),
  );

  dialog.append(title, input, actions);
  root.append(dialog);

  // Tap on the scrim cancels; taps inside the dialog never reach here.
  root.onclick = (e) => {
    if (e.target === root) finish(null);
  };

  document.addEventListener('keydown', onDocumentKeydown);

  input.focus();
  input.select();

  return new Promise((r) => {
    resolvePromise = r;
  });
}
