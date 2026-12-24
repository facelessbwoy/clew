/**
 * Multi-tab preview viewport host for helpers/miniBrowser/.
 * Keeps one mount container per tab so switching tabs preserves live iframe state.
 * Supports full-bleed Desktop view and centered 390px rounded Mobile bezel frame.
 */
export function createViewport({ onPickPort, onPickFile, onPickTarget, onRefreshPorts }) {
  const stage = document.createElement('div');
  stage.className = 'mb-stage';

  const frameShell = document.createElement('div');
  frameShell.className = 'mb-shell';

  const tabMountsHost = document.createElement('div');
  tabMountsHost.className = 'mb-engine-mount';

  const emptyState = document.createElement('div');
  emptyState.className = 'mb-empty';

  frameShell.append(tabMountsHost, emptyState);
  stage.append(frameShell);

  return {
    el: stage,
    createTabMount() {
      const node = document.createElement('div');
      node.className = 'mb-tab-mount';
      node.hidden = true;
      tabMountsHost.append(node);
      return node;
    },
    showTabMount(activeNode) {
      emptyState.hidden = true;
      tabMountsHost.hidden = false;
      for (const child of tabMountsHost.children) {
        child.hidden = child !== activeNode;
      }
    },
    setDeviceMode(mode) {
      stage.classList.toggle('device-mobile', mode === 'mobile');
    },
    showEmpty({ ports = [], htmlFiles = [], bookmarks = [] } = {}) {
      tabMountsHost.hidden = true;
      emptyState.hidden = false;
      emptyState.replaceChildren();

      const page = document.createElement('div');
      page.className = 'bx-ntp';

      const h = document.createElement('h1');
      h.textContent = 'Skye Browser';

      const form = document.createElement('form');
      form.className = 'bx-bigsearch';
      form.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
      const input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Search or enter an address';
      input.setAttribute('aria-label', 'Address or workspace file');
      input.autocomplete = 'off';
      input.spellcheck = false;
      form.append(input);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const v = input.value.trim();
        if (v) onPickTarget(v);
      });
      page.append(h, form);

      const tiles = [
        ...bookmarks.map((b) => ({ raw: b.raw, label: b.title || b.raw, kind: /^localhost:|^:\d/.test(b.raw) ? 'port' : (/^https?:/i.test(b.raw) ? 'external' : 'file') })),
        ...ports.map((p) => ({ raw: `localhost:${p.port}`, label: `:${p.port}`, kind: 'port' })),
      ].filter((t, i, all) => all.findIndex((x) => x.raw.replace(/\/$/, '') === t.raw.replace(/\/$/, '')) === i).slice(0, 10);
      if (tiles.length) {
        const grid = document.createElement('div');
        grid.className = 'bx-sgrid';
        const COLORS = { file: '#f27b5b', port: '#6fcf9f', external: '#4c9aff' };
        for (const t of tiles) {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'bx-sc';
          const sq = document.createElement('span');
          sq.className = 'bx-sq';
          sq.style.color = COLORS[t.kind];
          sq.style.background = `${COLORS[t.kind]}26`;
          sq.textContent = (t.label.replace(/^:/, '')[0] || '·').toUpperCase();
          const l = document.createElement('span');
          l.className = 'bx-sc-label';
          l.textContent = t.label;
          b.append(sq, l);
          b.addEventListener('click', () => onPickTarget(t.raw));
          grid.append(b);
        }
        page.append(grid);
      }

      const section = (title, rows) => {
        const sec = document.createElement('section');
        sec.className = 'bx-sec';
        const h2 = document.createElement('h2');
        h2.textContent = title;
        sec.append(h2, ...rows);
        page.append(sec);
      };
      const card = (dotCls, label, hint, fn) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'bx-scard';
        const d = document.createElement('span');
        d.className = dotCls;
        const t = document.createElement('span');
        t.className = 'bx-scard-t';
        t.textContent = label;
        const s = document.createElement('small');
        s.textContent = hint;
        b.append(d, t, s);
        b.addEventListener('click', fn);
        return b;
      };
      section('Running in your workspace', ports.length
        ? ports.map((p) => card('bx-dotok', `localhost:${p.port}`, 'dev server', () => onPickPort(p.port)))
        : [Object.assign(document.createElement('p'), { className: 'bx-none', textContent: 'No dev servers detected (ports 1024 and up).' })]);
      if (htmlFiles.length) {
        section('Workspace HTML files', htmlFiles.slice(0, 6).map((f) => card('bx-dothtml', f, 'html', () => onPickFile(f))));
      }
      const scan = document.createElement('button');
      scan.type = 'button';
      scan.className = 'bx-scan';
      scan.textContent = 'Scan running servers';
      scan.addEventListener('click', onRefreshPorts);
      page.append(scan);

      emptyState.append(page);
    },
  };
}
