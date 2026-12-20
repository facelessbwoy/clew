/**
 * Parses `/buddy` slash subcommands typed in the composer and detects direct
 * messages addressing the companion by name (e.g. "hey Pip" or "@Pip").
 */
export function parseBuddyCommand(text) {
  const trimmed = String(text || '').trim();
  const match = trimmed.match(/^\/buddy(?:\s+(.*))?$/i);
  if (!match) return null;
  const rest = String(match[1] || '').trim();
  if (!rest) return { action: 'open' };

  const [subRaw, ...args] = rest.split(/\s+/);
  const sub = subRaw.toLowerCase();
  const arg = args.join(' ').trim();

  if (sub === 'pet' || sub === 'boop' || sub === 'pat') return { action: 'pet' };
  if (sub === 'mute' || sub === 'off' || sub === 'hide') return { action: 'mute', muted: true };
  if (sub === 'unmute' || sub === 'on' || sub === 'show') return { action: 'mute', muted: false };
  if (sub === 'reroll' || sub === 'hatch') return { action: 'reroll' };
  if (sub === 'rename' || sub === 'name') return { action: 'rename', name: arg };
  if (sub === 'seed') return { action: 'seed', seed: arg };
  return { action: 'open' };
}

export function isBuddyTriggerText(text) {
  return /(?:^|\s)\/buddy\b/i.test(String(text || ''));
}

export function addressesBuddy(text, buddyName) {
  const name = String(buddyName || '').trim();
  if (!name || name.length < 2) return false;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s|@)${escaped}\\b`, 'i').test(String(text || ''));
}

const DIRECT_REPLIES = [
  'yes boss? watching closely!',
  'eyes glued to the diff!',
  'you rang? ready to ship!',
  'here! (still rooting for you)',
  'beep boop, I’m listening ♥',
  'ooh, you remembered me!',
];

export function pickDirectReply() {
  return DIRECT_REPLIES[Math.floor(Math.random() * DIRECT_REPLIES.length)];
}
