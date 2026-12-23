/**
 * Scramjet browser engine adapter slot for helpers/miniBrowser/.
 * Follows the exact same contract as iframeEngine.js (`mount`, `navigate`, `reload`,
 * `getUrl`, `destroy`) so dropping in `@mercuryworkshop/scramjet` + its service worker
 * later requires zero changes to the toolbar, history, or viewport modules.
 */
function detectScramjet() {
  return typeof globalThis !== 'undefined' && Boolean(globalThis.__scramjet || globalThis.$scramjet);
}

export function createScramjetEngine() {
  let host = null;
  let frame = null;
  let currentUrl = '';

  return {
    id: 'scramjet',
    label: 'Scramjet SW',
    available: () => detectScramjet(),
    mount(container, { onLoad } = {}) {
      host = container;
      if (!detectScramjet()) {
        host.innerHTML = '';
        const card = document.createElement('div');
        card.className = 'mb-engine-stub';
        const title = document.createElement('h4');
        title.textContent = 'Scramjet engine not installed yet';
        const body = document.createElement('p');
        body.textContent = 'Register the Scramjet service worker and expose window.__scramjet to enable full client-side proxy browsing. Switch back to Sandboxed iframe anytime from the ··· menu.';
        card.append(title, body);
        host.append(card);
        return;
      }
      frame = document.createElement('iframe');
      frame.className = 'mb-frame';
      frame.setAttribute('title', 'Scramjet browser preview');
      frame.addEventListener('load', () => {
        if (onLoad && currentUrl) onLoad(currentUrl);
      });
      host.innerHTML = '';
      host.append(frame);
    },
    navigate(resolvedUrl) {
      currentUrl = String(resolvedUrl || '');
      const sj = detectScramjet() ? (globalThis.__scramjet || globalThis.$scramjet) : null;
      if (!sj || !frame) return;
      const proxied = typeof sj.encodeUrl === 'function' ? sj.encodeUrl(currentUrl) : currentUrl;
      frame.src = proxied;
    },
    reload() {
      if (frame && currentUrl) this.navigate(currentUrl);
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
