/**
 * Desktop icon grid. Mouse: click selects, double-click opens. Touch/pen/keyboard: one tap opens.
 * Drag to rearrange (mouse after a small move, touch after a short press-and-hold).
 * Order is remembered in localStorage.
 */
import { h } from './dom.js';
import { listApps } from './registry.js';

const ORDER_KEY = 'skye.wdesk.order.v1';
const HOLD_MS = 350;

const readOrder = () => { try { return JSON.parse(localStorage.getItem(ORDER_KEY) || '[]'); } catch { return []; } };
const writeOrder = (ids) => { try { localStorage.setItem(ORDER_KEY, JSON.stringify(ids)); } catch { /* storage blocked */ } };

export function createDesktopIcons(grid, { onOpen }) {
  let st = null;
  let suppressClick = false;

  const select = (t) => {
    grid.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'));
    if (t) t.classList.add('sel');
  };
  const saveOrder = () => writeOrder([...grid.children].map((c) => c.dataset.app));

  const tile = (app) => h('button', { class: 'wd-tile', type: 'button', 'data-app': app.id, 'aria-label': app.title },
    h('span', { class: 'wd-art wd-art-lg', 'data-app': app.id, html: app.icon }),
    h('span', { class: 'wd-tile-name' }, app.title));

  function render() {
    const ids = listApps().map((a) => a.id);
    const saved = readOrder();
    const order = [...saved.filter((id) => ids.includes(id)), ...ids.filter((id) => !saved.includes(id))];
    const byId = new Map(listApps().map((a) => [a.id, a]));
    grid.replaceChildren(...order.map((id) => tile(byId.get(id))));
  }

  grid.addEventListener('click', (e) => {
    const t = e.target.closest('.wd-tile');
    if (!t || suppressClick) return;
    select(t);
    if (e.pointerType !== 'mouse') onOpen(t.dataset.app);
  });
  grid.addEventListener('dblclick', (e) => {
    const t = e.target.closest('.wd-tile');
    if (t && !suppressClick) onOpen(t.dataset.app);
  });
  grid.addEventListener('contextmenu', (e) => e.preventDefault());
  grid.addEventListener('keydown', (e) => {
    const t = e.target.closest('.wd-tile');
    if (!t || !e.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') t.previousElementSibling?.before(t);
    else t.nextElementSibling?.after(t);
    t.focus(); saveOrder();
  });
  grid.parentElement.addEventListener('pointerdown', (e) => { if (!e.target.closest('.wd-tile')) select(null); });

  function moveGhost() { st.ghost.style.left = `${st.x - st.dx}px`; st.ghost.style.top = `${st.y - st.dy}px`; }
  function beginDrag() {
    st.active = true;
    const r = st.el.getBoundingClientRect();
    st.dx = st.x - r.left; st.dy = st.y - r.top;
    st.ghost = st.el.cloneNode(true);
    st.ghost.classList.add('wd-ghost');
    st.ghost.style.width = `${r.width}px`;
    document.body.append(st.ghost);
    st.el.classList.add('placeholder');
    document.body.classList.add('wd-dragging-tile');
    try { navigator.vibrate?.(8); } catch { /* unsupported */ }
    window.getSelection()?.removeAllRanges();
    moveGhost();
  }
  function endDrag() {
    if (!st) return;
    clearTimeout(st.timer);
    if (st.active) {
      st.ghost.remove();
      st.el.classList.remove('placeholder');
      document.body.classList.remove('wd-dragging-tile');
      saveOrder();
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 80);
    }
    st = null;
  }

  grid.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.wd-tile');
    if (!el || e.button > 0) return;
    st = { el, pid: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, active: false, touch: e.pointerType !== 'mouse', timer: null };
    if (st.touch) st.timer = setTimeout(() => { if (st && !st.active) beginDrag(); }, HOLD_MS);
  });
  window.addEventListener('pointermove', (e) => {
    if (!st || e.pointerId !== st.pid) return;
    st.x = e.clientX; st.y = e.clientY;
    if (!st.active) {
      const moved = Math.hypot(st.x - st.sx, st.y - st.sy);
      if (st.touch) { if (moved > 8) { clearTimeout(st.timer); st = null; } } else if (moved > 6) beginDrag();
      return;
    }
    moveGhost();
    const over = document.elementFromPoint(st.x, st.y)?.closest('.wd-tile');
    if (over && over !== st.el && grid.contains(over)) {
      const kids = [...grid.children];
      if (kids.indexOf(over) > kids.indexOf(st.el)) over.after(st.el); else over.before(st.el);
    }
  });
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  // Once a drag is live, keep the page from scrolling under the finger.
  grid.addEventListener('touchmove', (e) => { if (st?.active) e.preventDefault(); }, { passive: false });

  render();
  return { render, resetOrder() { try { localStorage.removeItem(ORDER_KEY); } catch { /* ignore */ } render(); } };
}
