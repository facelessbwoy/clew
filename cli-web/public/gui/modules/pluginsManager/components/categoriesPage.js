/**
 * Categories page — a separate module (claude.ai style).
 *
 * Reached from the All tab's "Categories → Show all" section. Renders the
 * full-page category browser: [← Plugins] back link, large Categories
 * title, Search + Add ▾ toolbar, "Topic" group label, and icon rows for
 * every catalog category. The search box filters the rows live (local to
 * this page); picking a row hands the category back to the caller, which
 * closes the page and shows the filtered plugin list.
 *
 * Also exports `renderCategoryRow` / `iconForCategory` so the home tab's
 * inline Categories section uses the exact same row markup.
 */
import { PLUGIN_ICONS } from '../helpers/format.js';

// --- Category icons (self-contained set, generic fallback) -------------------
const CAT_ICONS = {
  robot: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="8" width="16" height="11" rx="3"/><path d="M12 8V4M9 4h6"/><circle cx="9" cy="13" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="13" r="1.2" fill="currentColor" stroke="none"/><path d="M9.5 16.5h5"/></svg>',
  braces: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4c-2 0-2 2.5-2 4s0 3-2 4c2 1 2 2 2 4s0 4 2 4"/><path d="M16 4c2 0 2 2.5 2 4s0 3 2 4c-2 1-2 2-2 4s0 4-2 4"/></svg>',
  workflow: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.5 6h7M7 8.2l3.8 7.6M17 8.2l-3.8 7.6"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5V5a2 2 0 0 1 2-2h2v16H6a2 2 0 0 0-2 2zm6-16h3v16h-3zm6 1 4-1v16l-4 1z"/></svg>',
  building: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3" width="12" height="18" rx="1"/><path d="M16 8h4v13H4"/><path d="M8 7h1M11 7h1M8 11h1M11 11h1M8 15h1M11 15h1"/></svg>',
  history: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 3"/></svg>',
  sliders: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>',
  code: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13 5l-2 14"/></svg>',
  terminal: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/></svg>',
  idcard: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2M14.5 10h4M14.5 13.5h4"/></svg>',
  cap: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/></svg>',
  database: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/></svg>',
  box: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l5-5 4 4 3-3 4 4"/></svg>',
  mail: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  laptop: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
  percent: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 5L5 19"/><circle cx="7.5" cy="7.5" r="2.5"/><circle cx="16.5" cy="16.5" r="2.5"/></svg>',
  shield: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2l7 3v6c0 5-3.5 9.5-7 11-3.5-1.5-7-6-7-11V5l7-3z"/></svg>',
  search: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  checklist: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></svg>',
  tag: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.4" fill="currentColor" stroke="none"/></svg>',
};

const CATEGORY_ICON_RULES = [
  [/\b(ai|agent|model|ml|llm)\b/, 'robot'],
  [/\bapi\b/, 'braces'],
  [/(automation|workflow)/, 'workflow'],
  [/(book|library|read)/, 'book'],
  [/(business|management|sales|marketing|legal)/, 'building'],
  [/(history|recent)/, 'history'],
  [/(setting|preference|config)/, 'sliders'],
  [/(code|develop|program|dev)/, 'code'],
  [/(comput|hobby|devops|infra)/, 'terminal'],
  [/(contact|lead|crm|people)/, 'idcard'],
  [/(course|learn|education|lesson)/, 'cap'],
  [/(database|data|sql|dataset)/, 'database'],
  [/(depend|package|npm|registry)/, 'box'],
  [/(design|media|image|video|photo|audio)/, 'image'],
  [/(email|message|mail|inbox|commun)/, 'mail'],
  [/(engineer|hardware|computer|laptop|device)/, 'laptop'],
  [/(econom|finance|money|budget|account)/, 'percent'],
  [/(secur|privacy|safety|auth|compliance)/, 'shield'],
  [/(search|discover|find)/, 'search'],
  [/(task|productivity|plan|project|manage)/, 'checklist'],
];

