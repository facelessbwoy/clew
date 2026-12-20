/**
 * 500 ms sprite animation engine matching skye-backend/src/buddy/CompanionSprite.tsx:
 * - Rest frame 0, occasional fidget frames 1–2, periodic blink (eye -> '-')
 * - Fast fidget during speech bubbles or 2.5s pet heart burst
 * - Floating ♥ heart frames above the sprite while petting
 */
export const TICK_MS = 500;
export const BUBBLE_SHOW_MS = 10000;
export const BUBBLE_FADE_MS = 3000;
export const PET_BURST_MS = 2500;

const IDLE_SEQUENCE = [0, 0, 0, 0, 1, 0, 0, 0, -1, 0, 0, 2, 0, 0, 0];
const PET_HEARTS = [
  '   ♥    ♥   ',
  '  ♥  ♥   ♥  ',
  ' ♥   ♥  ♥   ',
  '♥  ♥      ♥ ',
  '·    ·   ·  ',
];

export function renderAnimatedFrame({ frames, eye, tick, excited = false, petting = false, petAge = 0 }) {
  const safeFrames = Array.isArray(frames) && frames.length > 0 ? frames : [['  (◉◉)  ']];
  const frameCount = safeFrames.length;
  let frameIdx = 0;
  let blink = false;

  if (excited || petting) {
    frameIdx = tick % frameCount;
  } else {
    const step = IDLE_SEQUENCE[tick % IDLE_SEQUENCE.length];
    if (step === -1) {
      frameIdx = 0;
      blink = true;
    } else {
      frameIdx = step % frameCount;
    }
  }

  const lines = safeFrames[frameIdx].map((line) => (blink && eye ? line.replaceAll(eye, '-') : line));
  if (petting) {
    return [PET_HEARTS[petAge % PET_HEARTS.length], ...lines].join('\n');
  }
  return lines.join('\n');
}

export function renderAnimatedFace({ face, eye, tick, excited = false }) {
  const base = face || '(◉◉)';
  if (!excited && IDLE_SEQUENCE[tick % IDLE_SEQUENCE.length] === -1 && eye) {
    return base.replaceAll(eye, '-');
  }
  return base;
}

export function spawnHeartBurst(container) {
  if (!container) return;
  const glyphs = ['♥', '♡', '♥', '✦', '♥'];
  for (let i = 0; i < 6; i++) {
    const el = document.createElement('span');
    el.className = 'buddy-heart-fx';
    el.textContent = glyphs[i % glyphs.length];
    el.style.setProperty('--hx', `${-22 + Math.round(Math.random() * 44)}px`);
    el.style.setProperty('--hd', `${Math.round(i * 65)}ms`);
    container.append(el);
    setTimeout(() => el.remove(), 1100 + i * 65);
  }
}
