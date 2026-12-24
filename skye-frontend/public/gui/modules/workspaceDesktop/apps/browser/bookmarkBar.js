/** Chrome-style bookmarks bar (desktop). Click opens in the current tab, middle-click or Ctrl-click in a new tab, × removes. */
export function createBookmarkBar({ onOpen, onRemove }) {
  const el = document.createElement('div');
  el.className = 'bx-bmbar';
  el.setAttribute('aria-label', 'Bookmarks');
  return {
    el,
    update(list) {
      el.replaceChildren();
      if (!list.length) {
        const hint = document.createElement('span');
        hint.className = 'bx-bm-hint';
        hint.textContent = 'Bookmarks appear here. Use the star in the address bar to add one.';
        el.append(hint);
        return;
      }
      for (const b of list) {
        const wrap = document.createElement('span');
        wrap.className = 'bx-bm';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bx-bm-btn';
        btn.title = b.raw;
        btn.textContent = b.title || b.raw;
        btn.addEventListener('click', (e) => onOpen(b.raw, { newTab: e.ctrlKey || e.metaKey }));
        btn.addEventListener('auxclick', (e) => { if (e.button === 1) onOpen(b.raw, { newTab: true }); });
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'bx-bm-x';
        x.setAttribute('aria-label', `Remove ${b.title || b.raw}`);
        x.textContent = '×';
        x.addEventListener('click', () => onRemove(b.raw));
        wrap.append(btn, x);
        el.append(wrap);
      }
    },
  };
}
