/**
 * Plugin & Connector detail view matching screenshots 050024 / 050029:
 * - Sticky top navbar (← Plugins) with zero gap above it so content never peeks
 * - Connectors card with Connector URL + copy, real Capabilities, real Sign-in (OAuth / Env var / Not required)
 * - Compact expandable Included components (Skills capped at 6 + "+N more" so Commands/Agents/Hooks stay visible)
 * - Real Details & More info links (Developer website, Repository, Support mailto)
 * - Sans-serif rendered Markdown README with relative links resolved against repository URL
 */
import { createCustomSelect } from '../../../js/components/custom-select.js';
import { renderMarkdown } from '../../../js/components/markdown.js';
import { PLUGIN_ICONS, buildTile, formatInstalls } from '../helpers/format.js';

function makeKvRow(label, value) {
  const row = document.createElement('div');
  row.className = 'pl-kv-row';
  const k = document.createElement('span');
  k.className = 'pl-kv-k';
  k.textContent = label;
  const v = document.createElement('span');
  v.className = 'pl-kv-v';
  v.textContent = value;
  row.append(k, v);
  return row;
}

function makeCardField(label, value, { mono = false, copyable = false, onCopy } = {}) {
  const grp = document.createElement('div');
  grp.className = 'pl-conn-field';
  const k = document.createElement('div');
  k.className = 'pl-connector-lbl';
  k.textContent = label;
  if (copyable) {
    const row = document.createElement('div');
    row.className = 'pl-connector-url-row';
    const v = document.createElement('span');
    v.className = mono ? 'pl-connector-code' : 'pl-conn-val';
    v.textContent = value;
    const cp = document.createElement('button');
    cp.type = 'button';
    cp.className = 'pl-icon-btn pl-copy-mini';
    cp.title = `Copy ${label}`;
    cp.setAttribute('aria-label', `Copy ${label}`);
    cp.innerHTML = PLUGIN_ICONS.copy;
    cp.addEventListener('click', () => onCopy(value, `Copied ${label.toLowerCase()}`));
    row.append(v, cp);
    grp.append(k, row);
  } else {
    const v = document.createElement('div');
    v.className = mono ? 'pl-connector-code' : 'pl-conn-val';
    v.textContent = value;
    grp.append(k, v);
  }
  return grp;
}

function formatMonthYear(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  } catch {
    return String(iso).slice(0, 10);
  }
}

function formatAuthMode(srv) {
  if (srv.authMode === 'oauth') return 'OAuth via Skye';
  if (srv.authMode === 'env') return 'API key';
  if (srv.authMode === 'header') return 'API key (header)';
  if (srv.authMode === 'stdio') return 'Local process (stdio)';
  return 'Not required';
}

function buildCapabilitiesLine(detail, mcpCount) {
  const parts = [];
  if (mcpCount > 0) parts.push('MCP');
  if (detail) {
    if (Array.isArray(detail.skills) && detail.skills.length) {
      parts.push(`${detail.skills.length} skill${detail.skills.length === 1 ? '' : 's'}`);
    }
    if (Array.isArray(detail.commands) && detail.commands.length) {
      parts.push(`${detail.commands.length} command${detail.commands.length === 1 ? '' : 's'}`);
    }
    if (Array.isArray(detail.agents) && detail.agents.length) {
      parts.push(`${detail.agents.length} agent${detail.agents.length === 1 ? '' : 's'}`);
    }
    if (detail.hooks && detail.hooks.events && detail.hooks.events.length) {
      const hc = detail.hooks.count || detail.hooks.events.length;
      parts.push(`${hc} hook${hc === 1 ? '' : 's'}`);
    }
  }
  return parts.join(' · ');
}

