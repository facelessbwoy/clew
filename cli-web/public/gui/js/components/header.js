/**
 * Top bar: connection dot, active model/mode pill, drawer toggle, CLI link,
 * Settings button, and New Session action.
 */
export function mountHeader(root, { onToggleSidebar, onOpenSettings, onNewSession }) {
  root.innerHTML = '';

  const sidebarBtn = document.createElement('button');
  sidebarBtn.type = 'button';
  sidebarBtn.className = 'hdr-btn hdr-btn-icon hdr-sidebar-btn';
  sidebarBtn.setAttribute('aria-label', 'Open sidebar');
  sidebarBtn.setAttribute('aria-controls', 'gui-sidebar');
  sidebarBtn.setAttribute('aria-expanded', 'false');
  sidebarBtn.title = 'Toggle sidebar';
  sidebarBtn.innerHTML = `
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="4" />
      <line x1="7.5" y1="8.5" x2="7.5" y2="15.5" />
    </svg>
  `;
  sidebarBtn.addEventListener('click', onToggleSidebar);

  const brand = document.createElement('div');
  brand.className = 'hdr-brand';
  const dot = document.createElement('span');
  dot.className = 'hdr-dot';
  const title = document.createElement('span');
  title.className = 'hdr-title';
  title.textContent = 'Claude Code';
  const modelPill = document.createElement('span');
  modelPill.className = 'hdr-pill';
  modelPill.textContent = 'default';
  brand.append(dot, title, modelPill);

  const nav = document.createElement('nav');
  nav.className = 'hdr-nav';

  const cliLink = document.createElement('a');
  cliLink.className = 'hdr-btn';
  cliLink.href = '/';
  cliLink.title = 'Switch to raw PTY CLI';
  cliLink.textContent = 'CLI';

  const newBtn = document.createElement('button');
  newBtn.type = 'button';
  newBtn.className = 'hdr-btn';
  newBtn.title = 'Start a fresh session';
  newBtn.textContent = 'New';
  newBtn.addEventListener('click', onNewSession);

  const settingsBtn = document.createElement('button');
  settingsBtn.type = 'button';
  settingsBtn.className = 'hdr-btn';
  settingsBtn.setAttribute('aria-label', 'Settings');
  settingsBtn.innerHTML = `
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
    <span class="desktop-only">Settings</span>
  `;
  settingsBtn.addEventListener('click', onOpenSettings);

  nav.append(cliLink, newBtn, settingsBtn);
  root.append(sidebarBtn, brand, nav);

  return {
    update(state) {
      const open = Boolean(state.sidebarOpen);
      sidebarBtn.setAttribute('aria-expanded', String(open));
      sidebarBtn.setAttribute('aria-label', open ? 'Close sidebar' : 'Open sidebar');
      sidebarBtn.classList.toggle('active', open);
      const cls = state.busy ? 'busy' : state.connection === 'live' ? 'live' : 'dead';
      dot.className = `hdr-dot ${cls}`;
      dot.title = state.busy ? 'Generating…' : state.connection;
      const shortModel = String(state.session.model || 'default').split('/').pop();
      modelPill.textContent = shortModel;
      modelPill.title = `${state.session.provider} · ${state.session.model} · ${state.session.permissionMode}`;
    },
  };
}
