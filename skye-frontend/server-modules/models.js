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
    if (pathname === '/api/models/nvidia') {
      sendJson(res, 200, await listNvidiaModels());
      return true;
    }
    if (pathname === '/api/models/anthropic') {
      sendJson(res, 200, await listAnthropicModels());
      return true;
    }
    return false;
  }
  return { handleRequest };
}

module.exports = { createModelsService };
