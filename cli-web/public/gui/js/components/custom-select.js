/**
 * Reusable flat ARIA listbox menu (replaces native OS <select> elements).
 * Uses a single document-level click/Escape listener so menus never get trapped
 * behind a sibling backdrop stacking context when rendered inside modals.
 */
let globalsBound = false;

export function closeAllCustomSelects() {
  document.querySelectorAll('.cselect.is-open').forEach((el) => el.classList.remove('is-open'));
  document.querySelectorAll('.cselect-menu').forEach((m) => { m.hidden = true; });
  document.querySelectorAll('.cselect-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

function bindGlobals() {
  if (globalsBound || typeof document === 'undefined') return;
  globalsBound = true;
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('.cselect')) {
      closeAllCustomSelects();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.querySelector('.cselect.is-open')) {
      e.stopPropagation();
      closeAllCustomSelects();
    }
  });
}

export function createCustomSelect({ label, options, value, onChange }) {
  bindGlobals();

  const root = document.createElement('div');
  root.className = 'cselect';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cselect-btn';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-label', label);

  const valueSpan = document.createElement('span');
  const chev = document.createElement('span');
  chev.textContent = '▾';
  chev.style.color = 'var(--fg-dim)';
  trigger.append(valueSpan, chev);

  const menu = document.createElement('div');
  menu.className = 'cselect-menu';
  menu.setAttribute('role', 'listbox');
  menu.hidden = true;

  let currentValue = value;
  const optEls = options.map((opt) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cselect-opt';
    btn.setAttribute('role', 'option');
    const lbl = document.createElement('span');
    lbl.className = 'cselect-opt-label';
    lbl.textContent = opt.label;
    btn.append(lbl);
    if (opt.hint) {
      const hint = document.createElement('span');
      hint.className = 'cselect-opt-hint';
      hint.textContent = opt.hint;
      btn.append(hint);
    }
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      currentValue = opt.value;
      sync();
      close();
      if (onChange) onChange(opt.value);
    });
    menu.append(btn);
    return { opt, btn };
  });

  function sync() {
    const match = options.find((o) => o.value === currentValue) || options[0];
    valueSpan.textContent = match ? match.label : String(currentValue || '');
    for (const item of optEls) {
      item.btn.setAttribute('aria-selected', String(item.opt.value === (match && match.value)));
    }
  }

  function close() {
    root.classList.remove('is-open');
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const shouldOpen = menu.hidden;
    closeAllCustomSelects();
    if (shouldOpen) {
      root.classList.add('is-open');
      menu.hidden = false;
      trigger.setAttribute('aria-expanded', 'true');
      if (typeof menu.scrollIntoView === 'function') {
        menu.scrollIntoView({ block: 'nearest' });
      }
    }
  });

  sync();
  root.append(trigger, menu);
  return {
    el: root,
    setValue(next) {
      currentValue = next;
      sync();
    },
    close,
  };
}
