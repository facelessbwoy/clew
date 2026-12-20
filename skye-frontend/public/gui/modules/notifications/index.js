/**
 * Browser notification manager — one module, one file per category.
 *
 * Flow:
 *  1. Settings switches (settings-panel) enable per-category prefs and run
 *     the one-time browser permission request on first enable.
 *  2. App events call `notifier.fire(categoryId, payload)`; the manager
 *     gates at fire time (pref on AND Notification.permission granted —
 *     browser revocation takes effect immediately, no reload).
 *  3. Categories build {title, body, tag}; tags dedupe (same permission
 *     prompt replaces itself). Clicking focuses the app window.
 *
 * Categories: `finished` (finished.js), `permission` (permission.js).
 * Add a new file + register it in CATEGORIES below.
 */
import { finished } from './finished.js';
import { permission } from './permission.js';

const CATEGORIES = Object.freeze([finished, permission]);
const BY_ID = new Map(CATEGORIES.map((c) => [c.id, c]));

export function isSupported() {
  return typeof Notification !== 'undefined';
}

export function permissionState() {
  if (!isSupported()) return 'unsupported';
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

export async function requestPermission() {
  if (!isSupported()) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/**
 * @param {object} opts
 * @param {() => object} opts.getPrefs — live prefs snapshot (notify* keys)
 * @returns {{ fire: (id: string, payload?: object) => boolean,
 *             permissionState: () => string,
 *             requestPermission: () => Promise<string>,
 *             categories: Array<{id: string, label: string, prefKey: string}> }}
 */
export function createNotifier({ getPrefs } = {}) {
  function fire(categoryId, payload = {}) {
    const cat = BY_ID.get(categoryId);
    if (!cat) return false;
    const prefs = (getPrefs && getPrefs()) || {};
    if (!prefs[cat.prefKey]) return false;
    if (!isSupported() || Notification.permission !== 'granted') return false;
    try {
      const { title, body, tag } = cat.build(payload);
      const note = new Notification(title, {
        body,
        tag,
        icon: '/gui/assets/clue-corey.svg',
      });
      note.onclick = () => {
        try {
          if (typeof window !== 'undefined' && typeof window.focus === 'function') window.focus();
          if (note && typeof note.close === 'function') note.close();
        } catch {
          // ignore closed-window errors
        }
      };
      return true;
    } catch {
      // constructor throws in some private-browsing modes
      return false;
    }
  }

  return {
    fire,
    permissionState,
    requestPermission,
    categories: CATEGORIES.map((c) => ({ id: c.id, label: c.label, prefKey: c.prefKey })),
  };
}
