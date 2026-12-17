/**
 * Compact sent-attachment renderer inside user transcript bubbles.
 * Displays original filename, size, and safe preview link (/api/uploads/:id) —
 * never exposes internal server paths.
 */
import { formatBytes, shortKindBadge } from './validator.js';

const FILE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';

export function renderMessageAttachments(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;

  const wrap = document.createElement('div');
  wrap.className = 'msg-user-atts';

  for (const att of attachments) {
    if (!att || !att.name) continue;
    const isLinkable = typeof att.previewUrl === 'string' && att.previewUrl.startsWith('/api/uploads/');
    const el = document.createElement(isLinkable ? 'a' : 'div');
    if (isLinkable) {
      el.href = att.previewUrl;
      el.target = '_blank';
      el.rel = 'noopener noreferrer';
    }
    el.className = `msg-att-pill kind-${att.kind || 'text'}`;
    el.title = `${att.name}${att.size ? ` (${formatBytes(att.size)})` : ''}`;

    if (att.kind === 'image' && isLinkable) {
      const img = document.createElement('img');
      img.className = 'msg-att-thumb';
      img.src = att.previewUrl;
      img.alt = att.name;
      img.loading = 'lazy';
      el.append(img);
    } else {
      const kb = shortKindBadge(att.name, att.kind);
      if (kb) {
        const badge = document.createElement('span');
        badge.className = `upl-kind-badge ${kb.cls}`;
        badge.textContent = kb.label;
        el.append(badge);
      } else {
        const icon = document.createElement('span');
        icon.className = 'msg-att-icon';
        icon.innerHTML = FILE_ICON;
        el.append(icon);
      }
    }

    const name = document.createElement('span');
    name.className = 'msg-att-name';
    name.textContent = att.name;
    el.append(name);

    wrap.append(el);
  }

  return wrap.childElementCount > 0 ? wrap : null;
}
