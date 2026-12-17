/**
 * Modular Queue UI & Manus-style Busy Split Send button:
 * - Preserves Clew's compact inline queue row layout above the composer
 * - Upgrades row icons & actions: queue arrow icon, skill/file badges,
 *   "↑ Send" (interrupt & send immediately), and "⋯" menu (Edit / Delete)
 * - Adds a split pill button "[ ↑ | ▾ ]" next to Stop when typing while busy:
 *   left half queues fast; caret opens "Interrupt and send" / "Add to queue"
 */
const QUEUE_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M4 11h10M4 16h7"/><path d="M19 12v5a2 2 0 0 1-2 2h-4"/><path d="M15 17l-2 2 2 2"/></svg>';
const SEND_ARROW = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
const MORE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="19" cy="12" r="1.7"/></svg>';
const EDIT_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg>';
const CHEV_DOWN = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const STOP_CIRCLE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none"/></svg>';

let activeMenuClose = null;

function registerOpenMenu(closeFn) {
  if (activeMenuClose && activeMenuClose !== closeFn) {
    try { activeMenuClose(); } catch {}
  }
  activeMenuClose = closeFn;
}

function clearOpenMenu(closeFn) {
  if (activeMenuClose === closeFn) activeMenuClose = null;
}

export function createQueueView({ onSendNow, onEditItem, onRemoveItem }) {
  const strip = document.createElement('div');
  strip.className = 'queue-strip';
  strip.setAttribute('aria-label', 'Queued messages');
  strip.hidden = true;

  let viewMode = 'collapsed'; // 'collapsed' | 'preview' | 'all'
  let openMenuId = null;

  const closeMenu = () => {
    if (!openMenuId) return;
    openMenuId = null;
    clearOpenMenu(closeMenu);
    strip.querySelectorAll('.q-popover').forEach((el) => { el.hidden = true; });
    strip.querySelectorAll('.q-more-btn').forEach((el) => el.setAttribute('aria-expanded', 'false'));
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (openMenuId && (!strip.contains(e.target))) closeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && openMenuId) closeMenu();
    });
  }

  function render(queuedItems) {
    const visible = (Array.isArray(queuedItems) ? queuedItems : []).filter(
      (it) => it && (it.origin?.kind === 'channel' || (it.mode !== 'task-notification' && !it.isMeta)),
    );
    closeMenu();
    if (visible.length === 0) {
      viewMode = 'collapsed';
      strip.hidden = true;
      strip.innerHTML = '';
      return;
    }
    if (visible.length === 1) viewMode = 'collapsed';
    strip.hidden = false;
    strip.innerHTML = '';

    const cap = viewMode === 'collapsed' ? 1 : (viewMode === 'preview' ? 3 : visible.length);
    const shown = visible.slice(0, cap);
    const remaining = visible.length - shown.length;

    shown.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `queue-ghost-row${item.priority === 'now' ? ' priority-now' : ''}`;

      const icon = document.createElement('span');
      icon.className = 'queue-ghost-chev';
      icon.innerHTML = QUEUE_ICON;

      const contentWrap = document.createElement('div');
      contentWrap.className = 'q-row-content';

      const skills = Array.isArray(item.skills) ? item.skills : [];
      for (const sk of skills.slice(0, 2)) {
        const badge = document.createElement('span');
        badge.className = 'q-row-badge skill';
        badge.textContent = `/${sk.name}`;
        contentWrap.append(badge);
      }
      if (skills.length > 2) {
        const moreSk = document.createElement('span');
        moreSk.className = 'q-row-badge skill';
        moreSk.textContent = `+${skills.length - 2}`;
        contentWrap.append(moreSk);
      }

      const attCount = Array.isArray(item.attachments) ? item.attachments.length : 0;
      if (attCount > 0) {
        const attBadge = document.createElement('span');
        attBadge.className = 'q-row-badge file';
        attBadge.textContent = `${attCount} file${attCount === 1 ? '' : 's'}`;
        contentWrap.append(attBadge);
      }

      const textVal = String(item.value || '').trim();
      const text = document.createElement('span');
      text.className = 'queue-ghost-text';
      text.textContent = textVal || (skills.length || attCount ? '' : '(empty)');
      text.title = [
        skills.map((s) => `/${s.name}`).join(' '),
        attCount > 0 ? `${attCount} file${attCount === 1 ? '' : 's'}` : '',
        textVal,
      ].filter(Boolean).join(' ');
      if (textVal || (!skills.length && !attCount)) contentWrap.append(text);

      const actions = document.createElement('div');
      actions.className = 'queue-ghost-actions';

      if (idx === 0 && viewMode === 'collapsed' && remaining > 0) {
        const morePill = document.createElement('button');
        morePill.type = 'button';
        morePill.className = 'queue-ghost-more';
        morePill.textContent = `+${remaining}`;
        morePill.title = `Show ${remaining} more queued message${remaining === 1 ? '' : 's'}`;
        morePill.setAttribute('aria-label', `Expand ${remaining} more queued messages`);
        morePill.addEventListener('click', () => {
          viewMode = visible.length > 3 ? 'preview' : 'all';
          render(queuedItems);
        });
        actions.append(morePill);
      }

      if (onSendNow) {
        const sendBtn = document.createElement('button');
        sendBtn.type = 'button';
        sendBtn.className = 'q-send-btn';
        sendBtn.title = 'Interrupt current turn and send now';
        sendBtn.setAttribute('aria-label', 'Send queued message now');
        sendBtn.innerHTML = `${SEND_ARROW}<span>Send</span>`;
        sendBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          closeMenu();
          onSendNow(item.id);
        });
        actions.append(sendBtn);
      }

      if (onEditItem || onRemoveItem) {
        const moreWrap = document.createElement('div');
        moreWrap.className = 'q-more-wrap';

        const moreBtn = document.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'q-more-btn';
        moreBtn.title = 'More actions';
        moreBtn.setAttribute('aria-label', 'More actions for queued message');
        moreBtn.setAttribute('aria-haspopup', 'menu');
        moreBtn.setAttribute('aria-expanded', 'false');
        moreBtn.innerHTML = MORE_ICON;

        const popover = document.createElement('div');
        popover.className = 'q-popover';
        popover.setAttribute('role', 'menu');
        popover.hidden = true;

        if (onEditItem) {
          const editBtn = document.createElement('button');
          editBtn.type = 'button';
          editBtn.className = 'q-popover-item';
          editBtn.setAttribute('role', 'menuitem');
          editBtn.innerHTML = `${EDIT_ICON}<span>Edit</span>`;
          editBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            closeMenu();
            onEditItem(item.id);
          });
          popover.append(editBtn);
        }

        if (onRemoveItem) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'q-popover-item is-danger';
          delBtn.setAttribute('role', 'menuitem');
          delBtn.innerHTML = `${TRASH_ICON}<span>Delete</span>`;
          delBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            closeMenu();
            onRemoveItem(item.id);
          });
          popover.append(delBtn);
        }

        moreBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const opening = popover.hidden;
          closeMenu();
          if (opening) {
            popover.hidden = false;
            moreBtn.setAttribute('aria-expanded', 'true');
            openMenuId = item.id;
            registerOpenMenu(closeMenu);
          }
        });

        moreWrap.append(moreBtn, popover);
        actions.append(moreWrap);
      }

      row.append(icon, contentWrap, actions);
      strip.append(row);
    });

    if (viewMode === 'preview' && remaining > 0) {
      const footer = document.createElement('button');
      footer.type = 'button';
      footer.className = 'queue-ghost-overflow';
      footer.textContent = `+${remaining} more queued`;
      footer.addEventListener('click', () => {
        viewMode = 'all';
        render(queuedItems);
      });
      strip.append(footer);
    } else if (viewMode !== 'collapsed' && visible.length > 1) {
      const collapse = document.createElement('button');
      collapse.type = 'button';
      collapse.className = 'queue-ghost-overflow';
      collapse.textContent = 'show less';
      collapse.addEventListener('click', () => {
        viewMode = 'collapsed';
        render(queuedItems);
      });
      strip.append(collapse);
    }
  }

  return { el: strip, render, closeMenu };
}

