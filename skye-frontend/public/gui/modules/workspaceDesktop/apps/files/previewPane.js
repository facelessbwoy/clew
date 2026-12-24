/** Right-hand details pane for the folder view: shows the selected item with quick actions. */
import { formatBytes, getFileBadge, isImageFile } from '../../services/fileIcons.js';
import { formatWhen, typeLabel } from './list.js';

export function createPreviewPane({ onOpen, onOpenBrowser }) {
  const root = document.createElement('aside');
  root.className = 'fx-pv';
  root.setAttribute('aria-label', 'Details');

  return {
    el: root,
    update(entry, { isHtml = false, imageUrl = '' } = {}) {
      root.replaceChildren();
      if (!entry) {
        const e = document.createElement('div'); e.className = 'fx-pv-empty'; e.textContent = 'Select a file to see its details.'; root.append(e); return;
      }
      const thumb = document.createElement('div');
      thumb.className = 'fx-thumb';
      if (entry.type === 'file' && imageUrl && (isImageFile(entry.isUpload ? entry.name : entry.path) || entry.uploadKind === 'image')) {
        const img = document.createElement('img'); img.src = imageUrl; img.alt = ''; thumb.append(img);
      } else {
        const b = entry.type === 'dir' ? { glyph: '▤', color: '#e5b567' } : getFileBadge(entry.isUpload ? entry.name : entry.path);
        thumb.textContent = b.glyph; thumb.style.color = b.color;
      }
      const h = document.createElement('h3'); h.textContent = entry.name;
      const meta = document.createElement('div'); meta.className = 'fx-pv-meta';
      meta.append(...[typeLabel(entry), entry.type === 'file' ? formatBytes(entry.size) : '', entry.mtimeMs ? `Modified ${formatWhen(entry.mtimeMs)}` : '']
        .filter(Boolean).flatMap((t, i) => (i ? [document.createElement('br'), document.createTextNode(t)] : [document.createTextNode(t)])));
      const actions = document.createElement('div'); actions.className = 'fx-pv-actions';
      if (isHtml) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'fx-btn pri'; b.textContent = 'Open in Browser';
        b.addEventListener('click', () => onOpenBrowser(entry));
        actions.append(b);
      }
      const o = document.createElement('button'); o.type = 'button'; o.className = `fx-btn${isHtml ? '' : ' pri'}`; o.textContent = 'Open';
      o.addEventListener('click', () => onOpen(entry));
      actions.append(o);
      root.append(thumb, h, meta, actions);
    },
  };
}
