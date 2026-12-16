import { randomBytes } from 'node:crypto';
import { getCompanion, companionUserId, roll } from 'src/buddy/companion.js';
import { renderSprite } from 'src/buddy/sprites.js';
import { RARITY_STARS, STAT_NAMES } from 'src/buddy/types.js';
import { getGlobalConfig, saveGlobalConfig } from 'src/utils/config.js';

const BUDDY_NAMES = [
  'Pip', 'Mochi', 'Biscuit', 'Widget', 'Sprout', 'Pixel',
  'Noodle', 'Taco', 'Cinder', 'Pebble', 'Waffle', 'Gizmo',
  'Clover', 'Bloop', 'Chai', 'Socks', 'Fable', 'Turnip',
];

const BUDDY_PERSONALITIES = [
  'Curious, loyal, quietly judging your semicolons.',
  'Cheerful optimist who believes every build will pass.',
  'Tiny gremlin energized by clean diffs and coffee.',
  'Calm debugger who stares silently at stack traces.',
  'Dramatic perfectionist with a soft spot for one-liners.',
  'Sleepy watcher who wakes up fast when tests turn red.',
];

const PET_QUIPS = [
  'Purrs in ASCII.',
  '*happy wiggle*',
  'Best human.',
  'Tiny heart burst!',
  'More pats pls.',
  'Core temp: cozy.',
];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function makeSoul() {
  return {
    name: pick(BUDDY_NAMES),
    personality: pick(BUDDY_PERSONALITIES),
    hatchedAt: Date.now(),
  };
}

function ensureCompanion() {
  const existing = getCompanion();
  if (existing) return { companion: existing, hatched: false };
  const soul = makeSoul();
  saveGlobalConfig((curr) => ({ ...curr, companion: soul }));
  return { companion: getCompanion(), hatched: true };
}

function statBar(val) {
  const filled = Math.max(0, Math.min(10, Math.round(val / 10)));
  return `${'█'.repeat(filled)}${'░'.repeat(10 - filled)} ${String(val).padStart(3, ' ')}`;
}

function formatCard(companion, muted, header) {
  const lines = [];
  if (header) lines.push(header, '');
  const sprite = renderSprite(companion, 0);
  const stars = RARITY_STARS[companion.rarity] || '';
  const shinyTag = companion.shiny ? '  ✨ SHINY' : '';
  const mutedTag = muted ? '  (muted)' : '';
  lines.push(...sprite);
  lines.push('');
  lines.push(`${companion.name} — ${companion.rarity.toUpperCase()} ${stars}${shinyTag}${mutedTag}`);
  lines.push(`Species: ${companion.species}  |  Hat: ${companion.hat}  |  Eyes: ${companion.eye}`);
  lines.push(`"${companion.personality}"`);
  lines.push('');
  for (const stat of STAT_NAMES) {
    lines.push(`${stat.padEnd(10, ' ')} ${statBar(companion.stats[stat] ?? 0)}`);
  }
  lines.push('');
  lines.push('Commands: /buddy pet · /buddy name <new> · /buddy say <text> · /buddy reroll · /buddy mute|unmute');
  return lines.join('\n');
}

function setReaction(context, quip, pet = false) {
  if (typeof context?.setAppState !== 'function') return;
  context.setAppState((prev) => ({
    ...prev,
    ...(pet ? { companionPetAt: Date.now() } : {}),
    companionReaction: quip,
  }));
}

export async function call(args, context) {
  const raw = String(args || '').trim();
  const [subRaw = '', ...restParts] = raw.split(/\s+/);
  const sub = subRaw.toLowerCase();
  const rest = restParts.join(' ').trim();

  if (sub === 'help') {
    return {
      type: 'text',
      value: [
        '/buddy                Show your companion card (hatches one if none exists)',
        '/buddy pet            Give your buddy a pat (floating hearts!)',
        '/buddy name <name>    Rename your buddy',
        '/buddy say <text>     Make your buddy speak in a bubble',
        '/buddy reroll         Hatch a new buddy with fresh traits',
        '/buddy mute | unmute  Hide or show your buddy',
      ].join('\n'),
    };
  }

  if (sub === 'mute') {
    saveGlobalConfig((curr) => ({ ...curr, companionMuted: true }));
    setReaction(context, undefined);
    return { type: 'text', value: 'Buddy muted. Run /buddy unmute to bring them back.' };
  }

  if (sub === 'unmute') {
    const { companion } = ensureCompanion();
    saveGlobalConfig((curr) => ({ ...curr, companionMuted: false }));
    setReaction(context, 'Missed me?');
    return { type: 'text', value: `${companion.name} is back!` };
  }

  if (sub === 'pet') {
    const { companion } = ensureCompanion();
    const quip = pick(PET_QUIPS);
    saveGlobalConfig((curr) => ({ ...curr, companionMuted: false }));
    setReaction(context, quip, true);
    return { type: 'text', value: `♥ You pet ${companion.name}. "${quip}"` };
  }

  if (sub === 'say') {
    const { companion } = ensureCompanion();
    if (!rest) return { type: 'text', value: 'Usage: /buddy say <message>' };
    saveGlobalConfig((curr) => ({ ...curr, companionMuted: false }));
    setReaction(context, rest.slice(0, 140));
    return { type: 'text', value: `${companion.name}: "${rest.slice(0, 140)}"` };
  }

  if (sub === 'name' || sub === 'rename') {
    if (!rest) return { type: 'text', value: 'Usage: /buddy name <new name>' };
    const cleanName = rest.slice(0, 24);
    const { companion: current } = ensureCompanion();
    saveGlobalConfig((curr) => ({
      ...curr,
      companion: {
        name: cleanName,
        personality: current.personality,
        hatchedAt: current.hatchedAt,
      },
    }));
    const updated = getCompanion();
    setReaction(context, `I'm ${cleanName}!`);
    return { type: 'text', value: formatCard(updated, !!getGlobalConfig().companionMuted, `Renamed to ${cleanName}!`) };
  }

  if (sub === 'reroll' || sub === 'hatch') {
    const cfg = getGlobalConfig();
    const canRerollBones = !cfg.oauthAccount?.accountUuid;
    const soul = makeSoul();
    saveGlobalConfig((curr) => ({
      ...curr,
      companionMuted: false,
      companion: soul,
      ...(canRerollBones ? { userID: randomBytes(32).toString('hex') } : {}),
    }));
    const next = getCompanion();
    const note = canRerollBones
      ? `Hatched a brand-new ${next.rarity} ${next.species}: ${next.name}!`
      : `Hatched a new soul for your ${next.species}: ${next.name}!`;
    setReaction(context, 'Hello world!', true);
    return { type: 'text', value: formatCard(next, false, note) };
  }

  const { companion, hatched } = ensureCompanion();
  const muted = !!getGlobalConfig().companionMuted;
  const header = hatched ? `Hatched your new buddy: ${companion.name}!` : '';
  if (hatched) setReaction(context, 'Hi! I live here now.', true);
  // Touch imported helpers so tree-shaking stays happy
  void roll;
  void companionUserId;
  return { type: 'text', value: formatCard(companion, muted, header) };
}

const buddyCommand = {
  type: 'local',
  name: 'buddy',
  description: 'Inspect, pet, rename, reroll, or mute your terminal companion',
  supportsNonInteractive: false,
  isHidden: false,
  load: async () => ({ call }),
};

export default buddyCommand;
