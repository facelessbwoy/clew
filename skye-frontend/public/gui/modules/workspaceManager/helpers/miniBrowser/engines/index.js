/**
 * Engine registry for helpers/miniBrowser/.
 * Add future engines (e.g. Scramjet, WebContainer) here without touching UI components.
 */
import { createIframeEngine } from './iframeEngine.js';
import { createScramjetEngine } from './scramjetEngine.js';

const ENGINE_FACTORIES = {
  iframe: createIframeEngine,
  scramjet: createScramjetEngine,
};

export function listEngines() {
  return Object.entries(ENGINE_FACTORIES).map(([id, make]) => {
    const inst = make();
    return { id, label: inst.label, available: inst.available() };
  });
}

export function createEngine(id = 'iframe') {
  const make = ENGINE_FACTORIES[id] || ENGINE_FACTORIES.iframe;
  return make();
}
