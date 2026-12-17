/**
 * Marketplaces & Custom MCP Connectors manager modal:
 * - Official Anthropic sources (one-click Sync/Add)
 * - Configured marketplaces (auto-update toggle, Update, Remove)
 * - Configured standalone MCP connectors (view masked endpoint, Remove)
 */
import { ICONS } from '../../../js/components/icons.js';
import { PLUGIN_ICONS } from '../helpers/format.js';

export function renderMarketplacesModal({
  mode = 'marketplaces', // 'marketplaces' | 'official' | 'connectors'
  marketplaces = [],
  officialSources = [],
  mcpServers = [],
  busyKey = '',
  onAddSource,
  onUpdateMkt,
  onRemoveMkt,
  onToggleAutoUpdate,
  onRemoveConnector,
  onAddCustomConnector,
  onOpenAddRepo,
  onClose,
}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'pl-sub-backdrop';
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) onClose();
  });

  const modal = document.createElement('div');
  modal.className = 'pl-sub-modal pl-sub-modal-wide';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');

  const head = document.createElement('div');
  head.className = 'pl-sub-head';
  const title = document.createElement('h3');
  title.className = 'pl-sub-title';
  title.textContent = mode === 'official'
    ? 'Anthropic plugin sources'
    : mode === 'connectors'
      ? 'Configured MCP connectors'
      : 'Manage marketplaces';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'hdr-icon-btn';
  close.setAttribute('aria-label', 'Close');
  close.innerHTML = ICONS.close;
  close.addEventListener('click', onClose);
  head.append(title, close);

  const body = document.createElement('div');
  body.className = 'pl-sub-body';

  if (mode === 'official' || mode === 'marketplaces') {
    const offSec = document.createElement('div');
    offSec.className = 'pl-detail-section';
    const oh = document.createElement('div');
    oh.className = 'pl-section-h';
    oh.textContent = 'Official Anthropic sources';
    offSec.append(oh);

    for (const src of officialSources) {
      const card = document.createElement('div');
      card.className = 'pl-mkt-card';
      const info = document.createElement('div');
      info.className = 'pl-mkt-info';
      const nm = document.createElement('div');
      nm.className = 'pl-mkt-name';
      nm.innerHTML = `${src.label} <span class="pl-verified" title="Official Anthropic source">${PLUGIN_ICONS.verified}</span>`;
      const meta = document.createElement('div');
      meta.className = 'pl-mkt-meta';
      meta.textContent = `${src.repo}${src.pluginCount ? ` · ${src.pluginCount} plugins` : ''}`;
      const desc = document.createElement('div');
      desc.className = 'pl-mkt-desc';
      desc.textContent = src.description;
      info.append(nm, meta, desc);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = src.added ? 'pl-btn-secondary' : 'pl-btn-primary';
      const key = `src:${src.repo}`;
      btn.disabled = busyKey === key;
      btn.textContent = busyKey === key ? 'Syncing…' : (src.added ? 'Sync' : 'Add');
      btn.addEventListener('click', () => (src.added ? onUpdateMkt(src.name) : onAddSource(src.repo)));
      card.append(info, btn);
      offSec.append(card);
    }
    body.append(offSec);
  }

  if (mode === 'marketplaces') {
    const mktSec = document.createElement('div');
    mktSec.className = 'pl-detail-section';
    const mHead = document.createElement('div');
    mHead.className = 'pl-section-row';
    const mh = document.createElement('div');
    mh.className = 'pl-section-h';
    mh.textContent = `Configured (${marketplaces.length})`;
    const addRepoBtn = document.createElement('button');
    addRepoBtn.type = 'button';
    addRepoBtn.className = 'pl-link-btn';
    addRepoBtn.textContent = '+ Add repo';
    addRepoBtn.addEventListener('click', onOpenAddRepo);
    mHead.append(mh, addRepoBtn);
    mktSec.append(mHead);

    if (!marketplaces.length) {
      const empty = document.createElement('div');
      empty.className = 'pl-empty';
      empty.textContent = 'No marketplaces synced yet. Browse official sources above or add any GitHub owner/repo.';
      mktSec.append(empty);
    } else {
      for (const m of marketplaces) {
        const card = document.createElement('div');
        card.className = 'pl-mkt-card';
        const info = document.createElement('div');
        info.className = 'pl-mkt-info';
        const nm = document.createElement('div');
        nm.className = 'pl-mkt-name';
        nm.textContent = m.name;
        const meta = document.createElement('div');
        meta.className = 'pl-mkt-meta';
        meta.textContent = `${m.repo || m.source?.url || m.source?.path || 'local'} · ${m.pluginCount || 0} plugins`;
        info.append(nm, meta);

        const acts = document.createElement('div');
        acts.className = 'pl-mkt-acts';
        const autoLbl = document.createElement('label');
        autoLbl.className = 'pl-mini-toggle';
        const autoChk = document.createElement('input');
        autoChk.type = 'checkbox';
        autoChk.checked = Boolean(m.autoUpdate);
        autoChk.addEventListener('change', () => onToggleAutoUpdate(m.name, autoChk.checked));
        const autoTxt = document.createElement('span');
        autoTxt.textContent = 'Auto';
        autoLbl.append(autoChk, autoTxt);

        const upBtn = document.createElement('button');
        upBtn.type = 'button';
        upBtn.className = 'pl-icon-btn';
        upBtn.title = 'Refresh marketplace';
        upBtn.innerHTML = PLUGIN_ICONS.refresh;
        upBtn.disabled = busyKey === `upd:${m.name}`;
        upBtn.addEventListener('click', () => onUpdateMkt(m.name));

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'pl-icon-btn danger';
        rmBtn.title = 'Remove marketplace';
        rmBtn.innerHTML = ICONS.trash;
        rmBtn.disabled = busyKey === `rm:${m.name}`;
        rmBtn.addEventListener('click', () => onRemoveMkt(m.name));

        acts.append(autoLbl, upBtn, rmBtn);
        card.append(info, acts);
        mktSec.append(card);
      }
    }
    body.append(mktSec);
  }

  if (mode === 'connectors' || mode === 'marketplaces') {
    const connSec = document.createElement('div');
    connSec.className = 'pl-detail-section';
    const cHead = document.createElement('div');
    cHead.className = 'pl-section-row';
    const ch = document.createElement('div');
    ch.className = 'pl-section-h';
    ch.textContent = `Custom MCP connectors (${mcpServers.length})`;
    const addConnBtn = document.createElement('button');
    addConnBtn.type = 'button';
    addConnBtn.className = 'pl-link-btn';
    addConnBtn.textContent = '+ Add connector';
    addConnBtn.addEventListener('click', onAddCustomConnector);
    cHead.append(ch, addConnBtn);
    connSec.append(cHead);

    if (!mcpServers.length) {
      const empty = document.createElement('div');
      empty.className = 'pl-empty';
      empty.textContent = 'No custom MCP servers configured yet.';
      connSec.append(empty);
    } else {
      for (const s of mcpServers) {
        const card = document.createElement('div');
        card.className = 'pl-mkt-card';
        const info = document.createElement('div');
        info.className = 'pl-mkt-info';
        const nm = document.createElement('div');
        nm.className = 'pl-mkt-name';
        nm.textContent = `${s.name} `;
        const pill = document.createElement('span');
        pill.className = 'pl-chip';
        pill.textContent = `${String(s.type || 'http').toUpperCase()} · ${s.scope || 'user'}`;
        nm.append(pill);
        const meta = document.createElement('div');
        meta.className = 'pl-mkt-meta mono';
        meta.textContent = s.url || [s.command, ...(s.args || [])].join(' ');
        info.append(nm, meta);

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'pl-icon-btn danger';
        rmBtn.title = 'Remove connector';
        rmBtn.innerHTML = ICONS.trash;
        rmBtn.disabled = busyKey === `mcp:${s.name}`;
        rmBtn.addEventListener('click', () => onRemoveConnector(s.name, s.scope || 'user'));
        card.append(info, rmBtn);
        connSec.append(card);
      }
    }
    body.append(connSec);
  }

  modal.append(head, body);
  backdrop.append(modal);
  return backdrop;
}
