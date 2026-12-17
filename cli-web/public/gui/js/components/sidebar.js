/**
 * Screenshot-matched slide-over sidebar:
 * Anthropic spark + "Claude Code", close toggle, New chat / Search / Tools,
 * grouped chat history (Today / Yesterday / Earlier) with ··· Rename/Delete,
 * and pinned Settings + Buddy / CLI footer.
 */
import { groupSessions } from '../state/sessions.js';
import { ICONS } from './icons.js';

export function mountSidebar(root, {
  onClose,
  onNewChat,
  onToggleSearch,
  onSearchChange,
  onOpenPlugins,
  onOpenInspector,
  onOpenSettings,
  onSelectChat,
  onRenameChat,
  onDeleteChat,
}) {
  let openMenuChatId = null;

  document.addEventListener('click', (e) => {
    if (openMenuChatId && (!e.target.closest || !e.target.closest('.sb-chat-row'))) {
      openMenuChatId = null;
      root.querySelectorAll('.sb-chat-menu').forEach((m) => { m.hidden = true; });
    }
  });

  const inner = document.createElement('div');
  inner.className = 'sb-inner';

  // Top row: brand + close icon
  const top = document.createElement('div');
  top.className = 'sb-top';
  const brand = document.createElement('div');
  brand.className = 'sb-brand';
  brand.innerHTML = `${ICONS.brand}<span>Claude Code</span>`;
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sb-close-btn';
  closeBtn.setAttribute('aria-label', 'Close sidebar');
  closeBtn.innerHTML = ICONS.sidebarClose;
  closeBtn.addEventListener('click', onClose);
  top.append(brand, closeBtn);

  // Action rows
  const actions = document.createElement('div');
  actions.className = 'sb-actions';
  const mkAction = (icon, label, handler) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sb-action-btn';
    b.innerHTML = `${icon}<span>${label}</span>`;
    b.addEventListener('click', handler);
    return b;
  };
  actions.append(
    mkAction(ICONS.newChat, 'New chat', onNewChat),
    mkAction(ICONS.search, 'Search', onToggleSearch),
    mkAction(ICONS.skills, 'Plugins', onOpenPlugins),
    mkAction(ICONS.wrench, 'Tools & map', onOpenInspector),
  );

  // Inline search box
  const searchBox = document.createElement('div');
  searchBox.className = 'sb-search-box';
  searchBox.hidden = true;
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'sb-search-input';
  searchInput.placeholder = 'Search chats…';
  searchInput.setAttribute('aria-label', 'Search chats');
  searchInput.addEventListener('input', () => onSearchChange(searchInput.value));
  searchBox.append(searchInput);

  // Scrollable grouped chat history
  const chatsWrap = document.createElement('div');
  chatsWrap.className = 'sb-chats';

  // Pinned footer: Settings + Buddy / CLI link
  const foot = document.createElement('div');
  foot.className = 'sb-foot';
  const settingsBtn = mkAction(ICONS.sliders, 'Settings', onOpenSettings);
  const metaRow = document.createElement('div');
  metaRow.className = 'sb-meta-row';
  const buddyMini = document.createElement('div');
  buddyMini.className = 'sb-buddy-mini';
  const buddyFace = document.createElement('span');
  buddyFace.className = 'sb-buddy-face';
  const buddyName = document.createElement('span');
  buddyMini.append(buddyFace, buddyName);
  const cliLink = document.createElement('a');
  cliLink.className = 'sb-cli-link';
  cliLink.href = '/';
  cliLink.textContent = 'CLI';
  cliLink.title = 'Switch to raw PTY terminal';
  metaRow.append(buddyMini, cliLink);
  foot.append(settingsBtn, metaRow);

  inner.append(top, actions, searchBox, chatsWrap, foot);
  root.innerHTML = '';
  root.append(inner);

  let prevSearchOpen = false;
  let lastChatsKey = '';

  return {
    update(state) {
      buddyFace.textContent = state.buddy.muted ? '' : (state.buddy.face || '(◉◉)');
      buddyName.textContent = state.buddy.muted ? 'Claude Code' : (state.buddy.name || 'Pip');

      searchBox.hidden = !state.searchOpen;
      if (state.searchOpen && !prevSearchOpen) {
        setTimeout(() => searchInput.focus(), 40);
      }
      prevSearchOpen = Boolean(state.searchOpen);
      if (searchInput.value !== state.searchQuery) {
        searchInput.value = state.searchQuery;
      }

      // Skip rebuilding chat rows when list/active/query haven't changed (prevents menu flicker)
      const chatsKey = `${state.activeChatId}|${state.searchQuery}|${state.sessions.map((s) => `${s.id}:${s.title}:${s.updatedAt}`).join(',')}`;
      if (chatsKey === lastChatsKey) return;
      lastChatsKey = chatsKey;

      chatsWrap.innerHTML = '';
      const kicker = document.createElement('div');
      kicker.className = 'sb-kicker';
      kicker.textContent = 'Chats';
      chatsWrap.append(kicker);

      const groups = groupSessions(state.sessions, state.searchQuery);
      if (!groups.length) {
        const empty = document.createElement('div');
        empty.className = 'sb-empty';
        empty.textContent = state.searchQuery ? 'No matching chats.' : 'Your chats appear here.';
        chatsWrap.append(empty);
        return;
      }

      for (const [label, list] of groups) {
        const grp = document.createElement('div');
        grp.className = 'sb-group';
        const gl = document.createElement('div');
        gl.className = 'sb-group-label';
        gl.textContent = label;
        grp.append(gl);

        for (const chat of list) {
          const row = document.createElement('div');
          row.className = `sb-chat-row${chat.id === state.activeChatId ? ' active' : ''}`;

          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'sb-chat-btn';
          btn.innerHTML = ICONS.chatBubble;
          const tSpan = document.createElement('span');
          tSpan.className = 'sb-chat-title';
          tSpan.textContent = chat.title || 'Untitled chat';
          btn.append(tSpan);
          btn.addEventListener('click', () => onSelectChat(chat.id));

          const more = document.createElement('button');
          more.type = 'button';
          more.className = 'sb-chat-more';
          more.setAttribute('aria-label', 'Chat options');
          more.innerHTML = ICONS.dots;

          const menu = document.createElement('div');
          menu.className = 'sb-chat-menu';
          menu.hidden = openMenuChatId !== chat.id;

          const ren = document.createElement('button');
          ren.type = 'button';
          ren.className = 'sb-chat-menu-item';
          ren.innerHTML = `${ICONS.edit}<span>Rename</span>`;
          ren.addEventListener('click', (e) => {
            e.stopPropagation();
            openMenuChatId = null;
            menu.hidden = true;
            onRenameChat(chat.id, chat.title);
          });

          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'sb-chat-menu-item danger';
          del.innerHTML = `${ICONS.trash}<span>Delete</span>`;
          del.addEventListener('click', (e) => {
            e.stopPropagation();
            openMenuChatId = null;
            menu.hidden = true;
            onDeleteChat(chat.id);
          });

          menu.append(ren, del);
          more.addEventListener('click', (e) => {
            e.stopPropagation();
            const willOpen = menu.hidden;
            root.querySelectorAll('.sb-chat-menu').forEach((m) => { m.hidden = true; });
            openMenuChatId = willOpen ? chat.id : null;
            menu.hidden = !willOpen;
          });

          row.append(btn, more, menu);
          grp.append(row);
        }
        chatsWrap.append(grp);
      }
    },
  };
}
