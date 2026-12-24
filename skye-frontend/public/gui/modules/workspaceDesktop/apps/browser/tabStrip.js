/** Chrome-style tab strip (desktop). Phones use the tab grid overlay instead. */
const KIND_COLOR = { file: '#f27b5b', port: '#6fcf9f', external: '#4c9aff', empty: '#7e8ca8' };

export function faviconFor(tab) {
  const kind = tab.kind || 'empty';
  const t = String(tab.title || tab.raw || '').replace(/^localhost:/, '');
  const ch = kind === 'empty' ? '+' : (t.trim()[0] || '·').toUpperCase();
  return { ch, color: KIND_COLOR[kind] || KIND_COLOR.empty };
}

export function createTabStrip({ onSelect, onClose, onNew }) {
  const el = document.createElement('div');
  el.className = 'bx-tabs';
  el.setAttribute('role', 'tablist');

  return {
    el,
    update(tabs, activeId) {
      el.replaceChildren();
      for (const tab of tabs) {
        const on = tab.id === activeId;
        const t = document.createElement('div');
        t.className = `bx-tab${on ? ' on' : ''}`;
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', String(on));
        t.title = tab.raw || tab.title || 'New tab';
        const fav = faviconFor(tab);
        const f = document.createElement('span');
        f.className = 'bx-fav';
        f.style.background = fav.color;
        f.textContent = fav.ch;
        const name = document.createElement('button');
        name.type = 'button';
        name.className = 'bx-tab-name';
        name.textContent = tab.url ? (tab.title || tab.raw) : 'New tab';
        name.addEventListener('click', () => onSelect(tab.id));
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'bx-tab-x';
        x.setAttribute('aria-label', `Close ${tab.title || 'tab'}`);
        x.textContent = '×';
        x.addEventListener('click', (e) => { e.stopPropagation(); onClose(tab.id); });
        t.append(f, name, x);
        el.append(t);
      }
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'bx-newtab';
      add.title = 'New tab';
      add.setAttribute('aria-label', 'New tab');
      add.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
      add.addEventListener('click', () => onNew());
      el.append(add);
    },
  };
}
