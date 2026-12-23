/**
 * Window manager: open, focus, drag, resize, snap, maximize, minimize, close.
 * Pointer events only, so one code path serves mouse, touch and pen.
 * On narrow screens every window is forced to full size by CSS and dragging is off.
 */
import { WD_ICONS } from './icons.js';
import { getApp } from './registry.js';
import { h, isMobile, MOBILE_QUERY } from './dom.js';

export function createWindowManager(layer, { bus, services }) {
  const wins = new Map();
  const listeners = new Set();
  let z = 10;
  let cascade = 0;

  const snapEl = h('div', { class: 'wd-snap', hidden: true });
  layer.append(snapEl);

  const size = () => ({ W: layer.clientWidth, H: layer.clientHeight });
  const half = (zone) => {
    const { W, H } = size();
    return { x: zone === 'left' ? 0 : Math.round(W / 2), y: 0, w: Math.round(W / 2), h: H };
  };
  const emit = () => { const l = list(); listeners.forEach((fn) => fn(l)); };

  function list() {
    return [...wins.values()].map((w) => ({ id: w.id, title: w.title, minimized: w.minimized, focused: w.focused }));
  }

  function startRect(app) {
    const { W, H } = size();
    const w = Math.min(app.width, W - 24);
    const hh = Math.min(app.height, H - 24);
    cascade = (cascade + 28) % 140;
    return { x: Math.max(0, Math.min(40 + cascade, W - w)), y: Math.max(0, Math.min(16 + cascade, H - hh)), w, h: hh };
  }

  function applyRect(w) {
    const s = w.el.style;
    if (isMobile() || w.maximized) { s.left = s.top = s.width = s.height = ''; return; }
    s.left = `${w.rect.x}px`; s.top = `${w.rect.y}px`; s.width = `${w.rect.w}px`; s.height = `${w.rect.h}px`;
  }

  function syncMaxIcon(w) {
    const on = w.maximized || w.snapped;
    const b = w.el.querySelector('.wd-max');
    b.innerHTML = on ? WD_ICONS.restore : WD_ICONS.max;
    b.setAttribute('aria-label', on ? 'Restore' : 'Maximize');
  }

  function snapTo(w, zone) {
    if (!w.maximized && !w.snapped) w.prevRect = { ...w.rect };
    if (zone === 'max') { w.maximized = true; w.snapped = null; w.el.classList.add('maximized'); }
    else { w.maximized = false; w.snapped = zone; w.el.classList.remove('maximized'); w.rect = half(zone); }
    applyRect(w); syncMaxIcon(w);
  }

  function unsnap(w) {
    if (w.prevRect) w.rect = { ...w.prevRect };
    w.maximized = false; w.snapped = null; w.el.classList.remove('maximized');
    syncMaxIcon(w);
  }

  function open(appId, params = {}) {
    const app = getApp(appId);
    if (!app) return null;
    const existing = wins.get(appId);
    if (existing && app.singleton) {
      restore(appId);
      existing.api.onParams?.(params);
      return existing;
    }

    const el = h('section', { class: `wd-window wd-app-${appId} opening`, 'data-app': appId, 'aria-label': app.title },
      h('div', { class: 'wd-bar' },
        h('button', { class: 'wd-back', type: 'button', 'aria-label': 'Back to desktop', html: WD_ICONS.back }),
        h('span', { class: 'wd-win-icon', html: app.icon }),
        h('span', { class: 'wd-win-title' }, app.title),
        h('div', { class: 'wd-actions' },
          h('button', { class: 'wd-min', type: 'button', 'aria-label': 'Minimize', html: WD_ICONS.min }),
          h('button', { class: 'wd-max', type: 'button', 'aria-label': 'Maximize', html: WD_ICONS.max }),
          h('button', { class: 'wd-close', type: 'button', 'aria-label': 'Close', html: WD_ICONS.close }))),
      h('div', { class: 'wd-body' }),
      h('div', { class: 'wd-edge r', 'aria-hidden': 'true' }),
      h('div', { class: 'wd-edge b', 'aria-hidden': 'true' }),
      h('div', { class: 'wd-edge br', 'aria-hidden': 'true' }));

    const w = {
      id: appId, app, el, title: app.title, body: el.querySelector('.wd-body'),
      minimized: false, maximized: false, snapped: null, focused: false,
      rect: startRect(app), prevRect: null, api: {},
    };
    layer.append(el);
    wins.set(appId, w);
    applyRect(w);
    wire(w);

    const ctx = {
      params,
      bus,
      services,
      open: (id, p) => open(id, p),
      close: () => close(appId),
      setTitle: (t) => { w.title = t; el.querySelector('.wd-win-title').textContent = t; emit(); },
    };
    const api = app.mount(w.body, ctx);
    w.api = api && typeof api === 'object' ? api : {};
    requestAnimationFrame(() => el.classList.remove('opening'));
    focus(appId);
    return w;
  }

  function focus(id) {
    const w = wins.get(id);
    if (!w) return;
    wins.forEach((o) => { o.focused = false; o.el.classList.remove('focused'); });
    w.focused = true; w.el.classList.add('focused'); w.el.style.zIndex = ++z;
    emit();
  }
  function minimize(id) {
    const w = wins.get(id);
    if (!w) return;
    w.minimized = true; w.focused = false;
    w.el.classList.add('minimized'); w.el.classList.remove('focused');
    emit();
  }
  function restore(id) {
    const w = wins.get(id);
    if (!w) return;
    w.minimized = false; w.el.classList.remove('minimized');
    focus(id);
  }
  function toggleMaximize(id) {
    const w = wins.get(id);
    if (!w || isMobile()) return;
    if (w.maximized || w.snapped) unsnap(w); else snapTo(w, 'max');
    applyRect(w);
  }
  function close(id) {
    const w = wins.get(id);
    if (!w) return;
    if (w.api.canClose && !w.api.canClose()) return;
    w.api.onClose?.();
    wins.delete(id);
    w.el.classList.add('closing');
    setTimeout(() => w.el.remove(), 160);
    emit();
  }
  const home = () => wins.forEach((w) => { if (!w.minimized) minimize(w.id); });
  const closeAll = () => [...wins.keys()].forEach(close);
  const get = (id) => wins.get(id) || null;

  function reflow() { wins.forEach(applyRect); }
  function clampAll() {
    if (isMobile()) return;
    const { W, H } = size();
    if (!W || !H) return;
    wins.forEach((w) => {
      if (w.snapped) w.rect = half(w.snapped);
      const r = w.rect;
      r.w = Math.min(r.w, W); r.h = Math.min(r.h, H);
      r.x = Math.min(Math.max(0, r.x), Math.max(0, W - 120));
      r.y = Math.min(Math.max(0, r.y), Math.max(0, H - 40));
      applyRect(w);
    });
  }
  window.matchMedia(MOBILE_QUERY).addEventListener('change', reflow);
  new ResizeObserver(clampAll).observe(layer);

  function wire(w) {
    const { el } = w;
    const bar = el.querySelector('.wd-bar');
    el.addEventListener('pointerdown', () => focus(w.id), true);
    el.querySelector('.wd-back').addEventListener('click', () => minimize(w.id));
    el.querySelector('.wd-min').addEventListener('click', () => minimize(w.id));
    el.querySelector('.wd-max').addEventListener('click', () => toggleMaximize(w.id));
    el.querySelector('.wd-close').addEventListener('click', () => close(w.id));
    bar.addEventListener('dblclick', (e) => { if (!e.target.closest('button')) toggleMaximize(w.id); });

    // Drag by the title bar. Edge snaps to half, top edge maximizes.
    bar.addEventListener('pointerdown', (e) => {
      if (isMobile() || e.button > 0 || e.target.closest('button')) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      const sx = e.clientX; const sy = e.clientY;
      let origin = { ...w.rect }; let started = false; let zone = null;
      const showSnap = (z2) => {
        const { W, H } = size();
        const r = z2 === 'max' ? { x: 0, y: 0, w: W, h: H } : half(z2);
        Object.assign(snapEl.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
        snapEl.hidden = false;
      };
      const move = (ev) => {
        const dx = ev.clientX - sx; const dy = ev.clientY - sy;
        const lr = layer.getBoundingClientRect();
        if (!started) {
          if (Math.hypot(dx, dy) < 4) return;
          started = true; el.classList.add('dragging');
          if (w.maximized || w.snapped) {
            const cur = el.getBoundingClientRect();
            const frac = cur.width ? (sx - cur.left) / cur.width : 0.5;
            unsnap(w);
            w.rect.x = (sx - lr.left) - w.rect.w * frac;
            w.rect.y = (sy - lr.top) - 18;
            origin = { ...w.rect };
          }
        }
        w.rect.x = Math.min(Math.max(-origin.w + 120, origin.x + dx), lr.width - 120);
        w.rect.y = Math.min(Math.max(0, origin.y + dy), lr.height - 40);
        applyRect(w);
        const px = ev.clientX - lr.left; const py = ev.clientY - lr.top;
        zone = py <= 4 ? 'max' : px <= 4 ? 'left' : px >= lr.width - 4 ? 'right' : null;
        if (zone) showSnap(zone); else snapEl.hidden = true;
      };
      const up = () => {
        bar.removeEventListener('pointermove', move);
        bar.removeEventListener('pointerup', up);
        bar.removeEventListener('pointercancel', up);
        el.classList.remove('dragging');
        snapEl.hidden = true;
        if (started && zone) snapTo(w, zone);
      };
      bar.addEventListener('pointermove', move);
      bar.addEventListener('pointerup', up);
      bar.addEventListener('pointercancel', up);
    });

    // Resize from the right edge, bottom edge or the bottom-right corner.
    const grab = (sel, fn) => el.querySelector(sel).addEventListener('pointerdown', (e) => {
      if (isMobile() || w.maximized || e.button > 0) return;
      e.preventDefault(); e.stopPropagation();
      const g = e.currentTarget;
      g.setPointerCapture(e.pointerId);
      if (w.snapped) { w.snapped = null; syncMaxIcon(w); }
      const sx = e.clientX; const sy = e.clientY; const o = { ...w.rect };
      const move = (ev) => { fn(o, ev.clientX - sx, ev.clientY - sy); applyRect(w); };
      const up = () => { g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up); };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    grab('.wd-edge.r', (o, dx) => { w.rect.w = Math.max(320, o.w + dx); });
    grab('.wd-edge.b', (o, dx, dy) => { w.rect.h = Math.max(240, o.h + dy); });
    grab('.wd-edge.br', (o, dx, dy) => { w.rect.w = Math.max(320, o.w + dx); w.rect.h = Math.max(240, o.h + dy); });
  }

  return {
    open, focus, minimize, restore, toggleMaximize, close, home, closeAll, get, list,
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    clampAll,
  };
}
