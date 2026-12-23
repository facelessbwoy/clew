import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('model list helpers are live-fetch with zero hardcoded model ids', () => {
  const nv = read('proxy/providers/Nvidia/modelList.js');
  assert.ok(nv.includes('listNvidiaModels'), 'nvidia helper missing');
  assert.ok(nv.includes('getBaseUrl') && nv.includes('getApiKey'), 'nvidia helper must use provider config');
  assert.ok(nv.includes('/models'), 'nvidia helper must hit the models endpoint');
  assert.ok(!/nemotron|llama|mistral|mixtral|phi-/i.test(nv), 'nvidia helper hardcodes model ids');

  const ant = read('proxy/providers/Anthropic/modelList.js');
  assert.ok(ant.includes('listAnthropicModels'), 'anthropic helper missing');
  assert.ok(ant.includes('api.anthropic.com/v1/models'), 'anthropic models endpoint missing');
  assert.ok(ant.includes('anthropic-version'), 'anthropic version header missing');
  assert.ok(!/claude-3|claude-sonnet|claude-opus|claude-haiku|claude-4/i.test(ant), 'anthropic helper hardcodes model ids');

  const svc = read('server-modules/models.js');
  assert.ok(svc.includes('/api/models/nvidia') && svc.includes('/api/models/anthropic'), 'model routes missing');
  assert.ok(svc.includes("/api/models/nim"), 'provider-id route alias missing (composer calls /api/models/nim)');
  assert.ok(svc.includes('Model service error'), 'handler must answer JSON on failure');
  assert.ok(svc.includes('createModelsService'), 'models service missing');

  const server = read('server.js');
  assert.ok(server.includes('createModelsService'), 'server must mount models service');
  assert.ok(server.includes("pathname.startsWith('/api/models')"), 'server must gate /api/models');
  assert.ok(server.includes('sessionTranscriptExists') && server.includes("'--resume'"),
    'server must resume the CLI session on reconnect');
  assert.ok(server.split('--no-session-persistence').length - 1 === 1,
    'WS spawn must persist sessions (only the HTTP worker may disable it)');
});

test('composer pill expands into model / effort / mode card', () => {
  const composer = read('public/gui/js/components/composer.js');
  for (const needle of ['onSessionPrefs', 'renderMainCard', 'renderModelsCard', 'composer-card-pick',
                        "effLbl.textContent = 'Effort'", 'composer-segments', '/api/models/', '/api/providers',
                        "loadModels('nim')", "loadModels('anthropic')", 'composer-models-group',
                        'ICONS.modeAuto', 'ICONS.modeManual', 'ICONS.brandNvidia', 'ICONS.brandAnthropic',
                        'const name = currentModelLabel()', "['high', 'low', 'none']",
                        'composer-card-ic', 'composer-mode-ic', 'composer-pill-text',
                        'keyConfigured', 'slice(0, 7)', 'No provider API key configured',
                        'keepChat: true', 'composer-models-scroll']) {
    assert.ok(composer.includes(needle), `composer missing ${needle}`);
  }
  // model selection must switch provider too (routing correctness)
  assert.ok(composer.includes('applySessionPrefs({ provider: g.id, model: m.id })'),
    'model pick must set provider');
  // pick sets sess directly → must refresh the pill itself (update()'s diff sees no change)
  const pickIdx = composer.indexOf('applySessionPrefs({ provider: g.id, model: m.id })');
  assert.ok(pickIdx >= 0 && composer.slice(pickIdx, pickIdx + 320).includes('syncModePill()'),
    'model pick must call syncModePill (pill would keep the old name otherwise)');

  const main = read('public/gui/js/main.js');
  assert.ok(main.includes('function handlePrefsChange'), 'shared prefs handler missing');
  assert.ok(main.includes('onSessionPrefs: (patch, opts) => handlePrefsChange'), 'composer not wired to prefs handler');
  assert.ok(main.includes('lastRenderedRef.modelRef'), 'composer change gate missing model ref');
  assert.ok(main.includes('opts.keepChat'), 'keepChat branch missing (model/effort must not reset chat)');
  assert.ok(main.includes('setResumeIdGetter(() => store.getState().session.sessionId)'),
    'transport not wired to session resume id');

  const transport = read('public/gui/js/protocol/transport.js');
  assert.ok(transport.includes('setResumeIdGetter') && transport.includes("params.set('resume'"),
    'transport must send resume param');

  const css = read('public/gui/styles/controls.css');
  for (const sel of ['.composer-card-pick', '.composer-segments', '.composer-models-group', '.composer-models-back']) {
    assert.ok(css.includes(sel), `${sel} styles missing`);
  }
});