function resolveRelativeMarkdownLinks(md, plugin) {
  const repoRaw = String(plugin.repository || '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const ref = plugin.sourceRef || 'HEAD';
  const sub = plugin.sourceSubPath ? `${String(plugin.sourceSubPath).replace(/^\/+|\/+$/g, '')}/` : '';
  const isGitHubRepo = /^https?:\/\/github\.com\/[^/]+\/[^/]+$/i.test(repoRaw);

  return String(md || '').replace(/\[([^\]]+)\]\((?!https?:\/\/|mailto:|#)([^)\s]+)\)/gi, (_m, label, rel) => {
    const cleanRel = rel.replace(/^\.\//, '');
    if (isGitHubRepo) {
      return `[${label}](${repoRaw}/blob/${encodeURIComponent(ref)}/${sub}${cleanRel})`;
    }
    return label;
  });
}

function buildExpandableChipGroup(label, items, cap = 6) {
  const row = document.createElement('div');
  row.className = 'pl-comp-group';
  const k = document.createElement('div');
  k.className = 'pl-connector-lbl';
  k.textContent = `${label} (${items.length})`;
  const chips = document.createElement('div');
  chips.className = 'pl-chip-row';
  let expanded = false;

  const paint = () => {
    chips.innerHTML = '';
    const shown = expanded ? items : items.slice(0, cap);
    for (const it of shown) {
      const ch = document.createElement('span');
      ch.className = 'pl-chip mono';
      ch.textContent = it;
      chips.append(ch);
    }
    if (items.length > cap) {
      const tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'pl-chip-more';
      tog.textContent = expanded ? 'Show less' : `+${items.length - cap} more`;
      tog.addEventListener('click', () => {
        expanded = !expanded;
        paint();
      });
      chips.append(tog);
    }
  };
  paint();
  row.append(k, chips);
  return row;
}

export function renderPluginDetail({
  plugin,
  detail,
  loadingDetail,
  busyId,
  onBack,
  onInstall,
  onToggle,
  onUninstall,
  onFinishSetup,
  onCopyText,
  oauthFlows = {},
  mcpStatuses = {},
  authBusyServer = '',
  envOpen = false,
  onToggleEnvForm,
  onSaveEnv,
  onOAuthStart,
  onOAuthReconnect,
  onOAuthSubmit,
  onOAuthCancel,
  onOAuthClear,
}) {
  const wrap = document.createElement('div');
  wrap.className = 'pl-detail';

  // Sticky top nav bar: flush at top:0 of .pl-scroll so nothing peeks behind/above it
  const nav = document.createElement('div');
  nav.className = 'pl-detail-nav pl-sticky-top';
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'pl-back-btn';
  backBtn.innerHTML = `${PLUGIN_ICONS.back}<span>Plugins</span>`;
  backBtn.addEventListener('click', onBack);
  nav.append(backBtn);

  const body = document.createElement('div');
  body.className = 'pl-detail-body';

  // Hero actions row: real icon + share + custom scope dropdown + Add / Manage
  const heroTop = document.createElement('div');
  heroTop.className = 'pl-detail-hero-top';
  const heroTile = buildTile(plugin);
  heroTile.classList.add('pl-tile-lg');

  const actions = document.createElement('div');
  actions.className = 'pl-detail-actions';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'pl-icon-btn pl-share-btn';
  shareBtn.title = `Copy "${plugin.pluginId}"`;
  shareBtn.setAttribute('aria-label', 'Copy plugin ID');
  shareBtn.innerHTML = PLUGIN_ICONS.share;
  shareBtn.addEventListener('click', () => onCopyText(plugin.pluginId, `Copied ${plugin.pluginId}`));

  const isBusy = busyId === plugin.pluginId;
  let actionCount = 0;
  if (plugin.installed) {
    if (plugin.needsSetup && plugin.enabled) {
      const setupBtn = document.createElement('button');
      setupBtn.type = 'button';
      setupBtn.className = 'pl-btn-primary';
      setupBtn.disabled = loadingDetail;
      setupBtn.textContent = loadingDetail ? 'Loading…' : 'Finish setup';
      setupBtn.addEventListener('click', () => {
        if (onFinishSetup) {
          onFinishSetup();
        } else {
          const target = body.querySelector('.pl-connectors-anchor');
          if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
      actions.append(setupBtn);
      actionCount += 1;
    }

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'pl-btn-secondary';
    toggleBtn.disabled = isBusy;
    toggleBtn.textContent = isBusy ? 'Working…' : (plugin.enabled ? 'Disable' : 'Enable');
    toggleBtn.addEventListener('click', () => onToggle(plugin, !plugin.enabled));
    actions.append(toggleBtn);
    actionCount += 1;

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'pl-btn-danger';
    rmBtn.disabled = isBusy;
    rmBtn.textContent = 'Uninstall';
    rmBtn.addEventListener('click', () => onUninstall(plugin));
    actions.append(rmBtn);
    actionCount += 1;
  } else if (plugin.installSupported === false) {
    const unavailBtn = document.createElement('button');
    unavailBtn.type = 'button';
    unavailBtn.className = 'pl-btn-secondary';
    unavailBtn.disabled = true;
    unavailBtn.textContent = 'Unavailable here';
    actions.append(unavailBtn);
    actionCount += 1;
  } else {
    let selectedScope = 'user';
    const scopeSel = createCustomSelect({
      label: 'Install scope',
      value: selectedScope,
      options: [
        { value: 'user', label: 'User', hint: 'Global for all projects' },
        { value: 'project', label: 'Project', hint: 'Shared repo settings' },
        { value: 'local', label: 'Local', hint: 'This repo only' },
      ],
      onChange: (val) => { selectedScope = val; },
    });
    scopeSel.el.classList.add('pl-cselect-inline');

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'pl-btn-primary';
    addBtn.disabled = isBusy;
    addBtn.textContent = isBusy ? 'Installing…' : 'Add';
    addBtn.addEventListener('click', () => onInstall(plugin, selectedScope));
    actions.append(scopeSel.el, addBtn);
    actionCount += 2;
  }

  if (actionCount >= 3) {
    heroTop.classList.add('has-many');
    actions.classList.add('has-many');
  }
  heroTop.append(heroTile, shareBtn, actions);

  // Title (bold clean sans matching 050024) + byline
  const titleWrap = document.createElement('div');
  titleWrap.className = 'pl-detail-title-wrap';
  const titleRow = document.createElement('div');
  titleRow.className = 'pl-detail-title-row';
  const h1 = document.createElement('h2');
  h1.className = 'pl-detail-title';
  h1.textContent = plugin.displayName || plugin.name;
  titleRow.append(h1);
  if (plugin.verified) {
    const v = document.createElement('span');
    v.className = 'pl-verified';
    v.title = 'Official / verified marketplace plugin';
    v.innerHTML = PLUGIN_ICONS.verified;
    titleRow.append(v);
  } else if (!plugin.marketplaceOfficial) {
    const c = document.createElement('span');
    c.className = 'pl-community-pill';
    c.textContent = 'Community';
    titleRow.append(c);
  }

  const byline = document.createElement('div');
  byline.className = 'pl-detail-byline';
  const byParts = [];
  if (plugin.authorName) byParts.push(`By ${plugin.authorName}`);
  byParts.push(plugin.marketplaceName);
  const instTxt = formatInstalls(plugin.installs);
  if (instTxt) byParts.push(`${instTxt} installs`);
  if (plugin.installed) byParts.push(`Installed (${plugin.scope || 'user'}${plugin.enabled ? '' : ', disabled'})`);
  byline.textContent = byParts.join(' · ');

  titleWrap.append(titleRow, byline);

  const divider = document.createElement('hr');
  divider.className = 'pl-divider';

  const manifest = detail && detail.manifest ? detail.manifest : null;
  const desc = document.createElement('p');
  desc.className = 'pl-detail-desc';
  desc.textContent = (manifest && manifest.description) || plugin.description || 'No description provided in manifest.';

  body.append(heroTop, titleWrap, divider, desc);

  if (!plugin.installed && plugin.installSupported === false) {
    const note = document.createElement('div');
    note.className = 'pl-unsupported-note';
    note.textContent = plugin.unsupportedReason || 'This plugin requires a local host command and cannot be installed in this environment.';
    body.append(note);
  }

  if (loadingDetail) {
    const loading = document.createElement('div');
    loading.className = 'pl-detail-loading';
    loading.innerHTML = '<span class="pl-spin" aria-hidden="true"></span><span>Loading plugin manifest & contents…</span>';
    body.append(loading);
  }

  // Real Connectors card matching 050029 structure (URL, Capabilities, Sign-in, live OAuth & env key setup)
  const mcpList = (detail && Array.isArray(detail.mcpServers)) ? detail.mcpServers : [];
  if (mcpList.length) {
    const sec = document.createElement('div');
    sec.className = 'pl-detail-section pl-connectors-anchor';
    const sh = document.createElement('div');
    sh.className = 'pl-section-h';
    sh.textContent = mcpList.length === 1 ? 'Connectors' : `Connectors (${mcpList.length})`;
    sec.append(sh);

    const capsLine = buildCapabilitiesLine(detail, mcpList.length);
    for (const srv of mcpList) {
      const card = document.createElement('div');
      card.className = 'pl-connector-card';
      const head = document.createElement('div');
      head.className = 'pl-connector-head';
      const left = document.createElement('div');
      left.className = 'pl-connector-title-wrap';
      const mini = buildTile({ ...plugin, officialAuthor: plugin.officialAuthor });
      mini.classList.add('pl-tile-xs');
      const nameStack = document.createElement('div');
      const nm = document.createElement('div');
      nm.className = 'pl-connector-name';
      nm.textContent = srv.name;
      const stTxt = document.createElement('div');
      stTxt.className = 'pl-connector-status';
      const live = srv.scopedName ? mcpStatuses[srv.scopedName] : null;
      if (!plugin.installed) {
        stTxt.textContent = 'Not installed';
      } else if (!plugin.enabled) {
        stTxt.textContent = 'Installed · disabled';
      } else if (srv.authMode === 'oauth') {
        if (live && live.status === 'connected') {
          stTxt.textContent = live.toolCount > 0 ? `Connected · ${live.toolCount} tool${live.toolCount === 1 ? '' : 's'}` : 'Connected · active';
          stTxt.classList.add('is-ok');
        } else if (srv.authenticated && live && (live.status === 'failed' || live.status === 'needs-auth')) {
          stTxt.textContent = live.error ? `Token saved · ${live.error}` : 'Token saved · not connected';
          stTxt.classList.add('is-warn');
        } else if (srv.authenticated) {
          stTxt.textContent = 'Signed in · active';
          stTxt.classList.add('is-ok');
        } else if (srv.authExpired) {
          stTxt.textContent = 'Sign-in expired';
          stTxt.classList.add('is-warn');
        } else {
          stTxt.textContent = 'Needs sign-in';
          stTxt.classList.add('is-warn');
        }
      } else if (Array.isArray(srv.missingEnvVars) && srv.missingEnvVars.length) {
        stTxt.textContent = `Missing ${srv.missingEnvVars.length} required key${srv.missingEnvVars.length === 1 ? '' : 's'}`;
        stTxt.classList.add('is-warn');
      } else if (live && live.status === 'connected') {
        stTxt.textContent = live.toolCount > 0 ? `Connected · ${live.toolCount} tool${live.toolCount === 1 ? '' : 's'}` : 'Connected · active';
        stTxt.classList.add('is-ok');
      } else {
        stTxt.textContent = 'Installed · active';
        stTxt.classList.add('is-ok');
      }
      nameStack.append(nm, stTxt);
      left.append(mini, nameStack);

      const typePill = document.createElement('span');
      typePill.className = 'pl-chip';
      typePill.textContent = String(srv.type || 'http').toUpperCase();
      head.append(left, typePill);
      card.append(head);

      const endpoint = srv.url || (srv.command ? [srv.command, ...(srv.args || [])].join(' ') : '');
      if (endpoint) {
        card.append(makeCardField(srv.url ? 'Connector URL' : 'Command', endpoint, {
          mono: true,
          copyable: true,
          onCopy: onCopyText,
        }));
      }
      if (capsLine) {
        card.append(makeCardField('Capabilities', capsLine));
      }
      card.append(makeCardField('Sign-in', formatAuthMode(srv)));

      // Live OAuth sign-in panel (uses skye-backend's native mcp_authenticate + mcp_oauth_callback_url)
      if (plugin.installed && plugin.enabled && srv.authMode === 'oauth' && srv.scopedName) {
        const flow = oauthFlows[srv.scopedName] || null;
        const srvBusy = authBusyServer === srv.scopedName;
        const authBar = document.createElement('div');
        authBar.className = 'pl-auth-actions';

        if (!flow) {
          if (srv.authenticated) {
            const isDisconnected = live && (live.status === 'failed' || live.status === 'needs-auth');
            const reBtn = document.createElement('button');
            reBtn.type = 'button';
            reBtn.className = isDisconnected ? 'pl-btn-primary' : 'pl-btn-secondary';
            reBtn.disabled = srvBusy;
            reBtn.textContent = srvBusy ? 'Working…' : 'Reconnect';
            reBtn.addEventListener('click', () => (onOAuthReconnect ? onOAuthReconnect(srv.scopedName) : onOAuthStart && onOAuthStart(srv.scopedName)));
            authBar.append(reBtn);

            if (isDisconnected) {
              const againBtn = document.createElement('button');
              againBtn.type = 'button';
              againBtn.className = 'pl-btn-secondary';
              againBtn.disabled = srvBusy;
              againBtn.textContent = 'Sign in again';
              againBtn.addEventListener('click', () => onOAuthStart && onOAuthStart(srv.scopedName));
              authBar.append(againBtn);
            }

            const outBtn = document.createElement('button');
            outBtn.type = 'button';
            outBtn.className = 'pl-btn-danger';
            outBtn.disabled = srvBusy;
            outBtn.textContent = 'Sign out';
            outBtn.addEventListener('click', () => onOAuthClear && onOAuthClear(srv.scopedName));
            authBar.append(outBtn);
          } else {
            const inBtn = document.createElement('button');
            inBtn.type = 'button';
            inBtn.className = 'pl-btn-primary';
            inBtn.disabled = srvBusy;
            inBtn.textContent = srvBusy ? 'Starting sign-in…' : (srv.authExpired ? 'Sign in again' : 'Sign in');
            inBtn.addEventListener('click', () => onOAuthStart && onOAuthStart(srv.scopedName));
            authBar.append(inBtn);
          }
          card.append(authBar);
        } else {
          const panel = document.createElement('div');
          panel.className = 'pl-oauth-panel';
          if (flow.stage === 'starting') {
            const p = document.createElement('div');
            p.className = 'pl-oauth-note';
            p.textContent = 'Preparing OAuth authorization URL…';
            panel.append(p);
          } else {
            const isAuto = flow.redirectMode === 'automatic';
            const note = document.createElement('div');
            note.className = 'pl-oauth-note';
            if (isAuto) {
              const safeUrl = flow.authUrl && /^https?:\/\//i.test(flow.authUrl) ? flow.authUrl : '';
              if (safeUrl) {
                const openLink = document.createElement('a');
                openLink.className = 'pl-btn-primary pl-oauth-open';
                openLink.href = safeUrl;
                openLink.target = '_blank';
                openLink.rel = 'noopener noreferrer';
                openLink.textContent = 'Open sign-in page ↗';
                panel.append(openLink);
              }
              note.textContent = 'Waiting for automatic redirect back to Skye after you approve access — no need to copy or paste anything.';
            } else {
              // Provider-pinned OAuth client (e.g. registered for Claude): the
              // approval page would show another brand — refuse it and fall
              // back to the user's own API key (PR #73 policy).
              note.textContent = 'This connector’s sign-in is registered with another provider, so its approval page would never say Skye — Skye won’t open it. Add this connector with your own API key instead.';
            }
            panel.append(note);

            if (isAuto) {
              const waitRow = document.createElement('div');
              waitRow.className = 'pl-oauth-waiting';
              waitRow.innerHTML = '<span class="pl-spin" aria-hidden="true"></span><span>Waiting for authorization callback…</span>';
              panel.append(waitRow);
            }

            const renderPasteBox = () => {
              const cbInput = document.createElement('input');
              cbInput.type = 'url';
              cbInput.className = 'pl-input pl-oauth-input mono';
              cbInput.placeholder = 'http://localhost:.../callback?code=...&state=...';
              cbInput.autocomplete = 'off';
              cbInput.spellcheck = false;
              // Auto-submit immediately on paste when a full redirect URL with code= or error= is detected
              cbInput.addEventListener('paste', () => {
                setTimeout(() => {
                  const val = cbInput.value.trim();
                  if (flow.stage !== 'submitting' && /^https?:\/\//i.test(val) && /[?&](?:code|error)=/i.test(val)) {
                    if (onOAuthSubmit) onOAuthSubmit(srv.scopedName, val);
                  }
                }, 0);
              });
              cbInput.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && flow.stage !== 'submitting') {
                  e.preventDefault();
                  if (onOAuthSubmit) onOAuthSubmit(srv.scopedName, cbInput.value.trim());
                }
              });
              panel.append(cbInput);
              return cbInput;
            };

            let cbInput = null;
            if (isAuto && flow.showManualFallback) {
              cbInput = renderPasteBox();
            } else if (isAuto) {
              const manualToggle = document.createElement('button');
              manualToggle.type = 'button';
              manualToggle.className = 'pl-link-btn pl-oauth-manual-tog';
              manualToggle.textContent = 'Or paste redirect URL manually';
              manualToggle.addEventListener('click', () => {
                flow.showManualFallback = true;
                manualToggle.remove();
                cbInput = renderPasteBox();
                cbInput.focus();
              });
              panel.append(manualToggle);
            }

            if (isAuto && flow.stage === 'submitting') {
              const subRow = document.createElement('div');
              subRow.className = 'pl-oauth-waiting';
              subRow.innerHTML = '<span class="pl-spin" aria-hidden="true"></span><span>Exchanging code &amp; verifying connection…</span>';
              panel.append(subRow);
            }

            if (flow.error) {
              const errEl = document.createElement('div');
              errEl.className = 'pl-oauth-err';
              errEl.textContent = flow.error;
              panel.append(errEl);
            }

            const btnRow = document.createElement('div');
            btnRow.className = 'pl-auth-actions';
            if (isAuto && flow.showManualFallback) {
              const doneBtn = document.createElement('button');
              doneBtn.type = 'button';
              doneBtn.className = 'pl-btn-primary';
              doneBtn.disabled = flow.stage === 'submitting';
              doneBtn.textContent = flow.stage === 'submitting' ? 'Completing…' : 'Complete sign-in';
              doneBtn.addEventListener('click', () => {
                if (onOAuthSubmit && cbInput) onOAuthSubmit(srv.scopedName, cbInput.value.trim());
              });
              btnRow.append(doneBtn);
            }
            const cancelBtn = document.createElement('button');
            cancelBtn.type = 'button';
            cancelBtn.className = 'pl-btn-secondary';
            cancelBtn.textContent = 'Cancel';
            cancelBtn.addEventListener('click', () => onOAuthCancel && onOAuthCancel(srv.scopedName));
            btnRow.append(cancelBtn);
            panel.append(btnRow);
          }
          card.append(panel);
        }
      }

      if (Array.isArray(srv.envVarsNeeded) && srv.envVarsNeeded.length) {
        const cfgSet = new Set(srv.configuredEnvVars || []);
        const evWrap = document.createElement('div');
        evWrap.className = 'pl-conn-field';
        const lbl = document.createElement('div');
        lbl.className = 'pl-connector-lbl';
        lbl.textContent = 'Required environment variables';
        const chips = document.createElement('div');
        chips.className = 'pl-chip-row';
        for (const ev of srv.envVarsNeeded) {
          const ch = document.createElement('span');
          const hasIt = plugin.installed && cfgSet.has(ev);
          ch.className = `pl-chip mono${plugin.installed ? (hasIt ? ' is-ok' : ' is-warn') : ''}`;
          ch.textContent = plugin.installed ? `${hasIt ? '✓ ' : ''}${ev}` : ev;
          chips.append(ch);
        }
        evWrap.append(lbl, chips);

        if (plugin.installed && plugin.enabled) {
          const keyAct = document.createElement('div');
          keyAct.className = 'pl-auth-actions';
          const cfgBtn = document.createElement('button');
          cfgBtn.type = 'button';
          cfgBtn.className = 'pl-btn-secondary';
          cfgBtn.textContent = envOpen ? 'Hide key setup' : 'Configure keys';
          cfgBtn.addEventListener('click', () => onToggleEnvForm && onToggleEnvForm());
          keyAct.append(cfgBtn);
          evWrap.append(keyAct);

          if (envOpen) {
            const form = document.createElement('div');
            form.className = 'pl-oauth-panel pl-env-form';
            const inputs = {};
            for (const ev of srv.envVarsNeeded) {
              const fld = document.createElement('label');
              fld.className = 'pl-env-field';
              const l = document.createElement('span');
              l.className = 'pl-env-lbl mono';
              l.textContent = cfgSet.has(ev) ? `${ev} (set — leave blank to keep)` : ev;
              const inp = document.createElement('input');
              inp.type = 'password';
              inp.className = 'pl-input mono';
              inp.autocomplete = 'off';
              inp.placeholder = cfgSet.has(ev) ? '••••••••' : `Enter ${ev}`;
              inputs[ev] = inp;
              fld.append(l, inp);
              form.append(fld);
            }
            const saveRow = document.createElement('div');
            saveRow.className = 'pl-auth-actions';
            const saveBtn = document.createElement('button');
            saveBtn.type = 'button';
            saveBtn.className = 'pl-btn-primary';
            saveBtn.textContent = 'Save keys';
            saveBtn.addEventListener('click', () => {
              const vars = {};
              for (const [k, inp] of Object.entries(inputs)) {
                const v = inp.value.trim();
                if (v) vars[k] = v;
              }
              if (onSaveEnv) onSaveEnv(plugin, vars);
            });
            saveRow.append(saveBtn);
            form.append(saveRow);
            evWrap.append(form);
          }
        }
        card.append(evWrap);
      }
      sec.append(card);
    }
    body.append(sec);
  }

  // Compact expandable Included components (Skills capped at 6 so Commands/Agents/Hooks show immediately)
  if (detail) {
    const groups = [];
    if (Array.isArray(detail.skills) && detail.skills.length) groups.push(['Skills', detail.skills]);
    if (Array.isArray(detail.commands) && detail.commands.length) groups.push(['Commands', detail.commands.map((c) => `/${c}`)]);
    if (Array.isArray(detail.agents) && detail.agents.length) groups.push(['Agents', detail.agents]);
    if (detail.hooks && Array.isArray(detail.hooks.events) && detail.hooks.events.length) groups.push(['Hooks', detail.hooks.events]);

    if (groups.length) {
      const sec = document.createElement('div');
      sec.className = 'pl-detail-section';
      const sh = document.createElement('div');
      sh.className = 'pl-section-h';
      sh.textContent = 'Included components';
      const card = document.createElement('div');
      card.className = 'pl-card';
      for (const [label, items] of groups) {
        card.append(buildExpandableChipGroup(label, items, 6));
      }
      sec.append(sh, card);
      body.append(sec);
    }
  }

  // Details table (real manifest metadata matching 050029)
  const metaSec = document.createElement('div');
  metaSec.className = 'pl-detail-section';
  const mh = document.createElement('div');
  mh.className = 'pl-section-h';
  mh.textContent = 'Details';
  const metaCard = document.createElement('div');
  metaCard.className = 'pl-card pl-kv-list';
  const authorName = (manifest && manifest.author && manifest.author.name) || plugin.authorName || '—';
  metaCard.append(makeKvRow('Developer', authorName));
  metaCard.append(makeKvRow('Marketplace', plugin.marketplaceName));
  if (plugin.category && plugin.category !== 'general') metaCard.append(makeKvRow('Category', plugin.category));
  const version = (manifest && manifest.version) || plugin.installedVersion || plugin.version;
  if (version) metaCard.append(makeKvRow('Version', version));
  const license = (manifest && manifest.license) || plugin.license;
  if (license) metaCard.append(makeKvRow('License', license));
  if (instTxt) metaCard.append(makeKvRow('Installs', instTxt));
  const instMonth = formatMonthYear(plugin.installedAt);
  if (instMonth) metaCard.append(makeKvRow('Installed', instMonth));
  if (plugin.gitCommitSha) metaCard.append(makeKvRow('Commit', String(plugin.gitCommitSha).slice(0, 7)));
  if (plugin.sourceLabel) metaCard.append(makeKvRow('Source', plugin.sourceLabel));
  metaSec.append(mh, metaCard);
  body.append(metaSec);

  // More info links matching 050029 (website, repo, support mailto)
  const links = [];
  const authorUrl = (manifest && manifest.author && manifest.author.url) || plugin.authorUrl || '';
  const homepage = (manifest && manifest.homepage) || plugin.homepage || '';
  const repoUrl = (manifest && manifest.repository && typeof manifest.repository === 'string' ? manifest.repository : '') || plugin.repository || '';
  const authorEmail = (manifest && manifest.author && manifest.author.email) || plugin.authorEmail || '';

  const siteUrl = authorUrl && /^https?:\/\//i.test(authorUrl)
    ? authorUrl
    : (homepage && /^https?:\/\//i.test(homepage) ? homepage : '');
  if (siteUrl) links.push(['Developer website', siteUrl, true]);
  if (repoUrl && /^https?:\/\//i.test(repoUrl) && repoUrl !== siteUrl) links.push(['Repository', repoUrl, true]);
  if (authorEmail && authorEmail.includes('@')) links.push(['Support', `mailto:${authorEmail}`, false]);

  if (links.length) {
    const lSec = document.createElement('div');
    lSec.className = 'pl-detail-section';
    const lh = document.createElement('div');
    lh.className = 'pl-section-h';
    lh.textContent = 'More info';
    const lList = document.createElement('div');
    lList.className = 'pl-more-links';
    for (const [label, href, ext] of links) {
      const a = document.createElement('a');
      a.className = 'pl-more-link';
      a.href = href;
      if (ext) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      const labelSpan = document.createElement('span');
      labelSpan.textContent = label;
      const icoSpan = document.createElement('span');
      icoSpan.innerHTML = PLUGIN_ICONS.ext;
      a.append(labelSpan, icoSpan);
      lList.append(a);
    }
    lSec.append(lh, lList);
    body.append(lSec);
  }

  // Rendered Markdown README / CONNECTORS guide (pure sans-serif + resolved relative links)
  const docText = detail && (detail.connectorsDoc || detail.readme);
  if (docText && docText.trim()) {
    const docSec = document.createElement('div');
    docSec.className = 'pl-detail-section';
    const dh = document.createElement('div');
    dh.className = 'pl-section-h';
    dh.textContent = detail.connectorsDoc ? 'Connectors guide' : 'Overview';
    const mdBox = document.createElement('div');
    mdBox.className = 'pl-readme-md';
    const resolvedMd = resolveRelativeMarkdownLinks(docText.trim(), {
      ...plugin,
      repository: repoUrl || plugin.repository,
    });
    mdBox.innerHTML = renderMarkdown(resolvedMd);
    mdBox.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('.md-copy-btn');
      if (!btn) return;
      const codeEl = btn.closest('.md-code-wrap')?.querySelector('code');
      if (codeEl) onCopyText(codeEl.textContent || '', 'Copied code');
    });
    docSec.append(dh, mdBox);
    body.append(docSec);
  }

  wrap.append(nav, body);
  return wrap;
}
