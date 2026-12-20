'use strict';

const http = require('http');

function createMockOpenAiServer() {
  const recorded = [];
  let retryOnceRemaining = 0;

  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      const payload = JSON.stringify({
        object: 'list',
        data: [
          { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', object: 'model' },
          { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', object: 'model' },
        ],
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(payload);
      return;
    }

    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = {};
        try { body = JSON.parse(raw); } catch {}
        recorded.push({ headers: req.headers, body });

        if (retryOnceRemaining > 0) {
          retryOnceRemaining -= 1;
          res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '0' });
          res.end(JSON.stringify({ error: { message: 'rate limited', type: 'rate_limit_error' } }));
          return;
        }

        const userText = JSON.stringify(body.messages || []);
        const hasToolResult = Array.isArray(body.messages) && body.messages.some((m) => m.role === 'tool');
        const thinkingEnabled = !(body.chat_template_kwargs && body.chat_template_kwargs.enable_thinking === false);

        if (userText.includes('TRIGGER_SLOW')) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write('data: ' + JSON.stringify({
            id: 'chatcmpl-slow',
            model: 'private/nvidia/nemotron-3.5-super-120b-a12b',
            choices: [{ index: 0, delta: { content: 'start ' }, finish_reason: null }],
          }) + '\n\n');
          const timer = setTimeout(() => {
            if (!res.writableEnded && !res.destroyed) {
              res.write('data: ' + JSON.stringify({
                id: 'chatcmpl-slow',
                choices: [{ index: 0, delta: { content: 'never' }, finish_reason: 'stop' }],
              }) + '\n\n');
              res.write('data: [DONE]\n\n');
              res.end();
            }
          }, 2000);
          req.on('close', () => clearTimeout(timer));
          return;
        }

        const wantParallelTools = !hasToolResult && userText.includes('TRIGGER_PARALLEL_TOOLS');
        const wantSingleTool = !hasToolResult && (userText.includes('TRIGGER_TOOL_READ') || (userText.includes('MOCK_E2E_README') && Array.isArray(body.tools) && body.tools.some((t) => t.function && t.function.name === 'Read')));

        if (!body.stream) {
          const message = wantParallelTools
            ? {
                role: 'assistant',
                content: null,
                ...(thinkingEnabled ? { reasoning_content: 'Need both files.' } : {}),
                tool_calls: [
                  { id: 'call_a', type: 'function', function: { name: 'Read', arguments: '{"file_path":"README.md"}' } },
                ],
              }
            : {
                role: 'assistant',
                content: hasToolResult ? 'Done reading tool result.' : 'Hello from mock NIM.',
                ...(thinkingEnabled ? { reasoning_content: 'Thinking concisely.' } : {}),
              };
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            id: 'chatcmpl-sync',
            object: 'chat.completion',
            model: 'private/nvidia/nemotron-3.5-super-120b-a12b',
            choices: [{ index: 0, message, finish_reason: wantParallelTools ? 'tool_calls' : 'stop' }],
            usage: { prompt_tokens: 42, completion_tokens: 18, total_tokens: 60 },
          }));
          return;
        }

        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
        });
        const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

        if (thinkingEnabled) {
          send({
            id: 'chatcmpl-s1',
            model: 'private/nvidia/nemotron-3.5-super-120b-a12b',
            choices: [{ index: 0, delta: { reasoning_content: 'Plan ' }, finish_reason: null }],
          });
          send({
            id: 'chatcmpl-s1',
            choices: [{ index: 0, delta: { reasoning_content: 'step.' }, finish_reason: null }],
          });
        }

        if (wantParallelTools) {
          send({
            id: 'chatcmpl-s1',
            choices: [{
              index: 0,
              delta: { tool_calls: [{ index: 0, id: 'call_0', type: 'function', function: { name: 'Read', arguments: '{"file_' } }] },
              finish_reason: null,
            }],
          });
          send({
            id: 'chatcmpl-s1',
            choices: [{
              index: 0,
              delta: { tool_calls: [{ index: 1, id: 'call_1', type: 'function', function: { name: 'Bash', arguments: '{"command":' } }] },
              finish_reason: null,
            }],
          });
          send({
            id: 'chatcmpl-s1',
            choices: [{
              index: 0,
              delta: { tool_calls: [{ index: 0, function: { arguments: 'path":"README.md"}' } }] },
              finish_reason: null,
            }],
          });
          send({
            id: 'chatcmpl-s1',
            choices: [{
              index: 0,
              delta: { tool_calls: [{ index: 1, function: { arguments: '"ls"}' } }] },
              finish_reason: null,
            }],
          });
          send({
            id: 'chatcmpl-s1',
            choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
            usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
          });
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        if (wantSingleTool) {
          send({
            id: 'chatcmpl-e2e',
            choices: [{
              index: 0,
              delta: { tool_calls: [{ index: 0, id: 'call_e2e_1', type: 'function', function: { name: 'Read', arguments: '{"file_path":"/home/user/clew/README.md"}' } }] },
              finish_reason: null,
            }],
          });
          send({
            id: 'chatcmpl-e2e',
            choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }],
            usage: { prompt_tokens: 80, completion_tokens: 16, total_tokens: 96 },
          });
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }

        const answer = hasToolResult
          ? 'Tool result received: mock NIM finished.'
          : 'Hello from mock Nemotron 3.5 VL.';
        send({
          id: 'chatcmpl-s1',
          choices: [{ index: 0, delta: { content: answer.slice(0, 12) }, finish_reason: null }],
        });
        send({
          id: 'chatcmpl-s1',
          choices: [{ index: 0, delta: { content: answer.slice(12) }, finish_reason: null }],
        });
        send({
          id: 'chatcmpl-s1',
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
          usage: { prompt_tokens: 55, completion_tokens: 14, total_tokens: 69 },
        });
        res.write('data: [DONE]\n\n');
        res.end();
      });
      return;
    }

    res.writeHead(404);
    res.end('not found');
  });

  return {
    server,
    recorded,
    triggerRetryOnce: (n = 1) => { retryOnceRemaining = n; },
    start: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port))),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

module.exports = { createMockOpenAiServer };