export function createBusySplitSend({ onQueue, onInterruptAndSend }) {
  const wrap = document.createElement('div');
  wrap.className = 'q-split-wrap';
  wrap.hidden = true;

  const pill = document.createElement('div');
  pill.className = 'q-split-pill';

  const mainBtn = document.createElement('button');
  mainBtn.type = 'button';
  mainBtn.className = 'q-split-main';
  mainBtn.title = 'Add to queue';
  mainBtn.setAttribute('aria-label', 'Add message to queue');
  mainBtn.innerHTML = SEND_ARROW;

  const divider = document.createElement('span');
  divider.className = 'q-split-divider';

  const caretBtn = document.createElement('button');
  caretBtn.type = 'button';
  caretBtn.className = 'q-split-caret';
  caretBtn.title = 'Send options';
  caretBtn.setAttribute('aria-label', 'More send options');
  caretBtn.setAttribute('aria-haspopup', 'menu');
  caretBtn.setAttribute('aria-expanded', 'false');
  caretBtn.innerHTML = CHEV_DOWN;

  const menu = document.createElement('div');
  menu.className = 'q-popover q-split-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  const interruptItem = document.createElement('button');
  interruptItem.type = 'button';
  interruptItem.className = 'q-popover-item';
  interruptItem.setAttribute('role', 'menuitem');
  interruptItem.innerHTML = `${STOP_CIRCLE}<span>Interrupt and send</span>`;

  const queueItem = document.createElement('button');
  queueItem.type = 'button';
  queueItem.className = 'q-popover-item';
  queueItem.setAttribute('role', 'menuitem');
  queueItem.innerHTML = `${QUEUE_ICON}<span>Add to queue</span>`;

  menu.append(interruptItem, queueItem);
  pill.append(mainBtn, divider, caretBtn);
  wrap.append(pill, menu);

  const closeMenu = () => {
    if (menu.hidden) return;
    menu.hidden = true;
    caretBtn.setAttribute('aria-expanded', 'false');
    clearOpenMenu(closeMenu);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (!menu.hidden && !wrap.contains(e.target)) closeMenu();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !menu.hidden) closeMenu();
    });
  }

  mainBtn.addEventListener('click', () => {
    closeMenu();
    if (onQueue) onQueue();
  });

  caretBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = menu.hidden;
    closeMenu();
    if (opening) {
      menu.hidden = false;
      caretBtn.setAttribute('aria-expanded', 'true');
      registerOpenMenu(closeMenu);
    }
  });

  interruptItem.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMenu();
    if (onInterruptAndSend) onInterruptAndSend();
  });

  queueItem.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMenu();
    if (onQueue) onQueue();
  });

  return {
    el: wrap,
    setState({ visible, disabled }) {
      wrap.hidden = !visible;
      mainBtn.disabled = Boolean(disabled);
      caretBtn.disabled = Boolean(disabled);
      pill.classList.toggle('is-disabled', Boolean(disabled));
      if (!visible) closeMenu();
    },
  };
}
