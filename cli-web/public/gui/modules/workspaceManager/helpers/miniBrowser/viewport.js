/**
 * Preview viewport host for helpers/miniBrowser/.
 * Supports full-bleed Desktop view (Screenshot_20261217-005813) and centered
 * rounded Mobile frame bezel (Screenshot_20261217-005819).
 */
export function createViewport({ onPickPort, onPickFile, onRefreshPorts }) {
  const stage = document.createElement('div');
  stage.className = 'mb-stage';

  const frameShell = document.createElement('div');
  frameShell.className = 'mb-shell';

  const engineMount = document.createElement('div');
  engineMount.className = 'mb-engine-mount';

  const emptyState = document.createElement('div');
  emptyState.className = 'mb-empty';

  frameShell.append(engineMount, emptyState);
  stage.append(frameShell);

  return {
    el: stage,
    mountNode: engineMount,
    setDeviceMode(mode) {
      stage.classList.toggle('device-mobile', mode === 'mobile');
    },
    showEmpty({ ports = [], htmlFiles = [] } = {}) {
      engineMount.hidden = true;
      emptyState.hidden = false;
      emptyState.innerHTML = '';

      const card = document.createElement('div');
      card.className = 'mb-empty-card';

      const heading = document.createElement('h3');
      heading.className = 'mb-empty-title';
      heading.textContent = 'Workspace Browser';

      const desc = document.createElement('p');
      desc.className = 'mb-empty-desc';
      desc.textContent = 'Preview interactive HTML files or dev servers started by Claude inside the sandbox.';

      card.append(heading, desc);

      if (ports.length > 0) {
        const lbl = document.createElement('div');
        lbl.className = 'mb-empty-label';
        lbl.textContent = 'Running servers';
        card.append(lbl);
        const list = document.createElement('div');
        list.className = 'mb-quick-list';
        for (const p of ports) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mb-quick-btn';
          btn.textContent = `localhost:${p.port}`;
          btn.addEventListener('click', () => onPickPort(p.port));
          list.append(btn);
        }
        card.append(list);
      }

      if (htmlFiles.length > 0) {
        const lbl = document.createElement('div');
        lbl.className = 'mb-empty-label';
        lbl.textContent = 'Workspace HTML files';
        card.append(lbl);
        const list = document.createElement('div');
        list.className = 'mb-quick-list';
        for (const f of htmlFiles.slice(0, 6)) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'mb-quick-btn';
          btn.textContent = f;
          btn.addEventListener('click', () => onPickFile(f));
          list.append(btn);
        }
        card.append(list);
      }

      const scanBtn = document.createElement('button');
      scanBtn.type = 'button';
      scanBtn.className = 'mb-scan-btn';
      scanBtn.textContent = 'Scan running servers';
      scanBtn.addEventListener('click', onRefreshPorts);
      card.append(scanBtn);

      emptyState.append(card);
    },
    showEngine() {
      emptyState.hidden = true;
      engineMount.hidden = false;
    },
  };
}
