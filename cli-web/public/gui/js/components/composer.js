/**
 * Screenshot-matched floating two-row composer card:
 * Top row: auto-growing borderless textarea.
 * Bottom row: '+' quick menu | compact model/provider pill ▾ | circular ↑ send / ■ stop.
 */
import { createBuddyBadge } from './buddy-badge.js';
import { ICONS } from './icons.js';

function shortModelLabel(session) {
  if (session.provider === 'nim') {
    const raw = String(session.model || 'Nemotron').split('/').pop();
    if (raw.includes('nemotron')) return 'Nemotron';
    return raw.length > 14 ? raw.slice(0, 13) + '…' : raw;
  }
  const m = String(session.model || '').toLowerCase();
  if (m.includes('opus')) return 'Opus';
  if (m.includes('haiku')) return 'Haiku';
  return 'Sonnet';
}

export function mountComposer(root, { onSend, onStop, onNewChat, onOpenInspector, onOpenSettings }) {
  const inner = document.createElement('div');
  inner.className = 'composer-inner';

  const strip = document.createElement('div');
  strip.className = 'buddy-strip';
  const buddy = createBuddyBadge();
  strip.append(buddy.el);

  const box = document.createElement('div');
  box.className = 'composer-box';

  const input = document.createElement('textarea');
  input.className = 'composer-input';
  input.rows = 1;
  input.placeholder = 'Message Claude Code…';
  input.setAttribute('aria-label', 'Message Claude Code');

  const bar = document.createElement('div');
  bar.className = 'composer-bar';

  const left = document.createElement('div');
  left.className = 'composer-bar-left';
  const plusBtn = document.createElement('button');
  plusBtn.type = 'button';
  plusBtn.className = 'composer-plus';
  plusBtn.setAttribute('aria-label', 'Quick actions');
  plusBtn.setAttribute('aria-expanded', 'false');
  plusBtn.innerHTML = ICONS.plus;

  const pop = document.createElement('div');
  pop.className = 'composer-pop';
  pop.hidden = true;
  const addPopItem = (label, hint, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'composer-pop-item';
    b.innerHTML = `<span>${label}</span>${hint ? `<span class="composer-pop-hint">${hint}</span>` : ''}`;
    b.addEventListener('click', () => {
      pop.hidden = true;
      plusBtn.setAttribute('aria-expanded', 'false');
      fn();
    });
    pop.append(b);
  };
  addPopItem('New chat', '', onNewChat);
  addPopItem('Workspace & tools', '', onOpenInspector);
  addPopItem('Settings', '', onOpenSettings);
  addPopItem('Raw terminal CLI', '/', () => { window.location.href = '/'; });

  plusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = pop.hidden;
    pop.hidden = !open;
    plusBtn.setAttribute('aria-expanded', String(open));
  });
  document.addEventListener('click', (e) => {
    if (!pop.hidden && (!e.target.closest || !e.target.closest('.composer-box'))) {
      pop.hidden = true;
      plusBtn.setAttribute('aria-expanded', 'false');
    }
  });

  left.append(plusBtn);

  const right = document.createElement('div');
  right.className = 'composer-bar-right';
  const modelPill = document.createElement('button');
  modelPill.type = 'button';
  modelPill.className = 'composer-model-pill';
  modelPill.title = 'Change provider, model, or theme';
  const modelLbl = document.createElement('span');
  modelLbl.textContent = 'Sonnet';
  const modelChev = document.createElement('span');
  modelChev.innerHTML = ICONS.chevDown;
  modelChev.style.display = 'inline-flex';
  modelPill.append(modelLbl, modelChev);
  modelPill.addEventListener('click', onOpenSettings);

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'composer-send';
  sendBtn.setAttribute('aria-label', 'Send message');
  sendBtn.innerHTML = ICONS.arrowUp;

  right.append(modelPill, sendBtn);
  bar.append(left, right);
  box.append(input, bar, pop);

  inner.append(strip, box);
  root.innerHTML = '';
  root.append(inner);

  let isBusy = false;
  let isLive = false;

  const syncSendVisual = () => {
    const hasText = Boolean(input.value.trim());
    if (isBusy) {
      sendBtn.className = 'composer-send stop';
      sendBtn.setAttribute('aria-label', 'Stop generation');
      sendBtn.innerHTML = ICONS.stop;
      sendBtn.disabled = false;
    } else {
      sendBtn.className = `composer-send${hasText && isLive ? ' ready' : ''}`;
      sendBtn.setAttribute('aria-label', 'Send message');
      sendBtn.innerHTML = ICONS.arrowUp;
      sendBtn.disabled = !isLive;
    }
  };

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(170, input.scrollHeight)}px`;
    syncSendVisual();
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

  return {
    focus: () => input.focus(),
    setValue: (text) => {
      input.value = text;
      autoResize();
      input.focus();
    },
    update(state) {
      isBusy = Boolean(state.busy);
      isLive = state.connection === 'live';
      buddy.update(state.buddy);
      modelLbl.textContent = shortModelLabel(state.session);
      syncSendVisual();
    },
  };
}
