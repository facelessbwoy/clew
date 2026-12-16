/**
 * Anthropic-style auto-growing textarea composer with Buddy strip and Send/Stop button.
 */
import { createBuddyBadge } from './buddy-badge.js';

export function mountComposer(root, { onSend, onStop }) {
  const inner = document.createElement('div');
  inner.className = 'composer-inner';

  const strip = document.createElement('div');
  strip.className = 'buddy-strip';
  const buddy = createBuddyBadge();
  const modeHint = document.createElement('span');
  modeHint.style.fontFamily = 'var(--mono)';
  modeHint.style.fontSize = '10.5px';
  modeHint.style.color = 'var(--fg-dim)';
  strip.append(buddy.el, modeHint);

  const box = document.createElement('div');
  box.className = 'composer-box';

  const input = document.createElement('textarea');
  input.className = 'composer-input';
  input.rows = 1;
  input.placeholder = 'Message Claude Code… (Shift+Enter for newline)';
  input.setAttribute('aria-label', 'Message Claude Code');

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'composer-send';
  sendBtn.textContent = 'Send';

  let isBusy = false;

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(160, input.scrollHeight)}px`;
  };

  const submit = () => {
    if (isBusy) {
      onStop();
      return;
    }
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    autoResize();
    onSend(text);
  };

  input.addEventListener('input', autoResize);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });
  sendBtn.addEventListener('click', submit);

  box.append(input, sendBtn);

  const hint = document.createElement('div');
  hint.className = 'composer-hint';
  hint.innerHTML = '<span>/ws/stdio · stream-json</span><span>Enter send · Shift+Enter newline</span>';

  inner.append(strip, box, hint);
  root.innerHTML = '';
  root.append(inner);

  return {
    focus: () => input.focus(),
    setValue: (text) => {
      input.value = text;
      autoResize();
      input.focus();
    },
    update(state) {
      isBusy = Boolean(state.busy);
      buddy.update(state.buddy);
      modeHint.textContent = `${state.session.provider} · ${state.session.permissionMode}`;
      sendBtn.textContent = isBusy ? 'Stop' : 'Send';
      sendBtn.className = `composer-send${isBusy ? ' stop' : ''}`;
      sendBtn.disabled = !isBusy && state.connection !== 'live';
    },
  };
}
