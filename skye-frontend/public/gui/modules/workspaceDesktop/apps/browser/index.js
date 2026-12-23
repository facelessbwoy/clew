/**
 * Browser app (`modules/workspaceDesktop/apps/browser/`).
 * Hosts the existing Mini Browser (tabs, history, address bar, engine picker) as its own window.
 * Engines (sandboxed iframe, Scramjet) live in workspaceManager/helpers/miniBrowser/engines/.
 *
 * Params: { file } open a workspace file, { target } open a URL / localhost:PORT / path.
 */
import { mountMiniBrowser } from '../../../workspaceManager/helpers/miniBrowser/index.js';

export function mountBrowserApp(body, ctx) {
  const mb = mountMiniBrowser({
    onNewFile: () => ctx.open('files', { action: 'new' }),
    onToggleTree: () => ctx.open('files', { browseAll: true }),
    onClose: () => ctx.close(),
    getHtmlFiles: () => ctx.services.getHtmlFiles(),
    onStatus: (msg, isErr) => ctx.services.notify(msg, isErr),
  });
  body.append(mb.el);

  const handleParams = (p = {}) => {
    if (p.file) mb.openFile(p.file);
    else if (p.target) mb.openTarget(p.target);
    else if (p.fresh) mb.showEmpty();
  };
  handleParams(ctx.params);

  // A saved HTML file reloads in any tab that shows it.
  const off = ctx.bus.on('file:saved', ({ path }) => mb.reloadFile(path));

  return {
    onParams: handleParams,
    onClose() { off(); mb.destroy(); },
  };
}
