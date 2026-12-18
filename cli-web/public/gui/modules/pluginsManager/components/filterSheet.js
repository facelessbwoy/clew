/**
 * Filter bottom-sheet for the plugins browse view (claude.ai style):
 * grab handle + plain menu rows — Verified / Community.
 * Reuses the Add-menu sheet classes (.pl-sheet-backdrop / .pl-add-sheet).
 */
import { PLUGIN_ICONS } from '../helpers/format.js';

export function renderFilterSheet({ officialOnly, communityOnly, onPick, onClose }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'pl-sheet-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const sheet = document.createElement('div');
  sheet.className = 'pl-add-sheet';
  sheet.setAttribute('role', 'menu');
  sheet.setAttribute('aria-label', 'Filter plugins');

  const handle = document.createElement('div');
  handle.className = 'pl-sheet-handle';
  sheet.append(handle);

  for (const [id, label] of [['verified', 'Verified'], ['community', 'Community']]) {
    const active = id === 'verified' ? Boolean(officialOnly) : Boolean(communityOnly);
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `pl-sheet-item${active ? ' is-active' : ''}`;
    item.setAttribute('role', 'menuitemradio');
    item.setAttribute('aria-checked', String(active));
    const txt = document.createElement('span');
    txt.textContent = label;
    item.append(txt);
    if (active) {
      const check = document.createElement('span');
      check.className = 'pl-sheet-check';
      check.innerHTML = PLUGIN_ICONS.check;
      item.append(check);
    }
    item.addEventListener('click', () => onPick(id));
    sheet.append(item);
  }

  backdrop.append(sheet);
  return backdrop;
}
