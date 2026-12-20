/**
 * Living mobile-first `/buddy` companion controller.
 * - Renders compact animated face/name strip above the composer
 * - Tap face/name (or quick Pet button) to pet with floating ♥ + haptic buzz
 * - Long-press or tap card button to open full stats/sprite/seed bottom sheet
 * - Floating speech bubble pops above the strip for ~10s and fades last 3s
 * - Handles /buddy subcommands & direct name mentions locally
 */
import {
  fetchBuddy,
  petBuddy,
  previewBuddySeed,
  renameBuddy,
  rerollBuddy,
  setBuddyMuted,
} from './api.js';
import { createBuddySheet } from './buddySheet.js';
import { addressesBuddy, isBuddyTriggerText, parseBuddyCommand, pickDirectReply } from './commandHandler.js';
import {
  BUBBLE_FADE_MS,
  BUBBLE_SHOW_MS,
  PET_BURST_MS,
  TICK_MS,
  renderAnimatedFace,
  spawnHeartBurst,
} from './spriteAnimator.js';

const INFO_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

export function createBuddyBadge() {
  let data = null;
  let tick = 0;
  let petUntil = 0;
  let petStartTick = 0;
  let lastQuipSeen = '';
  let bubbleHideTimer = null;
  let bubbleFadeTimer = null;
  let longPressTimer = null;
  let longPressed = false;
  let rainbowActive = false;

  const root = document.createElement('div');
  root.className = 'buddy-live-wrap';

  // Floating speech bubble above the pill (~10s, fades in last 3s)
  const bubble = document.createElement('div');
  bubble.className = 'buddy-bubble';
  bubble.hidden = true;
  const bubbleText = document.createElement('span');
  bubbleText.className = 'buddy-bubble-text';
  bubble.append(bubbleText);

  // Main interactive strip pill
  const pill = document.createElement('div');
  pill.className = 'buddy-pill';

  const fxAnchor = document.createElement('div');
  fxAnchor.className = 'buddy-pill-fx';

  const petTap = document.createElement('button');
  petTap.type = 'button';
  petTap.className = 'buddy-tap';
  petTap.setAttribute('aria-label', 'Pet buddy');
  petTap.title = 'Tap to pet · Hold for details';

  const faceEl = document.createElement('span');
  faceEl.className = 'buddy-face';
  const shinyDot = document.createElement('span');
  shinyDot.className = 'buddy-shiny-dot';
  shinyDot.textContent = '✨';
  shinyDot.hidden = true;
  const nameEl = document.createElement('span');
  nameEl.className = 'buddy-name';
  const quipEl = document.createElement('span');
  quipEl.className = 'buddy-quip';
  petTap.append(faceEl, shinyDot, nameEl, quipEl);

  const infoBtn = document.createElement('button');
  infoBtn.type = 'button';
  infoBtn.className = 'buddy-open-btn';
  infoBtn.setAttribute('aria-label', 'Open buddy card');
  infoBtn.title = 'Open buddy card';
  infoBtn.innerHTML = INFO_ICON;

  const unmuteBtn = document.createElement('button');
  unmuteBtn.type = 'button';
  unmuteBtn.className = 'buddy-muted-chip';
  unmuteBtn.textContent = 'Show buddy';
  unmuteBtn.hidden = true;

  const rightCluster = document.createElement('div');
  rightCluster.className = 'buddy-right-cluster';
  rightCluster.append(fxAnchor, petTap);

  pill.append(infoBtn, rightCluster);
  root.append(bubble, pill, unmuteBtn);

  function showBubble(text, { durationMs = BUBBLE_SHOW_MS } = {}) {
    if (!text || data?.muted) return;
    if (bubbleHideTimer) clearTimeout(bubbleHideTimer);
    if (bubbleFadeTimer) clearTimeout(bubbleFadeTimer);
    bubbleText.textContent = text;
    quipEl.textContent = `“${text}”`;
    bubble.classList.remove('is-fading');
    bubble.hidden = false;

    const fadeDelay = Math.max(800, durationMs - BUBBLE_FADE_MS);
    bubbleFadeTimer = setTimeout(() => {
      bubble.classList.add('is-fading');
    }, fadeDelay);
    bubbleHideTimer = setTimeout(() => {
      bubble.hidden = true;
      bubble.classList.remove('is-fading');
    }, durationMs);
  }

  function applyServerData(next) {
    if (!next || typeof next !== 'object') return;
    data = { ...data, ...next };
    const rarity = data.bones?.rarity || 'common';
    pill.dataset.rarity = rarity;
    nameEl.textContent = data.companion?.name || 'Pip';
    shinyDot.hidden = !data.bones?.shiny;
    const muted = Boolean(data.muted);
    pill.hidden = muted;
    unmuteBtn.hidden = !muted;
    if (muted) bubble.hidden = true;
    renderFaceFrame();
    sheet.update(data);
  }

  function renderFaceFrame() {
    if (!data) return;
    const petting = Date.now() < petUntil;
    const excited = petting || !bubble.hidden || rainbowActive;
    faceEl.textContent = renderAnimatedFace({
      face: data.face,
      eye: data.bones?.eye,
      tick,
      excited,
    });
    pill.classList.toggle('is-petting', petting);
    pill.classList.toggle('is-rainbow', rainbowActive);
  }

  async function doPet() {
    petUntil = Date.now() + PET_BURST_MS;
    petStartTick = tick;
    spawnHeartBurst(fxAnchor);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(25); } catch {}
    }
    renderFaceFrame();
    sheet.triggerHearts();
    const res = await petBuddy();
    applyServerData(res);
    if (res.quip) showBubble(res.quip, { durationMs: 4200 });
    return res.quip || '♥';
  }

  const sheet = createBuddySheet({
    onPet: doPet,
    onToggleMute: async (muted) => {
      const res = await setBuddyMuted(muted);
      applyServerData(res);
    },
    onRename: async (name) => {
      const res = await renameBuddy(name);
      applyServerData(res);
      showBubble(`call me ${res.companion.name}!`, { durationMs: 4000 });
    },
    onReroll: async () => {
      const res = await rerollBuddy();
      applyServerData(res);
      if (res.quip) showBubble(res.quip, { durationMs: 5000 });
      return res;
    },
    onPreviewSeed: async (seed) => previewBuddySeed(seed, false),
    onAdoptSeed: async (seed) => {
      const res = await previewBuddySeed(seed, true);
      applyServerData(res);
      if (res.quip) showBubble(res.quip, { durationMs: 5000 });
    },
  });

  // Tap = pet; long-press (450ms) = open buddy sheet
  petTap.addEventListener('pointerdown', () => {
    longPressed = false;
    longPressTimer = setTimeout(() => {
      longPressed = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(15); } catch {}
      }
      sheet.open(data);
    }, 450);
  });
  const clearPress = () => {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
  };
  petTap.addEventListener('pointerup', clearPress);
  petTap.addEventListener('pointercancel', clearPress);
  petTap.addEventListener('pointerleave', clearPress);
  petTap.addEventListener('click', () => {
    if (longPressed) { longPressed = false; return; }
    void doPet().catch(() => {});
  });

  infoBtn.addEventListener('click', () => sheet.open(data));
  unmuteBtn.addEventListener('click', () => {
    void setBuddyMuted(false).then((res) => {
      applyServerData(res);
      showBubble('i’m back!', { durationMs: 3600 });
    }).catch(() => {});
  });

  // 500 ms life loop (blinking, idle fidget, pet heart frames)
  setInterval(() => {
    tick += 1;
    const petting = Date.now() < petUntil;
    renderFaceFrame();
    sheet.tick(tick, petting, petStartTick);
  }, TICK_MS);

  // Hydrate full deterministic bones + sprites + stats from /api/buddy
  void fetchBuddy().then((res) => {
    applyServerData(res);
  }).catch(() => {});

  return {
    el: root,
    openSheet: () => sheet.open(data),
    refresh: () => fetchBuddy().then(applyServerData).catch(() => {}),
    update(buddyState) {
      if (!buddyState) return;
      if (!data) {
        data = {
          companion: { name: buddyState.name || 'Pip', personality: '' },
          bones: { rarity: 'common', eye: '◉' },
          face: buddyState.face || '(◉◉)',
          frames: [[buddyState.face || '(◉◉)']],
          muted: Boolean(buddyState.muted),
        };
        applyServerData(data);
      }
      const incomingQuip = String(buddyState.quip || '').trim();
      if (incomingQuip && incomingQuip !== lastQuipSeen) {
        lastQuipSeen = incomingQuip;
        quipEl.textContent = `“${incomingQuip}”`;
        showBubble(incomingQuip);
      }
    },
    setInputText(text) {
      const next = isBuddyTriggerText(text);
      if (next !== rainbowActive) {
        rainbowActive = next;
        renderFaceFrame();
      }
    },
    handleUserMessage(text) {
      const name = data?.companion?.name;
      if (name && addressesBuddy(text, name)) {
        showBubble(pickDirectReply(), { durationMs: 6500 });
      }
    },
    async handleCommand(text) {
      const cmd = parseBuddyCommand(text);
      if (!cmd) return false;
      if (cmd.action === 'open') {
        if (!data) { try { applyServerData(await fetchBuddy()); } catch {} }
        sheet.open(data);
        return true;
      }
      if (cmd.action === 'pet') {
        await doPet();
        return true;
      }
      if (cmd.action === 'mute') {
        const res = await setBuddyMuted(cmd.muted);
        applyServerData(res);
        if (!cmd.muted) showBubble('i’m back!', { durationMs: 3600 });
        return true;
      }
      if (cmd.action === 'reroll') {
        const res = await rerollBuddy();
        applyServerData(res);
        sheet.open(data);
        sheet.triggerHearts();
        return true;
      }
      if (cmd.action === 'rename') {
        if (!cmd.name) { sheet.open(data); return true; }
        const res = await renameBuddy(cmd.name);
        applyServerData(res);
        showBubble(`call me ${res.companion.name}!`, { durationMs: 4000 });
        return true;
      }
      if (cmd.action === 'seed') {
        const preview = await previewBuddySeed(cmd.seed, false);
        sheet.open(data);
        sheet.setPreview(preview);
        return true;
      }
      return true;
    },
  };
}
