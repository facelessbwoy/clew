/**
 * Screenshot-faithful plugin list row (matching claude.ai/plugins):
 * [real brand icon]  Title [verified / Community]      [+ / ✓]
 *                    1-line description
 *                    Type · source / By author
 */
import { ICONS } from '../../../js/components/icons.js';
import {
  PLUGIN_ICONS,
  buildTile,
  componentSummary,
  shortSource,
} from '../helpers/format.js';

export function renderPluginRow(plugin, { busyId, onOpenDetail, onQuickAction }) {
  const row = document.createElement('div');
  row.className = 'pl-row';
  if (plugin.installed) row.classList.add('installed');

  const mainBtn = document.createElement('button');
  mainBtn.type = 'button';
  mainBtn.className = 'pl-row-main';
  mainBtn.addEventListener('click', () => onOpenDetail(plugin));

  const tile = buildTile(plugin);

  const info = document.createElement('div');
  info.className = 'pl-row-info';

  const titleLine = document.createElement('div');
  titleLine.className = 'pl-row-title-line';
  const title = document.createElement('span');
  title.className = 'pl-row-title';
  title.textContent = plugin.displayName || plugin.name;
  titleLine.append(title);

  if (plugin.verified) {
    const v = document.createElement('span');
    v.className = 'pl-verified';
    v.title = 'Official / verified marketplace plugin';
    v.innerHTML = PLUGIN_ICONS.verified;
    titleLine.append(v);
  } else if (!plugin.marketplaceOfficial) {
    const c = document.createElement('span');
    c.className = 'pl-community-pill';
    c.textContent = 'Community';
    titleLine.append(c);
  }

  const sub = document.createElement('div');
  sub.className = 'pl-row-sub';
  sub.textContent = plugin.description || `${plugin.name} from ${plugin.marketplaceName}`;

  const meta = document.createElement('div');
  meta.className = 'pl-row-meta';
  const compTxt = componentSummary(plugin);
  const srcTxt = shortSource(plugin);
  const parts = [compTxt, srcTxt];
  if (plugin.installed && !plugin.enabled) parts.push('Disabled');
  meta.textContent = parts.join(' · ');

  info.append(titleLine, sub, meta);
  mainBtn.append(tile, info);

  const actBtn = document.createElement('button');
  actBtn.type = 'button';
  actBtn.className = 'pl-act-btn';
  const isBusy = busyId === plugin.pluginId;
  if (isBusy) {
    actBtn.classList.add('busy');
    actBtn.disabled = true;
    actBtn.setAttribute('aria-label', 'Working…');
    actBtn.innerHTML = '<span class="pl-spin" aria-hidden="true"></span>';
  } else if (plugin.installed && plugin.needsSetup && plugin.enabled) {
    actBtn.className = 'pl-finish-btn';
    actBtn.textContent = 'Finish setup';
    actBtn.setAttribute('aria-label', `Finish setup for ${plugin.displayName || plugin.name}`);
    actBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenDetail(plugin, { autoScrollSetup: true });
    });
    row.append(mainBtn, actBtn);
    return row;
  } else if (plugin.installed) {
    actBtn.classList.add(plugin.enabled ? 'is-on' : 'is-off');
    actBtn.setAttribute('aria-label', plugin.enabled ? 'Disable plugin' : 'Enable plugin');
    actBtn.title = plugin.enabled ? 'Installed — click to disable' : 'Disabled — click to enable';
    actBtn.innerHTML = plugin.enabled ? PLUGIN_ICONS.check : 'Off';
  } else if (plugin.installSupported === false) {
    actBtn.className = 'pl-host-only-pill';
    actBtn.textContent = 'Host only';
    actBtn.title = plugin.unsupportedReason || 'Requires a local host command';
    actBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onOpenDetail(plugin);
    });
    row.append(mainBtn, actBtn);
    return row;
  } else {
    actBtn.setAttribute('aria-label', `Install ${plugin.displayName || plugin.name}`);
    actBtn.title = `Install ${plugin.displayName || plugin.name}`;
    actBtn.innerHTML = ICONS.plus;
  }
  actBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    onQuickAction(plugin);
  });

  row.append(mainBtn, actBtn);
  return row;
}
