import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'gui');
const read = (p) => fs.readFileSync(path.join(GUI, p), 'utf8');

test('PR #75: buddy fully pulled from UI with no dangling references', () => {
  const composer = read('js/components/composer.js');
  // shipped bug in #74: the buddy object was removed but its call sites stayed ->
  // ReferenceError in update()/send killed the render loop (send + sidebar dead)
  for (const ref of ['buddy.update', 'buddy.handleUserMessage', 'buddy.setInputText',
                     'buddy.handleCommand', 'buddy.openSheet', 'createBuddyBadge', 'openBuddy']) {
    assert.ok(!composer.includes(ref), `composer.js still references ${ref}`);
  }
  const sidebar = read('js/components/sidebar.js');
  assert.ok(!sidebar.includes('sb-buddy-mini'), 'sidebar still renders the buddy mini row');
  assert.ok(!sidebar.includes('buddyFace'), 'sidebar still updates buddy face');
  const inspector = read('js/components/inspector.js');
  assert.ok(!inspector.includes('Buddy Micro-strip'), 'inspector still lists the buddy strip');
});
