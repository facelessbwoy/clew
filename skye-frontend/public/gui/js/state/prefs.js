/**
 * Shared client preferences synced with the raw CLI view (`/`) via localStorage,
 * plus live Anthropic theme switching (dark warm obsidian / milk-white light / system).
 */
export const PREFS_KEY = 'claude-skye-frontend-prefs-v1';

export const DEFAULT_PREFS = Object.freeze({
  theme: 'dark', // 'dark' | 'light' | 'system'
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
  notifyFinished: false, // browser notification when a reply finishes
  notifyPermission: false, // browser notification for questions/permission prompts
  textSize: 'auto', // 'auto' | 'sm' | 'lg' | 'xl' — GUI transcript text scale (claude-style)
  uiFont: 'anthropic', // 'anthropic' | 'system' | 'mono' — UI font stack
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

export function resolveTheme(themePref) {
  if (themePref === 'light') return 'light';
  if (themePref === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function applyTheme(themePref) {
  if (typeof document === 'undefined') return;
  const resolved = resolveTheme(themePref);
  document.documentElement.dataset.theme = resolved;
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', resolved === 'light' ? '#faf9f5' : '#141413');
}

const TEXT_SCALES = { sm: 0.92, auto: 1, lg: 1.14, xl: 1.28 };

/**
 * Live typography: text size scales transcript text via `--text-scale`,
 * font family swaps the `--sans`/`--serif` stacks via `[data-font]`
 * overrides in tokens.css. Applied instantly — no reload.
 */
export function applyTypography(textSize, uiFont) {
  if (typeof document === 'undefined') return;
  const scale = TEXT_SCALES[textSize] || 1;
  document.documentElement.style.setProperty('--text-scale', String(scale));
  document.documentElement.dataset.font = uiFont || 'anthropic';
}
