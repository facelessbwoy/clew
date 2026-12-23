/**
 * Tiny DOM helper for the Workspace Desktop shell.
 * h('button', { class: 'x', onclick: fn, html: '<svg/>' }, 'label', childNode)
 */
export function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2).toLowerCase(), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

export const MOBILE_QUERY = '(max-width: 860px)'; // matches the media split in styles/base.css
export const isMobile = () => window.matchMedia(MOBILE_QUERY).matches;

export function ago(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)} min ago`;
  const hr = m / 60;
  if (hr < 24) return `${Math.floor(hr)} h ago`;
  return `${Math.floor(hr / 24)} d ago`;
}
