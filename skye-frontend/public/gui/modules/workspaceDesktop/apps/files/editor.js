/**
 * Dedicated file editor & line-numbered syntax-highlighted Source viewer.
 * Toggle between clean read-only highlighted lines (Screenshot_20261217-004025)
 * and direct editable textarea with Ctrl/Cmd+S save support.
 */
import { highlightCode } from '../../../../js/components/syntax.js';
import { langFromPath } from '../../services/fileIcons.js';

export function createEditor({ onChange, onSave }) {
  const wrap = document.createElement('div');
  wrap.className = 'wm-editor';

  let isEditing = false;

  const head = document.createElement('div');
  head.className = 'wm-editor-head';
  const pathEl = document.createElement('span');
  pathEl.className = 'wm-editor-path';
  const controls = document.createElement('div');
  controls.className = 'wm-editor-controls';
  const modeBtn = document.createElement('button');
  modeBtn.type = 'button';
  modeBtn.className = 'wm-chip-btn';
  controls.append(modeBtn);
  head.append(pathEl, controls);

  const codePane = document.createElement('div');
  codePane.className = 'wm-code-view';

  const textarea = document.createElement('textarea');
  textarea.className = 'wm-textarea';
  textarea.spellcheck = false;
  textarea.hidden = true;
  textarea.addEventListener('input', () => onChange(textarea.value));
  textarea.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      onSave();
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = textarea.selectionStart;
      const end = textarea.selectionEnd;
      textarea.value = `${textarea.value.slice(0, s)}  ${textarea.value.slice(end)}`;
      textarea.selectionStart = textarea.selectionEnd = s + 2;
      onChange(textarea.value);
    }
  });

  let currentContent = '';
  let currentPath = '';
  let currentDirty = false;

  const renderCode = () => {
    codePane.innerHTML = '';
    const lang = langFromPath(currentPath);
    const lines = String(currentContent || '').replace(/\r\n/g, '\n').split('\n');
    const frag = document.createDocumentFragment();
    lines.forEach((rawLine, idx) => {
      const row = document.createElement('div');
      row.className = 'wm-code-line';
      const ln = document.createElement('span');
      ln.className = 'wm-ln';
      ln.textContent = String(idx + 1);
      const code = document.createElement('span');
      code.className = 'wm-code-text';
      code.innerHTML = highlightCode(rawLine, lang) || ' ';
      row.append(ln, code);
      frag.append(row);
    });
    codePane.append(frag);
  };

  const syncMode = () => {
    modeBtn.textContent = isEditing ? 'Done editing' : 'Edit';
    modeBtn.classList.toggle('active', isEditing);
    codePane.hidden = isEditing;
    textarea.hidden = !isEditing;
    if (isEditing) {
      textarea.value = currentContent;
    } else {
      renderCode();
    }
    pathEl.textContent = currentPath + (currentDirty ? ' •' : '');
  };

  modeBtn.addEventListener('click', () => {
    isEditing = !isEditing;
    syncMode();
    if (isEditing) textarea.focus();
  });

  wrap.append(head, codePane, textarea);

  return {
    el: wrap,
    update({ path, content, dirty, resetMode = false }) {
      if (resetMode || path !== currentPath) isEditing = false;
      currentPath = path || '';
      currentContent = String(content ?? '');
      currentDirty = Boolean(dirty);
      syncMode();
    },
    setEditing(on) {
      isEditing = Boolean(on);
      syncMode();
      if (isEditing) textarea.focus();
    },
  };
}
