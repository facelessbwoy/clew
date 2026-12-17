/**
 * Compact skill chip renderer shared by the composer strip and sent user bubbles.
 * Matches the pill layout: soft green doc icon + skill name (+ optional × button).
 */
import { ICONS } from '../../js/components/icons.js';

const X_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

export function createSkillChip(skill, { removable = false, onRemove } = {}) {
  const name = typeof skill === 'string' ? skill : (skill?.name || '');
  const chip = document.createElement('span');
  chip.className = `sk-chip${removable ? ' is-removable' : ' is-sent'}`;
  chip.title = skill?.description ? `/${name} — ${skill.description}` : `/${name}`;

  const ic = document.createElement('span');
  ic.className = 'sk-chip-ic';
  ic.innerHTML = ICONS.skillDoc;

  const lbl = document.createElement('span');
  lbl.className = 'sk-chip-name';
  lbl.textContent = name;

  chip.append(ic, lbl);

  if (removable && typeof onRemove === 'function') {
    const rm = document.createElement('button');
    rm.type = 'button';
    rm.className = 'sk-chip-rm';
    rm.setAttribute('aria-label', `Remove /${name}`);
    rm.innerHTML = X_ICON;
    rm.addEventListener('click', (e) => {
      e.stopPropagation();
      onRemove(name);
    });
    chip.append(rm);
  }

  return chip;
}

export function renderMessageSkills(skills) {
  if (!Array.isArray(skills) || skills.length === 0) return null;
  const row = document.createElement('div');
  row.className = 'sk-msg-row';
  for (const sk of skills) {
    if (!sk) continue;
    row.append(createSkillChip(sk, { removable: false }));
  }
  return row.childElementCount > 0 ? row : null;
}
