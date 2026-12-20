/**
 * Facade for the modular file upload subsystem.
 */
'use strict';

const policy = require('./policy');
const { createUploadStore } = require('./store');
const { createUploadRoutes } = require('./routes');
const { buildUserMessageLine } = require('./message-builder');

function createUploadService({ sendJson, baseDir, ttlMs } = {}) {
  const store = createUploadStore({ baseDir, ttlMs });
  const routes = createUploadRoutes({ store, sendJson });
  return {
    store,
    policy,
    handleRequest: routes.handleRequest,
    buildUserMessageLine: (rawLine, opts) => buildUserMessageLine(rawLine, { store, ...opts }),
  };
}

module.exports = { createUploadService, policy };
