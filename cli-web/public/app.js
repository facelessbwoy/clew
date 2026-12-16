(() => {
  'use strict';

  const D = window.CLAUDE_DATA;
  const MODE_ORDER = ['default', 'acceptEdits', 'plan', 'bypassPermissions'];

  // ---------------------------------------------------------------------------
  // Persistent State
  // ---------------------------------------------------------------------------
  const state = {
    theme: 'dark',
    model: 'opus-4-6-1m',
    effort: 'high',
    mode: 'default',
    fastMode: false,
    verbose: false,
    reducedMotion: false,
    condensedLogo: false,
    vimEnabled: false,
    vimMode: 'INSERT', // 'NORMAL' | 'INSERT'
    vimPending: '',
    promptColorOverride: null,
    showShortcuts: false,
    showTodos: false,
    showBuddy: true,
    buddySeed: 'clew-user-default',
    buddyName: '',
    buddyHeartsTick: -1,
    buddyBubble: null,
    buddyBubbleTicks: 0,
    buddyIdleIdx: 0,
    clawdPose: 'default',
    clawdJumping: false,
    history: [],
    historyIdx: -1,
    draftBeforeHistory: '',
    stashedPrompt: null,
    messages: [], // { role, text }
    contextTokens: {
      systemPrompt: 3200,
      systemTools: 14800,
      mcpTools: 1900,
      memoryFiles: 0,
      messages: 0,
      autocompactBuffer: 33000,
    },
    sessionStart: Date.now(),
    totalCostUsd: 0,
    totalInTokens: 0,
    totalOutTokens: 0,
    sessionName: '',
    sessionTags: [],
    cliSessionId: 'web-' + Math.random().toString(36).slice(2, 10),
    allowRules: ['Read', 'Glob', 'Grep'],
    denyRules: [],
    todos: [
      { id: 1, text: 'Unzip claude-code-main.zip and inspect layout', status: 'done' },
      { id: 2, text: 'Compile clew-code/src into dist/main.js via esbuild', status: 'done' },
      { id: 3, text: 'Bridge cli-web to dist/main.js (stream-json)', status: 'done' },
      { id: 4, text: 'Try /buddy, /theme, /context, /doctor, or !git status', status: 'pending' },
    ],
    info: {
      workspaceRoot: '/home/user/clew',
      gitBranch: 'arena/139c79f8-clew',
      recentActivity: [],
      hasClaudeMd: false,
      hasApiKey: false,
      hasBaseUrl: false,
      hasDist: false,
      hasBuildHarness: false,
      distSizeBytes: 0,
      realCliReady: false,
      engine: 'local-simulator',
      srcFileCount: 0,
      bunBundleCount: 0,
      macroCount: 0,
      antPackages: [],
      totalFiles: 0,
      nodeVersion: 'v22',
    },
    filesCache: [],
    isLoading: false,
    abortCurrentTurn: null,
    activeDialog: null, // { type, render, onKey, ... }
    ac: { open: false, kind: null, items: [], selected: 0, tokenStart: 0 },
    historySearchOpen: false,
    historySearchMatch: '',
    ctrlCPending: false,
    escPending: false,
    lastResponseText: '',
    submitCount: 0,
    exited: false,
    spinnerTimer: null,
    spinnerFrame: 0,
    spinnerVerb: 'Thinking',
    spinnerStartedAt: 0,
  };

  // DOM refs
  const $ = (id) => document.getElementById(id);
  const elTerminal = $('terminal');
  const elTitle = $('titlebar-title');
  const elDims = $('terminal-dims');
  const elScreen = $('screen');
  const elLogo = $('logo-area');
  const elTranscript = $('transcript');
  const elSpinner = $('spinner-area');
  const elBuddyRow = $('buddy-row');
  const elDialog = $('dialog-area');
  const elTodos = $('todos-area');
  const elStash = $('stash-notice');
  const elPromptWrap = $('prompt-wrap');
  const elPromptFast = $('prompt-fast-badge');
  const elPromptGlyph = $('prompt-glyph');
  const elPromptHighlight = $('prompt-highlight');
  const elInput = $('prompt-input');
  const elAc = $('autocomplete');
  const elHistSearch = $('history-search');
  const elHistInput = $('history-search-input');
  const elHistMatch = $('history-search-match');
  const elFooterLeft = $('footer-left');
  const elFooterRight = $('footer-right');
  const elShortcuts = $('shortcuts-menu');

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function escHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function truncatePath(p, maxLen = 40) {
    if (!p || p.length <= maxLen) return p || '';
    const parts = p.split('/');
    if (parts.length <= 2) return '…/' + parts[parts.length - 1].slice(-(maxLen - 2));
    return parts[0] + '/…/' + parts[parts.length - 1];
  }

  function formatTokens(n) {
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(n);
  }

  function formatDuration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    return `${m}m ${s % 60}s`;
  }

  function getModelOption() {
    return D.MODEL_OPTIONS.find((m) => m.value === state.model) || D.MODEL_OPTIONS[0];
  }

  function getEffortOption() {
    return D.EFFORT_LEVELS.find((e) => e.id === state.effort) || D.EFFORT_LEVELS[2];
  }

  function getMaxContext() {
    return state.model.includes('1m') || state.model === 'default' ? 1000000 : 200000;
  }

  function getUsedTokens() {
    const c = state.contextTokens;
    return c.systemPrompt + c.systemTools + c.mcpTools + c.memoryFiles + c.messages;
  }

  function scrollBottom() {
    requestAnimationFrame(() => {
      elScreen.scrollTop = elScreen.scrollHeight;
    });
  }

  function savePrefs() {
    try {
      localStorage.setItem('claude_cli_prefs_v1', JSON.stringify({
        theme: state.theme,
        model: state.model,
        effort: state.effort,
        verbose: state.verbose,
        reducedMotion: state.reducedMotion,
        condensedLogo: state.condensedLogo,
        showBuddy: state.showBuddy,
        buddySeed: state.buddySeed,
        buddyName: state.buddyName,
      }));
    } catch { /* ignore */ }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem('claude_cli_prefs_v1');
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p.theme && D.THEMES[p.theme]) state.theme = p.theme;
      if (p.model && D.MODEL_OPTIONS.some((m) => m.value === p.model)) state.model = p.model;
      if (p.effort && D.EFFORT_LEVELS.some((e) => e.id === p.effort)) state.effort = p.effort;
      if (typeof p.verbose === 'boolean') state.verbose = p.verbose;
      if (typeof p.reducedMotion === 'boolean') state.reducedMotion = p.reducedMotion;
      if (typeof p.condensedLogo === 'boolean') state.condensedLogo = p.condensedLogo;
      if (typeof p.showBuddy === 'boolean') state.showBuddy = p.showBuddy;
      if (typeof p.buddySeed === 'string' && p.buddySeed) state.buddySeed = p.buddySeed;
      if (typeof p.buddyName === 'string') state.buddyName = p.buddyName;
    } catch { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // Exact Buddy PRNG & Renderer (verbatim from src/buddy/companion.ts & sprites.ts)
  // ---------------------------------------------------------------------------
  const BUDDY_IDLE_SEQ = [0, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 2, 0, 0, 0];
  const BUDDY_HEARTS = [
    '   ♥    ♥   ',
    '  ♥  ♥   ♥  ',
    ' ♥   ♥  ♥   ',
    '♥  ♥      ♥ ',
    '·    ·   ·  ',
  ];
  const BUDDY_QUIPS = [
    'watching the token stream…',
    'did you try /theme light-daltonized?',
    'remember: bun:bundle is not on npm',
    'press shift+tab to cycle modes!',
    'pet me again with /buddy pet',
    'no bugs found. probably.',
    'src/buddy/companion.ts says hi',
  ];
  const BUDDY_DEFAULT_NAMES = {
    duck: 'Quackers', goose: 'Honk', blob: 'Bloop', cat: 'Mittens',
    dragon: 'Cinder', octopus: 'Inky', owl: 'Hoots', penguin: 'Pip',
    turtle: 'Shelby', snail: 'Slick', ghost: 'Boo', axolotl: 'Lottie',
    capybara: 'Yuzu', cactus: 'Spike', robot: 'Beep', rabbit: 'Clover',
    mushroom: 'Truffle', chonk: 'Biscuit',
  };

  function hashString(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function rollBuddy(seedStr) {
    const B = D.BUDDY;
    const rng = mulberry32(hashString(seedStr + B.SALT));
    const total = Object.values(B.RARITY_WEIGHTS).reduce((a, b) => a + b, 0);
    let r = rng() * total;
    let rarity = 'common';
    for (const key of B.RARITIES) {
      r -= B.RARITY_WEIGHTS[key];
      if (r < 0) { rarity = key; break; }
    }
    const species = pick(rng, B.SPECIES);
    const eye = pick(rng, B.EYES);
    const hat = rarity === 'common' ? 'none' : pick(rng, B.HATS);
    const shiny = rng() < 0.01;
    const floor = B.RARITY_FLOOR[rarity];
    const peak = pick(rng, B.STAT_NAMES);
    let dump = pick(rng, B.STAT_NAMES);
    while (dump === peak) dump = pick(rng, B.STAT_NAMES);
    const stats = {};
    for (const name of B.STAT_NAMES) {
      if (name === peak) stats[name] = Math.min(100, floor + 50 + Math.floor(rng() * 30));
      else if (name === dump) stats[name] = Math.max(1, floor - 10 + Math.floor(rng() * 15));
      else stats[name] = floor + Math.floor(rng() * 40);
    }
    return {
      rarity, species, eye, hat, shiny, stats,
      name: state.buddyName || BUDDY_DEFAULT_NAMES[species] || species,
    };
  }

  function renderBuddySprite(bones, frame = 0, blink = false) {
    const B = D.BUDDY;
    const frames = B.BODIES[bones.species] || B.BODIES.duck;
    const eyeChar = blink ? '-' : bones.eye;
    const lines = frames[frame % frames.length].map((line) => line.replaceAll('{E}', eyeChar));
    if (bones.hat !== 'none' && !lines[0].trim()) {
      lines[0] = B.HAT_LINES[bones.hat] || lines[0];
    }
    if (!lines[0].trim() && frames.every((f) => !f[0].trim())) lines.shift();
    return lines;
  }

  function sayBuddy(text) {
    state.buddyBubble = text;
    state.buddyBubbleTicks = 16;
    renderBuddyRow();
  }

  function petBuddy() {
    state.buddyHeartsTick = 0;
    sayBuddy('purrs softly ♥');
    renderBuddyRow();
  }

  function renderBuddyRow() {
    if (!state.showBuddy) {
      elBuddyRow.classList.add('hidden');
      return;
    }
    elBuddyRow.classList.remove('hidden');
    const b = rollBuddy(state.buddySeed);
    const seq = BUDDY_IDLE_SEQ[state.buddyIdleIdx % BUDDY_IDLE_SEQ.length];
    const blink = seq === -1;
    const frame = blink ? 0 : seq;
    const lines = renderBuddySprite(b, frame, blink);
    const hearts = state.buddyHeartsTick >= 0 && state.buddyHeartsTick < BUDDY_HEARTS.length
      ? `<div class="buddy-hearts">${escHtml(BUDDY_HEARTS[state.buddyHeartsTick])}</div>`
      : '';
    const bubble = state.buddyBubble
      ? `<div class="buddy-bubble${state.buddyBubbleTicks <= 4 ? ' fading' : ''}">${escHtml(state.buddyBubble)}</div>`
      : '';
    const stars = D.BUDDY.RARITY_STARS[b.rarity] || '★';
    elBuddyRow.innerHTML =
      bubble +
      `<div class="buddy-sprite-wrap" id="buddy-clickable" title="Click to pet ${escHtml(b.name)} (/buddy)">` +
        hearts +
        `<div class="buddy-sprite${b.shiny ? ' shiny' : ''}">${escHtml(lines.join('\n'))}</div>` +
        `<div class="buddy-tag">${escHtml(b.name)} · ${escHtml(stars)}</div>` +
      `</div>`;
    const clickable = document.getElementById('buddy-clickable');
    if (clickable) clickable.addEventListener('click', petBuddy);
  }

  // ---------------------------------------------------------------------------
  // Theme Engine (exact palettes from src/utils/theme.ts)
  // ---------------------------------------------------------------------------
  function applyTheme(themeName) {
    const t = D.THEMES[themeName] || D.THEMES.dark;
    state.theme = themeName;
    elTerminal.setAttribute('data-theme', themeName);
    const root = document.documentElement.style;
    for (const [k, v] of Object.entries(t)) {
      root.setProperty(`--${k}`, v);
    }
    updatePromptChrome();
    renderLogo();
    savePrefs();
  }

  function updatePromptChrome() {
    const isBash = elInput.value.startsWith('!');
    const modeInfo = D.PERMISSION_MODES[state.mode] || D.PERMISSION_MODES.default;
    const activeBorderVar = isBash
      ? 'var(--bashBorder)'
      : state.promptColorOverride
        ? `var(--${state.promptColorOverride})`
        : `var(--${modeInfo.border})`;
    document.documentElement.style.setProperty('--activePromptBorder', activeBorderVar);
    elPromptWrap.setAttribute('data-mode', isBash ? 'bash' : state.mode);
    elPromptGlyph.innerHTML = isBash ? '!&nbsp;' : '❯&nbsp;';
    elPromptFast.classList.toggle('hidden', !state.fastMode);
    elInput.classList.toggle('vim-normal', state.vimEnabled && state.vimMode === 'NORMAL');
    updatePlaceholder();
    updateRainbowOverlay();
    renderFooter();
  }

  function updatePlaceholder() {
    if (state.isLoading) {
      elInput.placeholder = '';
      return;
    }
    if (elInput.value.startsWith('!')) {
      elInput.placeholder = 'Enter bash command…';
      return;
    }
    const examples = [
      'Try "explain the buddy system"',
      'Try "why did npm install fail?"',
      'Try "search SPINNER_VERBS"',
      'Try "/buddy" or "/theme" or "/context"',
    ];
    elInput.placeholder = state.submitCount === 0 ? examples[0] : '';
  }

  function updateRainbowOverlay() {
    const val = elInput.value;
    if (!/ultrathink/i.test(val)) {
      elInput.classList.remove('rainbow-active');
      elPromptHighlight.innerHTML = '';
      return;
    }
    const t = D.THEMES[state.theme] || D.THEMES.dark;
    const rainbow = [
      t.rainbow_red, t.rainbow_orange, t.rainbow_yellow,
      t.rainbow_green, t.rainbow_blue, t.rainbow_indigo, t.rainbow_violet,
    ];
    const html = escHtml(val).replace(/ultrathink/gi, (word) => {
      return '<span class="rainbow-ultrathink">' +
        Array.from(word).map((ch, idx) => `<span style="color:${rainbow[idx % rainbow.length]}">${ch}</span>`).join('') +
        '</span>';
    });
    elInput.classList.add('rainbow-active');
    elPromptHighlight.innerHTML = html + (val.endsWith('\n') ? '&nbsp;' : '');
  }

  function autoResizeInput() {
    elInput.style.height = 'auto';
    elInput.style.height = Math.min(180, elInput.scrollHeight) + 'px';
  }

  // ---------------------------------------------------------------------------
  // LogoV2 & Clawd (from src/components/LogoV2/)
  // ---------------------------------------------------------------------------
  function renderClawdHtml() {
    const p = D.CLAWD_POSES[state.clawdPose] || D.CLAWD_POSES.default;
    const row1 = `<span class="clawd-body">${escHtml(p.r1L)}</span><span class="clawd-bg">${escHtml(p.r1E)}</span><span class="clawd-body">${escHtml(p.r1R)}</span>`;
    const row2 = `<span class="clawd-body">${escHtml(p.r2L)}</span><span class="clawd-bg">█████</span><span class="clawd-body">${escHtml(p.r2R)}</span>`;
    const row3 = `<span class="clawd-body">  ▘▘ ▝▝  </span>`;
    return `<div class="clawd${state.clawdJumping ? ' jumping' : ''}" id="clawd-sprite" title="Click Clawd to jump!">${row1}\n${row2}\n${row3}</div>`;
  }

  function bindClawdClick() {
    const el = document.getElementById('clawd-sprite');
    if (!el) return;
    el.addEventListener('click', () => {
      state.clawdPose = 'arms-up';
      state.clawdJumping = true;
      renderLogo();
      setTimeout(() => {
        state.clawdPose = 'default';
        state.clawdJumping = false;
        renderLogo();
      }, 360);
    });
  }

  function renderLogo() {
    const modelLabel = getModelOption().label.replace(' (recommended)', '');
    const modelDisplay = modelLabel === 'Default' ? 'Opus 4.6 (1M context)' : modelLabel;
    const billing = state.info.realCliReady
      ? (state.info.hasBaseUrl ? 'dist/main.js · Custom Base URL' : 'dist/main.js · Anthropic API')
      : 'Local Simulator';
    const cwdLine = truncatePath(state.info.workspaceRoot, 44);
    const hasClaudeMd = state.info.hasClaudeMd;

    if (state.condensedLogo) {
      elLogo.innerHTML =
        `<div class="condensed-logo">` +
          renderClawdHtml() +
          `<div class="condensed-logo-meta">` +
            `<div><span class="bold">Claude Code</span> <span class="dim">v${D.VERSION}</span></div>` +
            `<div class="dim">${escHtml(modelDisplay)} · ${escHtml(billing)}</div>` +
            `<div class="dim">${escHtml(cwdLine)}</div>` +
          `</div>` +
        `</div>` +
        renderStartupNotice();
      bindClawdClick();
      return;
    }

    const recent = state.info.recentActivity && state.info.recentActivity.length > 0
      ? state.info.recentActivity.slice(0, 3).map((r) =>
          `<div class="feed-line">${escHtml(r.text)} <span class="dim">${escHtml(r.timestamp)}</span></div>`
        ).join('') + `<div class="feed-footer">/resume for more</div>`
      : `<div class="feed-line dim-line">No recent activity</div>`;

    const initLine = hasClaudeMd
      ? `<div class="feed-line"><span class="c-success">✔</span> Run /init to create a CLAUDE.md file with instructions for Claude</div>`
      : `<div class="feed-line">Run /init to create a CLAUDE.md file with instructions for Claude</div>`;

    elLogo.innerHTML =
      `<div class="logo-box">` +
        `<div class="logo-box-title"><span class="c-claude">Claude Code</span> <span class="dim">v${D.VERSION}</span></div>` +
        `<div class="logo-grid">` +
          `<div class="logo-left">` +
            `<div class="logo-welcome">Welcome back!</div>` +
            renderClawdHtml() +
            `<div class="logo-meta">` +
              `<div>${escHtml(modelDisplay)} · ${escHtml(billing)}</div>` +
              `<div>${escHtml(cwdLine)}</div>` +
            `</div>` +
          `</div>` +
          `<div class="logo-divider"></div>` +
          `<div class="logo-right">` +
            `<div>` +
              `<div class="feed-section-title">Tips for getting started</div>` +
              initLine +
              `<div class="feed-line dim-line">Type /help for commands, ! for bash, @ for files</div>` +
            `</div>` +
            `<div class="feed-sep"></div>` +
            `<div>` +
              `<div class="feed-section-title">Recent activity</div>` +
              recent +
            `</div>` +
          `</div>` +
        `</div>` +
      `</div>` +
      renderStartupNotice();
    bindClawdClick();
  }

  function renderStartupNotice() {
    if (state.info.realCliReady) {
      return `<div class="startup-notice"><strong>Live Claude Code bridge active</strong> · Backed by compiled <code>clew-code/dist/main.js</code> via <code>stream-json</code>${state.info.hasBaseUrl ? ' · custom <code>ANTHROPIC_BASE_URL</code>' : ''} · Run <code>/doctor</code> for build details</div>`;
    }
    const distNote = state.info.hasDist
      ? `<code>dist/main.js</code> compiled (${(state.info.distSizeBytes / 1048576).toFixed(1)} MB) & ready — set <code>ANTHROPIC_API_KEY</code> to switch from simulator to the real loop`
      : `Run <code>npm install &amp;&amp; npm run build</code> in <code>clew-code/</code> and set <code>ANTHROPIC_API_KEY</code> to enable the real loop`;
    return `<div class="startup-notice"><strong>Local simulator mode</strong> · ${distNote} · Real workspace tools active · Run <code>/doctor</code> for build status</div>`;
  }

  // ---------------------------------------------------------------------------
  // Terminal Markdown Renderer (XSS-safe)
  // ---------------------------------------------------------------------------
  function renderInlineMd(raw) {
    let s = escHtml(raw);
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    return s;
  }

  function renderMarkdown(md) {
    const lines = String(md || '').split(/\r?\n/);
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Fenced code block
      if (line.trim().startsWith('```')) {
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          buf.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        out.push(`<pre><code>${escHtml(buf.join('\n'))}</code></pre>`);
        continue;
      }

      // Headings
      const hm = line.match(/^(#{1,3})\s+(.*)$/);
      if (hm) {
        const lvl = hm[1].length;
        out.push(`<h${lvl}>${renderInlineMd(hm[2])}</h${lvl}>`);
        i++;
        continue;
      }

      // Blockquote
      if (line.startsWith('> ')) {
        const qbuf = [];
        while (i < lines.length && lines[i].startsWith('> ')) {
          qbuf.push(renderInlineMd(lines[i].slice(2)));
          i++;
        }
        out.push(`<blockquote>${qbuf.join('\n')}</blockquote>`);
        continue;
      }

      // Unordered list
      if (/^[-*]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
          items.push(`<li>${renderInlineMd(lines[i].replace(/^[-*]\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
          items.push(`<li>${renderInlineMd(lines[i].replace(/^\d+\.\s+/, ''))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Paragraph
      const pbuf = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].trim().startsWith('```') &&
        !/^(#{1,3})\s+/.test(lines[i]) &&
        !/^[-*]\s+/.test(lines[i]) &&
        !/^\d+\.\s+/.test(lines[i]) &&
        !lines[i].startsWith('> ')
      ) {
        pbuf.push(renderInlineMd(lines[i]));
        i++;
      }
      out.push(`<p>${pbuf.join('\n')}</p>`);
    }

    return `<div class="md">${out.join('')}</div>`;
  }

  // ---------------------------------------------------------------------------
  // Transcript Builders
  // ---------------------------------------------------------------------------
  function appendUser(text, isBash = false) {
    const div = document.createElement('div');
    div.className = 'entry-user' + (isBash ? ' bash-user' : '');
    div.innerHTML =
      `<span class="entry-user-glyph">${isBash ? '!&nbsp;' : '❯&nbsp;'}</span>` +
      `<span class="entry-user-text">${escHtml(text)}</span>`;
    elTranscript.appendChild(div);
    scrollBottom();
  }

  function appendAssistant(markdown) {
    state.lastResponseText = markdown;
    const div = document.createElement('div');
    div.className = 'entry-assistant';
    div.innerHTML =
      `<span class="entry-bullet">●</span>` +
      `<div class="entry-body">${renderMarkdown(markdown)}</div>`;
    elTranscript.appendChild(div);
    scrollBottom();
  }

  function appendHtml(html) {
    const div = document.createElement('div');
    div.innerHTML = html;
    elTranscript.appendChild(div);
    scrollBottom();
    return div;
  }

  function appendSystem(text, colorClass = '') {
    const div = document.createElement('div');
    div.className = 'entry-system' + (colorClass ? ` ${colorClass}` : '');
    div.textContent = text;
    elTranscript.appendChild(div);
    scrollBottom();
  }

  function appendToolBlock({ tool, args, summary, detail, status = 'ok', isBash = false }) {
    const block = document.createElement('div');
    block.className = 'tool-block';
    const bulletCls = status === 'err' ? 'err' : status === 'warn' ? 'warn' : isBash ? 'bash' : 'ok';
    const header = document.createElement('div');
    header.className = 'tool-header';
    header.title = detail ? 'Click to expand/collapse (or ctrl+o)' : '';
    header.innerHTML =
      `<span class="entry-bullet ${bulletCls}">●</span>` +
      `<span><span class="tool-name">${escHtml(tool)}</span>` +
      (args !== undefined ? `<span class="tool-args">(${escHtml(args)})</span>` : '') +
      `</span>`;

    const res = document.createElement('div');
    res.className = 'tool-result';
    res.innerHTML =
      `<span class="tool-result-arrow">⎿</span>` +
      `<span>${escHtml(summary)}</span>`;

    block.appendChild(header);
    block.appendChild(res);

    let detailEl = null;
    if (detail) {
      detailEl = document.createElement('pre');
      detailEl.className = 'tool-detail' + (isBash ? ' bash-detail' : '') + (state.verbose || isBash ? '' : ' hidden');
      detailEl.textContent = detail;
      block.appendChild(detailEl);
      header.addEventListener('click', () => {
        detailEl.classList.toggle('hidden');
        scrollBottom();
      });
    }
    elTranscript.appendChild(block);
    scrollBottom();
    return { block, detailEl };
  }

  function toggleAllToolDetails() {
    state.verbose = !state.verbose;
    elTranscript.querySelectorAll('.tool-detail:not(.bash-detail)').forEach((el) => {
      el.classList.toggle('hidden', !state.verbose);
    });
    savePrefs();
    renderFooter();
  }

  function renderDiffHtml(diffLines) {
    return `<div class="diff-box">` + diffLines.map((d) => {
      const cls = d.type === 'add' ? 'add' : d.type === 'del' ? 'del' : d.type === 'hunk' ? 'hunk' : '';
      const sig = d.type === 'add' ? '+' : d.type === 'del' ? '-' : ' ';
      return `<div class="diff-line ${cls}"><span class="diff-ln">${d.ln ?? ''}</span><span class="diff-sigil">${sig}</span><span>${escHtml(d.text)}</span></div>`;
    }).join('') + `</div>`;
  }

  function parseUnifiedDiff(raw) {
    const out = [];
    let ln = 0;
    for (const line of String(raw || '').split(/\r?\n/)) {
      if (line.startsWith('@@')) {
        const m = line.match(/\+(\d+)/);
        if (m) ln = Number(m[1]) - 1;
        out.push({ type: 'hunk', ln: '', text: line });
      } else if (line.startsWith('+') && !line.startsWith('+++')) {
        ln++;
        out.push({ type: 'add', ln, text: line.slice(1) });
      } else if (line.startsWith('-') && !line.startsWith('---')) {
        out.push({ type: 'del', ln: '', text: line.slice(1) });
      } else {
        if (!line.startsWith('diff ') && !line.startsWith('index ') && !line.startsWith('---') && !line.startsWith('+++')) ln++;
        out.push({ type: 'ctx', ln: line.startsWith('diff ') ? '' : ln, text: line });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------------------
  // Animated Spinner (exact frames & verbs from src/components/Spinner/)
  // ---------------------------------------------------------------------------
  function startSpinner() {
    state.isLoading = true;
    state.spinnerFrame = 0;
    state.spinnerStartedAt = Date.now();
    state.spinnerVerb = D.SPINNER_VERBS[Math.floor(Math.random() * D.SPINNER_VERBS.length)];
    renderFooter();
    updatePromptChrome();
    paintSpinner();
    clearInterval(state.spinnerTimer);
    state.spinnerTimer = setInterval(() => {
      state.spinnerFrame++;
      paintSpinner();
    }, 110);
  }

  function paintSpinner() {
    if (!state.isLoading) {
      elSpinner.innerHTML = '';
      return;
    }
    const elapsed = Math.floor((Date.now() - state.spinnerStartedAt) / 1000);
    const estTokens = Math.max(12, Math.floor((Date.now() - state.spinnerStartedAt) / 14));
    const glyph = state.reducedMotion ? '●' : D.SPINNER_FRAMES[state.spinnerFrame % D.SPINNER_FRAMES.length];
    const word = state.spinnerVerb + '…';
    const litIdx = state.reducedMotion ? -1 : (state.spinnerFrame % (word.length + 4)) - 2;
    const verbHtml = Array.from(word).map((ch, i) =>
      Math.abs(i - litIdx) <= 1 ? `<span class="spinner-char-lit">${escHtml(ch)}</span>` : escHtml(ch)
    ).join('');
    elSpinner.innerHTML =
      `<div class="spinner-row">` +
        `<span class="spinner-glyph">${escHtml(glyph)}</span>` +
        `<span class="spinner-verb">${verbHtml}</span>` +
        `<span class="spinner-meta">(${elapsed}s · ↑ ${estTokens} tokens · esc to interrupt)</span>` +
      `</div>`;
    scrollBottom();
  }

  function stopSpinner(showCompletion = true) {
    clearInterval(state.spinnerTimer);
    state.spinnerTimer = null;
    const elapsedMs = Date.now() - state.spinnerStartedAt;
    state.isLoading = false;
    elSpinner.innerHTML = '';
    if (showCompletion) {
      const verb = D.TURN_COMPLETION_VERBS[Math.floor(Math.random() * D.TURN_COMPLETION_VERBS.length)];
      const secs = Math.max(1, Math.round(elapsedMs / 1000));
      const div = document.createElement('div');
      div.className = 'turn-completion';
      div.textContent = `✻ ${verb} for ${secs}s`;
      elTranscript.appendChild(div);
    }
    updatePromptChrome();
    renderFooter();
    scrollBottom();
  }

  // ---------------------------------------------------------------------------
  // Inline Interactive Dialog Engine (PermissionDialog, Pickers, HelpV2)
  // ---------------------------------------------------------------------------
  function openDialog(cfg) {
    closeAutocomplete();
    state.showShortcuts = false;
    elShortcuts.classList.add('hidden');
    state.activeDialog = cfg;
    elInput.blur();
    elDialog.className = 'dialog-area' + (cfg.tone ? ` ${cfg.tone}` : '');
    elDialog.classList.remove('hidden');
    cfg.render(elDialog);
    scrollBottom();
  }

  function closeDialog() {
    state.activeDialog = null;
    elDialog.classList.add('hidden');
    elDialog.innerHTML = '';
    elInput.focus();
  }

  function openSelectDialog({ title, subtitle, tone, bodyHtml, options, initialIndex = 0, hint, onSelect, onCancel, onHighlight }) {
    let selected = Math.max(0, Math.min(options.length - 1, initialIndex));

    const draw = (root) => {
      root.innerHTML =
        `<div class="dialog-title${tone === 'claude' ? ' claude' : ''}"><span>${escHtml(title)}</span></div>` +
        (subtitle ? `<div class="dialog-subtitle">${escHtml(subtitle)}</div>` : '') +
        (bodyHtml ? `<div class="dialog-body">${bodyHtml}</div>` : '') +
        `<div class="dialog-options">` +
          options.map((opt, idx) =>
            `<div class="dialog-option${idx === selected ? ' selected' : ''}" data-idx="${idx}">` +
              `<span class="opt-pointer">❯</span>` +
              (opt.num !== false ? `<span class="opt-num">${idx + 1}.</span>` : '') +
              `<span class="opt-label">${escHtml(opt.label)}</span>` +
              (opt.active ? `<span class="opt-check">✔</span>` : '') +
              (opt.description ? `<span class="opt-desc">${escHtml(opt.description)}</span>` : '') +
            `</div>`
          ).join('') +
        `</div>` +
        `<div class="dialog-hint">${escHtml(hint || '↑/↓ to navigate · Enter to confirm · Esc to cancel')}</div>`;

      root.querySelectorAll('.dialog-option').forEach((el) => {
        el.addEventListener('click', () => {
          const i = Number(el.dataset.idx);
          selected = i;
          if (onHighlight) onHighlight(options[selected], selected);
          closeDialog();
          onSelect(options[selected], selected);
        });
      });
    };

    openDialog({
      tone,
      render: draw,
      onKey: (e) => {
        if (e.key === 'ArrowDown' || e.key === 'j') {
          e.preventDefault();
          selected = (selected + 1) % options.length;
          if (onHighlight) onHighlight(options[selected], selected);
          draw(elDialog);
        } else if (e.key === 'ArrowUp' || e.key === 'k') {
          e.preventDefault();
          selected = (selected - 1 + options.length) % options.length;
          if (onHighlight) onHighlight(options[selected], selected);
          draw(elDialog);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = options[selected];
          closeDialog();
          onSelect(chosen, selected);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeDialog();
          if (onCancel) onCancel();
        } else if (/^[1-9]$/.test(e.key)) {
          const idx = Number(e.key) - 1;
          if (idx < options.length) {
            e.preventDefault();
            const chosen = options[idx];
            closeDialog();
            onSelect(chosen, idx);
          }
        }
      },
    });
  }

  function askPermission(req) {
    return new Promise((resolve) => {
      if (state.mode === 'bypassPermissions') return resolve('allow');
      if (state.mode === 'acceptEdits' && (req.kind === 'write' || req.kind === 'edit')) return resolve('allow');
      const ruleKey = req.kind === 'bash' ? `Bash(${String(req.command || '').split(' ')[0]})` : 'Write(CLAUDE.md)';
      if (state.allowRules.includes(ruleKey)) return resolve('allow');

      let bodyHtml = '';
      if (req.kind === 'bash') {
        bodyHtml =
          `<div style="margin:6px 0"><span class="bold">${escHtml(req.command)}</span></div>` +
          (req.description ? `<div class="dim">${escHtml(req.description)}</div>` : '') +
          `<div style="margin-top:8px">Do you want to proceed?</div>`;
      } else {
        bodyHtml =
          `<div style="margin:4px 0"><span class="bold">${escHtml(req.filePath)}</span></div>` +
          (req.diff ? renderDiffHtml(req.diff.slice(0, 22)) : '') +
          (req.diff && req.diff.length > 22 ? `<div class="dim">… ${req.diff.length - 22} more lines</div>` : '') +
          `<div style="margin-top:8px">Do you want to ${req.exists ? 'overwrite' : 'create'} <span class="bold">${escHtml(req.filePath)}</span>?</div>`;
      }

      openSelectDialog({
        title: req.title || (req.kind === 'bash' ? 'Bash command' : 'Create file'),
        tone: 'permission',
        bodyHtml,
        options: [
          { value: 'allow', label: 'Yes' },
          { value: 'allow_always', label: `Yes, and don't ask again for ${ruleKey}` },
          { value: 'deny', label: 'No, and tell Claude what to do differently (esc)' },
        ],
        hint: 'Esc to cancel · 1/2/3 or Enter to select',
        onSelect: (opt) => {
          if (opt.value === 'allow_always') {
            if (!state.allowRules.includes(ruleKey)) state.allowRules.push(ruleKey);
            resolve('allow');
          } else {
            resolve(opt.value);
          }
        },
        onCancel: () => resolve('deny'),
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Built-in Dialogs (/help, /theme, /model, /config, /permissions, /effort)
  // ---------------------------------------------------------------------------
  function openHelpDialog() {
    let tab = 'general'; // 'general' | 'commands' | 'custom'
    let filter = '';

    const draw = (root) => {
      const tabs = [
        { id: 'general', label: 'General' },
        { id: 'commands', label: 'Commands' },
        { id: 'custom', label: 'Custom commands' },
      ];
      let content = '';
      if (tab === 'general') {
        content =
          `<div style="margin-bottom:8px">Claude understands your codebase, makes edits with your permission, and executes commands — right from your terminal.</div>` +
          `<div class="bold" style="margin-bottom:4px">Shortcuts</div>` +
          `<div class="shortcuts-menu" style="padding:0">` +
            shortcutCells().map((c) => `<div>${escHtml(c)}</div>`).join('') +
          `</div>`;
      } else if (tab === 'commands') {
        const list = D.SLASH_COMMANDS.filter((c) =>
          !filter || c.name.includes(filter.toLowerCase()) || c.description.toLowerCase().includes(filter.toLowerCase())
        );
        content =
          `<div class="help-cmd-list">` +
            list.map((c) =>
              `<div class="help-cmd-row" data-cmd="/${escHtml(c.name)}">` +
                `<span class="help-cmd-name">/${escHtml(c.name)}</span>` +
                `<span class="dim">${escHtml(c.description)}</span>` +
              `</div>`
            ).join('') +
          `</div>`;
      } else {
        content =
          `<div class="dim">No custom commands found in .claude/commands/ yet.</div>` +
          `<div class="dim" style="margin-top:6px">Create Markdown files in <code>.claude/commands/</code> to add project-specific slash commands.</div>`;
      }

      root.innerHTML =
        `<div class="dialog-title claude"><span>Claude Code v${D.VERSION}</span><span class="dim" style="font-weight:400;font-size:12px">Help</span></div>` +
        `<div class="help-tabs">` +
          tabs.map((t) => `<span class="help-tab${tab === t.id ? ' active' : ''}" data-tab="${t.id}">${t.label}</span>`).join('') +
        `</div>` +
        `<div class="dialog-body">${content}</div>` +
        `<div class="dialog-hint">←/→ or Tab to switch tabs · Click a command to run · Esc to close</div>`;

      root.querySelectorAll('.help-tab').forEach((el) => {
        el.addEventListener('click', () => {
          tab = el.dataset.tab;
          draw(elDialog);
        });
      });
      root.querySelectorAll('.help-cmd-row').forEach((el) => {
        el.addEventListener('click', () => {
          const cmd = el.dataset.cmd;
          closeDialog();
          submitInput(cmd);
        });
      });
    };

    openDialog({
      tone: 'claude',
      render: draw,
      onKey: (e) => {
        const order = ['general', 'commands', 'custom'];
        if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
        else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
          tab = order[(order.indexOf(tab) + 1) % order.length];
          draw(elDialog);
        } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
          e.preventDefault();
          tab = order[(order.indexOf(tab) - 1 + order.length) % order.length];
          draw(elDialog);
        }
      },
    });
  }

  function openThemePicker() {
    const prev = state.theme;
    const labels = {
      'dark': 'Dark mode',
      'light': 'Light mode',
      'light-daltonized': 'Light mode (colorblind-friendly)',
      'dark-daltonized': 'Dark mode (colorblind-friendly)',
      'light-ansi': 'Light mode (ANSI colors only)',
      'dark-ansi': 'Dark mode (ANSI colors only)',
    };
    const options = D.THEME_NAMES.map((name) => ({
      value: name,
      label: labels[name] || name,
      active: name === state.theme,
      description: name,
    }));
    openSelectDialog({
      title: 'Choose the text style that looks best with your terminal',
      subtitle: 'Live preview enabled as you move through options',
      tone: 'claude',
      options,
      initialIndex: Math.max(0, D.THEME_NAMES.indexOf(state.theme)),
      onHighlight: (opt) => applyTheme(opt.value),
      onSelect: (opt) => {
        applyTheme(opt.value);
        appendSystem(`Theme set to ${opt.value}`);
      },
      onCancel: () => {
        applyTheme(prev);
        appendSystem('Theme unchanged');
      },
    });
  }

  function openModelPicker() {
    openSelectDialog({
      title: 'Select model',
      subtitle: 'Switch between Claude models. Changes apply immediately for this session.',
      tone: 'claude',
      options: D.MODEL_OPTIONS.map((m) => ({
        value: m.value,
        label: m.label,
        active: m.value === state.model,
        description: m.description,
      })),
      initialIndex: Math.max(0, D.MODEL_OPTIONS.findIndex((m) => m.value === state.model)),
      onSelect: (opt) => {
        state.model = opt.value;
        savePrefs();
        renderLogo();
        renderFooter();
        appendSystem(`Set model to ${opt.label}`);
      },
      onCancel: () => appendSystem('Model unchanged'),
    });
  }

  function openEffortPicker() {
    openSelectDialog({
      title: 'Set effort level',
      subtitle: 'Adjust reasoning depth and speed',
      tone: 'claude',
      options: D.EFFORT_LEVELS.map((ef) => ({
        value: ef.id,
        label: `${ef.glyph} ${ef.label}`,
        active: ef.id === state.effort,
        description: ef.desc,
      })),
      initialIndex: Math.max(0, D.EFFORT_LEVELS.findIndex((e) => e.id === state.effort)),
      onSelect: (opt) => {
        state.effort = opt.value;
        savePrefs();
        renderFooter();
        appendSystem(`Effort level set to ${opt.value}`);
      },
    });
  }

  function openConfigDialog() {
    const items = () => [
      { key: 'theme', label: 'Theme', value: state.theme },
      { key: 'model', label: 'Model', value: getModelOption().label },
      { key: 'effort', label: 'Effort level', value: state.effort },
      { key: 'verbose', label: 'Verbose output (ctrl+o)', value: String(state.verbose) },
      { key: 'fastMode', label: 'Fast mode (alt+o)', value: String(state.fastMode) },
      { key: 'vimEnabled', label: 'Editor mode', value: state.vimEnabled ? 'vim' : 'normal' },
      { key: 'condensedLogo', label: 'Condensed header logo', value: String(state.condensedLogo) },
      { key: 'showBuddy', label: 'Buddy companion sprite', value: String(state.showBuddy) },
      { key: 'reducedMotion', label: 'Reduced motion', value: String(state.reducedMotion) },
    ];
    let selected = 0;
    const draw = (root) => {
      const list = items();
      root.innerHTML =
        `<div class="dialog-title claude"><span>Settings</span><span class="dim" style="font-weight:400;font-size:12px">/config</span></div>` +
        `<div class="dialog-options">` +
          list.map((it, idx) =>
            `<div class="dialog-option${idx === selected ? ' selected' : ''}" data-idx="${idx}">` +
              `<span class="opt-pointer">❯</span>` +
              `<span class="opt-label" style="min-width:28ch">${escHtml(it.label)}</span>` +
              `<span class="c-suggestion">${escHtml(it.value)}</span>` +
            `</div>`
          ).join('') +
        `</div>` +
        `<div class="dialog-hint">↑/↓ to navigate · Enter/Click to toggle or edit · Esc to close</div>`;
      root.querySelectorAll('.dialog-option').forEach((el) => {
        el.addEventListener('click', () => {
          selected = Number(el.dataset.idx);
          activate(list[selected].key);
        });
      });
    };
    const activate = (key) => {
      if (key === 'theme') return openThemePicker();
      if (key === 'model') return openModelPicker();
      if (key === 'effort') return openEffortPicker();
      if (key === 'verbose') toggleAllToolDetails();
      else if (key === 'fastMode') { state.fastMode = !state.fastMode; updatePromptChrome(); }
      else if (key === 'vimEnabled') { state.vimEnabled = !state.vimEnabled; state.vimMode = 'INSERT'; updatePromptChrome(); }
      else if (key === 'condensedLogo') { state.condensedLogo = !state.condensedLogo; renderLogo(); }
      else if (key === 'showBuddy') { state.showBuddy = !state.showBuddy; renderBuddyRow(); }
      else if (key === 'reducedMotion') { state.reducedMotion = !state.reducedMotion; }
      savePrefs();
      draw(elDialog);
    };
    openDialog({
      tone: 'claude',
      render: draw,
      onKey: (e) => {
        const list = items();
        if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); selected = (selected + 1) % list.length; draw(elDialog); }
        else if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); selected = (selected - 1 + list.length) % list.length; draw(elDialog); }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(list[selected].key); }
        else if (e.key === 'Escape') { e.preventDefault(); closeDialog(); }
      },
    });
  }

  function openPermissionsDialog() {
    openSelectDialog({
      title: 'Permissions',
      subtitle: `Current mode: ${D.PERMISSION_MODES[state.mode].title} · Allowed: ${state.allowRules.join(', ') || '(none)'}`,
      tone: 'permission',
      options: [
        { value: 'default', label: 'Default mode', active: state.mode === 'default', description: 'Ask before running edits or unapproved commands' },
        { value: 'acceptEdits', label: 'Accept edits', active: state.mode === 'acceptEdits', description: 'Auto-approve file edits' },
        { value: 'plan', label: 'Plan Mode', active: state.mode === 'plan', description: 'Read-only planning without editing files' },
        { value: 'bypassPermissions', label: 'Bypass Permissions', active: state.mode === 'bypassPermissions', description: 'Skip confirmation prompts' },
        { value: 'reset', label: 'Reset allow rules', description: 'Restore default Read, Glob, Grep' },
      ],
      onSelect: (opt) => {
        if (opt.value === 'reset') {
          state.allowRules = ['Read', 'Glob', 'Grep'];
          appendSystem('Permission allow rules reset to Read, Glob, Grep');
        } else {
          state.mode = opt.value;
          updatePromptChrome();
          appendSystem(`Permission mode set to ${D.PERMISSION_MODES[state.mode].title}`);
        }
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Slash Command Handlers
  // ---------------------------------------------------------------------------
  async function handleSlashCommand(raw) {
    const trimmed = raw.trim();
    const spaceIdx = trimmed.indexOf(' ');
    const cmd = (spaceIdx === -1 ? trimmed.slice(1) : trimmed.slice(1, spaceIdx)).toLowerCase();
    const arg = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

    appendUser(trimmed);

    switch (cmd) {
      case 'help':
        return openHelpDialog();

      case 'theme':
        if (arg && D.THEMES[arg]) {
          applyTheme(arg);
          return appendSystem(`Theme set to ${arg}`);
        }
        return openThemePicker();

      case 'model':
        if (arg) {
          const hit = D.MODEL_OPTIONS.find((m) => m.value.includes(arg.toLowerCase()) || m.label.toLowerCase().includes(arg.toLowerCase()));
          if (hit) {
            state.model = hit.value;
            savePrefs(); renderLogo(); renderFooter();
            return appendSystem(`Set model to ${hit.label}`);
          }
        }
        return openModelPicker();

      case 'effort':
        if (arg && D.EFFORT_LEVELS.some((e) => e.id === arg.toLowerCase())) {
          state.effort = arg.toLowerCase();
          savePrefs(); renderFooter();
          return appendSystem(`Effort level set to ${state.effort}`);
        }
        return openEffortPicker();

      case 'config':
      case 'settings':
        return openConfigDialog();

      case 'permissions':
        return openPermissionsDialog();

      case 'clear':
        elTranscript.innerHTML = '';
        state.messages = [];
        state.contextTokens.messages = 0;
        fetch('/api/chat/reset', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId: state.cliSessionId }),
        }).catch(() => {});
        renderFooter();
        appendSystem('Conversation cleared');
        return;

      case 'compact': {
        const before = state.contextTokens.messages;
        const after = Math.min(before, 850);
        state.contextTokens.messages = after;
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Compact summary</div>` +
            `<div class="dim">Compacted ${formatTokens(before)} → ${formatTokens(after)} message tokens${arg ? ` (instructions: "${escHtml(arg)}")` : ''}.</div>` +
            `<div style="margin-top:4px">Preserved: active repository context (<code>${escHtml(state.info.workspaceRoot)}</code>), build diagnostics, and current session preferences.</div>` +
          `</div>`
        );
        renderFooter();
        return;
      }

      case 'context': {
        const max = getMaxContext();
        const c = state.contextTokens;
        const used = getUsedTokens();
        const free = Math.max(0, max - used - c.autocompactBuffer);
        const pct = ((used / max) * 100).toFixed(1);
        const totalCells = 100; // 10 rows x 10 cols
        const cats = [
          { name: 'System prompt', tokens: c.systemPrompt, color: 'var(--promptBorder)', glyph: '⛁' },
          { name: 'System tools', tokens: c.systemTools, color: 'var(--inactive)', glyph: '⛁' },
          { name: 'MCP tools', tokens: c.mcpTools, color: 'var(--cyan_FOR_SUBAGENTS_ONLY)', glyph: '⛁' },
          { name: 'Memory files', tokens: c.memoryFiles, color: 'var(--claude)', glyph: '⛁' },
          { name: 'Messages', tokens: c.messages, color: 'var(--autoAccept)', glyph: '⛁' },
          { name: 'Autocompact buffer', tokens: c.autocompactBuffer, color: 'var(--subtle)', glyph: '⛝' },
        ];
        const cells = [];
        for (const cat of cats) {
          const count = Math.round((cat.tokens / max) * totalCells);
          for (let i = 0; i < count && cells.length < totalCells; i++) {
            cells.push(`<span style="color:${cat.color}">${cat.glyph}</span>`);
          }
        }
        while (cells.length < totalCells) {
          cells.push(`<span style="color:var(--subtle)">⛶</span>`);
        }
        const rows = [];
        for (let r = 0; r < 10; r++) rows.push(cells.slice(r * 10, r * 10 + 10).join(' '));
        const legend = cats.filter((x) => x.tokens > 0).map((x) =>
          `<div><span style="color:${x.color}">${x.glyph}</span> ${escHtml(x.name)}: <span class="dim">${formatTokens(x.tokens)} tokens (${((x.tokens / max) * 100).toFixed(1)}%)</span></div>`
        ).join('') + `<div><span class="dim">⛶</span> Free space: <span class="dim">${formatTokens(free)} (${((free / max) * 100).toFixed(1)}%)</span></div>`;
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Context Usage</div>` +
            `<div class="dim" style="margin-bottom:8px">${escHtml(getModelOption().label)} · ${formatTokens(used)}/${formatTokens(max)} tokens (${pct}%)</div>` +
            `<div class="ctx-layout">` +
              `<div class="ctx-grid">${rows.join('\n')}</div>` +
              `<div class="ctx-legend">${legend}</div>` +
            `</div>` +
          `</div>`
        );
        return;
      }

      case 'cost':
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Session cost</div>` +
            `<div>Total cost:            <span class="c-success">$${state.totalCostUsd.toFixed(4)}</span> <span class="dim">(${state.info.realCliReady ? 'dist/main.js' : 'local simulator'})</span></div>` +
            `<div>Total duration (wall): ${formatDuration(Date.now() - state.sessionStart)}</div>` +
            `<div>Input tokens:          ${state.totalInTokens.toLocaleString()}</div>` +
            `<div>Output tokens:         ${state.totalOutTokens.toLocaleString()}</div>` +
            `<div>Messages:              ${state.messages.length}</div>` +
          `</div>`
        );
        return;

      case 'status': {
        await refreshInfo();
        const i = state.info;
        appendHtml(
          `<div class="ink-panel claude">` +
            `<div class="ink-panel-title">Status</div>` +
            `<div>Version:           v${D.VERSION} <span class="dim">(interactive web CLI mirror)</span></div>` +
            `<div>Engine:            ${i.realCliReady ? '<span class="c-success">clew-code/dist/main.js (stream-json)</span>' : '<span class="c-warning">local-simulator</span>'}</div>` +
            `<div>Session name:      ${escHtml(state.sessionName || '(unnamed)')}</div>` +
            `<div>cwd:               ${escHtml(i.workspaceRoot)}</div>` +
            `<div>Git branch:        ${escHtml(i.gitBranch)}</div>` +
            `<div>Model:             ${escHtml(getModelOption().label)} (${escHtml(state.effort)} effort)</div>` +
            `<div>Permission mode:   ${escHtml(D.PERMISSION_MODES[state.mode].title)}</div>` +
            `<div>API connectivity:  ${i.hasApiKey ? `<span class="c-success">Credentials detected${i.hasBaseUrl ? ' (custom base URL)' : ''}</span>` : '<span class="c-warning">Local simulator (no ANTHROPIC_API_KEY)</span>'}</div>` +
            `<div>Source index:      ${i.srcFileCount} files in clew-code/src/</div>` +
            `<div>CLAUDE.md:         ${i.hasClaudeMd ? '<span class="c-success">present</span>' : '<span class="dim">not created (run /init)</span>'}</div>` +
          `</div>`
        );
        return;
      }

      case 'doctor': {
        await refreshInfo();
        const i = state.info;
        const ok = '<span class="c-success">✓</span>';
        const warn = '<span class="c-warning">!</span>';
        const fail = '<span class="c-error">✗</span>';
        const distMb = i.distSizeBytes ? `${(i.distSizeBytes / 1048576).toFixed(1)} MB` : '0 MB';
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Diagnostics (/doctor)</div>` +
            `<div>${ok} Node.js runtime: ${escHtml(i.nodeVersion)} (${escHtml(i.platform)})</div>` +
            `<div>${i.hasZip ? ok : warn} Archive present: claude-code-main.zip</div>` +
            `<div>${i.hasUnzipped ? ok : fail} Unzipped tree: clew-code/ (${i.srcFileCount} JS/TS source files, src/ unmodified)</div>` +
            `<div>${i.hasPackageJson ? ok : fail} clew-code/package.json: ${i.hasPackageJson ? 'found (esbuild build harness)' : 'MISSING → npm install fails with ENOENT'}</div>` +
            `<div>${i.hasTsconfig ? ok : fail} clew-code/tsconfig.json: ${i.hasTsconfig ? 'found' : 'MISSING → npm run build cannot run'}</div>` +
            `<div>${i.hasBuildHarness ? ok : warn} clew-code/build.mjs: ${i.hasBuildHarness ? 'found (stubs bun:bundle, telemetry, @ant/*)' : 'missing'}</div>` +
            `<div>${i.hasDist ? ok : fail} clew-code/dist/main.js: ${i.hasDist ? `compiled (${distMb})` : 'MISSING → run npm install && npm run build'}</div>` +
            `<div>${warn} Bun-specific imports in src/: ${i.bunBundleCount} (bun:bundle / bun:ffi, stubbed at build time)</div>` +
            `<div>${warn} Compile-time defines in src/: ${i.macroCount} MACRO.* references (inlined at build time)</div>` +
            `<div>${warn} Private / native addons in src/: ${i.antPackages.length} (${escHtml(i.antPackages.slice(0, 4).join(', '))}${i.antPackages.length > 4 ? ', …' : ''})</div>` +
            `<div>${i.hasApiKey ? ok : warn} Credentials: ${i.hasApiKey ? `configured${i.hasBaseUrl ? ' (ANTHROPIC_BASE_URL set)' : ''} → active engine: ${escHtml(i.engine)}` : 'not set (running in local simulator mode)'}</div>` +
          `</div>`
        );
        return;
      }

      case 'buddy': {
        const sub = arg.toLowerCase();
        if (sub === 'pet') {
          state.showBuddy = true;
          petBuddy();
          return appendSystem('You pet your companion! ♥');
        }
        if (sub === 'hide' || sub === 'off') {
          state.showBuddy = false;
          savePrefs(); renderBuddyRow();
          return appendSystem('Buddy sprite hidden (/buddy show to restore)');
        }
        if (sub === 'show' || sub === 'on') {
          state.showBuddy = true;
          savePrefs(); renderBuddyRow();
          return appendSystem('Buddy sprite shown');
        }
        if (sub === 'reroll') {
          state.buddySeed = 'roll-' + Math.random().toString(36).slice(2, 10);
          state.buddyName = '';
          state.showBuddy = true;
          savePrefs(); renderBuddyRow();
        } else if (sub.startsWith('seed ')) {
          state.buddySeed = arg.slice(5).trim() || 'clew-user-default';
          state.buddyName = '';
          state.showBuddy = true;
          savePrefs(); renderBuddyRow();
        } else if (sub.startsWith('rename ')) {
          state.buddyName = arg.slice(7).trim();
          savePrefs(); renderBuddyRow();
        }
        const b = rollBuddy(state.buddySeed);
        const stars = D.BUDDY.RARITY_STARS[b.rarity];
        const sprite = renderBuddySprite(b, 0, false).join('\n');
        const statsHtml = D.BUDDY.STAT_NAMES.map((st) => {
          const val = b.stats[st];
          const bars = '█'.repeat(Math.round(val / 10)) + '░'.repeat(10 - Math.round(val / 10));
          return `<div>${st.padEnd(10, ' ')} <span class="c-claude">${bars}</span> ${String(val).padStart(3, ' ')}</div>`;
        }).join('');
        appendHtml(
          `<div class="ink-panel claude">` +
            `<div class="ink-panel-title">${escHtml(b.name)} — ${escHtml(b.species)}${b.shiny ? ' ✨ SHINY' : ''} <span class="dim">${escHtml(stars)} ${escHtml(b.rarity)}</span></div>` +
            `<div style="display:flex;gap:24px;flex-wrap:wrap;align-items:center">` +
              `<pre style="margin:0;color:var(--${b.shiny ? 'warning' : 'claude'});line-height:1.1">${escHtml(sprite)}</pre>` +
              `<div style="font-size:12px;white-space:pre">${statsHtml}</div>` +
            `</div>` +
            `<div class="dim" style="margin-top:8px;font-size:12px">seed: ${escHtml(state.buddySeed)} · eye: ${escHtml(b.eye)} · hat: ${escHtml(b.hat)} · salt: ${D.BUDDY.SALT}</div>` +
            `<div class="dim" style="font-size:12px">Try: /buddy pet · /buddy reroll · /buddy seed &lt;text&gt; · /buddy rename &lt;name&gt; · /buddy hide</div>` +
          `</div>`
        );
        return;
      }

      case 'diff': {
        const res = await fetch('/api/git').then((r) => r.json());
        const diffHtml = res.diff.trim()
          ? renderDiffHtml(parseUnifiedDiff(res.diff).slice(0, 140))
          : `<div class="dim">No uncommitted tracked diffs (untracked files shown below).</div>`;
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Git diff &amp; status</div>` +
            `<pre style="margin:0 0 6px;font-size:12px;color:var(--inactive)">${escHtml(res.status.trim())}</pre>` +
            diffHtml +
          `</div>`
        );
        return;
      }

      case 'init': {
        const data = await fetch('/api/init').then((r) => r.json());
        const lines = data.content.split(/\r?\n/).map((line, i) => ({ type: 'add', ln: i + 1, text: line }));
        const decision = await askPermission({
          kind: 'write',
          title: data.exists ? 'Overwrite file' : 'Create file',
          filePath: data.path,
          exists: data.exists,
          diff: lines,
        });
        if (decision === 'deny') {
          appendToolBlock({ tool: 'Write', args: 'CLAUDE.md', summary: 'User rejected write', status: 'warn' });
          return;
        }
        const wr = await fetch('/api/tool/write', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: 'CLAUDE.md', content: data.content }),
        }).then((r) => r.json());
        if (wr.error) {
          return appendToolBlock({ tool: 'Write', args: 'CLAUDE.md', summary: wr.error, status: 'err' });
        }
        state.info.hasClaudeMd = true;
        state.contextTokens.memoryFiles = Math.round(wr.bytes / 4);
        renderLogo();
        appendToolBlock({ tool: 'Write', args: 'CLAUDE.md', summary: `Wrote ${wr.bytes} bytes`, detail: data.content, status: 'ok' });
        appendAssistant('Created `CLAUDE.md` with repository layout, build status findings, and `cli-web` instructions.');
        return;
      }

      case 'fast':
        state.fastMode = !state.fastMode;
        updatePromptChrome();
        return appendSystem(`Fast mode ${state.fastMode ? 'enabled (↯)' : 'disabled'}`);

      case 'vim':
        state.vimEnabled = !state.vimEnabled;
        state.vimMode = state.vimEnabled ? 'NORMAL' : 'INSERT';
        state.vimPending = '';
        updatePromptChrome();
        return appendSystem(`Vim editor mode ${state.vimEnabled ? 'enabled (press i to insert, Esc for normal)' : 'disabled'}`);

      case 'plan':
        state.mode = state.mode === 'plan' ? 'default' : 'plan';
        updatePromptChrome();
        return appendSystem(state.mode === 'plan' ? '⏸ Plan mode enabled. Read-only exploration active.' : 'Exited plan mode.');

      case 'todos':
      case 'tasks':
        state.showTodos = !state.showTodos;
        renderTodos();
        return appendSystem(`Todos panel ${state.showTodos ? 'shown' : 'hidden'} (ctrl+t to toggle)`);

      case 'color': {
        const valid = ['claude', 'permission', 'autoAccept', 'planMode', 'bashBorder', 'success', 'warning', 'error', 'default'];
        if (!arg || !valid.includes(arg)) {
          return appendSystem(`Usage: /color <${valid.join('|')}>`);
        }
        state.promptColorOverride = arg === 'default' ? null : arg;
        updatePromptChrome();
        return appendSystem(`Prompt bar color set to ${arg}`);
      }

      case 'rename':
        state.sessionName = arg || '';
        return appendSystem(state.sessionName ? `Session renamed to "${state.sessionName}"` : 'Session name cleared');

      case 'tag':
        if (!arg) return appendSystem(`Tags: ${state.sessionTags.join(', ') || '(none)'}`);
        if (state.sessionTags.includes(arg)) {
          state.sessionTags = state.sessionTags.filter((t) => t !== arg);
          return appendSystem(`Removed tag "${arg}"`);
        }
        state.sessionTags.push(arg);
        return appendSystem(`Added tag "${arg}"`);

      case 'version':
        return appendSystem(`Claude Code v${D.VERSION} (local web CLI simulator · Node ${state.info.nodeVersion})`);

      case 'copy':
        if (!state.lastResponseText) return appendSystem('Nothing to copy yet.');
        try {
          await navigator.clipboard.writeText(state.lastResponseText);
          return appendSystem('Copied last response to clipboard.');
        } catch {
          return appendSystem('Clipboard unavailable in this browser context.');
        }

      case 'export': {
        const md = state.messages.map((m) => `## ${m.role === 'user' ? 'User' : 'Claude'}\n\n${m.text}`).join('\n\n---\n\n') || '# Empty session';
        const blob = new Blob([md], { type: 'text/markdown' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `claude-session-${Date.now()}.md`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        return appendSystem('Exported conversation to Markdown file.');
      }

      case 'files': {
        await refreshFiles();
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Workspace files (${state.info.totalFiles} indexed)</div>` +
            `<pre style="margin:0;font-size:12px;max-height:180px;overflow:auto">${escHtml(state.filesCache.slice(0, 40).join('\n'))}</pre>` +
          `</div>`
        );
        return;
      }

      case 'memory': {
        const files = await fetch('/api/tool/glob', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pattern: '*CLAUDE*' }),
        }).then((r) => r.json());
        return appendAssistant(
          `**Memory files:** ${files.files.length ? files.files.map((f) => `\`${f}\``).join(', ') : 'none yet — run `/init` to create `CLAUDE.md`'}\n\n` +
          `Claude Code's autoDream memory service lives in \`clew-code/src/services/autoDream/\`.`
        );
      }

      case 'agents':
        return appendAssistant('**Available agent presets (simulated):**\n- `general-purpose` — multi-step codebase exploration & edits\n- `Explore` — fast read-only search (`Glob`, `Grep`, `Read`)\n- `Plan` — architecture planning without file writes');

      case 'skills':
        return appendAssistant('**Skills:** None installed in `.claude/skills/`. Bundled source skills can be explored under `clew-code/src/skills/`.');

      case 'mcp':
        return appendAssistant('**MCP Servers:** No active MCP servers connected in this local simulator session.');

      case 'hooks':
        return appendAssistant('**Hooks:** No user hooks configured. See `clew-code/src/hooks/` for event hook definitions.');

      case 'plugin':
      case 'plugins':
        return appendAssistant('**Plugins:** Built-in plugin loader lives in `clew-code/src/plugins/`. No external plugins loaded.');

      case 'stats':
      case 'usage':
        return appendAssistant(
          `**Session stats:** ${state.messages.length} messages · ${formatDuration(Date.now() - state.sessionStart)} elapsed · ` +
          `${state.totalInTokens.toLocaleString()} in / ${state.totalOutTokens.toLocaleString()} out tokens · ` +
          `mode: \`${state.mode}\``
        );

      case 'release-notes':
        return appendAssistant(
          `**Claude Code v${D.VERSION} (local mirror snapshot):**\n` +
          `- Extracted exact Ink theme palettes (6 themes)\n` +
          `- Extracted 187 spinner verbs & 8 turn completion verbs\n` +
          `- Included full Buddy companion PRNG with all 18 species & 8 hats\n` +
          `- Connected live read/grep/glob/bash/git tools to \`/home/user/clew\``
        );

      case 'welcome':
        appendHtml(
          `<div class="welcome-v2"><span class="c-claude">Welcome to Claude Code</span> <span class="dim">v${D.VERSION}</span>\n` +
          `…………………………………………………………………………\n` +
          `     *                                       █████▓▓░     \n` +
          `                                 *         ███▓░     ░░   \n` +
          `            ░░░░░░                        ███▓░           \n` +
          `    ░░░   ░░░░░░░░░░                      ███▓░           \n` +
          `   ░░░░░░░░░░░░░░░░░░░    <span class="bold">*</span>                ███▓░░      ▓   \n` +
          `                                             ░▓▓███▓▓░    \n` +
          `<span class="dim"> *                                 ░░░░                   </span>\n` +
          `<span class="dim">                                 ░░░░░░░░                 </span>\n` +
          `<span class="dim">                               ░░░░░░░░░░░░░░░░           </span>\n` +
          `      <span class="clawd-body"> █████████ </span>                                       <span class="dim">*</span> \n` +
          `      <span class="clawd-body">██▄█████▄██</span>                        <span class="bold">*</span>                \n` +
          `      <span class="clawd-body"> █████████ </span>     *                                   \n` +
          `………<span class="clawd-body">█ █   █ █</span>………………………………………………………</div>`
        );
        return;

      case 'btw':
        if (!arg) return appendSystem('Usage: /btw <quick side question>');
        return appendAssistant(`_(side note — not added to main context)_ You asked: **${arg}**\n\nThis simulator is grounded in \`/home/user/clew\`. Ask in the main prompt to inspect files directly.`);

      case 'review': {
        const res = await fetch('/api/git').then((r) => r.json());
        return appendAssistant(
          `**Working tree review (\`${state.info.gitBranch}\`):**\n\n` +
          '```\n' + (res.status.trim() || 'clean') + '\n```\n' +
          (res.diff.trim() ? 'Found uncommitted diff changes — run `/diff` to view.' : 'No uncommitted changes to tracked files.')
        );
      }

      case 'login':
      case 'logout':
        return appendSystem('Authentication is disabled in local simulator mode (no ANTHROPIC_API_KEY configured).');

      case 'exit':
      case 'quit':
        state.exited = true;
        appendHtml(
          `<div class="ink-panel">` +
            `<div class="ink-panel-title">Goodbye!</div>` +
            `<div class="dim">Total cost: $${state.totalCostUsd.toFixed(4)} · Duration: ${formatDuration(Date.now() - state.sessionStart)}</div>` +
            `<div style="margin-top:6px">Resume this session with: <code>claude --resume clew-local</code></div>` +
            `<div style="margin-top:8px"><button class="chrome-btn" style="width:auto;padding:0 10px" id="btn-resume-now">Start new session</button></div>` +
          `</div>`
        );
        const btn = document.getElementById('btn-resume-now');
        if (btn) btn.addEventListener('click', () => { state.exited = false; elInput.focus(); });
        return;

      default: {
        const known = D.SLASH_COMMANDS.find((c) => c.name === cmd);
        if (known) {
          return appendSystem(`/${known.name} — ${known.description} (stubbed in local simulator mode)`);
        }
        return appendSystem(`Unknown command: /${cmd}. Type /help for available commands.`, 'c-error');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Bash Mode (!command) & Normal Chat Turns
  // ---------------------------------------------------------------------------
  async function runBashMode(command) {
    appendUser(command, true);
    if (!command.trim()) return;
    startSpinner();
    try {
      const res = await fetch('/api/tool/bash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command }),
      }).then((r) => r.json());
      stopSpinner(false);
      const out = ((res.stdout || '') + (res.stderr ? (res.stdout ? '\n' : '') + res.stderr : '')).trim() || '(no output)';
      const summary = res.timedOut
        ? 'Timed out after 10s'
        : res.exitCode === 0
          ? `${out.split('\n').length} line${out.split('\n').length === 1 ? '' : 's'}`
          : `Exited with code ${res.exitCode}`;
      appendToolBlock({
        tool: 'Bash',
        args: command,
        summary,
        detail: out,
        status: res.exitCode === 0 && !res.timedOut ? 'ok' : 'err',
        isBash: true,
      });
      const tok = Math.ceil((command.length + out.length) / 4);
      state.contextTokens.messages += tok;
      state.totalInTokens += Math.ceil(command.length / 4);
      state.totalOutTokens += Math.ceil(out.length / 4);
      renderFooter();
    } catch (err) {
      stopSpinner(false);
      appendToolBlock({ tool: 'Bash', args: command, summary: String(err.message || err), status: 'err', isBash: true });
    }
  }

  async function runChatTurn(prompt) {
    appendUser(prompt);
    state.messages.push({ role: 'user', text: prompt });
    state.submitCount++;
    startSpinner();

    let cancelled = false;
    const controller = new AbortController();
    state.abortCurrentTurn = () => {
      cancelled = true;
      controller.abort();
      stopSpinner(false);
      appendSystem('Interrupted · What should Claude do instead?', 'c-error');
    };

    try {
      const planPromise = fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          prompt,
          mode: state.mode,
          model: state.model,
          sessionId: state.cliSessionId,
        }),
      }).then((r) => r.json());

      // Let the authentic spinner run briefly so users see shimmer + spinner verbs
      const minWait = state.info.realCliReady ? 0 : (state.fastMode ? 380 : 760);
      const [plan] = await Promise.all([planPromise, minWait ? new Promise((r) => setTimeout(r, minWait)) : Promise.resolve()]);
      if (cancelled) return;
      if (plan.error) {
        stopSpinner(false);
        state.abortCurrentTurn = null;
        return appendSystem(`Error (${plan.engine || 'cli'}): ${plan.error}`, 'c-error');
      }

      const steps = Array.isArray(plan.steps) ? plan.steps : [];
      for (const step of steps) {
        if (cancelled) return;
        if (step.type === 'tool') {
          appendToolBlock(step);
          await new Promise((r) => setTimeout(r, state.fastMode ? 120 : 220));
        } else if (step.type === 'permission') {
          stopSpinner(false);
          const decision = await askPermission(step);
          if (decision === 'deny') {
            appendToolBlock({
              tool: step.kind === 'bash' ? 'Bash' : 'Write',
              args: step.command || step.filePath,
              summary: 'User rejected permission',
              status: 'warn',
            });
            state.abortCurrentTurn = null;
            return appendSystem('Cancelled by user.');
          }
          startSpinner();
          if (step.kind === 'write') {
            const wr = await fetch('/api/tool/write', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ path: step.filePath, content: step.content }),
            }).then((r) => r.json());
            state.info.hasClaudeMd = true;
            renderLogo();
            appendToolBlock({ tool: 'Write', args: step.filePath, summary: `Wrote ${wr.bytes || 0} bytes`, status: wr.error ? 'err' : 'ok' });
          } else if (step.kind === 'bash') {
            const br = await fetch('/api/tool/bash', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ command: step.command }),
            }).then((r) => r.json());
            appendToolBlock({
              tool: 'Bash',
              args: step.command,
              summary: br.exitCode === 0 ? (br.stdout.trim() || 'ok') : `Exit ${br.exitCode}`,
              detail: br.stdout || br.stderr,
              status: br.exitCode === 0 ? 'ok' : 'err',
              isBash: true,
            });
          }
        }
      }

      if (cancelled) return;
      stopSpinner(true);
      state.abortCurrentTurn = null;
      const response = plan.response || '';
      appendAssistant(response);
      state.messages.push({ role: 'assistant', text: response });

      if (plan.engine === 'claude-code-dist' && plan.usage) {
        const inTok = Number(plan.usage.input_tokens || 0);
        const outTok = Number(plan.usage.output_tokens || 0);
        state.totalInTokens += inTok;
        state.totalOutTokens += outTok;
        state.contextTokens.messages += inTok + outTok;
        state.totalCostUsd += Number(plan.totalCostUsd || 0);
      } else {
        const inTok = Math.max(20, Math.ceil(prompt.length / 4) + 180);
        const outTok = Math.max(15, Math.ceil(response.length / 4));
        state.totalInTokens += inTok;
        state.totalOutTokens += outTok;
        state.contextTokens.messages += inTok + outTok;
        state.totalCostUsd += (inTok * 5 + outTok * 25) / 1e6;
      }
      renderFooter();
    } catch (err) {
      if (!cancelled) {
        stopSpinner(false);
        state.abortCurrentTurn = null;
        appendSystem(`Error: ${err.message || err}`, 'c-error');
      }
    }
  }

  function submitInput(override) {
    const raw = override !== undefined ? override : elInput.value;
    const text = raw.trim();
    if (!text) return;
    if (override === undefined) {
      elInput.value = '';
      autoResizeInput();
    }
    closeAutocomplete();
    state.showShortcuts = false;
    elShortcuts.classList.add('hidden');
    state.historyIdx = -1;
    state.draftBeforeHistory = '';
    if (state.history[0] !== text) state.history.unshift(text);
    state.history = state.history.slice(0, 100);
    state.ctrlCPending = false;
    state.escPending = false;
    updatePromptChrome();

    if (text.startsWith('!')) {
      runBashMode(text.slice(1).trim());
    } else if (text.startsWith('/')) {
      handleSlashCommand(text);
    } else {
      runChatTurn(text);
    }
  }

  // ---------------------------------------------------------------------------
  // Autocomplete (/ commands and @ file paths)
  // ---------------------------------------------------------------------------
  function closeAutocomplete() {
    state.ac.open = false;
    elAc.classList.add('hidden');
    elAc.innerHTML = '';
  }

  async function updateAutocomplete() {
    if (state.activeDialog || state.isLoading) return closeAutocomplete();
    const val = elInput.value;
    const caret = elInput.selectionStart || 0;
    const before = val.slice(0, caret);

    // Slash command at start
    if (/^\/[^\s]*$/.test(before)) {
      const q = before.slice(1).toLowerCase();
      const items = D.SLASH_COMMANDS
        .filter((c) => c.name.startsWith(q) || c.name.includes(q))
        .sort((a, b) => (a.name.startsWith(q) ? 0 : 1) - (b.name.startsWith(q) ? 0 : 1))
        .slice(0, 10)
        .map((c) => ({ name: '/' + c.name, desc: c.description, insert: '/' + c.name }));
      if (!items.length) return closeAutocomplete();
      state.ac = { open: true, kind: 'slash', items, selected: 0, tokenStart: 0 };
      return drawAutocomplete();
    }

    // @ file mention
    const atMatch = before.match(/(?:^|\s)(@[^\s]*)$/);
    if (atMatch) {
      const q = atMatch[1].slice(1);
      const tokenStart = before.length - atMatch[1].length;
      try {
        const res = await fetch('/api/files?q=' + encodeURIComponent(q)).then((r) => r.json());
        const items = (res.files || []).slice(0, 10).map((f) => ({
          name: f,
          desc: 'workspace file',
          insert: f,
        }));
        if (!items.length) return closeAutocomplete();
        state.ac = { open: true, kind: 'file', items, selected: 0, tokenStart };
        return drawAutocomplete();
      } catch {
        return closeAutocomplete();
      }
    }

    closeAutocomplete();
  }

  function drawAutocomplete() {
    elAc.classList.remove('hidden');
    elAc.innerHTML = state.ac.items.map((it, idx) =>
      `<div class="ac-item${idx === state.ac.selected ? ' selected' : ''}" data-idx="${idx}" role="option">` +
        `<span class="ac-name">${escHtml(it.name)}</span>` +
        `<span class="ac-desc">${escHtml(it.desc)}</span>` +
      `</div>`
    ).join('');
    elAc.querySelectorAll('.ac-item').forEach((el) => {
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        state.ac.selected = Number(el.dataset.idx);
        acceptAutocomplete(state.ac.kind === 'slash');
      });
    });
  }

  function acceptAutocomplete(execute = false) {
    const item = state.ac.items[state.ac.selected];
    if (!item) return;
    if (state.ac.kind === 'slash') {
      elInput.value = item.insert + (execute ? '' : ' ');
      closeAutocomplete();
      autoResizeInput();
      updatePromptChrome();
      if (execute) submitInput();
    } else {
      const before = elInput.value.slice(0, state.ac.tokenStart);
      const after = elInput.value.slice(elInput.selectionStart || 0);
      elInput.value = before + item.insert + ' ' + after;
      const pos = before.length + item.insert.length + 1;
      elInput.setSelectionRange(pos, pos);
      closeAutocomplete();
      autoResizeInput();
      updatePromptChrome();
    }
  }

  // ---------------------------------------------------------------------------
  // Footer, Shortcuts Menu & Todos Panel
  // ---------------------------------------------------------------------------
  function shortcutCells() {
    return [
      '! for bash mode',
      '/ for commands',
      '@ for file paths',
      'double tap esc to clear',
      'shift + tab to cycle modes',
      'alt + p to switch model',
      'alt + o for fast mode',
      'ctrl + o for verbose output',
      'ctrl + t to show todos',
      'ctrl + s to stash prompt',
      'ctrl + r to search history',
      'ctrl + l to clear screen',
    ];
  }

  function renderShortcuts() {
    elShortcuts.classList.toggle('hidden', !state.showShortcuts);
    if (state.showShortcuts) {
      elShortcuts.innerHTML = shortcutCells().map((c) => `<div>${escHtml(c)}</div>`).join('');
    }
  }

  function renderTodos() {
    elTodos.classList.toggle('hidden', !state.showTodos);
    if (!state.showTodos) return;
    elTodos.innerHTML =
      `<div class="bold c-claude" style="margin-bottom:3px">Todos <span class="dim" style="font-weight:400">(ctrl+t to hide)</span></div>` +
      state.todos.map((t) => {
        const icon = t.status === 'done' ? '<span class="c-success">☑</span>' : t.status === 'in_progress' ? '<span class="c-warning">◐</span>' : '<span class="dim">☐</span>';
        return `<div>${icon} <span class="${t.status === 'done' ? 'dim' : ''}">${escHtml(t.text)}</span></div>`;
      }).join('');
  }

  function renderFooter() {
    const isBash = elInput.value.startsWith('!');
    const left = [];
    if (state.ctrlCPending) {
      left.push('<span class="c-warning">Press Ctrl-C again to exit</span>');
    } else if (state.escPending) {
      left.push('<span class="dim">Press Esc again to clear input</span>');
    } else if (state.isLoading) {
      left.push('<span class="dim">esc to interrupt</span>');
    } else if (isBash) {
      left.push('<span class="c-bashBorder">! for bash mode</span>');
    } else {
      if (state.mode !== 'default') {
        const m = D.PERMISSION_MODES[state.mode];
        left.push(
          `<span class="c-${m.color}">${escHtml(m.symbol)} ${escHtml(m.title.toLowerCase())} on</span>` +
          `<span class="dim"> (shift+tab to cycle)</span>`
        );
      } else {
        left.push('<span class="dim">? for shortcuts</span>');
      }
      if (state.vimEnabled) {
        left.push(`<span class="vim-badge">-- ${state.vimMode} --</span>`);
      }
    }
    elFooterLeft.innerHTML = left.join(' <span class="dim">·</span> ');

    const right = [];
    const max = getMaxContext();
    const pct = Math.round((getUsedTokens() / max) * 100);
    const ef = getEffortOption();
    right.push(`<span class="dim">${escHtml(ef.glyph)} ${escHtml(ef.label)}</span>`);
    if (state.fastMode) right.push('<span class="c-fastMode">↯ fast</span>');
    if (state.verbose) right.push('<span class="c-suggestion">verbose</span>');
    right.push(`<span class="dim">${pct}% ctx</span>`);
    elFooterRight.innerHTML = right.join(' <span class="dim">·</span> ');

    elStash.classList.toggle('hidden', state.stashedPrompt === null);
    if (state.stashedPrompt !== null) {
      elStash.textContent = `Stashed (ctrl+s to restore): "${state.stashedPrompt.slice(0, 60)}"`;
    }
  }

  // ---------------------------------------------------------------------------
  // History Search (Ctrl+R)
  // ---------------------------------------------------------------------------
  function openHistorySearch() {
    state.historySearchOpen = true;
    state.historySearchMatch = '';
    elHistSearch.classList.remove('hidden');
    elHistInput.value = '';
    elHistMatch.textContent = state.history[0] || '(empty history)';
    elHistInput.focus();
  }

  function closeHistorySearch(accept = false) {
    state.historySearchOpen = false;
    elHistSearch.classList.add('hidden');
    if (accept && state.historySearchMatch) {
      elInput.value = state.historySearchMatch;
      autoResizeInput();
      updatePromptChrome();
    }
    elInput.focus();
  }

  elHistInput.addEventListener('input', () => {
    const q = elHistInput.value.toLowerCase();
    const match = state.history.find((h) => h.toLowerCase().includes(q)) || '';
    state.historySearchMatch = match;
    elHistMatch.textContent = match || '(no match)';
  });

  elHistInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); closeHistorySearch(true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeHistorySearch(false); }
  });

  // ---------------------------------------------------------------------------
  // Vim Mode Normal Key Handler
  // ---------------------------------------------------------------------------
  function handleVimNormalKey(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return false;
    const val = elInput.value;
    let pos = elInput.selectionStart || 0;

    if (state.vimPending === 'd') {
      state.vimPending = '';
      if (e.key === 'd') {
        e.preventDefault();
        elInput.value = '';
        autoResizeInput(); updatePromptChrome();
        return true;
      }
      if (e.key === 'w') {
        e.preventDefault();
        const rest = val.slice(pos).replace(/^\S+\s*/, '');
        elInput.value = val.slice(0, pos) + rest;
        elInput.setSelectionRange(pos, pos);
        autoResizeInput(); updatePromptChrome();
        return true;
      }
    }

    switch (e.key) {
      case 'i': e.preventDefault(); state.vimMode = 'INSERT'; updatePromptChrome(); return true;
      case 'I': e.preventDefault(); elInput.setSelectionRange(0, 0); state.vimMode = 'INSERT'; updatePromptChrome(); return true;
      case 'a': e.preventDefault(); pos = Math.min(val.length, pos + 1); elInput.setSelectionRange(pos, pos); state.vimMode = 'INSERT'; updatePromptChrome(); return true;
      case 'A': e.preventDefault(); elInput.setSelectionRange(val.length, val.length); state.vimMode = 'INSERT'; updatePromptChrome(); return true;
      case 'h': e.preventDefault(); pos = Math.max(0, pos - 1); elInput.setSelectionRange(pos, pos); return true;
      case 'l': e.preventDefault(); pos = Math.min(val.length, pos + 1); elInput.setSelectionRange(pos, pos); return true;
      case '0': e.preventDefault(); elInput.setSelectionRange(0, 0); return true;
      case '$': e.preventDefault(); elInput.setSelectionRange(val.length, val.length); return true;
      case 'w': {
        e.preventDefault();
        const m = val.slice(pos).match(/^\S*\s+/);
        pos = m ? pos + m[0].length : val.length;
        elInput.setSelectionRange(pos, pos);
        return true;
      }
      case 'b': {
        e.preventDefault();
        const left = val.slice(0, pos).replace(/\s+$/, '');
        const idx = left.lastIndexOf(' ');
        pos = idx === -1 ? 0 : idx + 1;
        elInput.setSelectionRange(pos, pos);
        return true;
      }
      case 'x':
        e.preventDefault();
        if (pos < val.length) {
          elInput.value = val.slice(0, pos) + val.slice(pos + 1);
          elInput.setSelectionRange(pos, pos);
          updatePromptChrome();
        }
        return true;
      case 'd':
        e.preventDefault();
        state.vimPending = 'd';
        return true;
      case 'Enter':
        e.preventDefault();
        submitInput();
        return true;
      default:
        e.preventDefault();
        return true;
    }
  }

  // ---------------------------------------------------------------------------
  // Global & Input Keybindings
  // ---------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (state.historySearchOpen) return;

    // Active inline dialog captures navigation keys first
    if (state.activeDialog) {
      state.activeDialog.onKey(e);
      return;
    }

    // Shift+Tab: cycle permission mode
    if (e.key === 'Tab' && e.shiftKey) {
      e.preventDefault();
      const idx = MODE_ORDER.indexOf(state.mode);
      state.mode = MODE_ORDER[(idx + 1) % MODE_ORDER.length];
      updatePromptChrome();
      return;
    }

    // Alt+P: model picker
    if (e.altKey && (e.key === 'p' || e.key === 'P')) {
      e.preventDefault();
      return openModelPicker();
    }

    // Alt+O: fast mode toggle
    if (e.altKey && (e.key === 'o' || e.key === 'O')) {
      e.preventDefault();
      state.fastMode = !state.fastMode;
      updatePromptChrome();
      return;
    }

    // Ctrl shortcuts
    if (e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'o') { e.preventDefault(); return toggleAllToolDetails(); }
      if (k === 't') { e.preventDefault(); state.showTodos = !state.showTodos; return renderTodos(); }
      if (k === 'l') {
        e.preventDefault();
        elTranscript.innerHTML = '';
        return;
      }
      if (k === 'r') { e.preventDefault(); return openHistorySearch(); }
      if (k === 's') {
        e.preventDefault();
        if (elInput.value) {
          state.stashedPrompt = elInput.value;
          elInput.value = '';
        } else if (state.stashedPrompt !== null) {
          elInput.value = state.stashedPrompt;
          state.stashedPrompt = null;
        }
        autoResizeInput();
        updatePromptChrome();
        return;
      }
      if (k === 'c') {
        if (window.getSelection() && window.getSelection().toString()) return;
        e.preventDefault();
        if (state.isLoading && state.abortCurrentTurn) {
          state.abortCurrentTurn();
          return;
        }
        if (elInput.value) {
          elInput.value = '';
          autoResizeInput();
          updatePromptChrome();
          return;
        }
        if (state.ctrlCPending) {
          state.ctrlCPending = false;
          handleSlashCommand('/exit');
          return;
        }
        state.ctrlCPending = true;
        renderFooter();
        setTimeout(() => { state.ctrlCPending = false; renderFooter(); }, 1800);
        return;
      }
    }

    if (e.key === 'Escape') {
      if (state.isLoading && state.abortCurrentTurn) {
        e.preventDefault();
        return state.abortCurrentTurn();
      }
      if (state.ac.open) {
        e.preventDefault();
        return closeAutocomplete();
      }
      if (state.showShortcuts) {
        e.preventDefault();
        state.showShortcuts = false;
        return renderShortcuts();
      }
      if (state.vimEnabled && state.vimMode === 'INSERT') {
        e.preventDefault();
        state.vimMode = 'NORMAL';
        return updatePromptChrome();
      }
      if (elInput.value) {
        e.preventDefault();
        if (state.escPending) {
          elInput.value = '';
          state.escPending = false;
          autoResizeInput();
          updatePromptChrome();
        } else {
          state.escPending = true;
          renderFooter();
          setTimeout(() => { state.escPending = false; renderFooter(); }, 1200);
        }
      }
    }
  });

  elInput.addEventListener('keydown', (e) => {
    if (state.activeDialog) return;

    if (state.vimEnabled && state.vimMode === 'NORMAL') {
      if (handleVimNormalKey(e)) return;
    }

    // '?' on empty input toggles shortcuts menu
    if (e.key === '?' && !e.ctrlKey && !e.altKey && elInput.value === '') {
      e.preventDefault();
      state.showShortcuts = !state.showShortcuts;
      renderShortcuts();
      return;
    }

    // Autocomplete navigation
    if (state.ac.open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        state.ac.selected = (state.ac.selected + 1) % state.ac.items.length;
        return drawAutocomplete();
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        state.ac.selected = (state.ac.selected - 1 + state.ac.items.length) % state.ac.items.length;
        return drawAutocomplete();
      }
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        return acceptAutocomplete(false);
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        return acceptAutocomplete(state.ac.kind === 'slash');
      }
    }

    // Enter submits; Shift+Enter adds newline
    if (e.key === 'Enter' && !e.shiftKey) {
      // Backslash continuation
      if (elInput.value.endsWith('\\')) {
        e.preventDefault();
        elInput.value = elInput.value.slice(0, -1) + '\n';
        autoResizeInput();
        updatePromptChrome();
        return;
      }
      e.preventDefault();
      submitInput();
      return;
    }

    // History navigation (only when single-line or at top/bottom edge)
    if (e.key === 'ArrowUp' && !elInput.value.includes('\n')) {
      if (state.history.length > 0 && state.historyIdx < state.history.length - 1) {
        e.preventDefault();
        if (state.historyIdx === -1) state.draftBeforeHistory = elInput.value;
        state.historyIdx++;
        elInput.value = state.history[state.historyIdx];
        autoResizeInput();
        updatePromptChrome();
      }
    } else if (e.key === 'ArrowDown' && !elInput.value.includes('\n')) {
      if (state.historyIdx >= 0) {
        e.preventDefault();
        state.historyIdx--;
        elInput.value = state.historyIdx === -1 ? state.draftBeforeHistory : state.history[state.historyIdx];
        autoResizeInput();
        updatePromptChrome();
      }
    }
  });

  elInput.addEventListener('input', () => {
    autoResizeInput();
    updatePromptChrome();
    updateAutocomplete();
  });

  // Focus prompt when clicking empty transcript area (unless selecting text)
  elScreen.addEventListener('click', (e) => {
    if (e.target.closest('button, a, .tool-header, .clawd')) return;
    if (window.getSelection() && window.getSelection().toString()) return;
    if (!state.activeDialog && !state.historySearchOpen) elInput.focus();
  });

  // Terminal Chrome Buttons
  $('btn-toggle-help').addEventListener('click', () => {
    if (state.activeDialog) closeDialog();
    else openHelpDialog();
  });
  $('btn-chrome-logo').addEventListener('click', () => {
    state.condensedLogo = !state.condensedLogo;
    savePrefs();
    renderLogo();
  });
  $('btn-chrome-theme').addEventListener('click', () => {
    const idx = D.THEME_NAMES.indexOf(state.theme);
    applyTheme(D.THEME_NAMES[(idx + 1) % D.THEME_NAMES.length]);
  });
  $('btn-chrome-reset').addEventListener('click', () => {
    elTranscript.innerHTML = '';
    state.messages = [];
    state.contextTokens.messages = 0;
    state.mode = 'default';
    state.exited = false;
    closeDialog();
    updatePromptChrome();
    elInput.focus();
  });

  // Window Resize -> update cols×rows indicator
  function updateDims() {
    const cols = Math.max(40, Math.floor((window.innerWidth - 40) / 8.2));
    const rows = Math.max(12, Math.floor((window.innerHeight - 100) / 19));
    elDims.textContent = `${cols}×${rows}`;
  }
  window.addEventListener('resize', updateDims);

  // Ambient animation timers (Buddy fidget + Clawd occasional glance)
  setInterval(() => {
    if (state.reducedMotion) return;
    state.buddyIdleIdx++;
    if (state.buddyHeartsTick >= 0) {
      state.buddyHeartsTick++;
      if (state.buddyHeartsTick >= BUDDY_HEARTS.length) state.buddyHeartsTick = -1;
    }
    if (state.buddyBubbleTicks > 0) {
      state.buddyBubbleTicks--;
      if (state.buddyBubbleTicks === 0) state.buddyBubble = null;
    }
    renderBuddyRow();
  }, 500);

  setInterval(() => {
    if (state.reducedMotion || state.clawdJumping) return;
    const r = Math.random();
    if (r < 0.08) {
      state.clawdPose = Math.random() < 0.5 ? 'look-left' : 'look-right';
      renderLogo();
      setTimeout(() => {
        if (!state.clawdJumping) {
          state.clawdPose = 'default';
          renderLogo();
        }
      }, 650);
    }
  }, 3500);

  // ---------------------------------------------------------------------------
  // Server Data Hydration & Boot
  // ---------------------------------------------------------------------------
  async function refreshInfo() {
    try {
      const data = await fetch('/api/info?refresh=1').then((r) => r.json());
      state.info = { ...state.info, ...data };
      if (data.hasClaudeMd) state.contextTokens.memoryFiles = 420;
      elTitle.textContent = `claude — ${state.info.workspaceRoot} (${state.info.gitBranch})`;
      document.title = `Claude Code — ${state.info.workspaceRoot}`;
      renderLogo();
    } catch { /* ignore */ }
  }

  async function refreshFiles() {
    try {
      const data = await fetch('/api/files').then((r) => r.json());
      state.filesCache = data.files || [];
    } catch { /* ignore */ }
  }

  async function boot() {
    loadPrefs();
    applyTheme(state.theme);
    updateDims();
    renderLogo();
    renderBuddyRow();
    renderTodos();
    renderFooter();
    await refreshInfo();
    setTimeout(() => {
      if (state.showBuddy && !state.buddyBubble) sayBuddy(BUDDY_QUIPS[0]);
    }, 900);
    elInput.focus();
  }

  boot();
})();
