/**
 * App registry. An app is one small module:
 *   { id, title, icon, width, height, singleton, mount(body, ctx) -> api? }
 * `api` may expose onParams(params), onClose(), refresh() and any app-specific methods.
 */
const apps = new Map();

export function registerApp(app) {
  if (!app || !app.id || typeof app.mount !== 'function') {
    throw new Error('registerApp: an app needs an id and a mount(body, ctx) function');
  }
  apps.set(app.id, { title: app.id, icon: '', width: 760, height: 520, singleton: true, ...app });
}

export const getApp = (id) => apps.get(id) || null;
export const listApps = () => [...apps.values()];
