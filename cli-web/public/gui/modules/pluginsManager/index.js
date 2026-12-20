/**
 * Modular Plugins Manager overlay matching Claude's /plugins UI and powered by
 * real Anthropic marketplace data + clew-code's native plugin & MCP commands.
 */
import { ICONS } from '../../js/components/icons.js';
import {
  addCustomConnector,
  addMarketplace,
  createPlugin,
  fetchCatalog,
  fetchPluginDetail,
  installPlugin,
  removeCustomConnector,
  removeMarketplace,
  savePluginEnv,
  setMarketplaceAutoUpdate,
  togglePlugin,
  uninstallPlugin,
  updateMarketplace,
  uploadPlugin,
} from './helpers/api.js';
import { PLUGIN_ICONS, buildTile } from './helpers/format.js';
import { renderPluginRow } from './components/pluginRow.js';
import { renderPluginDetail } from './components/pluginDetail.js';
import {
  renderAddConnectorModal,
  renderAddMenuSheet,
  renderAddRepoModal,
  renderCreatePluginModal,
  renderMarketplaceChoiceModal,
  renderUploadPluginModal,
} from './components/addMenu.js';
import { renderMarketplacesModal } from './components/marketplacesSheet.js';
import { renderFilterSheet } from './components/filterSheet.js';
import { renderCategoriesPage, renderCategoryRow } from './components/categoriesPage.js';

