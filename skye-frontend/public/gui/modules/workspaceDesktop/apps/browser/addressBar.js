/**
 * Smart address/server bar + dropdown for helpers/miniBrowser/.
 * Accepts workspace file paths (`docs/index.html`), port shortcuts (`:5173`, `localhost:8000`),
 * or full URLs (`https://...`), and surfaces detected running servers cleanly.
 */
import { listRunningPorts } from '../../services/api.js';

export function createAddressBar({ onSubmit, getHtmlFiles }) {
  const wrap = document.createElement('div');
  wrap.className = 'mb-addr-wrap';

  const form = document.createElement('form');
  form.className = 'mb-addr-pill';
  form.setAttribute('role', 'search');

  const dot = document.createElement('span');
  dot.className = 'mb-addr-dot';
  dot.title = 'Preview status';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'mb-addr-input';
  input.placeholder = 'localhost:5173 or file.html';
  input.setAttribute('aria-label', 'Preview URL or file path');
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('spellcheck', 'false');

  form.append(dot, input);

  const dropdown = document.createElement('div');
  dropdown.className = 'mb-addr-menu';
  dropdown.hidden = true;

  let cachedPorts = [];

  const closeMenu = () => { dropdown.hidden = true; };

  const renderMenu = () => {
    dropdown.innerHTML = '';

    const portTitle = document.createElement('div');
    portTitle.className = 'mb-menu-label';
    portTitle.textContent = 'Running servers';
    dropdown.append(portTitle);

    if (cachedPorts.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'mb-menu-empty';
      empty.textContent = 'No dev servers detected yet (ports ≥ 1024).';
      dropdown.append(empty);
    } else {
      for (const p of cachedPorts) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mb-menu-row';
        const left = document.createElement('span');
        left.className = 'mb-menu-dot live';
        const txt = document.createElement('span');
        txt.textContent = `localhost:${p.port}`;
        b.append(left, txt);
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          closeMenu();
          onSubmit(`localhost:${p.port}`);
        });
        dropdown.append(b);
      }
    }

    const htmlFiles = typeof getHtmlFiles === 'function' ? getHtmlFiles() : [];
    if (htmlFiles.length > 0) {
      const fileTitle = document.createElement('div');
      fileTitle.className = 'mb-menu-label';
      fileTitle.textContent = 'Workspace HTML files';
      dropdown.append(fileTitle);
      for (const rel of htmlFiles.slice(0, 8)) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'mb-menu-row';
        const badge = document.createElement('span');
        badge.className = 'mb-menu-ext';
        badge.textContent = '<>';
        const txt = document.createElement('span');
        txt.textContent = rel;
        b.append(badge, txt);
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          closeMenu();
          onSubmit(rel);
        });
        dropdown.append(b);
      }
    }
  };

  const refreshPorts = async () => {
    try {
      const data = await listRunningPorts();
      cachedPorts = Array.isArray(data.ports) ? data.ports : [];
    } catch {
      cachedPorts = [];
    }
    if (!dropdown.hidden) renderMenu();
    return cachedPorts;
  };

  input.addEventListener('focus', () => {
    renderMenu();
    dropdown.hidden = false;
    refreshPorts();
  });
  input.addEventListener('blur', () => {
    setTimeout(closeMenu, 140);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = input.value.trim();
    closeMenu();
    input.blur();
    if (val) onSubmit(val);
  });

  wrap.append(form, dropdown);

  return {
    el: wrap,
    setDisplay(text, state = 'idle') {
      if (input.value !== text) input.value = text || '';
      dot.className = `mb-addr-dot ${state}`;
    },
    focus() { input.focus(); input.select(); },
    refreshPorts,
    getPorts: () => cachedPorts,
  };
}
