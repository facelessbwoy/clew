/**
 * Default sandboxed iframe browser engine for helpers/miniBrowser/.
 * Uses opaque origin (`sandbox="allow-scripts allow-forms allow-modals allow-popups"`,
 * without `allow-same-origin`) so untrusted HTML files and server pages cannot access
 * host /gui/ cookies, localStorage, or workspace APIs.
 */
export function createIframeEngine() {
  let frame = null;
  let host = null;
  let currentUrl = '';

  const ensureFrame = () => {
    if (frame) return frame;
    frame = document.createElement('iframe');
    frame.className = 'mb-frame';
    frame.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', 'Workspace browser preview');
    if (host) {
      host.innerHTML = '';
      host.append(frame);
    }
    return frame;
  };

  return {
    id: 'iframe',
    label: 'Sandboxed iframe',
    available: () => true,
    mount(container, { onLoad, onError } = {}) {
      host = container;
      const el = ensureFrame();
      el.addEventListener('load', () => {
        if (onLoad && currentUrl) onLoad(currentUrl);
      });
      el.addEventListener('error', () => {
        if (onError) onError('Failed to load preview surface');
      });
    },
    navigate(resolvedUrl) {
      currentUrl = String(resolvedUrl || '');
      const el = ensureFrame();
      if (!currentUrl) {
        el.removeAttribute('src');
        el.srcdoc = '';
        return;
      }
      el.removeAttribute('srcdoc');
      el.src = currentUrl;
    },
    reload() {
      if (!frame || !currentUrl) return;
      try {
        // Bust cache cleanly on reload without requiring same-origin contentWindow access.
        const sep = currentUrl.includes('?') ? '&' : '?';
        frame.src = currentUrl.replace(/([?&])_mb_r=\d+(&?)/, (_, p, s) => (s ? p : '')) + `${sep}_mb_r=${Date.now()}`;
      } catch {
        frame.src = currentUrl;
      }
    },
    getUrl: () => currentUrl,
    destroy() {
      if (frame) {
        frame.remove();
        frame = null;
      }
      host = null;
      currentUrl = '';
    },
  };
}
