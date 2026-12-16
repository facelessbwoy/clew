/**
 * Compact Buddy companion strip synced with `/api/buddy` and live turn reactions.
 */
export function createBuddyBadge() {
  const pill = document.createElement('div');
  pill.className = 'buddy-pill';

  const face = document.createElement('span');
  face.className = 'buddy-face';
  const name = document.createElement('span');
  name.className = 'buddy-name';
  const quip = document.createElement('span');
  quip.className = 'buddy-quip';

  pill.append(face, name, quip);

  return {
    el: pill,
    update(buddy) {
      if (!buddy || buddy.muted) {
        pill.hidden = true;
        return;
      }
      pill.hidden = false;
      face.textContent = buddy.face || '(◉◉)';
      name.textContent = buddy.name || 'Pip';
      quip.textContent = buddy.quip ? `“${buddy.quip}”` : '';
    },
  };
}
