'use strict';

/**
 * Live Anthropic model list — fetched from the public Models API on every
 * call. No model ids are hardcoded here (or anywhere in this file).
 */
const { getRuntimeKey } = require('../../key-store');

const MODEL_LIST_URL = 'https://api.anthropic.com/v1/models';
const API_VERSION = '2023-06-01';

function getApiKey() {
  return getRuntimeKey('anthropic')
    || String(process.env.ANTHROPIC_API_KEY || '').trim()
    || String(process.env.ANTHROPIC_AUTH_TOKEN || '').trim();
}

async function listAnthropicModels(timeoutMs = 8000) {
  try {
    const key = getApiKey();
    if (!key) return { ok: false, error: 'ANTHROPIC_API_KEY not configured', models: [] };
    const res = await fetch(MODEL_LIST_URL, {
      headers: { 'x-api-key': key, 'anthropic-version': API_VERSION },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, error: `Anthropic responded ${res.status}`, models: [] };
    const json = await res.json();
    const rows = Array.isArray(json.data) ? json.data : [];
    const models = [];
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !row.id) continue;
      const name = typeof row.display_name === 'string' && row.display_name ? row.display_name : row.id;
      models.push({ id: row.id, name });
    }
    models.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: `Anthropic unreachable (${err && err.name ? err.name : 'fetch error'})`, models: [] };
  }
}

module.exports = { listAnthropicModels };
