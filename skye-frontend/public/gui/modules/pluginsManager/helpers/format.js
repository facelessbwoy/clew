/**
 * Pure formatting helpers for Plugins Manager (real Anthropic metadata & dynamic brand icons).
 */
export const PLUGIN_ICONS = Object.freeze({
  plug: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22v-5M9 8V2M15 8V2M18 8v5a6 6 0 0 1-12 0V8z"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/></svg>`,
  verified: `<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true"><path d="M12 2l2.2 1.8 2.8-.3 1.1 2.6 2.6 1.1-.3 2.8L22 12l-1.8 2.2.3 2.8-2.6 1.1-1.1 2.6-2.8-.3L12 22l-2.2-1.8-2.8.3-1.1-2.6-2.6-1.1.3-2.8L2 12l1.8-2.2-.3-2.8 2.6-1.1 1.1-2.6 2.8.3L12 2zm-1.1 13.4l5.2-5.2-1.3-1.3-3.9 3.9-1.9-1.9-1.3 1.3 3.2 3.2z"/></svg>`,
  filter: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7"/></svg>`,
  back: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>`,
  share: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  upload: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12"/></svg>`,
  link: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  gitBranch: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M6 8.5v7M18 8.5c0 4-3 4.5-12 6.5"/></svg>`,
  books: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h2v16H6a2 2 0 0 0-2 2zm6-16h3v16h-3zm6 1 4-1v16l-4 1z"/></svg>`,
  globeNet: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/></svg>`,
  ext: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M8 7h9v9"/></svg>`,
  arrowRight: `<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  shield: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l7 3v6c0 5-3.5 9.5-7 11-3.5-1.5-7-6-7-11V5l7-3z"/></svg>`,
});

function applyFallbackMonogram(el, plugin) {
  el.classList.remove('has-img');
  el.innerHTML = '';
  const words = String(plugin.displayName || plugin.name || '?').trim().split(/[\s_-]+/).filter(Boolean);
  el.textContent = words.length > 1
    ? `${words[0][0] || ''}${words[1][0] || ''}`.toUpperCase()
    : String(plugin.displayName || plugin.name || '?').slice(0, 2).toUpperCase();
}

export function buildTile(plugin) {
  const el = document.createElement('span');
  el.className = 'pl-tile';

  if (plugin.officialAuthor) {
    el.classList.add('pl-tile-anthropic');
    el.innerHTML = PLUGIN_ICONS.spark;
    return el;
  }

  const urls = Array.isArray(plugin.iconUrls) ? plugin.iconUrls.filter(Boolean) : [];
  if (urls.length) {
    el.classList.add('has-img');
    const img = document.createElement('img');
    img.className = 'pl-tile-img';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    let idx = 0;
    img.src = urls[0];
    img.addEventListener('error', () => {
      idx += 1;
      if (idx < urls.length) {
        img.src = urls[idx];
      } else {
        applyFallbackMonogram(el, plugin);
      }
    });
    el.append(img);
    return el;
  }

  applyFallbackMonogram(el, plugin);
  return el;
}

export function createSwitchToggle({ checked, ariaLabel, onChange }) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `pl-pill-switch${checked ? ' is-on' : ''}`;
  btn.setAttribute('role', 'switch');
  btn.setAttribute('aria-checked', String(Boolean(checked)));
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
  const knob = document.createElement('span');
  knob.className = 'pl-pill-switch-knob';
  btn.append(knob);
  let state = Boolean(checked);
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    state = !state;
    btn.classList.toggle('is-on', state);
    btn.setAttribute('aria-checked', String(state));
    if (onChange) onChange(state);
  });
  return {
    el: btn,
    isChecked: () => state,
  };
}

export function formatInstalls(n) {
  const num = Number(n || 0);
  if (!num || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1)}M`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K`;
  return String(num);
}

export function componentSummary(plugin) {
  const comps = Array.isArray(plugin.components) && plugin.components.length
    ? plugin.components
    : [plugin.kind === 'connector' ? 'Connector' : 'Plugin'];
  if (comps.length === 1) return comps[0];
  if (comps.length === 2) return `${comps[0]} & ${comps[1].toLowerCase()}`;
  return `${comps[0]} & ${comps.length - 1} more`;
}

export function shortSource(plugin) {
  if (plugin.kind === 'connector' && !plugin.officialAuthor && plugin.authorName) {
    return `By ${plugin.authorName}`;
  }
  const src = String(plugin.sourceLabel || '').trim();
  if (!src) return plugin.authorName ? `By ${plugin.authorName}` : plugin.marketplaceName;
  return src.length > 32 ? `${src.slice(0, 30)}…` : src;
}
