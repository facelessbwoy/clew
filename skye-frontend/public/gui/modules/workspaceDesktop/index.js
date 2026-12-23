/**
 * Workspace Desktop (`modules/workspaceDesktop/`).
 * Replaces the single-screen Workspace Viewer overlay with a small desktop: wallpaper, icons,
 * floating windows (full-screen cards on phones), a centered taskbar and a Start menu.
 *
 * Drop-in for the old `mountWorkspaceManager(root, { getState, onClose })`. The returned API is
 * the same (setOpen, refresh, openFile, openUpload, openBrowser), so js/main.js only swaps the import.
 *
 * Adding an app = one folder under apps/ exporting a mount(body, ctx) function + one registerApp line below.
 */
import { getTouchedFiles } from '../workspaceManager/helpers/touchedFiles.js';
import { mountBrowserApp } from './apps/browser/index.js';
import { mountFilesApp } from './apps/files/index.js';
import { createBus } from './core/bus.js';
import { createDesktopIcons } from './core/desktopIcons.js';
import { h } from './core/dom.js';
import { WD_ICONS } from './core/icons.js';
import { registerApp } from './core/registry.js';
import { createStartMenu } from './core/startMenu.js';
import { createTaskbar } from './core/taskbar.js';
import { createWindowManager } from './core/windowManager.js';

const isHtmlPath = (p) => /\.html?$/i.test(String(p || ''));

export function mountWorkspaceDesktop(root, { getState, onClose }) {
  registerApp({ id: 'files', title: 'Files', icon: WD_ICONS.files, width: 820, height: 560, mount: mountFilesApp });
  registerApp({ id: 'browser', title: 'Browser', icon: WD_ICONS.browser, width: 900, height: 580, mount: mountBrowserApp });

  const bus = createBus();
  let htmlFilesProvider = null;
  let toastTimer = null;
  const toast = h('div', { class: 'wd-toast', role: 'status', hidden: true });

  const services = {
    getState,
    registerHtmlFiles(fn) { htmlFilesProvider = typeof fn === 'function' ? fn : null; },
    getHtmlFiles() {
      if (htmlFilesProvider) return htmlFilesProvider();
      return getTouchedFiles(getState()).map((f) => f.path).filter(isHtmlPath);
    },
    notify(msg, isErr = false) {
      toast.textContent = msg;
      toast.classList.toggle('error', Boolean(isErr));
      toast.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toast.hidden = true; }, isErr ? 4200 : 2200);
    },
  };

  const grid = h('main', { class: 'wd-grid', 'aria-label': 'Desktop icons' });
  const home = h('div', { class: 'wd-home' }, grid);
  const layer = h('div', { class: 'wd-windows' });
  const stage = h('div', { class: 'wd-stage' }, home, layer);

  const wm = createWindowManager(layer, { bus, services });
  const icons = createDesktopIcons(grid, { onOpen: (id) => wm.open(id) });

  let start = null;
  const taskbar = createTaskbar({
    wm,
    onStart: () => (start.isOpen() ? start.close() : start.open(false)),
    onSearch: () => (start.isOpen() ? start.focusSearch() : start.open(true)),
    onShowDesktop: () => { start.close(); wm.home(); },
    onBackToChat: () => { start.close(); onClose(); },
  });
  start = createStartMenu({ wm, getState, onToggle: (on) => taskbar.setStartOn(on) });
  stage.append(start.el, toast);

  const shell = h('div', { class: 'wd-root' }, stage, taskbar.el);
  root.replaceChildren(shell);
  root.hidden = true;

  // Escape closes the Start menu first; otherwise main.js closes the desktop.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && start.isOpen()) {
      e.stopPropagation();
      start.close();
      taskbar.startButton.focus();
    }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (start.isOpen() && !e.target.closest('.wd-start, .wd-tb-start, .wd-tb-search')) start.close();
  });

  const reveal = () => {
    root.hidden = false;
    wm.clampAll();
  };

  return {
    setOpen(open) {
      if (open) reveal();
      else { start.close(); root.hidden = true; }
    },
    refresh() {
      if (root.hidden) return;
      wm.get('files')?.api.refresh?.();
      start.refresh();
    },
    openFile(path) { reveal(); wm.open('files', { path }); },
    openUpload(att) { reveal(); wm.open('files', { upload: att }); },
    openBrowser(target = '') { reveal(); wm.open('browser', target ? { target } : { fresh: true }); },
    resetIconOrder: icons.resetOrder,
  };
}
