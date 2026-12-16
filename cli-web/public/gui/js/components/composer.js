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

export function mountComposer(root, {
  onSend,
  onQueue,
  onStop,
  onPopQueue,
  onRemoveQueued,
  onPromoteQueued,
  onNewChat,
  onOpenInspector,
  onOpenSettings,
}) {
  const inner = document.createElement('div');
  inner.className = 'composer-inner';

  const strip = document.createElement('div');
  strip.className = 'buddy-strip';
  const buddy = createBuddyBadge();
  strip.append(buddy.el);

  const queueStrip = document.createElement('div');
  queueStrip.className = 'queue-strip';
  queueStrip.setAttribute('aria-label', 'Queued messages');
  queueStrip.hidden = true;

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

  const stopInlineBtn = document.createElement('button');
  stopInlineBtn.type = 'button';
  stopInlineBtn.className = 'composer-stop-inline';
  stopInlineBtn.setAttribute('aria-label', 'Stop generation');
  stopInlineBtn.title = 'Stop current task';
  stopInlineBtn.innerHTML = ICONS.stop;
  stopInlineBtn.hidden = true;
  stopInlineBtn.addEventListener('click', () => onStop());

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'composer-send';
  sendBtn.setAttribute('aria-label', 'Send message');
  sendBtn.innerHTML = ICONS.arrowUp;

  right.append(modelPill, stopInlineBtn, sendBtn);
  bar.append(left, right);
  box.append(input, bar, pop);

  inner.append(strip, queueStrip, box);
  root.innerHTML = '';
  root.append(inner);

  let isBusy = false;
  let isLive = false;
  let queuedItems = [];

  const renderQueue = () => {
    const visible = queuedItems.filter((it) => it && (it.origin?.kind === 'channel' || (it.mode !== 'task-notification' && !it.isMeta)));
    if (visible.length === 0) {
      queueStrip.hidden = true;
      queueStrip.innerHTML = '';
      return;
    }
    queueStrip.hidden = false;
    queueStrip.innerHTML = '';

    const head = document.createElement('div');
    head.className = 'queue-head';
    const lbl = document.createElement('span');
    lbl.className = 'queue-label';
    lbl.textContent = `Queued · ${visible.length}`;

    const headActions = document.createElement('div');
    headActions.className = 'queue-head-actions';
    const hint = document.createElement('span');
    hint.className = 'queue-hint';
    hint.textContent = '↑ to edit';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'queue-edit-btn';
    editBtn.textContent = 'Edit';
    editBtn.title = 'Pull all queued messages back into composer';
    editBtn.addEventListener('click', () => onPopQueue && onPopQueue(input.value));
    headActions.append(hint, editBtn);
    head.append(lbl, headActions);

    const list = document.createElement('div');
    list.className = 'queue-list';
    visible.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `queue-item${item.priority === 'now' ? ' priority-now' : ''}`;

      const chev = document.createElement('span');
      chev.className = 'queue-chev';
      chev.textContent = '›';

      const text = document.createElement('span');
      text.className = 'queue-text';
      text.textContent = item.value;

      row.append(chev, text);
      if (item.priority === 'now') {
        const tag = document.createElement('span');
        tag.className = 'queue-tag';
        tag.textContent = 'next';
        row.append(tag);
      } else if (visible.length > 1 && idx > 0 && onPromoteQueued) {
        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'queue-act';
        upBtn.title = 'Move to front of queue';
        upBtn.setAttribute('aria-label', 'Move queued message to front');
        upBtn.textContent = '↑';
        upBtn.addEventListener('click', () => onPromoteQueued(item.id));
        row.append(upBtn);
      }

      if (onRemoveQueued) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'queue-act';
        rmBtn.title = 'Remove from queue';
        rmBtn.setAttribute('aria-label', 'Remove queued message');
        rmBtn.textContent = '×';
        rmBtn.addEventListener('click', () => onRemoveQueued(item.id));
        row.append(rmBtn);
      }
      list.append(row);
    });

    queueStrip.append(head, list);
  };

  const syncSendVisual = () => {
    const hasText = Boolean(input.value.trim());
    if (isBusy && !hasText) {
      // Nothing typed while running: keep single Stop button.
      stopInlineBtn.hidden = true;
      sendBtn.className = 'composer-send stop';
      sendBtn.setAttribute('aria-label', 'Stop generation');
      sendBtn.title = 'Stop current task';
      sendBtn.innerHTML = ICONS.stop;
      sendBtn.disabled = false;
    } else if (isBusy && hasText) {
      // Typing while running: primary action becomes Queue (does NOT stop current task),
      // while keeping a separate Stop button right beside it.
      stopInlineBtn.hidden = false;
      sendBtn.className = `composer-send${isLive ? ' ready' : ''}`;
      sendBtn.setAttribute('aria-label', 'Queue message');
      sendBtn.title = 'Add message to queue (runs after current turn)';
      sendBtn.innerHTML = ICONS.arrowUp;
      sendBtn.disabled = false;
    } else {
      stopInlineBtn.hidden = true;
      sendBtn.className = `composer-send${hasText && isLive ? ' ready' : ''}`;
      sendBtn.setAttribute('aria-label', 'Send message');
      sendBtn.title = 'Send message';
      sendBtn.innerHTML = ICONS.arrowUp;
      sendBtn.disabled = !isLive;
    }
    input.placeholder = isBusy ? 'Queue next message…' : 'Message Claude Code…';
  };

  const autoResize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(170, input.scrollHeight)}px`;
    syncSendVisual();
  };

  const submit = () => {
    const text = input.value.trim();
    if (isBusy) {
      if (!text) {
        onStop();
        return;
      }
      input.value = '';
      autoResize();
      if (onQueue) onQueue(text);
      else onSend(text);
      return;
    }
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
      return;
    }
    // Mirrors Claude Code REPL: ArrowUp at start of empty input pops queued messages for editing.
    if (e.key === 'ArrowUp' && !input.value && queuedItems.length > 0 && onPopQueue) {
      e.preventDefault();
      onPopQueue('');
    }
  });
  sendBtn.addEventListener('click', submit);

  return {
    focus: () => input.focus(),
    getValue: () => input.value,
    setValue: (text) => {
      input.value = text;
      autoResize();
      input.focus();
    },
    setQueue: (items) => {
      queuedItems = Array.isArray(items) ? items : [];
      renderQueue();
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
