import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'gui');
const read = (p) => fs.readFileSync(path.join(GUI, p), 'utf8');

test('message info: inline meter replaced by info popover', () => {
  const transcript = read('js/components/transcript.js');
  // the old inline budget text is gone
  assert.ok(!transcript.includes('outTok} tok'), 'inline token meter still rendered');
  assert.ok(!transcript.includes('footer.inTok}→'), 'old arrow meter still rendered');
  // info button + popover wired
  assert.ok(transcript.includes("ICONS.info"), 'info button not rendered');
  assert.ok(transcript.includes('msg-info-pop'), 'popover markup missing');
  assert.ok(transcript.includes("'Message info'"), 'popover title missing');
  assert.ok(transcript.includes('toggleInfoPop'), 'popover toggle missing');

  const icons = read('js/components/icons.js');
  assert.ok(/info: `/.test(icons), 'ICONS.info missing');

  const css = read('styles/messages.css');
  assert.ok(css.includes('.msg-info-pop'), 'popover styles missing');
  assert.ok(css.includes('.turn-acts'), 'acts group styles missing');
});
