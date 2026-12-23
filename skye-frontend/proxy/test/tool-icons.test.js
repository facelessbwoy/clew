import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const GUI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'gui');
const read = (p) => fs.readFileSync(path.join(GUI, p), 'utf8');

test('tool call icons are inline and uniform', () => {
  const cards = read('styles/cards.css');
  // tool-head and think-toggle must share the same left inset so every icon
  // (bulb, terminal, file, ...) lands in one column inside .worked-body
  assert.ok(cards.includes('padding: 2px 4px 2px 0;'), 'tool-head left inset drifted from think-toggle');
  assert.ok(/\.tool-icon \{[^}]*align-items: center/s.test(cards), 'tool-icon not vertically centered');
  assert.ok(/\.think-icon \{[^}]*align-items: center/s.test(read('styles/messages.css')), 'think-icon not vertically centered');

  const icons = read('js/components/icons.js');
  const search = icons.match(/search: `<svg[^>]*width="(\d+)"/);
  assert.ok(search, 'search icon missing');
  assert.equal(search[1], '14', 'search icon must be 14px like every other tool icon');

  // EnterPlanMode uses the researched ClipboardList icon (uniform 14px tool size).
  const clip = icons.match(/clipboardList: `<svg[^>]*width="(\d+)"/);
  assert.ok(clip, 'clipboardList icon missing');
  assert.equal(clip[1], '14', 'clipboardList must be 14px like every other tool icon');
  const toolCard = read('js/components/tool-card.js');
  assert.ok(toolCard.includes('EnterPlanMode: { icon: ICONS.clipboardList'),
    'EnterPlanMode must map to the ClipboardList icon (was the generic wrench)');
  assert.ok(toolCard.includes('ExitPlanMode: { icon: ICONS.clipboardList'),
    'ExitPlanMode must share the ClipboardList icon (plan-mode family)');

  // Every backend tool name must be mapped — no generic-wrench surprises.
  const mapBlock = toolCard.match(/const TOOL_MAP = \{([\s\S]*?)\n\};/);
  assert.ok(mapBlock, 'TOOL_MAP missing');
  const keys = [...mapBlock[1].matchAll(/^\s{2}(\w+):/gm)].map((m) => m[1]);
  const REQUIRED = ['Read', 'Write', 'Edit', 'MultiEdit', 'Agent', 'Task', 'NotebookEdit',
    'Bash', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'EnterPlanMode', 'ExitPlanMode',
    'PowerShell', 'REPL', 'LSP', 'Skill', 'AskUserQuestion', 'TaskCreate', 'TaskGet',
    'TaskList', 'TaskOutput', 'TaskStop', 'TaskUpdate', 'CronCreate', 'CronDelete',
    'CronList', 'EnterWorktree', 'ExitWorktree', 'TeamCreate', 'TeamDelete',
    'SendMessage', 'SendUserMessage', 'ToolSearch', 'ListMcpResourcesTool', 'Sleep',
    'Brief', 'Config', 'RemoteTrigger', 'SandboxNetworkAccess', 'StructuredOutput',
    'classify_result'];
  for (const k of REQUIRED) assert.ok(keys.includes(k), `TOOL_MAP missing ${k}`);
  // Each entry is a full semantic record: icon + running/done/fail verbs.
  for (const em of mapBlock[1].matchAll(/^\s{2}(\w+): \{ ([^}]+) \},?$/gm)) {
    const [, name, body] = em;
    for (const f of ['icon: ICONS.', "active: '", "done: '", "fail: '"]) {
      assert.ok(body.includes(f), `${name} entry missing ${f}`);
    }
  }
  assert.ok(toolCard.includes("startsWith('mcp__')"),
    'MCP tools (mcp__*) need the box-icon fallback');
});
