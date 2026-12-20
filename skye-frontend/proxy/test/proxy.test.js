'use strict';

const assert = require('assert');
const http = require('http');
const { spawn } = require('child_process');
const path = require('path');
const { createMockOpenAiServer } = require('./mock-openai');
const { createProxyHandler } = require('../router');
const { translateMessages, buildOpenAiRequest } = require('../openai-engine');
const { normalizeToolChoice, sanitizeJsonSchema } = require('../schema');
const nvidia = require('../providers/Nvidia');

function parseSse(raw) {
  const events = [];
  for (const frame of raw.split('\n\n')) {
    if (!frame.trim()) continue;
    let event = null;
    let data = '';
    for (const line of frame.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      if (line.startsWith('data:')) data += line.slice(5).trim();
    }
    if (event && data) events.push({ event, data: JSON.parse(data) });
  }
  return events;
}

function rawHttp({ port, path: reqPath, method = 'GET', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body !== null) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

async function run() {
  // 1. Pure unit tests
  assert.strictEqual(nvidia.resolveModel('haiku'), 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.strictEqual(nvidia.resolveModel('claude-sonnet-4-6'), 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.strictEqual(nvidia.resolveModel('custom/model'), 'custom/model');

  const cleanedSchema = sanitizeJsonSchema({ $schema: 'http://json-schema.org/draft-07/schema#', type: 'object', properties: { a: { type: 'string' } } });
  assert.ok(!('$schema' in cleanedSchema));

  // Zero-arg tool_choice guard for Nemotron vLLM
  const zeroArgTools = [{ name: 'GetTime', input_schema: { type: 'object', properties: {} } }];
  assert.strictEqual(normalizeToolChoice({ type: 'tool', name: 'GetTime' }, zeroArgTools, { downgradeForcedEmptyArgTool: true }), 'auto');
  assert.strictEqual(normalizeToolChoice({ type: 'any' }, zeroArgTools, { downgradeForcedEmptyArgTool: true }), 'auto');

  // Split tool_result messages before user text + image_url translation
  const translated = translateMessages({
    system: [{ type: 'text', text: 'You are helpful.', cache_control: { type: 'ephemeral' } }],
    messages: [
      {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'c1', name: 'Read', input: { file_path: 'a.txt' } }],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'c1', content: [{ type: 'text', text: 'hello file' }] },
          { type: 'text', text: 'Summarize it.' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
        ],
      },
    ],
  }, nvidia);
  assert.strictEqual(translated[0].role, 'system');
  assert.strictEqual(translated[1].role, 'assistant');
  assert.strictEqual(translated[1].content, null);
  assert.strictEqual(translated[2].role, 'tool');
  assert.strictEqual(translated[2].tool_call_id, 'c1');
  assert.strictEqual(translated[3].role, 'user');
  assert.strictEqual(translated[3].content[1].type, 'image_url');
  assert.ok(translated[3].content[1].image_url.url.startsWith('data:image/png;base64,'));

  // Max tokens clamp & reasoning_effort / chat_template_kwargs
  const { openaiReq: reqHigh } = buildOpenAiRequest({ model: 'sonnet', max_tokens: 999999, messages: [] }, nvidia, { reasoningEffort: 'high' });
  assert.strictEqual(reqHigh.max_tokens, 131072);
  assert.strictEqual(reqHigh.reasoning_effort, 'high');
  assert.deepStrictEqual(reqHigh.chat_template_kwargs, { enable_thinking: true });
  const { openaiReq: reqOff } = buildOpenAiRequest({ model: 'sonnet', max_tokens: 2048, messages: [] }, nvidia, { reasoningEffort: 'none' });
  assert.strictEqual(reqOff.reasoning_effort, 'none');
  assert.deepStrictEqual(reqOff.chat_template_kwargs, { enable_thinking: false });

  // 2. Integration tests against mock OpenAI server
  const mock = createMockOpenAiServer();
  const mockPort = await mock.start();
  process.env.NIM_UPSTREAM_BASE_URL = `http://127.0.0.1:${mockPort}/v1`;
  process.env.NVIDIA_API_KEY = 'nvapi-mock-secret';

  const token = 'test-ephemeral-token-123';
  const proxyHandler = createProxyHandler({ proxyToken: token });
  const proxyServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const handled = await proxyHandler(req, res, url.pathname);
    if (!handled) { res.writeHead(404); res.end('nope'); }
  });
  const proxyPort = await new Promise((r) => proxyServer.listen(0, '127.0.0.1', () => r(proxyServer.address().port)));

  try {
    // Auth & loopback checks
    const fwdRes = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/health',
      headers: { Authorization: `Bearer ${token}`, 'X-Forwarded-For': '203.0.113.10' },
    });
    assert.strictEqual(fwdRes.status, 403);

    const badAuth = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/health',
      headers: { Authorization: 'Bearer wrong' },
    });
    assert.strictEqual(badAuth.status, 401);

    // Health + models + count_tokens
    const health = await rawHttp({ port: proxyPort, path: '/proxy/nim/health', headers: { Authorization: `Bearer ${token}` } });
    assert.strictEqual(health.status, 200);
    assert.strictEqual(JSON.parse(health.body).keyConfigured, true);

    const models = await rawHttp({ port: proxyPort, path: '/proxy/nim/v1/models', headers: { 'x-api-key': token } });
    assert.strictEqual(models.status, 200);
    assert.strictEqual(JSON.parse(models.body).data.length, 2);

    const countRes = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/v1/messages/count_tokens',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: { system: 'Test', messages: [{ role: 'user', content: 'Hello world from token test' }] },
    });
    assert.strictEqual(countRes.status, 200);
    assert.ok(JSON.parse(countRes.body).input_tokens > 5);

    // Streaming with thinking (high)
    const streamHigh = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/effort/high/v1/messages',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'anthropic-beta': 'interleaved-thinking-2025-05-14' },
      body: { model: 'claude-sonnet-4-6', stream: true, max_tokens: 4096, messages: [{ role: 'user', content: 'Hi' }] },
    });
    assert.strictEqual(streamHigh.status, 200);
    const evHigh = parseSse(streamHigh.body);
    assert.strictEqual(evHigh[0].event, 'message_start');
    assert.ok(evHigh.some((e) => e.event === 'content_block_delta' && e.data.delta.type === 'thinking_delta'));
    assert.ok(evHigh.some((e) => e.event === 'content_block_delta' && e.data.delta.type === 'signature_delta'));
    assert.ok(evHigh.some((e) => e.event === 'content_block_delta' && e.data.delta.type === 'text_delta'));
    assert.strictEqual(evHigh[evHigh.length - 1].event, 'message_stop');
    assert.strictEqual(evHigh.find((e) => e.event === 'message_delta').data.delta.stop_reason, 'end_turn');
    assert.strictEqual(evHigh.find((e) => e.event === 'message_delta').data.usage.input_tokens, 55);

    // Streaming with thinking off (none)
    const streamOff = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/effort/none/v1/messages',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: { model: 'haiku', stream: true, max_tokens: 1024, messages: [{ role: 'user', content: 'Hi' }] },
    });
    const evOff = parseSse(streamOff.body);
    assert.ok(!evOff.some((e) => e.event === 'content_block_delta' && e.data.delta.type === 'thinking_delta'));
    assert.deepStrictEqual(mock.recorded[mock.recorded.length - 1].body.chat_template_kwargs, { enable_thinking: false });

    // Parallel fragmented interleaved tool calls
    const streamTools = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/effort/low/v1/messages',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: {
        model: 'opus',
        stream: true,
        max_tokens: 4096,
        tools: [
          { name: 'Read', input_schema: { type: 'object', properties: { file_path: { type: 'string' } } } },
          { name: 'Bash', input_schema: { type: 'object', properties: { command: { type: 'string' } } } },
        ],
        messages: [{ role: 'user', content: 'TRIGGER_PARALLEL_TOOLS' }],
      },
    });
    const evTools = parseSse(streamTools.body);
    const toolStarts = evTools.filter((e) => e.event === 'content_block_start' && e.data.content_block.type === 'tool_use');
    assert.strictEqual(toolStarts.length, 2);
    assert.deepStrictEqual(toolStarts.map((e) => e.data.content_block.name), ['Read', 'Bash']);
    const block0Json = evTools.filter((e) => e.event === 'content_block_delta' && e.data.index === toolStarts[0].data.index && e.data.delta.type === 'input_json_delta').map((e) => e.data.delta.partial_json).join('');
    const block1Json = evTools.filter((e) => e.event === 'content_block_delta' && e.data.index === toolStarts[1].data.index && e.data.delta.type === 'input_json_delta').map((e) => e.data.delta.partial_json).join('');
    assert.deepStrictEqual(JSON.parse(block0Json), { file_path: 'README.md' });
    assert.deepStrictEqual(JSON.parse(block1Json), { command: 'ls' });
    assert.strictEqual(evTools.find((e) => e.event === 'message_delta').data.delta.stop_reason, 'tool_use');
    assert.strictEqual(mock.recorded[mock.recorded.length - 1].body.chat_template_kwargs.medium_effort, true);

    // 429 retry + non-streaming response
    mock.triggerRetryOnce(1);
    const syncRes = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/v1/messages',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: { model: 'sonnet', stream: false, max_tokens: 512, messages: [{ role: 'user', content: 'Ping' }] },
    });
    assert.strictEqual(syncRes.status, 200);
    const syncJson = JSON.parse(syncRes.body);
    assert.strictEqual(syncJson.stop_reason, 'end_turn');
    assert.ok(syncJson.content.some((b) => b.type === 'text' && b.text.includes('Hello from mock NIM')));

    // Missing NVIDIA_API_KEY error handling
    const savedKey = process.env.NVIDIA_API_KEY;
    delete process.env.NVIDIA_API_KEY;
    const noKeyRes = await rawHttp({
      port: proxyPort,
      path: '/proxy/nim/v1/messages',
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: { model: 'sonnet', stream: false, messages: [{ role: 'user', content: 'Ping' }] },
    });
    assert.strictEqual(noKeyRes.status, 401);
    assert.strictEqual(JSON.parse(noKeyRes.body).error.type, 'authentication_error');
    process.env.NVIDIA_API_KEY = savedKey;

    // 3. Real E2E smoke test: compiled skye-backend/dist/main.js -> /proxy/nim -> mock-openai.js (tool call round-trip!)
    const distEntry = path.resolve(__dirname, '../../../skye-backend/dist/main.js');
    const fs = require('fs');
    if (fs.existsSync(distEntry)) {
      const cliResult = await new Promise((resolve, reject) => {
        const proc = spawn(process.execPath, [
          distEntry,
          '-p',
          '--output-format', 'json',
          '--allowedTools', 'Read',
          '--model', 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          'MOCK_E2E_README',
        ], {
          cwd: path.resolve(__dirname, '../../..'),
          env: {
            ...process.env,
            ANTHROPIC_BASE_URL: `http://127.0.0.1:${proxyPort}/proxy/nim/effort/high`,
            ANTHROPIC_AUTH_TOKEN: token,
            ANTHROPIC_API_KEY: '',
            ANTHROPIC_DEFAULT_HAIKU_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            ANTHROPIC_DEFAULT_OPUS_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            ANTHROPIC_DEFAULT_SONNET_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            ANTHROPIC_SMALL_FAST_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            CLAUDE_CODE_SUBAGENT_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            DISABLE_TELEMETRY: '1',
            DISABLE_AUTOUPDATER: '1',
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        let err = '';
        const timer = setTimeout(() => { proc.kill('SIGTERM'); reject(new Error('E2E CLI timed out: ' + out + ' | ' + err)); }, 30000);
        proc.stdout.on('data', (c) => { out += c.toString(); });
        proc.stderr.on('data', (c) => { err += c.toString(); });
        proc.on('close', (code) => {
          clearTimeout(timer);
          resolve({ code, out, err });
        });
      });
      assert.strictEqual(cliResult.code, 0, `CLI exited ${cliResult.code}: ${cliResult.err || cliResult.out}`);
      const parsed = JSON.parse(cliResult.out);
      assert.strictEqual(parsed.is_error, false, `CLI reported error: ${cliResult.out}`);
      assert.ok(String(parsed.result || '').includes('Tool result received'), `Unexpected result: ${parsed.result}`);
      // Verify the tool_result actually round-tripped back to NIM
      const sawToolRole = mock.recorded.some((r) => Array.isArray(r.body.messages) && r.body.messages.some((m) => m.role === 'tool'));
      assert.ok(sawToolRole, 'Expected Skye Agent Read tool_result to round-trip as role:"tool" to mock NIM');
      console.log('E2E REAL dist/main.js -> /proxy/nim -> mock NIM TOOL-CALL ROUND-TRIP PASSED:', parsed.result);
    } else {
      console.log('SKIPPED E2E dist/main.js (not built)');
    }

    console.log('ALL NVIDIA NIM PROXY UNIT + SECURITY + SSE + TOOL-CALL + RETRY TESTS PASSED');
  } finally {
    await new Promise((r) => proxyServer.close(r));
    await mock.close();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
