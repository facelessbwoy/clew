import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'gui');
const read = (p) => fs.readFileSync(path.join(GUI, p), 'utf8');

test('interruption renders as a centered stop divider', () => {
  const mapper = read('js/protocol/mapper.js');
  assert.ok(mapper.includes("text: 'You stopped this response', stop: true"), 'flagged stop notice missing');
  assert.ok(!mapper.includes("text: 'Interrupted'"), 'old Interrupted notice gone');
  assert.ok(!mapper.includes("? 'Interrupted'"), 'old Interrupted footer meta gone');

  const tx = read('js/components/transcript.js');
  assert.ok(tx.includes('makeStopDivider'), 'divider helper missing');
  assert.ok(tx.includes('item.stop'), 'stop notice branch missing');
  assert.ok(tx.includes('item.footer.interrupted'), 'footer interrupted branch missing');

  const css = read('styles/messages.css');
  for (const sel of ['.stop-divider', '.stop-line', '.stop-text']) {
    assert.ok(css.includes(sel), `${sel} styles missing`);
  }
  // generic notices (errors/warns) keep their box
  assert.ok(css.includes('.msg-notice'), 'generic notice style must remain');
});
