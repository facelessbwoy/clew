/**
 * Interactive Buddy bottom sheet (mobile <= 860px) / modal (desktop >= 861px):
 * - Live animated 5-line ASCII sprite stage with hat, blink, heart burst, shiny sparkle
 * - Rarity stars + color pill, species, hat, personality bio, hatch date, pet count
 * - 5 animated stat bars (DEBUGGING, PATIENCE, CHAOS, WISDOM, SNARK)
 * - Actions: Pet, Mute/Unmute, Rename, Reroll, and Seed Preview / Adopt
 */
import { renderAnimatedFrame, spawnHeartBurst } from './spriteAnimator.js';

const STAT_ORDER = ['DEBUGGING', 'PATIENCE', 'CHAOS', 'WISDOM', 'SNARK'];
const X_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

function fmtDate(ts) {
  if (!ts) return 'Today';
  try {
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Today';
  }
}

export function createBuddySheet({
  onPet,
  onToggleMute,
  onRename,
  onReroll,
  onPreviewSeed,
  onAdoptSeed,
}) {
  let open = false;
  let currentData = null;
  let previewData = null;
  let activeTick = 0;
  let pettingUntil = 0;
  let petStartTick = 0;

  const overlay = document.createElement('div');
  overlay.className = 'buddy-overlay';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Buddy companion');

  const sheet = document.createElement('div');
  sheet.className = 'buddy-sheet';
  overlay.append(sheet);

  const header = document.createElement('div');
  header.className = 'buddy-sheet-header';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'buddy-sheet-title-wrap';
  const nameEl = document.createElement('h2');
  nameEl.className = 'buddy-sheet-name';
  const rarityPill = document.createElement('span');
  rarityPill.className = 'buddy-rarity-pill';
  titleWrap.append(nameEl, rarityPill);
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'buddy-sheet-close';
  closeBtn.setAttribute('aria-label', 'Close buddy sheet');
  closeBtn.innerHTML = X_ICON;
  header.append(titleWrap, closeBtn);

  const stage = document.createElement('div');
  stage.className = 'buddy-stage';
  const shinyBadge = document.createElement('span');
  shinyBadge.className = 'buddy-shiny-badge';
  shinyBadge.textContent = '✨ SHINY';
  const spritePre = document.createElement('pre');
  spritePre.className = 'buddy-stage-sprite';
  const fxLayer = document.createElement('div');
  fxLayer.className = 'buddy-stage-fx';
  const metaRow = document.createElement('div');
  metaRow.className = 'buddy-meta-row';
  const previewBanner = document.createElement('div');
  previewBanner.className = 'buddy-preview-banner';
  previewBanner.hidden = true;
  stage.append(shinyBadge, fxLayer, spritePre, metaRow, previewBanner);

  const bioEl = document.createElement('p');
  bioEl.className = 'buddy-bio';

  const statsEl = document.createElement('div');
  statsEl.className = 'buddy-stats';

  const actions = document.createElement('div');
  actions.className = 'buddy-actions';
  const petBtn = document.createElement('button');
  petBtn.type = 'button';
  petBtn.className = 'buddy-btn primary';
  petBtn.textContent = '♥ Pet';
  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'buddy-btn';
  const renameBtn = document.createElement('button');
  renameBtn.type = 'button';
  renameBtn.className = 'buddy-btn';
  renameBtn.textContent = 'Rename';
  const rerollBtn = document.createElement('button');
  rerollBtn.type = 'button';
  rerollBtn.className = 'buddy-btn';
  rerollBtn.textContent = 'Reroll';
  actions.append(petBtn, muteBtn, renameBtn, rerollBtn);

  // Sleek in-app inline rename form (replaces native browser window.prompt)
  const renameRow = document.createElement('form');
  renameRow.className = 'buddy-rename-row';
  renameRow.hidden = true;
  const renameInput = document.createElement('input');
  renameInput.type = 'text';
  renameInput.className = 'buddy-seed-input';
  renameInput.placeholder = 'Buddy name (1–24 chars)';
  renameInput.maxLength = 24;
  renameInput.setAttribute('aria-label', 'New buddy name');
  const renameSaveBtn = document.createElement('button');
  renameSaveBtn.type = 'submit';
  renameSaveBtn.className = 'buddy-btn compact primary';
  renameSaveBtn.textContent = 'Save';
  const renameCancelBtn = document.createElement('button');
  renameCancelBtn.type = 'button';
  renameCancelBtn.className = 'buddy-btn compact';
  renameCancelBtn.textContent = 'Cancel';
  renameRow.append(renameInput, renameSaveBtn, renameCancelBtn);

  const seedRow = document.createElement('form');
  seedRow.className = 'buddy-seed-row';
  const seedInput = document.createElement('input');
  seedInput.type = 'text';
  seedInput.className = 'buddy-seed-input';
  seedInput.placeholder = 'Preview any seed word…';
  seedInput.maxLength = 80;
  seedInput.setAttribute('aria-label', 'Buddy seed');
  const previewBtn = document.createElement('button');
  previewBtn.type = 'submit';
  previewBtn.className = 'buddy-btn compact';
  previewBtn.textContent = 'Preview';
  const adoptBtn = document.createElement('button');
  adoptBtn.type = 'button';
  adoptBtn.className = 'buddy-btn compact primary';
  adoptBtn.textContent = 'Adopt';
  adoptBtn.hidden = true;
  seedRow.append(seedInput, previewBtn, adoptBtn);

  const footNote = document.createElement('div');
  footNote.className = 'buddy-foot-note';

  const statusEl = document.createElement('div');
  statusEl.className = 'buddy-sheet-status';
  statusEl.hidden = true;

  sheet.append(header, stage, bioEl, statsEl, actions, renameRow, seedRow, statusEl, footNote);
  document.body.append(overlay);

  let statusTimer = null;
  function showStatus(text, isErr = false) {
    if (statusTimer) clearTimeout(statusTimer);
    statusEl.hidden = !text;
    statusEl.textContent = text || '';
    statusEl.classList.toggle('is-error', isErr);
    if (text) {
      statusTimer = setTimeout(() => { statusEl.hidden = true; }, 3200);
    }
  }

  function renderSpriteFrame() {
    const view = previewData || currentData;
    if (!view) return;
    const petting = Date.now() < pettingUntil;
    spritePre.textContent = renderAnimatedFrame({
      frames: view.frames,
      eye: view.bones?.eye,
      tick: activeTick,
      excited: petting,
      petting,
      petAge: Math.max(0, activeTick - petStartTick),
    });
  }

  function renderBody() {
    const view = previewData || currentData;
    if (!view) return;
    const bones = view.bones || {};
    const comp = view.companion || {};
    const rarity = bones.rarity || 'common';

    sheet.dataset.rarity = rarity;
    nameEl.textContent = comp.name || 'Pip';
    rarityPill.textContent = `${view.rarityStars || '★'} ${rarity}`;
    rarityPill.className = `buddy-rarity-pill rarity-${rarity}`;
    shinyBadge.hidden = !bones.shiny;
    stage.classList.toggle('is-shiny', Boolean(bones.shiny));

    metaRow.innerHTML = '';
    const chips = [
      bones.species || 'blob',
      bones.hat && bones.hat !== 'none' ? `hat: ${bones.hat}` : 'no hat',
      `eyes: ${bones.eye || '◉'}`,
    ];
    for (const txt of chips) {
      const span = document.createElement('span');
      span.className = 'buddy-meta-chip';
      span.textContent = txt;
      metaRow.append(span);
    }

    if (previewData) {
      previewBanner.hidden = false;
      previewBanner.textContent = `Previewing seed "${previewData.customSeed || 'default'}" — tap Adopt to keep`;
      adoptBtn.hidden = false;
    } else {
      previewBanner.hidden = true;
      adoptBtn.hidden = true;
    }

    bioEl.textContent = comp.personality || 'Quietly cheering on every commit.';

    statsEl.innerHTML = '';
    const stats = bones.stats || {};
    for (const key of STAT_ORDER) {
      const val = Math.max(0, Math.min(100, Number(stats[key] || 0)));
      const row = document.createElement('div');
      row.className = `buddy-stat-row${bones.peakStat === key ? ' is-peak' : ''}`;
      const lbl = document.createElement('span');
      lbl.className = 'buddy-stat-lbl';
      lbl.textContent = key;
      const track = document.createElement('div');
      track.className = 'buddy-stat-track';
      const fill = document.createElement('div');
      fill.className = 'buddy-stat-fill';
      fill.style.width = `${val}%`;
      track.append(fill);
      const num = document.createElement('span');
      num.className = 'buddy-stat-val';
      num.textContent = String(val);
      row.append(lbl, track, num);
      statsEl.append(row);
    }

    muteBtn.textContent = currentData?.muted ? 'Unmute' : 'Mute';
    footNote.textContent = `Hatched ${fmtDate(comp.hatchedAt)} · ${Number(currentData?.petCount || 0)} pets${currentData?.customSeed ? ` · seed: ${currentData.customSeed}` : ''}`;
    renderSpriteFrame();
  }

  function closeRenameForm() {
    renameRow.hidden = true;
    renameBtn.classList.remove('is-active');
  }

  function close() {
    open = false;
    previewData = null;
    closeRenameForm();
    overlay.hidden = true;
    document.removeEventListener('keydown', onKey);
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      if (!renameRow.hidden) {
        e.stopPropagation();
        closeRenameForm();
        return;
      }
      close();
    }
  }

  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  petBtn.addEventListener('click', async () => {
    previewData = null;
    closeRenameForm();
    pettingUntil = Date.now() + 2500;
    petStartTick = activeTick;
    spawnHeartBurst(fxLayer);
    renderSpriteFrame();
    try {
      const msg = await onPet();
      showStatus(msg || '♥');
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  muteBtn.addEventListener('click', async () => {
    try {
      await onToggleMute(!currentData?.muted);
      renderBody();
      showStatus(currentData?.muted ? 'Buddy muted.' : 'Buddy is back!');
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  renameBtn.addEventListener('click', () => {
    const opening = renameRow.hidden;
    renameRow.hidden = !opening;
    renameBtn.classList.toggle('is-active', opening);
    if (opening) {
      renameInput.value = currentData?.companion?.name || 'Pip';
      renameInput.focus();
      renameInput.select();
    }
  });

  renameCancelBtn.addEventListener('click', closeRenameForm);

  renameRow.addEventListener('submit', async (e) => {
    e.preventDefault();
    const next = renameInput.value.trim();
    if (!next) {
      showStatus('Name cannot be empty (1–24 characters).', true);
      renameInput.focus();
      return;
    }
    renameSaveBtn.disabled = true;
    try {
      await onRename(next);
      previewData = null;
      closeRenameForm();
      renderBody();
      showStatus(`Renamed to ${next}!`);
    } catch (err) {
      showStatus(err.message, true);
    } finally {
      renameSaveBtn.disabled = false;
    }
  });

  rerollBtn.addEventListener('click', async () => {
    previewData = null;
    try {
      const res = await onReroll();
      spawnHeartBurst(fxLayer);
      showStatus(res?.quip || 'Hatched a new buddy!');
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  seedRow.addEventListener('submit', async (e) => {
    e.preventDefault();
    const seed = seedInput.value.trim();
    try {
      previewData = await onPreviewSeed(seed);
      renderBody();
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  adoptBtn.addEventListener('click', async () => {
    const seed = seedInput.value.trim();
    try {
      await onAdoptSeed(seed);
      previewData = null;
      seedInput.value = '';
      spawnHeartBurst(fxLayer);
      renderBody();
      showStatus('New buddy adopted!');
    } catch (err) {
      showStatus(err.message, true);
    }
  });

  return {
    isOpen: () => open,
    open(data) {
      if (data) currentData = data;
      previewData = null;
      open = true;
      overlay.hidden = false;
      renderBody();
      document.addEventListener('keydown', onKey);
    },
    close,
    update(data) {
      currentData = data;
      if (open) renderBody();
    },
    tick(nextTick, isPetting, pStartTick) {
      activeTick = nextTick;
      if (isPetting) {
        pettingUntil = Math.max(pettingUntil, Date.now() + 600);
        petStartTick = pStartTick;
      }
      if (open) renderSpriteFrame();
    },
    triggerHearts() {
      if (open) spawnHeartBurst(fxLayer);
    },
    setPreview(data) {
      previewData = data;
      if (open) renderBody();
    },
  };
}
