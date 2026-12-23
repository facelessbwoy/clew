'use strict';

const { listNvidiaModels } = require('../proxy/providers/Nvidia/modelList');
const { listAnthropicModels } = require('../proxy/providers/Anthropic/modelList');

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function createModelsService() {
  async function handleRequest(req, res, pathname) {
    if (!req || req.method !== 'GET') return false;
    const isNvidia = pathname === '/api/models/nvidia' || pathname === '/api/models/nim';
    const isAnthropic = pathname === '/api/models/anthropic';
    if (!isNvidia && !isAnthropic) return false;
    try {
      const result = isNvidia ? await listNvidiaModels() : await listAnthropicModels();
      sendJson(res, 200, result);
    } catch (err) {
      // Always answer JSON so the card renders a real message, never a dead response
      sendJson(res, 200, { ok: false, error: 'Model service error', models: [] });
    }
    return true;
  }
  return { handleRequest };
}

module.exports = { createModelsService };
