(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const encoder = new TextEncoder();
  const PREFS_KEY = 'claude-skye-frontend-prefs-v1';

  const DEFAULT_PREFS = {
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
  };

  const SELECT_CONFIGS = {
    fontSize: {
      rootId: 'cselect-font-size',
      triggerId: 'btn-font-size',
      valueId: 'val-font-size',
      menuId: 'menu-font-size',
      live: true,
      options: [
        { value: 'auto', label: 'Auto', hint: 'Fits screen width' },
        { value: '9', label: '9 px' },
        { value: '10', label: '10 px' },
        { value: '10.5', label: '10.5 px' },
        { value: '11', label: '11 px' },
        { value: '12', label: '12 px' },
        { value: '13', label: '13 px' },
        { value: '14', label: '14 px' },
        { value: '15', label: '15 px' },
      ],
    },
    cursorStyle: {
      rootId: 'cselect-cursor-style',
      triggerId: 'btn-cursor-style',
      valueId: 'val-cursor-style',
      menuId: 'menu-cursor-style',
      live: true,
      options: [
        { value: 'block', label: 'Block', hint: 'Solid rectangle' },
        { value: 'bar', label: 'Bar', hint: 'Thin vertical line' },
        { value: 'underline', label: 'Underline', hint: 'Bottom line' },
      ],
    },
    provider: {
      rootId: 'cselect-provider',
      triggerId: 'btn-provider',
      valueId: 'val-provider',
      menuId: 'menu-provider',
      live: false,
      options: [
        { value: 'anthropic', label: 'Anthropic', hint: 'Direct native API' },
        { value: 'nim', label: 'NVIDIA NIM', hint: 'Hosted Nemotron 3.5 VL bridge' },
      ],
    },
    reasoningEffort: {
      rootId: 'cselect-reasoning-effort',
      triggerId: 'btn-reasoning-effort',
      valueId: 'val-reasoning-effort',
      menuId: 'menu-reasoning-effort',
      live: false,
      options: [
        { value: 'high', label: 'High', hint: 'Full reasoning (default)' },
        { value: 'low', label: 'Low', hint: 'Faster medium effort' },
        { value: 'none', label: 'Off', hint: 'Disable thinking tokens' },
      ],
    },
    permissionMode: {
      rootId: 'cselect-perm-mode',
      triggerId: 'btn-perm-mode',
      valueId: 'val-perm-mode',
      menuId: 'menu-perm-mode',
      live: false,
      options: [
        { value: 'default', label: 'Default', hint: 'Ask before edits and tools' },
        { value: 'acceptEdits', label: 'Accept edits', hint: 'Auto-approve file edits' },
        { value: 'plan', label: 'Plan', hint: 'Read-only planning mode' },
        { value: 'bypassPermissions', label: 'Bypass all', hint: 'Skip all permission prompts' },
        { value: 'dontAsk', label: 'Don’t ask', hint: 'Deny unapproved actions' },
      ],
    },
  };

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }

  let prefs = loadPrefs();

  function fmtBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / 1048576).toFixed(2)} MB`;
  }

  function wsUrl(pathname, params) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams(params || {}).toString();
    return `${proto}//${location.host}${pathname}${qs ? `?${qs}` : ''}`;
  }

  function computeAutoFontSize() {
    const w = window.visualViewport ? window.visualViewport.width : window.innerWidth;
    if (w <= 380) return 10;
    if (w <= 440) return 10.5;
    if (w <= 640) return 11.5;
    if (w <= 960) return 12.5;
    return 13;
  }

  function getTargetFontSize() {
    if (prefs.fontSize && prefs.fontSize !== 'auto') {
      const n = Number(prefs.fontSize);
      if (Number.isFinite(n) && n >= 8 && n <= 22) return n;
    }
    return computeAutoFontSize();
  }

  function haptic() {
    if (!prefs.haptics) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(6); } catch {}
    }
  }

  // Shared refs
  const elShell = $('shell');
  const elDot = $('conn-dot');
  const elStatConn = $('stat-conn');
  const elStatSize = $('stat-size');
  const elStatBytes = $('stat-bytes');
  const elKeybar = $('keybar');
  const elKeyCtrl = $('key-ctrl');
  const elKeyShift = $('key-shift');
  const elKeyTab = $('key-tab');
  const elKeyEsc = $('key-esc');
  const elTermWrap = $('term-wrap');
  const elSettingsScroll = $('settings-scroll');
  const elMenuBackdrop = $('menu-backdrop');

  let activeTab = 'pty';
  let ptyWs = null;
  let ptyTx = 0;
  let ptyRx = 0;

  // Sticky mobile modifier state (Ctrl / Shift)
  let modCtrl = false;
  let modShift = false;

  function renderModifiers() {
    elKeyCtrl.setAttribute('aria-pressed', String(modCtrl));
    elKeyShift.setAttribute('aria-pressed', String(modShift));
  }

  function clearModifiers() {
    if (!modCtrl && !modShift) return;
    modCtrl = false;
    modShift = false;
    renderModifiers();
  }

  function flashKey(el) {
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 100);
  }

  function sendPtyRaw(str) {
    if (!ptyWs || ptyWs.readyState !== WebSocket.OPEN || !str) return;
    const bytes = encoder.encode(str);
    ptyTx += bytes.length;
    ptyWs.send(bytes);
    updateTelemetry();
  }

  function applyCtrlToChar(ch) {
    const code = ch.charCodeAt(0);
    if ((code >= 65 && code <= 90) || (code >= 97 && code <= 122)) {
      return String.fromCharCode(code & 0x1f);
    }
    if (ch === '@' || ch === ' ') return '\x00';
    if (ch === '[') return '\x1b';
    if (ch === '\\') return '\x1c';
    if (ch === ']') return '\x1d';
    if (ch === '^') return '\x1e';
    if (ch === '_') return '\x1f';
    if (ch === '?') return '\x7f';
    return ch;
  }

  function transformWithModifiers(data) {
    if (!modCtrl && !modShift) return data;

    const useCtrl = modCtrl;
    const useShift = modShift;
    clearModifiers();

    const arrowMatch = data.match(/^\x1b\[([ABCD])$/);
    if (arrowMatch) {
      const code = useCtrl && useShift ? 6 : useCtrl ? 5 : 2;
      return `\x1b[1;${code}${arrowMatch[1]}`;
    }

    if (data === '\t') {
      return useShift ? '\x1b[Z' : '\t';
    }

    if (data === '\r' || data === '\n') {
      if (useShift) return '\x1b[13;2u';
      return data;
    }

    if (data.length === 1) {
      if (useCtrl) return applyCtrlToChar(data);
      if (useShift) return data >= 'a' && data <= 'z' ? data.toUpperCase() : data;
    }

    if (data.length > 1 && useCtrl) {
      return applyCtrlToChar(data[0]) + data.slice(1);
    }
    if (data.length > 1 && useShift && data[0] >= 'a' && data[0] <= 'z') {
      return data[0].toUpperCase() + data.slice(1);
    }
    return data;
  }

  let telemetryTimer = null;
  function updateTelemetryNow() {
    if (telemetryTimer) {
      clearTimeout(telemetryTimer);
      telemetryTimer = null;
    }
    const live = ptyWs && ptyWs.readyState === WebSocket.OPEN;
    elDot.className = 'brand-dot ' + (live ? 'live' : 'dead');
    if (elStatConn) elStatConn.textContent = live ? 'LIVE' : 'CLOSED';
    if (elStatSize) elStatSize.textContent = `${term.cols}×${term.rows}`;
    if (elStatBytes) elStatBytes.textContent = `${fmtBytes(ptyTx)} / ${fmtBytes(ptyRx)}`;
  }

  function updateTelemetry(immediate) {
    if (immediate) {
      updateTelemetryNow();
      return;
    }
    if (telemetryTimer) return;
    telemetryTimer = setTimeout(updateTelemetryNow, 250);
  }

  // ---------------------------------------------------------------------------
  // 1. Live PTY Terminal (xterm.js <-> /ws/pty <-> pty_bridge.py)
  // ---------------------------------------------------------------------------
  const isNarrowViewport = (window.visualViewport ? window.visualViewport.width : window.innerWidth) <= 640;
  const term = new window.Terminal({
    cursorBlink: Boolean(prefs.cursorBlink),
    cursorStyle: prefs.cursorStyle || 'block',
    convertEol: false,
    fontFamily: '"JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
    fontSize: getTargetFontSize(),
    lineHeight: 1.18,
    scrollback: isNarrowViewport ? 2000 : 5000,
    fastScrollSensitivity: 5,
    allowProposedApi: true,
    theme: {
      background: '#0c0c0e',
      foreground: '#ecebe6',
      cursor: '#d77757',
      cursorAccent: '#0c0c0e',
      selectionBackground: '#3b2b25',
      black: '#1a1a1f',
      red: '#e06c75',
      green: '#5cc97d',
      yellow: '#e5b869',
      blue: '#61afef',
      magenta: '#c678dd',
      cyan: '#56b6c2',
      white: '#d7dae0',
      brightBlack: '#6b6f7c',
      brightRed: '#ff7b86',
      brightGreen: '#7be098',
      brightYellow: '#f2ca7e',
      brightBlue: '#79bfff',
      brightMagenta: '#d591ea',
      brightCyan: '#73ced9',
      brightWhite: '#ffffff',
    },
  });

  const fitAddon = new window.FitAddon.FitAddon();
  term.loadAddon(fitAddon);
  if (window.WebLinksAddon && window.WebLinksAddon.WebLinksAddon) {
    term.loadAddon(new window.WebLinksAddon.WebLinksAddon());
  }
  term.open($('terminal'));

  function getHelperTextarea() {
    return $('terminal').querySelector('.xterm-helper-textarea');
  }

  function keepTerminalFocus() {
    const ta = getHelperTextarea();
    if (ta && typeof ta.focus === 'function') {
      try {
        ta.focus({ preventScroll: true });
        return;
      } catch {}
    }
    term.focus();
  }

  function patchHelperTextarea() {
    const ta = getHelperTextarea();
    if (!ta) return;
    ta.setAttribute('autocapitalize', 'off');
    ta.setAttribute('autocorrect', 'off');
    ta.setAttribute('autocomplete', 'off');
    ta.setAttribute('spellcheck', 'false');
    ta.setAttribute('enterkeyhint', 'enter');
    ta.setAttribute('inputmode', 'text');
  }
  patchHelperTextarea();

  function applyTerminalPrefs() {
    elKeybar.classList.toggle('hidden', !prefs.showKeybar);
    term.options.cursorStyle = prefs.cursorStyle || 'block';
    term.options.cursorBlink = Boolean(prefs.cursorBlink);
    const nextFont = getTargetFontSize();
    if (term.options.fontSize !== nextFont) {
      term.options.fontSize = nextFont;
    }
    fitPtyNow();
  }

  // Synchronous viewport sync so the helper bar stays flush on top of the mobile keyboard
  let vkKeyboardHeight = 0;
  function syncShellBox() {
    const vv = window.visualViewport;
    if (vv && vv.height > 100) {
      const top = vv.height < window.innerHeight ? Math.max(0, Math.round(vv.offsetTop)) : 0;
      let h = Math.round(vv.height);
      if (vkKeyboardHeight > 0 && vv.height >= window.innerHeight - 40) {
        h = Math.max(120, Math.round(window.innerHeight - vkKeyboardHeight));
      }
      elShell.style.top = `${top}px`;
      elShell.style.height = `${h}px`;
      elShell.style.bottom = 'auto';
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }
    } else if (window.innerHeight > 100) {
      const h = vkKeyboardHeight > 0
        ? Math.max(120, Math.round(window.innerHeight - vkKeyboardHeight))
        : window.innerHeight;
      elShell.style.top = '0px';
      elShell.style.height = `${h}px`;
      elShell.style.bottom = 'auto';
    }
  }

  let lastSentCols = 0;
  let lastSentRows = 0;
  let pendingTermChunks = [];
  let pendingTermBytes = 0;
  let pendingWriteRaf = 0;
  let pendingWriteTimer = null;

  function flushPendingTermWrites() {
    if (pendingWriteRaf) {
      cancelAnimationFrame(pendingWriteRaf);
      pendingWriteRaf = 0;
    }
    if (pendingWriteTimer) {
      clearTimeout(pendingWriteTimer);
      pendingWriteTimer = null;
    }
    if (pendingTermChunks.length === 0) return;
    let payload;
    if (pendingTermChunks.length === 1) {
      payload = pendingTermChunks[0];
    } else {
      payload = new Uint8Array(pendingTermBytes);
      let off = 0;
      for (const chunk of pendingTermChunks) {
        payload.set(chunk, off);
        off += chunk.byteLength;
      }
    }
    pendingTermChunks = [];
    pendingTermBytes = 0;
    term.write(payload);
  }

  function enqueueTermWrite(view) {
    pendingTermChunks.push(view);
    pendingTermBytes += view.byteLength;
    if (pendingTermBytes >= 65536) {
      flushPendingTermWrites();
      return;
    }
    if (pendingWriteRaf || pendingWriteTimer) return;
    if (document.hidden || typeof requestAnimationFrame !== 'function') {
      pendingWriteTimer = setTimeout(flushPendingTermWrites, 16);
    } else {
      pendingWriteRaf = requestAnimationFrame(flushPendingTermWrites);
    }
  }

  function fitPtyNow(forceSend) {
    if (activeTab !== 'pty') return;
    const nextFont = getTargetFontSize();
    if (term.options.fontSize !== nextFont) {
      term.options.fontSize = nextFont;
    }
    try {
      fitAddon.fit();
    } catch {
      return;
    }
    const changed = term.cols !== lastSentCols || term.rows !== lastSentRows;
    if (changed) updateTelemetry(true);
    if (
      ptyWs &&
      ptyWs.readyState === WebSocket.OPEN &&
      term.cols >= 20 &&
      term.rows >= 10 &&
      (forceSend || changed)
    ) {
      lastSentCols = term.cols;
      lastSentRows = term.rows;
      ptyWs.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
    }
  }

  function syncViewportAndResize() {
    syncShellBox();
    fitPtyNow();
  }

  let resizeTimer = null;
  function scheduleResize() {
    syncShellBox();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => requestAnimationFrame(() => fitPtyNow(false)), 75);
  }

  function scheduleKeyboardSyncs() {
    syncShellBox();
    [120, 320].forEach((ms) => {
      setTimeout(() => {
        syncShellBox();
        fitPtyNow(false);
        if (activeTab === 'pty' && typeof term.scrollToBottom === 'function') {
          term.scrollToBottom();
        }
      }, ms);
    });
  }

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', scheduleResize);
    window.visualViewport.addEventListener('scroll', syncShellBox);
  }
  if (typeof navigator !== 'undefined' && navigator.virtualKeyboard && typeof navigator.virtualKeyboard.addEventListener === 'function') {
    navigator.virtualKeyboard.addEventListener('geometrychange', () => {
      const rect = navigator.virtualKeyboard.boundingRect;
      vkKeyboardHeight = rect && rect.height > 0 ? rect.height : 0;
      scheduleResize();
    });
  }
  if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === 'function') {
    document.fonts.ready.then(() => fitPtyNow()).catch(() => {});
  }
  document.addEventListener('focusin', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('xterm-helper-textarea')) {
      scheduleKeyboardSyncs();
    }
  });
  document.addEventListener('focusout', (e) => {
    if (e.target && e.target.classList && e.target.classList.contains('xterm-helper-textarea')) {
      scheduleKeyboardSyncs();
    }
  });
  window.addEventListener('resize', scheduleResize);
  window.addEventListener('orientationchange', () => setTimeout(scheduleResize, 120));

  const ro = new ResizeObserver(scheduleResize);
  ro.observe(elTermWrap);

  term.onData((data) => {
    sendPtyRaw(transformWithModifiers(data));
  });

  // Touch scrolling + tap-to-focus on mobile
  let touchStartY = null;
  let touchAccumY = 0;
  let touchMoved = false;

  elTermWrap.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) {
      touchStartY = null;
      return;
    }
    touchStartY = e.touches[0].clientY;
    touchAccumY = 0;
    touchMoved = false;
  }, { passive: true });

  elTermWrap.addEventListener('touchmove', (e) => {
    if (touchStartY === null || e.touches.length !== 1) return;
    const y = e.touches[0].clientY;
    const dy = touchStartY - y;
    touchStartY = y;
    touchAccumY += dy;
    if (Math.abs(touchAccumY) > 10) touchMoved = true;
    const pxPerLine = Math.max(12, term.options.fontSize * 1.35);
    const lines = Math.trunc(touchAccumY / pxPerLine);
    if (lines !== 0) {
      term.scrollLines(lines);
      touchAccumY -= lines * pxPerLine;
    }
    if (touchMoved) e.preventDefault();
  }, { passive: false });

  elTermWrap.addEventListener('touchend', () => {
    if (!touchMoved) {
      patchHelperTextarea();
      keepTerminalFocus();
    }
    touchStartY = null;
    touchAccumY = 0;
    touchMoved = false;
  });

  elTermWrap.addEventListener('mousedown', () => {
    setTimeout(() => keepTerminalFocus(), 0);
  });

  // Bottom helper row: Ctrl, Tab, Shift, Esc | ← ↑ ↓ →
  function bindKeyButton(el, handler) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      flashKey(el);
      haptic();
      handler();
      if (activeTab === 'pty') keepTerminalFocus();
    });
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('mousedown', (e) => e.preventDefault());
  }

  bindKeyButton(elKeyCtrl, () => {
    modCtrl = !modCtrl;
    renderModifiers();
  });

  bindKeyButton(elKeyShift, () => {
    modShift = !modShift;
    renderModifiers();
  });

  bindKeyButton(elKeyTab, () => {
    if (modShift) {
      clearModifiers();
      sendPtyRaw('\x1b[Z');
    } else if (modCtrl) {
      clearModifiers();
      sendPtyRaw('\x1b[1;5I');
    } else {
      sendPtyRaw('\t');
    }
  });

  bindKeyButton(elKeyEsc, () => {
    clearModifiers();
    sendPtyRaw('\x1b');
  });

  [
    ['key-left', 'D'],
    ['key-up', 'A'],
    ['key-down', 'B'],
    ['key-right', 'C'],
  ].forEach(([id, code]) => {
    const el = $(id);
    if (!el) return;
    let delayTimer = null;
    let repeatTimer = null;

    const stopRepeat = () => {
      clearTimeout(delayTimer);
      clearInterval(repeatTimer);
      delayTimer = null;
      repeatTimer = null;
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      flashKey(el);
      haptic();
      stopRepeat();
      sendPtyRaw(transformWithModifiers(`\x1b[${code}`));
      delayTimer = setTimeout(() => {
        repeatTimer = setInterval(() => {
          sendPtyRaw(`\x1b[${code}`);
        }, 85);
      }, 360);
      if (activeTab === 'pty') keepTerminalFocus();
    });
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    el.addEventListener('pointerup', stopRepeat);
    el.addEventListener('pointercancel', stopRepeat);
    el.addEventListener('pointerleave', stopRepeat);
    el.addEventListener('touchend', stopRepeat);
    el.addEventListener('touchcancel', stopRepeat);
    el.addEventListener('mousedown', (e) => e.preventDefault());
  });

  function connectPty() {
    if (ptyWs) {
      try { ptyWs.close(); } catch {}
      ptyWs = null;
    }
    clearModifiers();
    ptyTx = 0;
    ptyRx = 0;
    pendingTermChunks = [];
    pendingTermBytes = 0;
    if (pendingWriteRaf) {
      cancelAnimationFrame(pendingWriteRaf);
      pendingWriteRaf = 0;
    }
    if (pendingWriteTimer) {
      clearTimeout(pendingWriteTimer);
      pendingWriteTimer = null;
    }
    syncShellBox();
    try { fitAddon.fit(); } catch {}
    lastSentCols = term.cols;
    lastSentRows = term.rows;
    term.reset();
    term.writeln('\x1b[2m[connecting to /ws/pty]\x1b[0m');

    const params = { cols: term.cols, rows: term.rows };
    if (prefs.provider && prefs.provider !== 'anthropic') {
      params.provider = prefs.provider;
      if (prefs.reasoningEffort && prefs.reasoningEffort !== 'high') {
        params.reasoningEffort = prefs.reasoningEffort;
      }
    }
    if (prefs.permissionMode && prefs.permissionMode !== 'default') {
      params.permissionMode = prefs.permissionMode;
    }
    if (prefs.model && prefs.model.trim()) {
      params.model = prefs.model.trim();
    }
    if (prefs.baseUrl && prefs.baseUrl.trim()) {
      params.baseUrl = prefs.baseUrl.trim();
    }
    if (prefs.useDefaultConfig) {
      params.useDefaultConfig = '1';
    }

    const ws = new WebSocket(wsUrl('/ws/pty', params));
    ws.binaryType = 'arraybuffer';
    ptyWs = ws;

    ws.onopen = () => {
      updateTelemetry(true);
      if (activeTab === 'pty') keepTerminalFocus();
    };

    ws.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        const view = new Uint8Array(ev.data);
        ptyRx += view.byteLength;
        enqueueTermWrite(view);
        updateTelemetry(false);
        return;
      }
      let msg = null;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.type === 'meta') {
        updateTelemetry(true);
      } else if (msg.type === 'stderr' && msg.data) {
        flushPendingTermWrites();
        term.write(`\r\n\x1b[31m${msg.data.replace(/\r?\n/g, '\r\n')}\x1b[0m`);
      } else if (msg.type === 'error') {
        flushPendingTermWrites();
        term.writeln(`\r\n\x1b[31m[error] ${msg.message}\x1b[0m`);
      } else if (msg.type === 'exit') {
        flushPendingTermWrites();
        term.writeln(`\r\n\x1b[2m[exited: code=${msg.code}${msg.signal ? ' signal=' + msg.signal : ''} · tap Restart]\x1b[0m`);
        updateTelemetry(true);
      }
    };

    ws.onclose = () => {
      flushPendingTermWrites();
      if (ptyWs === ws) updateTelemetry(true);
    };

    ws.onerror = () => {
      flushPendingTermWrites();
      term.writeln('\r\n\x1b[31m[connection error]\x1b[0m');
      updateTelemetry(true);
    };
  }

  // ---------------------------------------------------------------------------
  // 2. Custom flat Anthropic menus (replaces native OS <select> dialogs)
  // ---------------------------------------------------------------------------
  let openSelectKey = null;
  let focusedOptIdx = -1;
  const selectControls = {};

  function createCheckSvg() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'cselect-check');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', 'M3.2 8.4 6.5 11.7 12.8 4.8');
    svg.appendChild(path);
    return svg;
  }

  function closeAllMenus(restoreFocus) {
    if (!openSelectKey) return;
    const ctrl = selectControls[openSelectKey];
    openSelectKey = null;
    focusedOptIdx = -1;
    if (elMenuBackdrop) elMenuBackdrop.hidden = true;
    if (!ctrl) return;
    ctrl.root.classList.remove('open', 'flip-up');
    ctrl.trigger.setAttribute('aria-expanded', 'false');
    ctrl.menu.hidden = true;
    ctrl.optionEls.forEach((b) => b.classList.remove('is-focused'));
    if (restoreFocus && typeof ctrl.trigger.focus === 'function') {
      ctrl.trigger.focus();
    }
  }

  function highlightMenuOption(ctrl, idx) {
    focusedOptIdx = idx;
    ctrl.optionEls.forEach((b, i) => {
      b.classList.toggle('is-focused', i === idx);
    });
    const el = ctrl.optionEls[idx];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }

  function selectMenuValue(key, value, closeAfter) {
    const ctrl = selectControls[key];
    if (!ctrl) return;
    prefs[key] = value;
    savePrefs();
    renderSelectValue(key);
    if (ctrl.config.live) {
      applyTerminalPrefs();
    }
    if (key === 'provider') {
      if (elSetApiKey) {
        elSetApiKey.value = '';
        setKeyVisibility(false);
      }
      renderProviderUi();
    }
    if (closeAfter) {
      closeAllMenus(true);
    }
  }

  function renderSelectValue(key) {
    const ctrl = selectControls[key];
    if (!ctrl) return;
    const cur = String(prefs[key] ?? DEFAULT_PREFS[key] ?? '');
    const match = ctrl.config.options.find((o) => o.value === cur) || ctrl.config.options[0];
    ctrl.valueEl.textContent = match ? match.label : cur;
    ctrl.optionEls.forEach((btn, idx) => {
      const opt = ctrl.config.options[idx];
      btn.setAttribute('aria-selected', String(opt.value === match.value));
    });
  }

  function openMenu(key) {
    if (openSelectKey === key) {
      closeAllMenus(false);
      return;
    }
    closeAllMenus(false);
    const ctrl = selectControls[key];
    if (!ctrl) return;

    // Flip menu upward when near the bottom of the viewport
    let flipUp = false;
    if (typeof ctrl.trigger.getBoundingClientRect === 'function') {
      const rect = ctrl.trigger.getBoundingClientRect();
      const viewBottom = elSettingsScroll && typeof elSettingsScroll.getBoundingClientRect === 'function'
        ? elSettingsScroll.getBoundingClientRect().bottom
        : window.innerHeight;
      const spaceBelow = viewBottom - rect.bottom;
      const spaceAbove = rect.top - (elSettingsScroll && typeof elSettingsScroll.getBoundingClientRect === 'function'
        ? elSettingsScroll.getBoundingClientRect().top
        : 0);
      if (spaceBelow < 220 && spaceAbove > spaceBelow) {
        flipUp = true;
      }
    }

    openSelectKey = key;
    ctrl.root.classList.toggle('flip-up', flipUp);
    ctrl.root.classList.add('open');
    ctrl.trigger.setAttribute('aria-expanded', 'true');
    ctrl.menu.hidden = false;
    if (elMenuBackdrop) elMenuBackdrop.hidden = false;

    const cur = String(prefs[key] ?? DEFAULT_PREFS[key] ?? '');
    const curIdx = Math.max(0, ctrl.config.options.findIndex((o) => o.value === cur));
    highlightMenuOption(ctrl, curIdx);
  }

  function initCustomSelects() {
    Object.entries(SELECT_CONFIGS).forEach(([key, config]) => {
      const root = $(config.rootId);
      const trigger = $(config.triggerId);
      const valueEl = $(config.valueId);
      const menu = $(config.menuId);
      if (!root || !trigger || !valueEl || !menu) return;

      const optionEls = [];
      config.options.forEach((opt, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cselect-option';
        btn.setAttribute('role', 'option');
        btn.setAttribute('data-value', opt.value);
        btn.setAttribute('aria-selected', 'false');

        const textWrap = document.createElement('span');
        textWrap.className = 'cselect-opt-text';

        const lbl = document.createElement('span');
        lbl.className = 'cselect-opt-label';
        lbl.textContent = opt.label;
        textWrap.appendChild(lbl);

        if (opt.hint) {
          const hint = document.createElement('span');
          hint.className = 'cselect-opt-hint';
          hint.textContent = opt.hint;
          textWrap.appendChild(hint);
        }

        btn.appendChild(textWrap);
        btn.appendChild(createCheckSvg());

        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          haptic();
          selectMenuValue(key, opt.value, true);
        });
        btn.addEventListener('pointerenter', () => highlightMenuOption(selectControls[key], idx));

        menu.appendChild(btn);
        optionEls.push(btn);
      });

      selectControls[key] = { config, root, trigger, valueEl, menu, optionEls };

      trigger.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        haptic();
        openMenu(key);
      });

      trigger.addEventListener('keydown', (e) => {
        const ctrl = selectControls[key];
        const count = ctrl.optionEls.length;
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (openSelectKey !== key) openMenu(key);
          else highlightMenuOption(ctrl, (focusedOptIdx + 1) % count);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (openSelectKey !== key) openMenu(key);
          else highlightMenuOption(ctrl, (focusedOptIdx - 1 + count) % count);
        } else if ((e.key === 'Enter' || e.key === ' ') && openSelectKey === key) {
          e.preventDefault();
          const opt = ctrl.config.options[focusedOptIdx];
          if (opt) selectMenuValue(key, opt.value, true);
        } else if (e.key === 'Escape' && openSelectKey === key) {
          e.preventDefault();
          closeAllMenus(true);
        } else if (e.key === 'Tab' && openSelectKey === key) {
          closeAllMenus(false);
        }
      });

      renderSelectValue(key);
    });

    if (elMenuBackdrop) {
      elMenuBackdrop.addEventListener('click', () => closeAllMenus(false));
    }
    if (elSettingsScroll) {
      elSettingsScroll.addEventListener('scroll', () => {
        if (openSelectKey) closeAllMenus(false);
      }, { passive: true });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && openSelectKey) {
        closeAllMenus(true);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Settings view controls
  // ---------------------------------------------------------------------------
  const elSetBlink = $('set-cursor-blink');
  const elSetKeybar = $('set-show-keybar');
  const elSetHaptics = $('set-haptics');
  const elSetModel = $('set-model');
  const elSetBaseUrl = $('set-base-url');
  const elSetDefCfg = $('set-default-cfg');
  const elRowReasoning = $('row-reasoning-effort');
  const elLblProviderKey = $('lbl-provider-key');
  const elKeyBadge = $('provider-key-badge');
  const elSetApiKey = $('set-api-key');
  const elBtnToggleKeyVis = $('btn-toggle-key-vis');
  const elIconEyeOpen = $('icon-eye-open');
  const elIconEyeOff = $('icon-eye-off');
  const elBtnSaveKey = $('btn-save-key');
  const elBtnClearKey = $('btn-clear-key');
  const elProviderMsg = $('provider-test-msg');
  const elBtnTestProvider = $('btn-test-provider');

  let providerMeta = {};

  function setKeyVisibility(visible) {
    if (!elSetApiKey) return;
    elSetApiKey.type = visible ? 'text' : 'password';
    if (elBtnToggleKeyVis) {
      elBtnToggleKeyVis.setAttribute('aria-pressed', String(visible));
      elBtnToggleKeyVis.setAttribute('aria-label', visible ? 'Hide API key' : 'Show API key');
      elBtnToggleKeyVis.setAttribute('title', visible ? 'Hide API key' : 'Show API key');
    }
    if (elIconEyeOpen) elIconEyeOpen.hidden = visible;
    if (elIconEyeOff) elIconEyeOff.hidden = !visible;
  }

  function renderProviderUi() {
    const pid = prefs.provider || 'anthropic';
    const meta = providerMeta[pid];
    if (elRowReasoning) {
      elRowReasoning.hidden = pid !== 'nim';
    }
    if (elSetModel) {
      elSetModel.placeholder = pid === 'nim'
        ? ((meta && meta.defaultModel) || 'nvidia/nemotron-3.5-super-vl-120b-a12b')
        : 'Default, sonnet, opus, or model ID';
    }
    const envName = (meta && meta.apiKeyEnv) || (pid === 'nim' ? 'NVIDIA_API_KEY' : 'ANTHROPIC_API_KEY');
    if (elLblProviderKey) {
      elLblProviderKey.textContent = envName;
    }
    const configured = Boolean(meta && meta.keyConfigured);
    const source = (meta && meta.keySource) || 'none';
    const hint = (meta && meta.keyHint) || '';
    if (elKeyBadge) {
      if (configured) {
        const tag = source === 'settings' ? 'in memory' : 'env';
        elKeyBadge.textContent = hint ? `${tag} · ${hint}` : tag;
        elKeyBadge.className = 's-key-badge is-ok';
      } else {
        elKeyBadge.textContent = 'not set';
        elKeyBadge.className = 's-key-badge is-warn';
      }
    }
    if (elSetApiKey) {
      elSetApiKey.placeholder = configured
        ? (hint ? `Configured (${hint}) — paste to replace` : 'Configured — paste to replace')
        : (pid === 'nim' ? 'nvapi-…' : 'sk-ant-…');
    }
    if (elBtnClearKey) {
      elBtnClearKey.hidden = source !== 'settings';
    }
    if (elProviderMsg && meta) {
      if (configured && source === 'settings') {
        elProviderMsg.textContent = pid === 'nim'
          ? `Stored in server memory · /proxy/nim → ${meta.upstreamHost || 'NVIDIA API'}`
          : 'Stored in server memory · restart CLI to apply';
        elProviderMsg.className = 's-desc is-ok';
      } else if (configured) {
        elProviderMsg.textContent = pid === 'nim'
          ? `Loaded from server env · /proxy/nim → ${meta.upstreamHost || 'NVIDIA API'}`
          : 'Loaded from server environment';
        elProviderMsg.className = 's-desc is-ok';
      } else {
        elProviderMsg.textContent = 'Stored in server memory only until restart';
        elProviderMsg.className = 's-desc';
      }
    }
  }

  function refreshProviders() {
    fetch('/api/providers')
      .then((r) => r.json())
      .then((data) => {
        const list = Array.isArray(data && data.providers) ? data.providers : [];
        providerMeta = {};
        list.forEach((p) => { providerMeta[p.id] = p; });
        renderProviderUi();
      })
      .catch(() => {});
  }

  function syncSettingsForm() {
    Object.keys(SELECT_CONFIGS).forEach((key) => renderSelectValue(key));
    elSetBlink.checked = Boolean(prefs.cursorBlink);
    elSetKeybar.checked = Boolean(prefs.showKeybar);
    elSetHaptics.checked = Boolean(prefs.haptics);
    elSetModel.value = String(prefs.model || '');
    elSetBaseUrl.value = String(prefs.baseUrl || '');
    elSetDefCfg.checked = Boolean(prefs.useDefaultConfig);
    renderProviderUi();
  }

  function readLaunchFields() {
    prefs.model = elSetModel.value.trim();
    prefs.baseUrl = elSetBaseUrl.value.trim();
    prefs.useDefaultConfig = Boolean(elSetDefCfg.checked);
    savePrefs();
  }

  elSetBlink.addEventListener('change', () => {
    prefs.cursorBlink = elSetBlink.checked;
    savePrefs();
    applyTerminalPrefs();
  });

  elSetKeybar.addEventListener('change', () => {
    prefs.showKeybar = elSetKeybar.checked;
    savePrefs();
    applyTerminalPrefs();
  });

  elSetHaptics.addEventListener('change', () => {
    prefs.haptics = elSetHaptics.checked;
    savePrefs();
  });

  function refreshEnvInfo() {
    fetch('/api/info')
      .then((r) => r.json())
      .then((info) => {
        const distMb = info.distSizeBytes ? `${(info.distSizeBytes / 1048576).toFixed(1)} MB` : 'missing';
        $('env-dist').textContent = info.hasDist ? distMb : 'missing';
        $('env-node').textContent = info.nodeVersion || '—';
        $('env-src').textContent = info.srcFileCount ? `${info.srcFileCount} files` : '—';
        $('env-branch').textContent = info.gitBranch || '—';
        const elKey = $('env-key');
        elKey.textContent = info.hasApiKey ? 'configured' : 'not set';
        elKey.className = info.hasApiKey ? 'is-ok' : 'is-warn';
        const elBase = $('env-base');
        elBase.textContent = info.hasBaseUrl || prefs.baseUrl ? 'custom' : 'default';
        elBase.className = info.hasBaseUrl || prefs.baseUrl ? 'is-ok' : '';
      })
      .catch(() => {});
  }

  function switchTab(tab) {
    closeAllMenus(false);
    activeTab = tab;
    document.querySelectorAll('.tab[data-tab]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    $('view-pty').classList.toggle('active', tab === 'pty');
    $('view-settings').classList.toggle('active', tab === 'settings');
    if (tab === 'pty') {
      setTimeout(() => { syncViewportAndResize(); keepTerminalFocus(); }, 20);
    } else {
      syncSettingsForm();
      refreshEnvInfo();
      refreshProviders();
    }
    updateTelemetry();
  }

  function saveApiKey() {
    if (!elSetApiKey || !elBtnSaveKey) return;
    const pid = prefs.provider || 'anthropic';
    const apiKey = elSetApiKey.value.trim();
    if (!apiKey) {
      elProviderMsg.textContent = 'Paste an API key first';
      elProviderMsg.className = 's-desc is-warn';
      return;
    }
    elBtnSaveKey.disabled = true;
    elProviderMsg.textContent = 'Saving…';
    elProviderMsg.className = 's-desc';
    fetch('/api/providers/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: pid, apiKey }),
    })
      .then((r) => r.json())
      .then((res) => {
        if (res && res.ok) {
          // Immediately wipe the secret from the DOM input and keep masked hint only
          elSetApiKey.value = '';
          setKeyVisibility(false);
          providerMeta[pid] = {
            ...(providerMeta[pid] || { id: pid }),
            keyConfigured: true,
            keySource: res.keySource,
            keyHint: res.keyHint,
          };
          renderProviderUi();
          refreshEnvInfo();
          elProviderMsg.textContent = `Saved in server memory (${res.keyHint}) · click Test or Apply & restart CLI`;
          elProviderMsg.className = 's-desc is-ok';
        } else {
          elProviderMsg.textContent = (res && res.error) || 'Failed to save key';
          elProviderMsg.className = 's-desc is-err';
        }
      })
      .catch(() => {
        elProviderMsg.textContent = 'Request failed';
        elProviderMsg.className = 's-desc is-err';
      })
      .finally(() => {
        elBtnSaveKey.disabled = false;
      });
  }

  if (elBtnToggleKeyVis) {
    elBtnToggleKeyVis.addEventListener('click', () => {
      setKeyVisibility(elSetApiKey && elSetApiKey.type === 'password');
    });
  }

  if (elBtnSaveKey) {
    elBtnSaveKey.addEventListener('click', () => {
      haptic();
      saveApiKey();
    });
  }

  if (elSetApiKey) {
    elSetApiKey.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveApiKey();
      }
    });
  }

  if (elBtnClearKey) {
    elBtnClearKey.addEventListener('click', () => {
      haptic();
      const pid = prefs.provider || 'anthropic';
      elBtnClearKey.disabled = true;
      fetch(`/api/providers/key?provider=${encodeURIComponent(pid)}`, { method: 'DELETE' })
        .then((r) => r.json())
        .then((res) => {
          if (res && res.ok) {
            providerMeta[pid] = {
              ...(providerMeta[pid] || { id: pid }),
              keyConfigured: Boolean(res.keyConfigured),
              keySource: res.keySource || 'none',
              keyHint: res.keyHint || '',
            };
            renderProviderUi();
            refreshEnvInfo();
            elProviderMsg.textContent = res.keyConfigured
              ? 'Cleared in-memory key (falling back to server env)'
              : 'Cleared in-memory key';
            elProviderMsg.className = 's-desc';
          }
        })
        .catch(() => {
          elProviderMsg.textContent = 'Failed to clear key';
          elProviderMsg.className = 's-desc is-err';
        })
        .finally(() => {
          elBtnClearKey.disabled = false;
        });
    });
  }

  if (elBtnTestProvider) {
    elBtnTestProvider.addEventListener('click', () => {
      haptic();
      const pid = prefs.provider || 'anthropic';
      elBtnTestProvider.disabled = true;
      elProviderMsg.textContent = 'Checking…';
      elProviderMsg.className = 's-desc';
      fetch('/api/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: pid }),
      })
        .then((r) => r.json())
        .then((res) => {
          if (res && res.ok) {
            const parts = ['Reachable'];
            if (typeof res.latencyMs === 'number' && res.latencyMs > 0) parts.push(`${res.latencyMs} ms`);
            if (typeof res.modelCount === 'number') parts.push(`${res.modelCount} models`);
            elProviderMsg.textContent = parts.join(' · ');
            elProviderMsg.className = 's-desc is-ok';
          } else {
            elProviderMsg.textContent = (res && res.error) || 'Connection check failed';
            elProviderMsg.className = 's-desc is-err';
          }
        })
        .catch(() => {
          elProviderMsg.textContent = 'Request failed';
          elProviderMsg.className = 's-desc is-err';
        })
        .finally(() => {
          elBtnTestProvider.disabled = false;
        });
    });
  }

  $('btn-apply-restart').addEventListener('click', () => {
    haptic();
    readLaunchFields();
    switchTab('pty');
    connectPty();
  });

  $('btn-reset-settings').addEventListener('click', () => {
    closeAllMenus(false);
    prefs = { ...DEFAULT_PREFS };
    savePrefs();
    syncSettingsForm();
    applyTerminalPrefs();
    refreshEnvInfo();
  });

  $('btn-open-tab').addEventListener('click', () => {
    window.open(location.href, '_blank', 'noopener');
  });

  document.querySelectorAll('.tab[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  $('btn-restart').addEventListener('click', () => {
    haptic();
    switchTab('pty');
    connectPty();
  });

  window.addEventListener('error', (e) => {
    try {
      term.writeln(`\r\n\x1b[31m[ui error] ${e.message || e}\x1b[0m`);
    } catch {}
  });

  // Boot straight into the live PTY
  initCustomSelects();
  syncSettingsForm();
  elKeybar.classList.toggle('hidden', !prefs.showKeybar);
  syncViewportAndResize();
  connectPty();
})();
