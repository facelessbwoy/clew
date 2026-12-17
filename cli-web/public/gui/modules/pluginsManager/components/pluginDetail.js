/**
 * Plugin & Connector detail view matching screenshots 050024 / 050029:
 * - Zero native OS <select> menus (uses reusable createCustomSelect)
 * - Real rendered markdown README / CONNECTORS guide via markdown.js
 * - Copyable Connector URL card & real Anthropic manifest metadata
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

export function renderPluginDetail({
  plugin,
  detail,
  loadingDetail,
  busyId,
  onBack,
  onInstall,
  onToggle,
  onUninstall,
  onCopyText,
}) {
  const wrap = document.createElement('div');
  wrap.className = 'pl-detail';

  // Top nav bar: ← Plugins
  const nav = document.createElement('div');
  nav.className = 'pl-detail-nav';
  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'pl-back-btn';
  backBtn.innerHTML = `${PLUGIN_ICONS.back}<span>Plugins</span>`;
  backBtn.addEventListener('click', onBack);
  nav.append(backBtn);

  // Hero actions row: real icon + share + custom scope dropdown + Add / Manage
  const heroTop = document.createElement('div');
  heroTop.className = 'pl-detail-hero-top';
  const heroTile = buildTile(plugin);
  heroTile.classList.add('pl-tile-lg');

  const actions = document.createElement('div');
  actions.className = 'pl-detail-actions';

  const shareBtn = document.createElement('button');
  shareBtn.type = 'button';
  shareBtn.className = 'pl-icon-btn';
  shareBtn.title = `Copy "${plugin.pluginId}"`;
  shareBtn.setAttribute('aria-label', 'Copy plugin ID');
  shareBtn.innerHTML = PLUGIN_ICONS.share;
  shareBtn.addEventListener('click', () => onCopyText(plugin.pluginId, `Copied ${plugin.pluginId}`));
  actions.append(shareBtn);

  const isBusy = busyId === plugin.pluginId;
  if (plugin.installed) {
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'pl-btn-secondary';
    toggleBtn.disabled = isBusy;
    toggleBtn.textContent = isBusy ? 'Working…' : (plugin.enabled ? 'Disable' : 'Enable');
    toggleBtn.addEventListener('click', () => onToggle(plugin, !plugin.enabled));
    actions.append(toggleBtn);

    const rmBtn = document.createElement('button');
    rmBtn.type = 'button';
    rmBtn.className = 'pl-btn-danger';
    rmBtn.disabled = isBusy;
    rmBtn.textContent = 'Uninstall';
    rmBtn.addEventListener('click', () => onUninstall(plugin));
    actions.append(rmBtn);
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
  }

  heroTop.append(heroTile, actions);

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

  wrap.append(nav, heroTop, titleWrap, divider, desc);

  if (loadingDetail) {
    const loading = document.createElement('div');
    loading.className = 'pl-detail-loading';
    loading.innerHTML = '<span class="pl-spin" aria-hidden="true"></span><span>Loading plugin manifest & contents…</span>';
    wrap.append(loading);
  }

  // Real Connectors card matching 050029
  const mcpList = (detail && Array.isArray(detail.mcpServers)) ? detail.mcpServers : [];
  if (mcpList.length) {
    const sec = document.createElement('div');
    sec.className = 'pl-detail-section';
    const sh = document.createElement('div');
    sh.className = 'pl-section-h';
    sh.textContent = mcpList.length === 1 ? 'Connectors' : `Connectors (${mcpList.length})`;
    sec.append(sh);

    for (const srv of mcpList) {
      const card = document.createElement('div');
      card.className = 'pl-connector-card';
      const head = document.createElement('div');
      head.className = 'pl-connector-head';
      const nameSpan = document.createElement('div');
      nameSpan.className = 'pl-connector-name';
      nameSpan.innerHTML = `${PLUGIN_ICONS.plug}<span></span>`;
      nameSpan.querySelector('span').textContent = srv.name;
      const typePill = document.createElement('span');
      typePill.className = 'pl-chip';
      typePill.textContent = String(srv.type || 'http').toUpperCase();
      head.append(nameSpan, typePill);
      card.append(head);

      const endpoint = srv.url || (srv.command ? [srv.command, ...(srv.args || [])].join(' ') : '');
      if (endpoint) {
        const lbl = document.createElement('div');
        lbl.className = 'pl-connector-lbl';
        lbl.textContent = srv.url ? 'Connector URL' : 'Command';
        const valRow = document.createElement('div');
        valRow.className = 'pl-connector-url-row';
        const val = document.createElement('span');
        val.className = 'pl-connector-code';
        val.textContent = endpoint;
        const cp = document.createElement('button');
        cp.type = 'button';
        cp.className = 'pl-icon-btn pl-copy-mini';
        cp.title = 'Copy URL';
        cp.setAttribute('aria-label', 'Copy connector endpoint');
        cp.innerHTML = PLUGIN_ICONS.copy;
        cp.addEventListener('click', () => onCopyText(endpoint, 'Copied connector URL'));
        valRow.append(val, cp);
        card.append(lbl, valRow);
      }

      if (Array.isArray(srv.envVarsNeeded) && srv.envVarsNeeded.length) {
        const lbl = document.createElement('div');
        lbl.className = 'pl-connector-lbl';
        lbl.textContent = 'Required environment variables';
        const chips = document.createElement('div');
        chips.className = 'pl-chip-row';
        for (const ev of srv.envVarsNeeded) {
          const ch = document.createElement('span');
          ch.className = 'pl-chip mono';
          ch.textContent = ev;
          chips.append(ch);
        }
        card.append(lbl, chips);
      }
      sec.append(card);
    }
    wrap.append(sec);
  }

  // Real included components (skills, commands, agents, hooks)
  if (detail) {
    const groups = [];
    if (Array.isArray(detail.skills) && detail.skills.length) groups.push(['Skills', detail.skills]);
    if (Array.isArray(detail.commands) && detail.commands.length) groups.push(['Commands', detail.commands.map((c) => `/${plugin.name}:${c}`)]);
    if (Array.isArray(detail.agents) && detail.agents.length) groups.push(['Agents', detail.agents]);
    if (detail.hooks && Array.isArray(detail.hooks.events) && detail.hooks.events.length) groups.push(['Hooks', detail.hooks.events]);

    if (groups.length) {
      const sec = document.createElement('div');
      sec.className = 'pl-detail-section';
      const sh = document.createElement('div');
      sh.className = 'pl-section-h';
      sh.textContent = 'Included components';
      sec.append(sh);

      const card = document.createElement('div');
      card.className = 'pl-card';
      for (const [label, items] of groups) {
        const row = document.createElement('div');
        row.className = 'pl-comp-group';
        const k = document.createElement('div');
        k.className = 'pl-connector-lbl';
        k.textContent = `${label} (${items.length})`;
        const chips = document.createElement('div');
        chips.className = 'pl-chip-row';
        for (const it of items) {
          const ch = document.createElement('span');
          ch.className = 'pl-chip mono';
          ch.textContent = it;
          chips.append(ch);
        }
        row.append(k, chips);
        card.append(row);
      }
      sec.append(card);
      wrap.append(sec);
    }
  }

  // Details table (real manifest metadata)
  const metaSec = document.createElement('div');
  metaSec.className = 'pl-detail-section';
  const mh = document.createElement('div');
  mh.className = 'pl-section-h';
  mh.textContent = 'Details';
  const metaCard = document.createElement('div');
  metaCard.className = 'pl-card pl-kv-list';
  metaCard.append(makeKvRow('Developer', (manifest && manifest.author && manifest.author.name) || plugin.authorName || '—'));
  metaCard.append(makeKvRow('Marketplace', plugin.marketplaceName));
  if (plugin.category && plugin.category !== 'general') metaCard.append(makeKvRow('Category', plugin.category));
  const version = (manifest && manifest.version) || plugin.installedVersion || plugin.version;
  if (version) metaCard.append(makeKvRow('Version', version));
  const license = (manifest && manifest.license) || plugin.license;
  if (license) metaCard.append(makeKvRow('License', license));
  if (instTxt) metaCard.append(makeKvRow('Installs', instTxt));
  if (plugin.sourceLabel) metaCard.append(makeKvRow('Source', plugin.sourceLabel));
  metaSec.append(mh, metaCard);
  wrap.append(metaSec);

  // More info links matching 050029
  const links = [];
  const homepage = (manifest && manifest.homepage) || plugin.homepage;
  if (homepage && /^https?:\/\//i.test(homepage)) links.push(['Developer website', homepage]);
  const repoUrl = (manifest && manifest.repository && typeof manifest.repository === 'string' ? manifest.repository : '') || plugin.repository;
  if (repoUrl && /^https?:\/\//i.test(repoUrl) && repoUrl !== homepage) links.push(['Repository', repoUrl]);
  if (links.length) {
    const lSec = document.createElement('div');
    lSec.className = 'pl-detail-section';
    const lh = document.createElement('div');
    lh.className = 'pl-section-h';
    lh.textContent = 'More info';
    const lList = document.createElement('div');
    lList.className = 'pl-more-links';
    for (const [label, href] of links) {
      const a = document.createElement('a');
      a.className = 'pl-more-link';
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.innerHTML = `${label} ${PLUGIN_ICONS.ext}`;
      lList.append(a);
    }
    lSec.append(lh, lList);
    wrap.append(lSec);
  }

  // Rendered Markdown README / CONNECTORS guide (reuses repo markdown.js!)
  const docText = detail && (detail.connectorsDoc || detail.readme);
  if (docText && docText.trim()) {
    const docSec = document.createElement('div');
    docSec.className = 'pl-detail-section';
    const dh = document.createElement('div');
    dh.className = 'pl-section-h';
    dh.textContent = detail.connectorsDoc ? 'Connectors guide' : 'Overview';
    const mdBox = document.createElement('div');
    mdBox.className = 'pl-readme-md msg-text';
    mdBox.innerHTML = renderMarkdown(docText.trim());
    mdBox.addEventListener('click', (e) => {
      const btn = e.target.closest && e.target.closest('.md-copy-btn');
      if (!btn) return;
      const codeEl = btn.closest('.md-code-wrap')?.querySelector('code');
      if (codeEl) onCopyText(codeEl.textContent || '', 'Copied code');
    });
    docSec.append(dh, mdBox);
    wrap.append(docSec);
  }

  return wrap;
}
