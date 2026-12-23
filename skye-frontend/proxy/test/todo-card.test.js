import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'gui');
const read = (p) => fs.readFileSync(path.join(GUI, p), 'utf8');

test('TodoWrite has its own plan card', () => {
  const tool = read('js/components/tool-card.js');
  // dedicated renderer, no generic INPUT/RESULT body for TodoWrite
  assert.ok(tool.includes("block.name === 'TodoWrite'"), 'no TodoWrite branch');
  assert.ok(tool.includes('renderTodoCard'), 'no dedicated renderer');
  for (const verb of ['Creating plan', 'Updating plan', 'Created plan', 'Updated plan']) {
    assert.ok(tool.includes(verb), `missing verb ${verb}`);
  }

  const icons = read('js/components/icons.js');
  assert.ok(icons.includes('checklistRtl'), 'checklist_rtl icon missing');

  // update-vs-create ordinal wired from both render sites
  assert.ok(read('js/components/transcript.js').includes('updateIndex'), 'transcript missing updateIndex');
  assert.ok(read('js/components/agent-card.js').includes('updateIndex'), 'agent-card missing updateIndex');

  // collapsible: head is a button with chevron wired to onToggle
  assert.ok(tool.includes('onToggle(block.id)'), 'todo head not toggleable');
  assert.ok(tool.includes("if (isOpen)"), 'list not gated on open state');

  const css = read('styles/cards.css');
  assert.ok(css.includes('.todo-list') && css.includes('.todo-box'), 'todo styles missing');
  assert.ok(css.includes('todoSpin'), 'active-task spinner missing');
  assert.ok(/\.todo-item\.pending \.todo-box \{[^}]*border-style: dotted;[^}]*border-color: var\(--warn\)/s.test(css),
    'pending box must be dotted yellow');
});
