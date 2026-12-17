/**
 * Slash `/skill` autocomplete popover and selected-skill chip controller.
 *
 * UX flow:
 * - Typing `/` at the start of the composer (or after whitespace) opens the popup
 *   above the composer with live search, matching skills, `/slug` pill, verified
 *   shield icon, truncated description, and footer actions (+ Add skills / Manage skills).
 * - Selecting a skill (click, Enter, Tab) OR typing `/<exact-skill-name>` and pressing
 *   Space converts the token into a compact inline chip inside the composer.
 * - Pressing Backspace at caret 0 with an empty selection removes the last chip.
 */
import { ICONS } from '../../js/components/icons.js';
import { createSkillChip } from './chipView.js';
import { createSkillIconEl } from './skillIcons.js';

const SLASH_TOKEN_RE = /(?:^|\s)\/([a-zA-Z0-9:_-]*)$/;

export function createSkillsMenu({ inputEl, onChange, onOpenPlugins } = {}) {
  let skills = [];
  let selected = [];
  let menuOpen = false;
  let activeIdx = 0;
  let filtered = [];
  let activeTokenRange = null; // { start, end, query }
  let customSearchMode = false;

  const chipStripEl = document.createElement('div');
  chipStripEl.className = 'sk-chip-strip';
  chipStripEl.setAttribute('aria-label', 'Selected skills');
  chipStripEl.hidden = true;

  const menuEl = document.createElement('div');
  menuEl.className = 'sk-menu';
  menuEl.setAttribute('role', 'listbox');
  menuEl.setAttribute('aria-label', 'Skills');
  menuEl.hidden = true;

  const searchRow = document.createElement('div');
  searchRow.className = 'sk-search-row';
  const searchIc = document.createElement('span');
  searchIc.className = 'sk-search-ic';
  searchIc.innerHTML = ICONS.search;
  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'sk-search-input';
  searchInput.placeholder = 'Search skills…';
  searchInput.setAttribute('aria-label', 'Filter skills');
  searchRow.append(searchIc, searchInput);

  const listEl = document.createElement('div');
  listEl.className = 'sk-list';

  const footerEl = document.createElement('div');
  footerEl.className = 'sk-footer';

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'sk-foot-btn';
  addBtn.innerHTML = `<span class="sk-foot-left"><span class="sk-foot-ic">${ICONS.plus}</span><span>Add skills</span></span><span class="sk-foot-chev">${ICONS.chevRight}</span>`;
  addBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMenu();
    if (typeof onOpenPlugins === 'function') onOpenPlugins('browse');
  });

  const manageBtn = document.createElement('button');
  manageBtn.type = 'button';
  manageBtn.className = 'sk-foot-btn';
  manageBtn.innerHTML = `<span class="sk-foot-left"><span class="sk-foot-ic">${ICONS.slidersMenu}</span><span>Manage skills</span></span>`;
  manageBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMenu();
    if (typeof onOpenPlugins === 'function') onOpenPlugins('installed');
  });

  footerEl.append(addBtn, manageBtn);
  menuEl.append(searchRow, listEl, footerEl);

  function renderChips() {
    chipStripEl.innerHTML = '';
    if (selected.length === 0) {
      chipStripEl.hidden = true;
      return;
    }
    chipStripEl.hidden = false;
    for (const sk of selected) {
      chipStripEl.append(createSkillChip(sk, {
        removable: true,
        onRemove: (name) => {
          selected = selected.filter((s) => s.name.toLowerCase() !== name.toLowerCase());
          renderChips();
          if (typeof onChange === 'function') onChange();
        },
      }));
    }
  }

  function findMatchingSkills(query) {
    const q = String(query || '').trim().toLowerCase();
    const chosen = new Set(selected.map((s) => s.name.toLowerCase()));
    const pool = skills.filter((s) => !chosen.has(String(s.name || '').toLowerCase()));
    if (!q) return pool;
    const prefix = [];
    const sub = [];
    for (const sk of pool) {
      const n = String(sk.name || '').toLowerCase();
      const lbl = String(sk.label || '').toLowerCase();
      const desc = String(sk.description || '').toLowerCase();
      if (n.startsWith(q) || lbl.startsWith(q)) prefix.push(sk);
      else if (n.includes(q) || lbl.includes(q) || desc.includes(q)) sub.push(sk);
    }
    return [...prefix, ...sub];
  }

  function renderMenuList() {
    listEl.innerHTML = '';
    if (filtered.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'sk-empty';
      empty.textContent = searchInput.value.trim()
        ? `No skills matching "${searchInput.value.trim()}"`
        : 'No more skills available';
      listEl.append(empty);
      return;
    }

    filtered.forEach((sk, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sk-item${idx === activeIdx ? ' is-active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(idx === activeIdx));

      const ic = createSkillIconEl(sk, { className: 'sk-item-ic', size: 17 });

      const body = document.createElement('div');
      body.className = 'sk-item-body';

      const top = document.createElement('div');
      top.className = 'sk-item-top';

      const titleWrap = document.createElement('span');
      titleWrap.className = 'sk-item-title-wrap';
      const title = document.createElement('span');
      title.className = 'sk-item-title';
      title.textContent = sk.label || sk.name;
      titleWrap.append(title);
      if (sk.verified) {
        const shield = document.createElement('span');
        shield.className = 'sk-item-verified';
        shield.title = 'Verified / built-in skill';
        shield.innerHTML = ICONS.shieldCheck;
        titleWrap.append(shield);
      }

      const slug = document.createElement('span');
      slug.className = 'sk-item-slug';
      slug.textContent = `/${sk.name}`;

      top.append(titleWrap, slug);
      body.append(top);

      if (sk.description) {
        const desc = document.createElement('div');
        desc.className = 'sk-item-desc';
        desc.textContent = sk.description;
        body.append(desc);
      }

      btn.append(ic, body);
      btn.addEventListener('pointerdown', (e) => {
        // Prevent textarea blur before selection completes on mobile & desktop
        e.preventDefault();
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectSkill(sk);
      });
      listEl.append(btn);
    });

    const activeEl = listEl.querySelector('.sk-item.is-active');
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function openMenu(query, range) {
    activeTokenRange = range;
    menuOpen = true;
    menuEl.hidden = false;
    if (!customSearchMode) searchInput.value = query || '';
    filtered = findMatchingSkills(searchInput.value);
    activeIdx = 0;
    renderMenuList();
  }

  function closeMenu() {
    menuOpen = false;
    customSearchMode = false;
    activeTokenRange = null;
    menuEl.hidden = true;
  }

  function selectSkill(skill) {
    if (!skill || !skill.name) return;
    if (!selected.some((s) => s.name.toLowerCase() === skill.name.toLowerCase())) {
      selected.push({
        name: skill.name,
        label: skill.label || skill.name,
        description: skill.description || '',
        iconKey: skill.iconKey || '',
        iconUrls: Array.isArray(skill.iconUrls) ? skill.iconUrls : [],
      });
      renderChips();
    }

    if (inputEl && activeTokenRange) {
      const val = inputEl.value;
      const before = val.slice(0, activeTokenRange.start);
      const after = val.slice(activeTokenRange.end);
      const cleanAfter = after.startsWith(' ') ? after.slice(1) : after;
      const nextVal = before + cleanAfter;
      inputEl.value = nextVal;
      try {
        inputEl.setSelectionRange(before.length, before.length);
      } catch {}
    }

    closeMenu();
    if (typeof onChange === 'function') onChange();
    if (inputEl) inputEl.focus();
  }

  function getSlashTokenAtCaret() {
    if (!inputEl) return null;
    const caret = typeof inputEl.selectionStart === 'number'
      ? inputEl.selectionStart
      : inputEl.value.length;
    const beforeCaret = inputEl.value.slice(0, caret);
    const m = beforeCaret.match(SLASH_TOKEN_RE);
    if (!m) return null;
    const query = m[1] || '';
    const slashOffset = beforeCaret.length - query.length - 1;
    return { start: slashOffset, end: caret, query };
  }

  function handleInput() {
    const token = getSlashTokenAtCaret();
    if (!token) {
      if (menuOpen && !customSearchMode) closeMenu();
      return;
    }
    customSearchMode = false;
    openMenu(token.query, token);
  }

  function handleKeyDown(e) {
    // Pressing Space after typing `/exact-skill-name` converts it straight to a chip
    if (e.key === ' ' && inputEl) {
      const token = getSlashTokenAtCaret();
      if (token && token.query) {
        const q = token.query.toLowerCase();
        const exact = skills.find((s) => String(s.name || '').toLowerCase() === q);
        if (exact) {
          e.preventDefault();
          activeTokenRange = token;
          selectSkill(exact);
          return true;
        }
      }
    }

    // Backspace at start of empty selection pops last selected skill chip
    if (e.key === 'Backspace' && inputEl && selected.length > 0) {
      const start = inputEl.selectionStart ?? 0;
      const end = inputEl.selectionEnd ?? 0;
      if (start === 0 && end === 0) {
        selected.pop();
        renderChips();
        if (typeof onChange === 'function') onChange();
        return true;
      }
    }

    if (!menuOpen) return false;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        activeIdx = (activeIdx + 1) % filtered.length;
        renderMenuList();
      }
      return true;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        activeIdx = (activeIdx - 1 + filtered.length) % filtered.length;
        renderMenuList();
      }
      return true;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu();
      return true;
    }
    if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
      const chosen = filtered[activeIdx];
      if (chosen) {
        e.preventDefault();
        selectSkill(chosen);
        return true;
      }
    }
    return false;
  }

  searchInput.addEventListener('focus', () => {
    customSearchMode = true;
  });
  searchInput.addEventListener('input', () => {
    customSearchMode = true;
    filtered = findMatchingSkills(searchInput.value);
    activeIdx = 0;
    renderMenuList();
  });
  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === 'Escape') {
      handleKeyDown(e);
    }
  });

  async function refreshSkills() {
    try {
      const res = await fetch('/api/skills', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return skills;
      const data = await res.json();
      if (data && Array.isArray(data.skills)) {
        skills = data.skills;
        if (menuOpen) {
          filtered = findMatchingSkills(searchInput.value);
          renderMenuList();
        }
      }
    } catch {
      // keep existing skill list
    }
    return skills;
  }

  return {
    chipStripEl,
    menuEl,
    isOpen: () => menuOpen,
    closeMenu,
    handleInput,
    handleKeyDown,
    refreshSkills,
    setSkills: (list) => {
      skills = Array.isArray(list) ? list : [];
      if (menuOpen) {
        filtered = findMatchingSkills(searchInput.value);
        renderMenuList();
      }
    },
    hasSkills: () => selected.length > 0,
    takeSkills: () => {
      const out = selected.map((s) => ({ ...s }));
      selected = [];
      renderChips();
      closeMenu();
      return out;
    },
    restoreSkills: (list) => {
      if (!Array.isArray(list) || list.length === 0) return;
      for (const sk of list) {
        if (!sk || !sk.name) continue;
        if (!selected.some((x) => x.name.toLowerCase() === sk.name.toLowerCase())) {
          selected.push({
            name: sk.name,
            label: sk.label || sk.name,
            description: sk.description || '',
            iconKey: sk.iconKey || '',
            iconUrls: Array.isArray(sk.iconUrls) ? sk.iconUrls : [],
          });
        }
      }
      renderChips();
      if (typeof onChange === 'function') onChange();
    },
    clear: () => {
      selected = [];
      renderChips();
      closeMenu();
    },
  };
}
