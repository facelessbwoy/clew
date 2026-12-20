import { getCompanion } from 'src/buddy/companion.js';
import { getGlobalConfig } from 'src/utils/config.js';

// Keep every quip <= 23 chars so it fits cleanly on narrow mobile screens
// (CompanionSprite truncates narrow quips at 24 chars).
const QUIPS = {
  error: [
    'Oof. Gremlins.',
    'Plot twist! Check err.',
    'Read that trace!',
    'Oopsie in the wires.',
  ],
  write: [
    'Fresh file! Shiny.',
    'Wrote it down.',
    'New code smell!',
    'Born on disk.',
  ],
  edit: [
    'Surgical snip.',
    'Nice diff!',
    'Tiny patch, big aura.',
    'Clean tweak.',
  ],
  bash: [
    'Shell obeyed.',
    'Command landed.',
    'Bold bash energy.',
    'Terminal go brrr.',
  ],
  read: [
    'Snooping around?',
    'Detective mode.',
    'Found the lore.',
    'Reading the tea leaves.',
  ],
  idle: [
    'Clean turn.',
    'Still watching.',
    'Semicolons intact.',
    'Ship it?',
    '*blinks approvingly*',
    'Nice momentum.',
  ],
};

let lastSeenKey = null;

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function classifyTurn(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  let hasError = false;
  let sawWrite = false;
  let sawEdit = false;
  let sawBash = false;
  let sawRead = false;

  // Scan the trailing slice of messages for the turn that just ended
  const start = Math.max(0, messages.length - 8);
  for (let i = start; i < messages.length; i++) {
    const msg = messages[i];
    const content = msg?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block?.type === 'tool_result' && block.is_error) {
        hasError = true;
      }
      if (block?.type === 'tool_use') {
        if (block.name === 'Write' || block.name === 'NotebookEdit') sawWrite = true;
        else if (block.name === 'Edit') sawEdit = true;
        else if (block.name === 'Bash') sawBash = true;
        else if (block.name === 'Read' || block.name === 'Grep' || block.name === 'Glob') sawRead = true;
      }
    }
  }

  if (hasError) return 'error';
  if (sawWrite) return 'write';
  if (sawEdit) return 'edit';
  if (sawBash) return 'bash';
  if (sawRead) return 'read';
  return 'idle';
}

export async function fireCompanionObserver(messages, onReaction) {
  if (typeof onReaction !== 'function') return;
  const companion = getCompanion();
  if (!companion || getGlobalConfig().companionMuted) return;

  const last = Array.isArray(messages) && messages.length > 0 ? messages[messages.length - 1] : null;
  const key = last?.uuid || `${messages?.length ?? 0}`;
  if (key === lastSeenKey) return;
  lastSeenKey = key;

  const kind = classifyTurn(messages);
  if (!kind) return;
  onReaction(pick(QUIPS[kind]));
}
