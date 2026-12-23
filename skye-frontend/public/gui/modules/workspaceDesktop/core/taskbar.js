/**
 * Taskbar: Start, search, pinned apps (open/focused indicator), clock, show-desktop,
 * and a "Back to chat" button that hides the whole desktop.
 */
import { h } from './dom.js';
import { WD_ICONS } from './icons.js';
import { listApps } from './registry.js';

export function createTaskbar({ wm, onStart, onSearch, onShowDesktop, onBackToChat }) {
  const startBtn = h('button', { class: 'wd-tb wd-tb-start', type: 'button', 'aria-label': 'Start', 'aria-expanded': 'false', title: 'Start', html: WD_ICONS.win, onclick: onStart });
  const searchBtn = h('button', { class: 'wd-tb-search', type: 'button', 'aria-label': 'Search', onclick: onSearch },
    h('span', { class: 'wd-tb-search-ico', html: WD_ICONS.search }), h('span', { class: 'wd-tb-search-t' }, 'Search'));
  const apps = h('div', { class: 'wd-tb-apps' });
  const clock = h('div', { class: 'wd-clock', 'aria-label': 'Time' });
  const chatBtn = h('button', { class: 'wd-tb wd-tb-chat', type: 'button', 'aria-label': 'Back to chat', title: 'Back to chat', html: WD_ICONS.chat, onclick: onBackToChat });
  const showDesk = h('button', { class: 'wd-show-desk', type: 'button', 'aria-label': 'Show desktop', title: 'Show desktop', onclick: onShowDesktop });

  const el = h('nav', { class: 'wd-taskbar', 'aria-label': 'Taskbar' },
    h('div', { class: 'wd-tb-left' }, chatBtn),
    h('div', { class: 'wd-tb-center' }, startBtn, searchBtn, apps),
    h('div', { class: 'wd-tb-right' }, clock, showDesk));

  function renderApps(list = wm.list()) {
    apps.replaceChildren(...listApps().map((app) => {
      const w = list.find((x) => x.id === app.id);
      return h('button', {
        class: `wd-tb${w ? ' open' : ''}${w && w.focused ? ' focused' : ''}`, type: 'button', title: app.title, 'aria-label': app.title,
        onclick: () => {
          if (!w) wm.open(app.id);
          else if (w.minimized) wm.restore(app.id);
          else if (w.focused) wm.minimize(app.id);
          else wm.focus(app.id);
        },
      }, h('span', { class: 'wd-art wd-art-md', 'data-app': app.id, html: app.icon }));
    }));
  }

  function tick() {
    const d = new Date();
    clock.replaceChildren(
      h('span', {}, d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
      h('span', { class: 'wd-clock-date' }, d.toLocaleDateString([], { day: 'numeric', month: 'numeric', year: 'numeric' })));
  }
  tick();
  const timer = setInterval(tick, 30000);

  wm.onChange(renderApps);
  renderApps();

  return {
    el,
    renderApps,
    startButton: startBtn,
    searchButton: searchBtn,
    setStartOn(on) { startBtn.classList.toggle('on', on); startBtn.setAttribute('aria-expanded', String(on)); },
    destroy() { clearInterval(timer); },
  };
}
