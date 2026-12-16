/**
 * Shared client preferences synced with the raw CLI view (`/`) via localStorage.
 */
export const PREFS_KEY = 'claude-cli-web-prefs-v1';

export const DEFAULT_PREFS = Object.freeze({
  fontSize: 'auto',
  cursorStyle: 'block',
  cursorBlink: true,
  showKeybar: true,
  haptics: true,
  provider: 'anthropic',
  reasoningEffort: 'high',
  permissionMode: 'default',
  model: '',
  baseUrl: '',
  useDefaultConfig: false,
});

export function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(nextPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(nextPrefs));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}
