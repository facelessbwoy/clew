/**
 * Rename-chat modal (PR #72) — replaces the native window.prompt with an
 * in-app dialog from the existing modal system (.gui-modal-root +
 * .settings-dialog, same family as Settings & Memory).
 *
 * Shape follows the reference modal: header (title + × close), helper line,
 * field label, stacked full-width Rename/Cancel buttons — all rendered in
 * Skye brand tokens.
 *
 * Promise-based: resolves to the trimmed title (1–100 chars), or null when
 * the user cancels (Cancel, ×, Escape, scrim tap, invalid input).

 */

const root = document.getElementById('gui-rename-root');

const MIN_LEN = 1;
const MAX_LEN = 100;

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
 * @returns {Promise<string|null>} trimmed title (1–100), or null if cancelled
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

  /* ----- header: title + × close ----- */
  const head = document.createElement('div');
  head.className = 'rn-head';
  const title = document.createElement('h2');
  title.className = 'rn-title';
  title.textContent = 'Rename chat';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'rn-close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.innerHTML =
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2.25" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
  closeBtn.addEventListener('click', () => finish(null));
  head.append(title, closeBtn);

  /* ----- helper line ----- */
  const hint = document.createElement('p');
  hint.className = 'rn-hint';
  hint.textContent = `Use ${MIN_LEN} to ${MAX_LEN} characters.`;

  /* ----- field: label + input ----- */
  const field = document.createElement('div');
  field.className = 'rn-field';
  const label = document.createElement('label');
  label.className = 'rn-label';
  label.setAttribute('for', 'rn-input');
  label.textContent = 'Chat name';
  const input = document.createElement('input');
  input.className = 'rn-input';
  input.type = 'text';
  input.id = 'rn-input';
  input.value = value;
  input.minLength = MIN_LEN;
  input.maxLength = MAX_LEN;
  input.setAttribute('aria-describedby', 'rn-hint');
  field.append(label, input);

  /* ----- stacked actions: Rename (primary) over Cancel (outline) ----- */
  const actions = document.createElement('div');
  actions.className = 'rn-actions';
  const okBtn = mkBtn('Rename', 'rn-btn rn-btn-primary', () => confirm());
  const cancelBtn = mkBtn('Cancel', 'rn-btn rn-btn-outline', () => finish(null));
  actions.append(okBtn, cancelBtn);

  const syncValid = () => {
    const len = input.value.trim().length;
    okBtn.disabled = len < MIN_LEN || len > MAX_LEN;
  };
  input.addEventListener('input', syncValid);
  syncValid();

  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    confirm();
  });

  function confirm() {
    const trimmed = input.value.trim();
    if (trimmed.length < MIN_LEN || trimmed.length > MAX_LEN) return;
    finish(trimmed);
  }

  hint.id = 'rn-hint';
  dialog.append(head, hint, field, actions);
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
