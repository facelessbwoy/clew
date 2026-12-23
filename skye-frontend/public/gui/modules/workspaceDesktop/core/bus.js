/** Minimal event bus so apps can talk without importing each other. */
export function createBus() {
  const map = new Map();
  return {
    on(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
      return () => map.get(type)?.delete(fn);
    },
    emit(type, payload) {
      map.get(type)?.forEach((fn) => {
        try { fn(payload); } catch (err) { console.error(`[wdesk] listener for "${type}" failed`, err); }
      });
    },
  };
}
