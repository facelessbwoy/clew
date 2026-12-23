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
  assert.ok(icons.includes('planList'), 'plan list icon (3 lines + 3 checkboxes) missing');
  const planList = icons.slice(icons.indexOf('planList'), icons.indexOf('checklistRtl'));
  assert.ok(planList.includes('<circle cx="18.7"'), 'planList checkboxes must be circular');
  assert.ok(!planList.includes('<rect'), 'planList must not use square checkboxes');

  // update-vs-create ordinal wired from both render sites
  assert.ok(read('js/components/transcript.js').includes('updateIndex'), 'transcript missing updateIndex');
  assert.ok(read('js/components/agent-card.js').includes('updateIndex'), 'agent-card missing updateIndex');

  // message card is STATIC: no toggle handler, no chevron, list always on
  const fn = tool.slice(tool.indexOf('function renderTodoCard'), tool.indexOf('export function renderToolCard'));
  assert.ok(!fn.includes('addEventListener'), 'message card must not be clickable');
  assert.ok(!fn.includes('tool-chev'), 'message card must not show a chevron');
  assert.ok(!fn.includes('isOpen'), 'list must not be gated on open state');
  assert.ok(!fn.includes('todo-list'), 'message card must not render the task list');
  assert.ok(tool.includes('export function findLastTodoBlock'), 'plan helper missing');

  const css = read('styles/cards.css');
  assert.ok(css.includes('.todo-list') && css.includes('.todo-box'), 'todo styles missing');
  assert.ok(css.includes('todoSpin'), 'active-task spinner missing');
  assert.ok(/\.todo-item\.pending \.todo-box \{[^}]*border-style: dotted;[^}]*border-color: var\(--warn\)/s.test(css),
    'pending box must be dotted yellow');

  // composer plan strip: activeForm + spinner, expands to the task list
  const composer = read('js/components/composer.js');
  for (const needle of ['plan-strip', 'plan-strip-form', 'plan-spin', 'renderPlanStrip', 'activeForm',
                        'composer-stack', 'has-plan', 'plan-strip-icon', 'ICONS.planList',
                        'Task complete', 'is-done']) {
  assert.ok(!composer.includes('Plan complete'), 'old Plan complete wording must be gone');
    assert.ok(composer.includes(needle), `composer missing ${needle}`);
  }
  const main = read('js/main.js');
  assert.ok(main.includes('findLastTodoBlock') && main.includes('planRef'), 'main missing plan wiring');
  const controls = read('styles/controls.css');
  assert.ok(controls.includes('.plan-strip') && controls.includes('.plan-strip.open .plan-strip-body'),
    'plan strip styles missing');
  assert.ok(controls.includes('.composer-stack.has-plan .plan-strip'), 'strip must attach to composer card');
  assert.ok(controls.includes('overflow: hidden'), 'strip must clip hover fill to rounded corners');
  assert.ok(controls.includes('.composer-stack.has-plan .plan-strip-head'), 'head must inherit rounded top corners');
  assert.ok(controls.includes('.plan-strip-form.is-done'), 'green Task complete style missing');
  assert.ok(/\.plan-strip \.todo-list \{[^}]*max-height: calc\(3 \* 48px\)[^}]*overflow-y: auto/s.test(controls),
    'strip task list must cap at ~3 visible tasks and scroll for the rest');
});
