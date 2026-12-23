/**
 * Minimal 3-slot header: [sidebar-open]  [Chat Title ▾]  [folder].
 * Clicking the center title opens a quick session popover (Rename, New, Tools, CLI).
 */
import { ICONS } from './icons.js';

let globalBound = false;

function closeHeaderMenus() {
  document.querySelectorAll('.hdr-menu').forEach((m) => { m.hidden = true; });
  document.querySelectorAll('.hdr-title-btn').forEach((b) => b.setAttribute('aria-expanded', 'false'));
}

export function mountHeader(root, { onToggleSidebar, onOpenInspector, onOpenSettings, onNewSession, onRenameActive }) {
  if (!globalBound) {
    globalBound = true;
    document.addEventListener('click', (e) => {
      if (!e.target.closest || !e.target.closest('.hdr-center')) {
        closeHeaderMenus();
      }
    });
  }

  root.innerHTML = '';

  const sidebarBtn = document.createElement('button');
  sidebarBtn.type = 'button';
  sidebarBtn.className = 'hdr-icon-btn hdr-sidebar-btn';
  sidebarBtn.setAttribute('aria-label', 'Open sidebar');
  sidebarBtn.setAttribute('aria-controls', 'gui-sidebar');
  sidebarBtn.setAttribute('aria-expanded', 'false');
  sidebarBtn.title = 'Toggle sidebar';
  sidebarBtn.innerHTML = ICONS.sidebarOpen;
  sidebarBtn.addEventListener('click', onToggleSidebar);

  const center = document.createElement('div');
  center.className = 'hdr-center';

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'hdr-title-btn';
  titleBtn.setAttribute('aria-haspopup', 'menu');
  titleBtn.setAttribute('aria-expanded', 'false');

  const dot = document.createElement('span');
  dot.className = 'hdr-dot';
  const titleText = document.createElement('span');
  titleText.className = 'hdr-title-text';
  titleText.textContent = 'New chat';
  const chev = document.createElement('span');
  chev.className = 'hdr-title-chev';
  chev.innerHTML = ICONS.chevDown;
  titleBtn.append(dot, titleText, chev);

  const menu = document.createElement('div');
  menu.className = 'hdr-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;

  const meta = document.createElement('div');
  meta.className = 'hdr-menu-meta';

  const mkItem = (icon, label, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'hdr-menu-item';
    b.setAttribute('role', 'menuitem');
    b.innerHTML = `${icon}<span>${label}</span>`;
    b.addEventListener('click', () => {
      closeHeaderMenus();
      onClick();
    });
    return b;
  };

  const cliItem = document.createElement('a');
  cliItem.className = 'hdr-menu-item';
  cliItem.href = '/';
  cliItem.setAttribute('role', 'menuitem');
  cliItem.innerHTML = `${ICONS.terminal}<span>Open raw CLI</span>`;

  menu.append(
    meta,
    mkItem(ICONS.newChat, 'New chat', onNewSession),
    mkItem(ICONS.edit, 'Rename chat', onRenameActive),
    mkItem(ICONS.sliders, 'Settings', onOpenSettings),
    cliItem,
  );

  titleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    closeHeaderMenus();
    menu.hidden = !open;
    titleBtn.setAttribute('aria-expanded', String(open));
  });

  center.append(titleBtn, menu);

  const folderBtn = document.createElement('button');
  folderBtn.type = 'button';
  folderBtn.className = 'hdr-icon-btn hdr-folder-btn';
  folderBtn.setAttribute('aria-label', 'Workspace & tools');
  folderBtn.title = 'Workspace & tools';
  folderBtn.innerHTML = ICONS.folder;
  folderBtn.addEventListener('click', onOpenInspector);

  root.append(sidebarBtn, center, folderBtn);

  return {
    update(state) {
      const open = Boolean(state.sidebarOpen);
      sidebarBtn.setAttribute('aria-expanded', String(open));
      sidebarBtn.setAttribute('aria-label', open ? 'Close sidebar' : 'Open sidebar');
      sidebarBtn.classList.toggle('active', open);

      const cls = state.busy ? 'busy' : state.connection === 'live' ? 'live' : 'dead';
      dot.className = `hdr-dot ${cls}`;
      dot.title = state.busy
        ? 'Working…'
        : state.connection === 'connecting' && state.items && state.items.length > 0
          ? 'Reconnecting…'
          : state.connection;

      titleText.textContent = state.activeTitle || 'New chat';
      const shortModel = String(state.session.model || 'default').split('/').pop();
      meta.textContent = `${state.session.provider} · ${shortModel} · ${state.session.permissionMode}`;

      // Welcome screen (no chat active): no title at all — hide the whole
      // title button (dot + "New chat" + chevron) and the workspace folder
      const noChat = !(state.items && state.items.length);
      titleBtn.hidden = noChat;
      folderBtn.hidden = noChat;
    },
  };
}
