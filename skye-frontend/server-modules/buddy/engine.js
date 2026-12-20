/**
 * Deterministic companion bones/stats roller ported from skye-backend/src/buddy/companion.ts
 * and types.ts, plus lightweight default soul names/bios and pet quips.
 */
'use strict';

const { SPECIES, EYES, HATS, renderAllFrames, renderFace } = require('./sprites');

const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const RARITY_WEIGHTS = {
  common: 60,
  uncommon: 25,
  rare: 10,
  epic: 4,
  legendary: 1,
};
const RARITY_STARS = {
  common: '★',
  uncommon: '★★',
  rare: '★★★',
  epic: '★★★★',
  legendary: '★★★★★',
};
const RARITY_FLOOR = {
  common: 5,
  uncommon: 15,
  rare: 25,
  epic: 35,
  legendary: 50,
};
const STAT_NAMES = ['DEBUGGING', 'PATIENCE', 'CHAOS', 'WISDOM', 'SNARK'];
const SALT = 'friend-2026-401';

const DEFAULT_NAMES = [
  'Pip', 'Biscuit', 'Waffles', 'Sprout', 'Mochi', 'Pebble', 'Noodle', 'Truffle',
  'Gizmo', 'Bean', 'Clover', 'Cricket', 'Marshmallow', 'Ziggy', 'Tater', 'Pixel',
];

const PERSONALITIES = [
  'Watches your diffs with quiet judgment and secret pride.',
  'Celebrates green tests with tiny invisible confetti.',
  'Knows which semicolon you missed, refuses to tell you first.',
  'Lives for clean refactors, snacks on stray console.logs.',
  'Naps inside your terminal margin until a stack trace wakes it up.',
  'Deeply suspicious of quick workarounds; loyal to small commits.',
  'Cheering for every ship, quietly collecting shiny bugs.',
  'Firm believer that reading the error message twice solves half of life.',
];

const PET_QUIPS = [
  'purrs in monospace ♥',
  'happy little wiggle!',
  '10/10 scritches, would ship again.',
  'morale boosted +50!',
  'okay okay, back to debugging!',
  'tiny heart burst detected!',
  'best human in this repo.',
  'boop acknowledged ♥',
];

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

function hashString(s) {
  let h = 2166136261;
  const str = String(s || '');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function rollRarity(rng) {
  const total = RARITIES.reduce((acc, r) => acc + RARITY_WEIGHTS[r], 0);
  let roll = rng() * total;
  for (const rarity of RARITIES) {
    roll -= RARITY_WEIGHTS[rarity];
    if (roll < 0) return rarity;
  }
  return 'common';
}

function rollStats(rng, rarity) {
  const floor = RARITY_FLOOR[rarity];
  const peak = pick(rng, STAT_NAMES);
  let dump = pick(rng, STAT_NAMES);
  while (dump === peak) dump = pick(rng, STAT_NAMES);

  const stats = {};
  for (const name of STAT_NAMES) {
    if (name === peak) stats[name] = Math.min(100, floor + 50 + Math.floor(rng() * 30));
    else if (name === dump) stats[name] = Math.max(1, floor - 10 + Math.floor(rng() * 15));
    else stats[name] = floor + Math.floor(rng() * 40);
  }
  return { stats, peakStat: peak, dumpStat: dump };
}

function rollFromSeed(rawSeed) {
  const rng = mulberry32(hashString(rawSeed));
  const rarity = rollRarity(rng);
  const { stats, peakStat, dumpStat } = rollStats(rng, rarity);
  const bones = {
    rarity,
    species: pick(rng, SPECIES),
    eye: pick(rng, EYES),
    hat: rarity === 'common' ? 'none' : pick(rng, HATS),
    shiny: rng() < 0.01,
    stats,
    peakStat,
    dumpStat,
  };
  const suggestedName = pick(rng, DEFAULT_NAMES);
  const suggestedPersonality = pick(rng, PERSONALITIES);
  return {
    bones,
    rarityStars: RARITY_STARS[rarity],
    face: renderFace(bones),
    frames: renderAllFrames(bones),
    suggestedName,
    suggestedPersonality,
  };
}

function rollForUser(userId) {
  return rollFromSeed(`${userId || 'anon'}${SALT}`);
}

function pickPetQuip() {
  return PET_QUIPS[Math.floor(Math.random() * PET_QUIPS.length)];
}

module.exports = {
  RARITIES,
  RARITY_STARS,
  STAT_NAMES,
  rollFromSeed,
  rollForUser,
  pickPetQuip,
};