/** Pick a category icon by name/label keywords; generic tag as fallback. */
export function iconForCategory(name, label) {
  const hay = `${name || ''} ${label || ''}`.toLowerCase();
  for (const [re, key] of CATEGORY_ICON_RULES) {
    if (re.test(hay)) return CAT_ICONS[key];
  }
  return CAT_ICONS.tag;
}

/** One category row (icon + label) — shared by home section and page. */
export function renderCategoryRow(category, { onClick } = {}) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'pl-cat-row';
  const ic = document.createElement('span');
  ic.className = 'pl-cat-ic';
  ic.innerHTML = iconForCategory(category.name, category.label);
  const label = document.createElement('span');
  label.className = 'pl-cat-label';
  label.textContent = category.label || category.name;
  row.append(ic, label);
  row.addEventListener('click', () => onClick && onClick(category));
  return row;
}

/**
 * Full categories page (claude.ai style): back link, title, Search + Add
 * toolbar, Topic label, and the scrollable icon-row list. Search filters
 * the rows locally without a full re-render (keeps input focus).
 */
export function renderCategoriesPage({
  categories = [],
  onBack,
  onOpenAdd,
  onPickCategory,
}) {
  const page = document.createElement('div');
  page.className = 'pl-cats-page';

  // Sticky header block (back + title + toolbar) — mirrors the browse
  // view's `.pl-sticky-top` so it pins on scroll with the same border.
  const sticky = document.createElement('div');
  sticky.className = 'pl-cats-sticky pl-sticky-top';
  page.append(sticky);

  // ← Plugins back link
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'pl-cats-back';
  back.setAttribute('aria-label', 'Back to plugins');
  back.innerHTML = `${PLUGIN_ICONS.back}<span>Plugins</span>`;
  back.addEventListener('click', () => onBack && onBack());
  sticky.append(back);

  // Large title
  const title = document.createElement('h1');
  title.className = 'pl-cats-title';
  title.textContent = 'Categories';
  sticky.append(title);

  // Search + Add ▾ toolbar (no filter button on this page, per screenshots)
  const toolbar = document.createElement('div');
  toolbar.className = 'pl-toolbar pl-cats-toolbar';

  const searchWrap = document.createElement('div');
  searchWrap.className = 'pl-search-wrap';
  const sIcon = document.createElement('span');
  sIcon.className = 'pl-search-ic';
  sIcon.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
  const searchInput = document.createElement('input');
  searchInput.type = 'search';
  searchInput.className = 'pl-search-input';
  searchInput.placeholder = 'Search';
  searchInput.setAttribute('aria-label', 'Search categories');
  searchWrap.append(sIcon, searchInput);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'pl-add-btn';
  addBtn.innerHTML = '<span>Add</span><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  addBtn.addEventListener('click', () => onOpenAdd && onOpenAdd());

  toolbar.append(searchWrap, addBtn);
  sticky.append(toolbar);

  // Scrolling body: Topic label + rows (header above stays pinned)
  const body = document.createElement('div');
  body.className = 'pl-cats-body';
  page.append(body);

  // Topic group label
  const topic = document.createElement('div');
  topic.className = 'pl-cats-topic';
  topic.textContent = 'Topic';
  body.append(topic);

  // Row list with local search filtering
  const list = document.createElement('div');
  list.className = 'pl-cats-list';
  const renderRows = (query) => {
    const q = String(query || '').trim().toLowerCase();
    list.innerHTML = '';
    const shown = categories.filter((c) => {
      if (!q) return true;
      return `${c.label || ''} ${c.name || ''}`.toLowerCase().includes(q);
    });
    if (!shown.length) {
      const empty = document.createElement('div');
      empty.className = 'pl-empty';
      empty.textContent = 'No categories match.';
      list.append(empty);
      return;
    }
    for (const c of shown) {
      list.append(renderCategoryRow(c, { onClick: onPickCategory }));
    }
  };
  renderRows('');
  searchInput.addEventListener('input', () => renderRows(searchInput.value));
  body.append(list);

  return page;
}