export function mountPluginsManager(root, { onClose, onOpenChange, onPluginsChanged, onCreateWithClaude, mcpAuth }) {
  const st = {
    open: false,
    loading: false,
    error: '',
    catalog: null,
    tab: 'all', // 'all' | 'connectors' | 'skills' | 'installed'
    query: '',
    suggestOpen: false,
    filterOpen: false, // filter bottom sheet open (Verified / Community)
    officialOnly: false,
    communityOnly: false,
    category: '', // active category slug shown as a chip + filters the list
    categoriesOpen: false, // full categories page module open (Show all →)
    showAllSection: '', // '' | 'most-used' | 'connectors' | 'knowledge'
    listLimit: 40,
    moreMenuOpen: false,
    detailPluginId: null,
    detailData: null,
    detailLoading: false,
    subView: null, // null | 'add-menu' | 'mkt-choice' | 'add-repo' | 'add-connector' | 'create-plugin' | 'upload-plugin' | 'marketplaces' | 'official' | 'connectors-mgr'
    busyId: '',
    busyKey: '',
    oauthFlows: {}, // scopedName -> { stage, authUrl, redirectMode, showManualFallback, error }
    mcpStatuses: {}, // scopedName -> { status, toolCount, error }
    authBusyServer: '',
    envOpen: false,
    pendingFinishSetup: false,
    pendingScrollSetup: false,
    toast: null,
  };

  const flowGens = {}; // scopedName -> monotonic int for cancel/stale-response safety
  let toastTimer = null;

  // Infinite scroll: watch the list-tail sentinel and grow st.listLimit
  // as it approaches the viewport — no manual "Show more" button.
  let scrollEl = null;
  let listObserver = null;
  function observeListSentinel() {
    if (listObserver) {
      listObserver.disconnect();
      listObserver = null;
    }
    if (typeof IntersectionObserver === 'undefined' || !scrollEl) return;
    const sentinel = scrollEl.querySelector('.pl-load-sentinel');
    if (!sentinel) return;
    listObserver = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      st.listLimit += 40;
      render();
    }, { root: scrollEl, rootMargin: '300px 0px' });
    listObserver.observe(sentinel);
  }

  function bumpFlowGen(scopedName) {
    flowGens[scopedName] = (flowGens[scopedName] || 0) + 1;
    return flowGens[scopedName];
  }
  function showToast(msg, isErr = false) {
    if (toastTimer) clearTimeout(toastTimer);
    st.toast = { msg, isErr };
    renderToastOnly();
    toastTimer = setTimeout(() => {
      st.toast = null;
      renderToastOnly();
    }, 3400);
  }

  function applyCatalog(cat) {
    if (cat && Array.isArray(cat.plugins)) {
      st.catalog = cat;
      st.error = '';
    }
  }

  async function loadCatalog(refresh = false) {
    st.loading = true;
    st.error = '';
    render();
    try {
      const data = await fetchCatalog({ refresh });
      applyCatalog(data);
    } catch (err) {
      st.error = err.message || 'Failed to load plugins catalog.';
    } finally {
      st.loading = false;
      render();
    }
  }

  async function refreshMcpStatus() {
    if (!mcpAuth || !mcpAuth.getStatus || !mcpAuth.isConnected || !mcpAuth.isConnected()) return;
    try {
      const resp = await mcpAuth.getStatus();
      const list = (resp && Array.isArray(resp.mcpServers)) ? resp.mcpServers : [];
      const next = {};
      for (const s of list) {
        if (!s || !s.name) continue;
        next[s.name] = {
          status: String(s.status || ''),
          toolCount: Array.isArray(s.tools) ? s.tools.length : 0,
          error: s.error ? String(s.error) : '',
        };
      }
      st.mcpStatuses = next;
    } catch {}
  }

  function flashScrollTarget(el) {
    if (!el) return;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    el.classList.remove('is-highlight');
    // Force reflow so repeat clicks re-trigger highlight animation
    void el.offsetWidth;
    el.classList.add('is-highlight');
    setTimeout(() => { el.classList.remove('is-highlight'); }, 1400);
  }

  function executeFinishSetup() {
    const mcpList = (st.detailData && Array.isArray(st.detailData.mcpServers)) ? st.detailData.mcpServers : [];
    const targetCard = () => root.querySelector('.pl-connector-card') || root.querySelector('.pl-connectors-anchor');

    const needsOAuth = mcpList.find((s) => s.authMode === 'oauth' && s.scopedName && !s.authenticated);
    if (needsOAuth) {
      const existingFlow = st.oauthFlows[needsOAuth.scopedName];
      if (existingFlow) {
        const panel = root.querySelector('.pl-oauth-panel') || targetCard();
        flashScrollTarget(panel);
        const focusEl = panel && panel.querySelector('input, a.pl-btn-primary');
        if (focusEl && typeof focusEl.focus === 'function') focusEl.focus({ preventScroll: true });
      } else {
        flashScrollTarget(targetCard());
        handleOAuthStart(needsOAuth.scopedName);
      }
      return;
    }

    const needsReconnect = mcpList.find((s) => {
      if (s.authMode !== 'oauth' || !s.scopedName || !s.authenticated) return false;
      const live = st.mcpStatuses[s.scopedName];
      return live && (live.status === 'failed' || live.status === 'needs-auth');
    });
    if (needsReconnect) {
      flashScrollTarget(targetCard());
      handleReconnectOnly(needsReconnect.scopedName);
      return;
    }

    const needsEnv = mcpList.find((s) => Array.isArray(s.missingEnvVars) && s.missingEnvVars.length > 0);
    if (needsEnv) {
      st.envOpen = true;
      render();
      const panel = root.querySelector('.pl-env-form') || targetCard();
      flashScrollTarget(panel);
      const inp = panel && panel.querySelector('input[type="password"]');
      if (inp && typeof inp.focus === 'function') inp.focus({ preventScroll: true });
      return;
    }

    flashScrollTarget(targetCard());
  }

  function handleFinishSetup() {
    if (st.detailLoading || !st.detailData) {
      st.pendingFinishSetup = true;
      showToast('Loading plugin setup details…');
      return;
    }
    executeFinishSetup();
  }

  async function openDetail(plugin, { autoScrollSetup = false } = {}) {
    st.detailPluginId = plugin.pluginId;
    st.detailData = null;
    st.detailLoading = true;
    st.envOpen = false;
    st.pendingFinishSetup = false;
    st.pendingScrollSetup = Boolean(autoScrollSetup);
    st.suggestOpen = false;
    render();
    try {
      const [res] = await Promise.all([
        fetchPluginDetail(plugin.pluginId),
        refreshMcpStatus(),
      ]);
      if (st.detailPluginId === plugin.pluginId) {
        st.detailData = res && res.detail ? res.detail : null;
      }
    } catch {
      // Keep base catalog data visible
    } finally {
      if (st.detailPluginId === plugin.pluginId) {
        st.detailLoading = false;
        render();
        if (st.pendingFinishSetup) {
          st.pendingFinishSetup = false;
          st.pendingScrollSetup = false;
          executeFinishSetup();
        } else if (st.pendingScrollSetup) {
          st.pendingScrollSetup = false;
          flashScrollTarget(root.querySelector('.pl-connectors-anchor'));
        }
      }
    }
  }

  async function handleInstall(plugin, scope = 'user') {
    st.busyId = plugin.pluginId;
    render();
    try {
      const res = await installPlugin(plugin.pluginId, scope);
      applyCatalog(res.catalog);
      showToast(`Installed ${plugin.displayName || plugin.name}`);
      if (onPluginsChanged) onPluginsChanged();
    } catch (err) {
      showToast(err.message || 'Install failed', true);
    } finally {
      st.busyId = '';
      render();
    }
  }

  async function handleToggle(plugin, enabled) {
    st.busyId = plugin.pluginId;
    render();
    try {
      const res = await togglePlugin(plugin.pluginId, enabled);
      applyCatalog(res.catalog);
      showToast(`${enabled ? 'Enabled' : 'Disabled'} ${plugin.displayName || plugin.name}`);
      if (onPluginsChanged) onPluginsChanged();
    } catch (err) {
      showToast(err.message || 'Toggle failed', true);
    } finally {
      st.busyId = '';
      render();
    }
  }

  async function handleUninstall(plugin) {
    st.busyId = plugin.pluginId;
    render();
    try {
      const res = await uninstallPlugin(plugin.pluginId, plugin.scope || 'user');
      applyCatalog(res.catalog);
      showToast(`Uninstalled ${plugin.displayName || plugin.name}`);
      if (onPluginsChanged) onPluginsChanged();
    } catch (err) {
      showToast(err.message || 'Uninstall failed', true);
    } finally {
      st.busyId = '';
      render();
    }
  }

  function filteredPlugins() {
    const all = (st.catalog && st.catalog.plugins) || [];
    const q = st.query.trim().toLowerCase();
    return all.filter((p) => {
      if (st.category && p.category !== st.category) return false;
      if (st.tab === 'connectors' && p.kind !== 'connector') return false;
      if (st.tab === 'skills' && p.kind !== 'skill') return false;
      if (st.tab === 'installed' && !p.installed) return false;
      if (st.officialOnly && !p.verified) return false;
      if (st.communityOnly && p.verified) return false;
      if (q) {
        const hay = `${p.name} ${p.displayName} ${p.description} ${p.authorName} ${p.category} ${p.sourceLabel} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (st.tab === 'installed') return (a.displayName || a.name).localeCompare(b.displayName || b.name);
      if ((b.installs || 0) !== (a.installs || 0)) return (b.installs || 0) - (a.installs || 0);
      if (b.verified !== a.verified) return b.verified ? 1 : -1;
      return (a.displayName || a.name).localeCompare(b.displayName || b.name);
    });
  }

  let toastEl = null;
  function renderToastOnly() {
    if (!toastEl) return;
    if (!st.toast) {
      toastEl.hidden = true;
      return;
    }
    toastEl.hidden = false;
    toastEl.className = `pl-toast${st.toast.isErr ? ' is-err' : ''}`;
    toastEl.textContent = st.toast.msg;
  }

  function renderSection(titleText, list, { onShowAll, emptyMsg } = {}) {
    const sec = document.createElement('section');
    sec.className = 'pl-section';
    const sh = document.createElement('div');
    sh.className = 'pl-section-head';
    const h = document.createElement('h3');
    h.className = 'pl-section-title';
    h.textContent = titleText;
    sh.append(h);
    if (onShowAll && list.length) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pl-show-all-btn';
      btn.innerHTML = `<span>Show all</span>${PLUGIN_ICONS.arrowRight}`;
      btn.addEventListener('click', onShowAll);
      sh.append(btn);
    }
    sec.append(sh);

    if (!list.length) {
      const emp = document.createElement('div');
      emp.className = 'pl-empty';
      emp.textContent = emptyMsg || 'No plugins match.';
      sec.append(emp);
      return sec;
    }

    const wrap = document.createElement('div');
    wrap.className = 'pl-list';
    for (const p of list) {
      wrap.append(renderPluginRow(p, {
        busyId: st.busyId,
        onOpenDetail: openDetail,
        onQuickAction: (item) => (item.installed ? handleToggle(item, !item.enabled) : handleInstall(item, 'user')),
      }));
    }
    sec.append(wrap);
    return sec;
  }

  async function refreshCurrentDetail() {
    if (!st.detailPluginId) return;
    try {
      const resp = await fetchPluginDetail(st.detailPluginId);
      if (st.detailPluginId && resp && resp.detail) {
        st.detailData = resp.detail;
      }
    } catch {}
  }

  async function handleReconnectOnly(scopedName) {
    if (!mcpAuth || !mcpAuth.isConnected || !mcpAuth.isConnected()) {
      showToast('Connect to Claude session first to reconnect.', true);
      return;
    }
    st.authBusyServer = scopedName;
    render();
    try {
      const rec = await mcpAuth.reconnect(scopedName);
      await refreshMcpStatus();
      const cat = await fetchCatalog();
      applyCatalog(cat);
      await refreshCurrentDetail();
      const tc = rec && Number.isFinite(Number(rec.toolCount)) ? Number(rec.toolCount) : 0;
      showToast(tc > 0 ? `Connected (${tc} tool${tc === 1 ? '' : 's'})` : 'Connected');
    } catch (err) {
      await refreshMcpStatus();
      showToast(`Reconnect failed: ${err.message || 'Unknown error'}`, true);
    } finally {
      st.authBusyServer = '';
      render();
    }
  }

  // Category row picked from the home section or the categories page:
  // close the page, land on the All tab with the chip + filtered results.
  function pickCategory(c) {
    st.category = c && c.name ? c.name : '';
    st.categoriesOpen = false;
    st.showAllSection = '';
    st.tab = 'all';
    st.listLimit = 40;
    render();
  }

  async function handleOAuthStart(scopedName) {
    if (!mcpAuth || !mcpAuth.isConnected || !mcpAuth.isConnected()) {
      showToast('Connect to Claude session first to start OAuth sign-in.', true);
      return;
    }
    const gen = bumpFlowGen(scopedName);
    st.authBusyServer = scopedName;
    st.oauthFlows = { ...st.oauthFlows, [scopedName]: { stage: 'starting', authUrl: '', error: '' } };
    render();
    try {
      const res = await mcpAuth.authenticate(scopedName);
      if (flowGens[scopedName] !== gen) return;
      if (res && res.requiresUserAction === false) {
        const next = { ...st.oauthFlows };
        delete next[scopedName];
        st.oauthFlows = next;
        let recErr = '';
        let tc = 0;
        try {
          const rec = await mcpAuth.reconnect(scopedName);
          tc = rec && Number.isFinite(Number(rec.toolCount)) ? Number(rec.toolCount) : 0;
        } catch (e) {
          recErr = e && e.message ? e.message : 'Reconnect failed';
        }
        await refreshMcpStatus();
        const cat = await fetchCatalog();
        applyCatalog(cat);
        await refreshCurrentDetail();
        if (recErr) {
          showToast(`Signed in, but reconnect failed: ${recErr}`, true);
        } else {
          showToast(tc > 0 ? `Already connected (${tc} tool${tc === 1 ? '' : 's'})` : 'Already authenticated & connected');
        }
      } else if (res && res.authUrl) {
        st.oauthFlows = {
          ...st.oauthFlows,
          [scopedName]: {
            stage: 'waiting',
            authUrl: String(res.authUrl),
            redirectMode: res.redirectMode === 'automatic' ? 'automatic' : 'manual',
            showManualFallback: false,
            error: '',
          },
        };
      } else {
        throw new Error('Server did not return an OAuth URL');
      }
    } catch (err) {
      if (flowGens[scopedName] !== gen) return;
      const next = { ...st.oauthFlows };
      delete next[scopedName];
      st.oauthFlows = next;
      showToast(err.message || 'OAuth sign-in failed to start', true);
    } finally {
      if (flowGens[scopedName] === gen) {
        st.authBusyServer = '';
        render();
      }
    }
  }

  async function handleOAuthSubmit(scopedName, callbackUrl) {
    if (!callbackUrl || !/^https?:\/\//i.test(callbackUrl)) {
      st.oauthFlows = {
        ...st.oauthFlows,
        [scopedName]: { ...(st.oauthFlows[scopedName] || {}), error: 'Paste the full redirect URL (starting with http:// or https://).' },
      };
      render();
      return;
    }
    const gen = bumpFlowGen(scopedName);
    st.oauthFlows = {
      ...st.oauthFlows,
      [scopedName]: { ...(st.oauthFlows[scopedName] || {}), stage: 'submitting', error: '' },
    };
    render();
    try {
      await mcpAuth.submitCallback(scopedName, callbackUrl);
      if (flowGens[scopedName] !== gen) return;
      let recErr = '';
      let tc = 0;
      try {
        const rec = await mcpAuth.reconnect(scopedName);
        tc = rec && Number.isFinite(Number(rec.toolCount)) ? Number(rec.toolCount) : 0;
      } catch (e) {
        recErr = e && e.message ? e.message : 'Reconnect failed';
      }
      if (flowGens[scopedName] !== gen) return;
      const next = { ...st.oauthFlows };
      delete next[scopedName];
      st.oauthFlows = next;
      await refreshMcpStatus();
      const cat = await fetchCatalog();
      applyCatalog(cat);
      await refreshCurrentDetail();
      if (recErr) {
        showToast(`Signed in, but connection failed: ${recErr}`, true);
      } else {
        showToast(tc > 0 ? `Signed in & connected (${tc} tool${tc === 1 ? '' : 's'})` : 'Signed in & connected');
      }
    } catch (err) {
      if (flowGens[scopedName] !== gen) return;
      st.oauthFlows = {
        ...st.oauthFlows,
        [scopedName]: { ...(st.oauthFlows[scopedName] || {}), stage: 'waiting', error: err.message || 'Could not complete sign-in' },
      };
      render();
    }
  }

  function handleOAuthCancel(scopedName) {
    bumpFlowGen(scopedName);
    const next = { ...st.oauthFlows };
    delete next[scopedName];
    st.oauthFlows = next;
    st.authBusyServer = '';
    render();
  }

  async function handleOAuthClear(scopedName) {
    if (!mcpAuth || !mcpAuth.isConnected || !mcpAuth.isConnected()) {
      showToast('Connect to Claude session first to sign out.', true);
      return;
    }
    st.authBusyServer = scopedName;
    render();
    try {
      await mcpAuth.clearAuth(scopedName);
      await refreshMcpStatus();
      const cat = await fetchCatalog();
      applyCatalog(cat);
      await refreshCurrentDetail();
      showToast('Signed out');
    } catch (err) {
      showToast(err.message || 'Failed to sign out', true);
    } finally {
      st.authBusyServer = '';
      render();
    }
  }

  async function handleSaveEnv(plugin, vars) {
    if (!vars || !Object.keys(vars).length) {
      showToast('Enter at least one value to save.', true);
      return;
    }
    st.busyId = plugin.pluginId;
    render();
    try {
      const resp = await savePluginEnv(plugin.pluginId, vars);
      if (resp && resp.catalog) applyCatalog(resp.catalog);
      await refreshCurrentDetail();
      st.envOpen = false;
      if (onPluginsChanged) onPluginsChanged();
      showToast(`Saved ${resp.updatedKeys.length} key${resp.updatedKeys.length === 1 ? '' : 's'}`);
    } catch (err) {
      showToast(err.message || 'Failed to save keys', true);
    } finally {
      st.busyId = '';
      render();
    }
  }

  function render() {
    if (!st.open) {
      root.hidden = true;
      return;
    }
    const prevScroll = root.querySelector('.pl-scroll');
    const prevDetailId = root.getAttribute('data-detail-id') || '';
    const keepScrollTop = prevScroll && prevDetailId === (st.detailPluginId || '') ? prevScroll.scrollTop : 0;
    root.hidden = false;
    root.className = 'pl-overlay';
    root.setAttribute('data-detail-id', st.detailPluginId || '');
    root.innerHTML = '';

    const shell = document.createElement('div');
    shell.className = 'pl-shell';
    shell.setAttribute('role', 'dialog');
    shell.setAttribute('aria-modal', 'true');
    shell.setAttribute('aria-label', 'Plugins');

    const scroll = document.createElement('div');
    scroll.className = 'pl-scroll';
    scrollEl = scroll;
    scroll.addEventListener('scroll', () => {
      const sticky = scroll.querySelector('.pl-sticky-top');
      if (sticky) sticky.classList.toggle('is-scrolled', scroll.scrollTop > 6);
    }, { passive: true });

    // Detail sub-page view (screenshots 050024 / 050029)
    if (st.detailPluginId && st.catalog) {
      const plugin = st.catalog.plugins.find((p) => p.pluginId === st.detailPluginId);
      if (plugin) {
        scroll.append(renderPluginDetail({
          plugin,
          detail: st.detailData,
          loadingDetail: st.detailLoading,
          busyId: st.busyId,
          onBack: () => {
            st.detailPluginId = null;
            st.detailData = null;
            st.envOpen = false;
            st.pendingFinishSetup = false;
            st.pendingScrollSetup = false;
            render();
          },
          onInstall: handleInstall,
          onToggle: handleToggle,
          onUninstall: handleUninstall,
          onFinishSetup: handleFinishSetup,
          oauthFlows: st.oauthFlows,
          mcpStatuses: st.mcpStatuses,
          authBusyServer: st.authBusyServer,
          envOpen: st.envOpen,
          onToggleEnvForm: () => { st.envOpen = !st.envOpen; render(); },
          onSaveEnv: handleSaveEnv,
          onOAuthStart: handleOAuthStart,
          onOAuthReconnect: handleReconnectOnly,
          onOAuthSubmit: handleOAuthSubmit,
          onOAuthCancel: handleOAuthCancel,
          onOAuthClear: handleOAuthClear,
          onCopyText: async (txt, msg) => {
            try {
              await navigator.clipboard.writeText(txt);
              showToast(msg || `Copied ${txt}`);
            } catch {
              showToast(msg || txt);
            }
          },
        }));
      } else {
        st.detailPluginId = null;
      }
    }

    // Separate categories page module (Show all →): full-page category
    // browser replacing the browse view while open.
    if (!st.detailPluginId && st.categoriesOpen && st.catalog) {
      scroll.append(renderCategoriesPage({
        categories: st.catalog.categories || [],
        onBack: () => { st.categoriesOpen = false; render(); },
        onOpenAdd: () => { st.subView = 'add-menu'; render(); },
        onPickCategory: pickCategory,
      }));
    }

    if (!st.detailPluginId && !st.categoriesOpen) {
      // Top Header: Plugins + ... + Close
      const head = document.createElement('header');
      head.className = 'pl-header';
      const title = document.createElement('h1');
      title.className = 'pl-title';
      title.textContent = 'Plugins';

      const headRight = document.createElement('div');
      headRight.className = 'pl-head-right';

      const moreWrap = document.createElement('div');
      moreWrap.className = 'pl-more-wrap';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'pl-icon-btn';
      moreBtn.setAttribute('aria-label', 'Plugins menu');
      moreBtn.innerHTML = ICONS.dots;
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        st.moreMenuOpen = !st.moreMenuOpen;
        render();
      });

      const moreMenu = document.createElement('div');
      moreMenu.className = 'pl-pop-menu';
      moreMenu.hidden = !st.moreMenuOpen;
      for (const [label, fn] of [
        ['Manage marketplaces', () => { st.moreMenuOpen = false; st.subView = 'marketplaces'; render(); }],
        ['Custom MCP connectors', () => { st.moreMenuOpen = false; st.subView = 'connectors-mgr'; render(); }],
        ['Refresh catalog', () => { st.moreMenuOpen = false; loadCatalog(true); }],
      ]) {
        const mi = document.createElement('button');
        mi.type = 'button';
        mi.className = 'pl-pop-item';
        mi.textContent = label;
        mi.addEventListener('click', fn);
        moreMenu.append(mi);
      }
      moreWrap.append(moreBtn, moreMenu);

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'pl-icon-btn';
      closeBtn.setAttribute('aria-label', 'Close plugins');
      closeBtn.innerHTML = ICONS.close;
      closeBtn.addEventListener('click', onClose);
      headRight.append(moreWrap, closeBtn);
      head.append(title, headRight);

      // Search + Filter + Add ▾ toolbar row
      const toolbar = document.createElement('div');
      toolbar.className = 'pl-toolbar';

      const searchWrap = document.createElement('div');
      searchWrap.className = 'pl-search-wrap';
      const sIcon = document.createElement('span');
      sIcon.className = 'pl-search-ic';
      sIcon.innerHTML = ICONS.search;
      const searchInput = document.createElement('input');
      searchInput.type = 'search';
      searchInput.className = 'pl-search-input';
      searchInput.placeholder = 'Search';
      searchInput.value = st.query;
      searchInput.setAttribute('aria-label', 'Search plugins');

      const suggestBox = document.createElement('div');
      suggestBox.className = 'pl-suggest-box';
      suggestBox.hidden = true;

      const updateSuggestions = () => {
        const q = searchInput.value.trim().toLowerCase();
        if (!q || !st.suggestOpen || !st.catalog) {
          suggestBox.hidden = true;
          return;
        }
        const hits = st.catalog.plugins
          .filter((p) => `${p.name} ${p.displayName} ${p.authorName} ${p.description}`.toLowerCase().includes(q))
          .sort((a, b) => (b.installs || 0) - (a.installs || 0))
          .slice(0, 5);
        if (!hits.length) {
          suggestBox.hidden = true;
          return;
        }
        suggestBox.innerHTML = '';
        for (const p of hits) {
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'pl-suggest-item';
          const tile = buildTile(p);
          tile.classList.add('pl-tile-sm');
          const txt = document.createElement('div');
          txt.className = 'pl-suggest-txt';
          const nm = document.createElement('div');
          nm.className = 'pl-suggest-name';
          nm.textContent = p.displayName || p.name;
          const meta = document.createElement('div');
          meta.className = 'pl-suggest-meta';
          meta.textContent = `${p.kind === 'connector' ? 'Connector' : 'Plugin'} · By ${p.authorName}`;
          txt.append(nm, meta);
          item.append(tile, txt);
          item.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            openDetail(p);
          });
          suggestBox.append(item);
        }
        const seeAll = document.createElement('button');
        seeAll.type = 'button';
        seeAll.className = 'pl-suggest-all';
        seeAll.innerHTML = `${ICONS.search}<span>See all results</span>`;
        seeAll.addEventListener('mousedown', (ev) => {
          ev.preventDefault();
          st.suggestOpen = false;
          suggestBox.hidden = true;
          render();
        });
        suggestBox.append(seeAll);
        suggestBox.hidden = false;
      };

      searchInput.addEventListener('input', () => {
        st.query = searchInput.value;
        st.suggestOpen = Boolean(st.query.trim());
        st.showAllSection = '';
        st.listLimit = 40;
        updateSuggestions();
        // Live-update results below without losing input focus
        const nextResults = buildBodyContent();
        const prevResults = scroll.querySelector('.pl-results-slot');
        if (prevResults) prevResults.replaceWith(nextResults);
      });
      searchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          st.suggestOpen = false;
          suggestBox.hidden = true;
        }
      });
      searchInput.addEventListener('blur', () => {
        setTimeout(() => { suggestBox.hidden = true; }, 120);
      });
      // Active filter chips inside the search bar (claude.ai style): the
      // category chip plus Verified/Community chips, each with an × that
      // clears only that filter. Rendered as one inline container so they
      // sit side by side in front of the search input.
      const activeChips = [];
      if (st.category) {
        const catLabel = ((st.catalog && st.catalog.categories) || [])
          .find((c) => c.name === st.category)?.label || st.category;
        activeChips.push({ label: catLabel, clear: () => { st.category = ''; } });
      }
      if (st.officialOnly) activeChips.push({ label: 'Verified', clear: () => { st.officialOnly = false; } });
      if (st.communityOnly) activeChips.push({ label: 'Community', clear: () => { st.communityOnly = false; } });
      if (activeChips.length) {
        const chips = document.createElement('div');
        chips.className = 'pl-filter-chips';
        for (const c of activeChips) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'pl-filter-chip';
          chip.setAttribute('aria-label', `Clear ${c.label} filter`);
          const chipTxt = document.createElement('span');
          chipTxt.textContent = c.label;
          const chipX = document.createElement('span');
          chipX.className = 'pl-filter-chip-x';
          chipX.innerHTML = ICONS.close;
          chip.append(chipTxt, chipX);
          chip.addEventListener('click', () => {
            c.clear();
            st.listLimit = 40;
            render();
          });
          chips.append(chip);
        }
        searchWrap.append(sIcon, chips, searchInput, suggestBox);
      } else {
        searchWrap.append(sIcon, searchInput, suggestBox);
      }

      const filterBtn = document.createElement('button');
      filterBtn.type = 'button';
      filterBtn.className = `pl-icon-btn${(st.filterOpen || st.officialOnly || st.communityOnly || st.category) ? ' active' : ''}`;
      filterBtn.title = 'Filter plugins';
      filterBtn.setAttribute('aria-label', 'Filter plugins');
      filterBtn.innerHTML = PLUGIN_ICONS.filter;
      filterBtn.addEventListener('click', () => {
        st.filterOpen = true;
        render();
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'pl-add-btn';
      addBtn.innerHTML = `<span>Add</span>${ICONS.chevDown}`;
      addBtn.addEventListener('click', () => {
        st.subView = 'add-menu';
        render();
      });

      toolbar.append(searchWrap, filterBtn, addBtn);

      // Segmented filter pills: All | Connectors | Skills | Installed
      const seg = document.createElement('div');
      seg.className = 'pl-segs';
      const instCount = st.catalog ? st.catalog.installedCount || 0 : 0;
      for (const [id, lbl] of [
        ['all', 'All'],
        ['connectors', 'Connectors'],
        ['skills', 'Skills'],
        ['installed', instCount ? `Installed (${instCount})` : 'Installed'],
      ]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `pl-seg${st.tab === id && !st.showAllSection ? ' active' : ''}`;
        b.textContent = lbl;
        b.addEventListener('click', () => {
          st.tab = id;
          st.showAllSection = '';
          st.listLimit = 40;
          render();
        });
        seg.append(b);
      }

      const stickyTop = document.createElement('div');
      stickyTop.className = 'pl-browse-sticky pl-sticky-top';
      stickyTop.append(head, toolbar, seg);

      const browseBody = document.createElement('div');
      browseBody.className = 'pl-browse-body';

      browseBody.append(buildBodyContent());
      scroll.append(stickyTop, browseBody);
    }

    shell.append(scroll);

    // Toast notification banner
    toastEl = document.createElement('div');
    toastEl.className = 'pl-toast';
    toastEl.hidden = true;
    shell.append(toastEl);
    renderToastOnly();

    root.append(shell);
    if (keepScrollTop > 0) {
      scroll.scrollTop = keepScrollTop;
      const sticky = scroll.querySelector('.pl-sticky-top');
      if (sticky) sticky.classList.toggle('is-scrolled', keepScrollTop > 6);
    }

    observeListSentinel();

    // Pad the search input around the filter chips (measure after attach)
    const fChips = root.querySelector('.pl-filter-chips');
    const sInput = root.querySelector('.pl-search-input');
    if (fChips && sInput) {
      const pad = fChips.offsetLeft + fChips.offsetWidth + 8;
      if (Number.isFinite(pad) && pad > 34) sInput.style.paddingLeft = `${pad}px`;
    }

    // Filter bottom sheet — Verified / Community (claude.ai style)
    if (!st.subView && !st.detailPluginId && !st.categoriesOpen && st.filterOpen && st.catalog) {
        root.append(renderFilterSheet({
          officialOnly: st.officialOnly,
          communityOnly: st.communityOnly,
          onPick: (id) => {
            if (id === 'verified') {
              st.officialOnly = !st.officialOnly;
              st.communityOnly = false;
            } else {
              st.communityOnly = !st.communityOnly;
              st.officialOnly = false;
            }
            st.filterOpen = false;
            st.listLimit = 40;
            render();
          },
          onClose: () => { st.filterOpen = false; render(); },
        }));
      }

      // Sub-modals / bottom sheets
      const closeSub = () => { st.subView = null; render(); };
    if (st.subView === 'add-menu') {
      root.append(renderAddMenuSheet({
        onClose: closeSub,
        onPick: (id) => {
          if (id === 'upload') st.subView = 'upload-plugin';
          else if (id === 'connector') st.subView = 'add-connector';
          else if (id === 'create') st.subView = 'create-plugin';
          else if (id === 'marketplace') st.subView = 'mkt-choice';
          else if (id === 'create-claude') {
            st.subView = null;
            onClose();
            if (onCreateWithClaude) onCreateWithClaude();
            return;
          }
          render();
        },
      }));
    } else if (st.subView === 'mkt-choice') {
      root.append(renderMarketplaceChoiceModal({
        onClose: closeSub,
        onBrowseOfficial: () => { st.subView = 'official'; render(); },
        onAddRepo: () => { st.subView = 'add-repo'; render(); },
      }));
    } else if (st.subView === 'add-repo') {
      root.append(renderAddRepoModal({
        onClose: closeSub,
        onSync: async ({ source, autoUpdate }) => {
          const res = await addMarketplace({ source, autoUpdate });
          applyCatalog(res.catalog);
          st.subView = null;
          showToast(`Synced ${source}`);
          render();
        },
      }));
    } else if (st.subView === 'add-connector') {
      root.append(renderAddConnectorModal({
        onClose: closeSub,
        onSubmit: async (payload) => {
          const res = await addCustomConnector(payload);
          applyCatalog(res.catalog);
          st.subView = null;
          showToast(`Connected ${payload.name}`);
          if (onPluginsChanged) onPluginsChanged();
          render();
        },
      }));
    } else if (st.subView === 'create-plugin') {
      root.append(renderCreatePluginModal({
        onClose: closeSub,
        onSubmit: async (payload) => {
          const res = await createPlugin(payload);
          applyCatalog(res.catalog);
          st.subView = null;
          showToast(res.message || `Created ${payload.name}`);
          if (onPluginsChanged) onPluginsChanged();
          render();
        },
      }));
    } else if (st.subView === 'upload-plugin') {
      root.append(renderUploadPluginModal({
        onClose: closeSub,
        onSubmit: async (payload) => {
          const res = await uploadPlugin(payload);
          applyCatalog(res.catalog);
          st.subView = null;
          showToast(res.message || 'Uploaded plugin');
          if (onPluginsChanged) onPluginsChanged();
          render();
        },
      }));
    } else if (st.subView === 'marketplaces' || st.subView === 'official' || st.subView === 'connectors-mgr') {
      const mode = st.subView === 'official' ? 'official' : st.subView === 'connectors-mgr' ? 'connectors' : 'marketplaces';
      root.append(renderMarketplacesModal({
        mode,
        marketplaces: (st.catalog && st.catalog.marketplaces) || [],
        officialSources: (st.catalog && st.catalog.officialSources) || [],
        mcpServers: (st.catalog && st.catalog.mcpServers) || [],
        busyKey: st.busyKey,
        onClose: closeSub,
        onOpenAddRepo: () => { st.subView = 'add-repo'; render(); },
        onAddCustomConnector: () => { st.subView = 'add-connector'; render(); },
        onAddSource: async (repo) => {
          st.busyKey = `src:${repo}`;
          render();
          try {
            const res = await addMarketplace({ source: repo, autoUpdate: true });
            applyCatalog(res.catalog);
            showToast(`Added ${repo}`);
          } catch (err) {
            showToast(err.message || 'Sync failed', true);
          } finally {
            st.busyKey = '';
            render();
          }
        },
        onUpdateMkt: async (name) => {
          st.busyKey = `upd:${name}`;
          render();
          try {
            const res = await updateMarketplace(name);
            applyCatalog(res.catalog);
            showToast(`Updated ${name}`);
          } catch (err) {
            showToast(err.message || 'Update failed', true);
          } finally {
            st.busyKey = '';
            render();
          }
        },
        onRemoveMkt: async (name) => {
          st.busyKey = `rm:${name}`;
          render();
          try {
            const res = await removeMarketplace(name);
            applyCatalog(res.catalog);
            showToast(`Removed ${name}`);
          } catch (err) {
            showToast(err.message || 'Remove failed', true);
          } finally {
            st.busyKey = '';
            render();
          }
        },
        onToggleAutoUpdate: async (name, val) => {
          try {
            const res = await setMarketplaceAutoUpdate(name, val);
            applyCatalog(res.catalog);
          } catch (err) {
            showToast(err.message || 'Failed to update setting', true);
          }
        },
        onRemoveConnector: async (name, scope) => {
          st.busyKey = `mcp:${name}`;
          render();
          try {
            const res = await removeCustomConnector(name, scope);
            applyCatalog(res.catalog);
            showToast(`Removed connector ${name}`);
            if (onPluginsChanged) onPluginsChanged();
          } catch (err) {
            showToast(err.message || 'Remove failed', true);
          } finally {
            st.busyKey = '';
            render();
          }
        },
      }));
    }
  }

  function buildBodyContent() {
    const slot = document.createElement('div');
    slot.className = 'pl-results-slot';

    if (st.loading && !st.catalog) {
      const ld = document.createElement('div');
      ld.className = 'pl-state-msg';
      ld.innerHTML = '<span class="pl-spin" aria-hidden="true"></span><span>Loading Anthropic plugin catalog…</span>';
      slot.append(ld);
      return slot;
    }

    if (st.error && !st.catalog) {
      const err = document.createElement('div');
      err.className = 'pl-state-msg is-err';
      err.textContent = st.error;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'pl-btn-secondary';
      retry.textContent = 'Retry';
      retry.addEventListener('click', () => loadCatalog(true));
      err.append(retry);
      slot.append(err);
      return slot;
    }

    const warnings = (st.catalog && st.catalog.warnings) || [];
    if (warnings.length) {
      const wb = document.createElement('div');
      wb.className = 'pl-info-banner pl-warn-banner';
      const wTxt = document.createElement('span');
      wTxt.textContent = warnings.join(' ');
      wb.append(wTxt);
      if (((st.catalog && st.catalog.plugins) || []).length === 0) {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'pl-btn-secondary pl-warn-retry';
        retry.textContent = st.loading ? 'Retrying…' : 'Retry';
        retry.disabled = st.loading;
        retry.addEventListener('click', () => loadCatalog(true));
        wb.append(retry);
      }
      slot.append(wb);
    }

    const hasFilter = Boolean(st.query.trim() || st.category || st.officialOnly || st.communityOnly);
    const isHome = st.tab === 'all' && !hasFilter && !st.showAllSection;

    if (isHome) {
      const all = (st.catalog && st.catalog.plugins) || [];
      const installed = all.filter((p) => p.installed);
      const customMcp = (st.catalog && st.catalog.mcpServers) || [];

      if (installed.length) {
        slot.append(renderSection(`Installed (${installed.length})`, installed.slice(0, 6), {
          onShowAll: installed.length > 6 ? () => { st.tab = 'installed'; render(); } : null,
        }));
      }
      if (customMcp.length) {
        const mcpBanner = document.createElement('button');
        mcpBanner.type = 'button';
        mcpBanner.className = 'pl-mcp-banner';
        mcpBanner.innerHTML = `${PLUGIN_ICONS.plug}<span>${customMcp.length} custom MCP connector${customMcp.length === 1 ? '' : 's'} configured</span>${PLUGIN_ICONS.arrowRight}`;
        mcpBanner.addEventListener('click', () => { st.subView = 'connectors-mgr'; render(); });
        slot.append(mcpBanner);
      }

      const mostUsed = [...all]
        .sort((a, b) => (b.installs || 0) - (a.installs || 0))
        .slice(0, 6);
      const connectors = all
        .filter((p) => p.kind === 'connector')
        .sort((a, b) => (b.installs || 0) - (a.installs || 0))
        .slice(0, 6);
      const knowledge = all
        .filter((p) => p.marketplaceName === 'knowledge-work-plugins' && p.sourceType === 'local')
        .slice(0, 6);

      slot.append(renderSection('Most used', mostUsed, {
        onShowAll: () => { st.showAllSection = 'most-used'; render(); },
      }));
      slot.append(renderSection('Connectors', connectors, {
        onShowAll: () => { st.tab = 'connectors'; render(); },
      }));
      if (knowledge.length) {
        slot.append(renderSection('Knowledge work', knowledge, {
          onShowAll: () => { st.showAllSection = 'knowledge'; render(); },
        }));
      }

      // Categories section (claude.ai style): header + Show all → opens the
      // separate categories page module; rows below jump straight to the
      // filtered list for that category.
      const cats = (st.catalog && st.catalog.categories) || [];
      if (cats.length) {
        const catSec = document.createElement('section');
        catSec.className = 'pl-section';
        const catHead = document.createElement('div');
        catHead.className = 'pl-section-head';
        const catTitle = document.createElement('h3');
        catTitle.className = 'pl-section-title';
        catTitle.textContent = 'Categories';
        catHead.append(catTitle);
        const catShow = document.createElement('button');
        catShow.type = 'button';
        catShow.className = 'pl-show-all-btn';
        catShow.innerHTML = `<span>Show all</span>${PLUGIN_ICONS.arrowRight}`;
        catShow.addEventListener('click', () => {
          st.categoriesOpen = true;
          render();
        });
        catHead.append(catShow);
        catSec.append(catHead);
        const catRows = document.createElement('div');
        catRows.className = 'pl-cats-inline';
        for (const c of cats.slice(0, 10)) {
          catRows.append(renderCategoryRow(c, { onClick: pickCategory }));
        }
        catSec.append(catRows);
        slot.append(catSec);
      }

      const foot = document.createElement('div');
      foot.className = 'pl-catalog-foot';
      foot.textContent = `${all.length} plugins synced from official & configured marketplaces`;
      slot.append(foot);
      return slot;
    }

    let list = filteredPlugins();
    let heading = st.tab === 'connectors'
      ? `Connectors (${list.length})`
      : st.tab === 'skills'
        ? `Skills (${list.length})`
        : st.tab === 'installed'
          ? `Installed (${list.length})`
          : `Results (${list.length})`;

    if (st.showAllSection === 'most-used') {
      heading = `Most used (${list.length})`;
    } else if (st.showAllSection === 'knowledge') {
      list = list.filter((p) => p.marketplaceName === 'knowledge-work-plugins');
      heading = `Knowledge work (${list.length})`;
    }

    const visible = list.slice(0, st.listLimit);
    slot.append(renderSection(heading, visible, {
      emptyMsg: st.tab === 'installed'
        ? 'No plugins installed yet. Tap + on any plugin to install it.'
        : 'No plugins match your search.',
    }));

    // Infinite scroll: a sentinel at the list tail auto-loads the next
    // page while the user scrolls (replaces the old "Show more" button).
    if (list.length > st.listLimit) {
      const sentinel = document.createElement('div');
      sentinel.className = 'pl-load-sentinel';
      sentinel.setAttribute('aria-hidden', 'true');
      slot.append(sentinel);
    }

    return slot;
  }

  // Close `...` menu on outside clicks
  document.addEventListener('click', () => {
    if (st.moreMenuOpen) {
      st.moreMenuOpen = false;
      render();
    }
  });

  function setOpen(open) {
    st.open = Boolean(open);
    if (typeof onOpenChange === 'function') onOpenChange(st.open);
    if (st.open) {
      if (!st.catalog) loadCatalog(false);
      else render();
    } else {
      st.moreMenuOpen = false;
      st.subView = null;
      st.suggestOpen = false;
      st.filterOpen = false;
      if (listObserver) {
        listObserver.disconnect();
        listObserver = null;
      }
      root.hidden = true;
    }
  }

  async function handleOAuthComplete(ev) {
    if (!ev || !ev.serverName) return;
    const srv = String(ev.serverName);
    if (ev.ok) {
      bumpFlowGen(srv);
      const next = { ...st.oauthFlows };
      delete next[srv];
      st.oauthFlows = next;
      try {
        await refreshMcpStatus();
        const cat = await fetchCatalog();
        applyCatalog(cat);
        await refreshCurrentDetail();
      } catch {}
      if (ev.connected === false) {
        showToast(`Signed in, but reconnect failed: ${ev.reconnectError || 'Retry via Reconnect'}`, true);
      } else {
        const tc = Number.isFinite(Number(ev.toolCount)) ? Number(ev.toolCount) : 0;
        showToast(tc > 0 ? `Signed in & connected (${tc} tool${tc === 1 ? '' : 's'})` : 'Signed in & connected');
      }
      render();
    } else {
      st.oauthFlows = {
        ...st.oauthFlows,
        [srv]: {
          ...(st.oauthFlows[srv] || { authUrl: '', redirectMode: 'automatic' }),
          stage: 'waiting',
          error: ev.error || 'OAuth sign-in failed',
        },
      };
      showToast(ev.error || 'OAuth sign-in failed', true);
      render();
    }
  }

  return {
    setOpen,
    handleOAuthComplete,
    refresh: () => loadCatalog(true),
    isOpen: () => st.open,
    hasSubView: () => Boolean(st.subView || st.detailPluginId || st.categoriesOpen),
    closeTop: () => {
      if (st.subView) { st.subView = null; render(); return true; }
      if (st.detailPluginId) { st.detailPluginId = null; st.detailData = null; render(); return true; }
      if (st.categoriesOpen) { st.categoriesOpen = false; render(); return true; }
      return false;
    },
  };
}
