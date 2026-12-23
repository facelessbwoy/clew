'use strict';

/**
 * Live NVIDIA NIM model list — fetched from the provider's /models endpoint
 * on every call. No model ids are hardcoded here (or anywhere in this file).
 */
const { getBaseUrl, getApiKey } = require('./transform');

async function listNvidiaModels(timeoutMs = 8000) {
  try {
    const key = getApiKey();
    if (!key) return { ok: false, error: 'NVIDIA_API_KEY not configured', models: [] };
    const base = getBaseUrl().replace(/\/+$/, '');
    const url = /\/v\d+$/.test(base) ? `${base}/models` : `${base}/v1/models`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, error: `NVIDIA NIM responded ${res.status}`, models: [] };
    const json = await res.json();
    const rows = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
    const models = [];
    for (const row of rows) {
      const id = row && typeof row.id === 'string' ? row.id : typeof row === 'string' ? row : '';
      if (!id) continue;
      const name = row && typeof row === 'object' && typeof (row.name || row.display_name) === 'string'
        ? (row.name || row.display_name)
        : id;
      models.push({ id, name });
    }
    models.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: `NVIDIA NIM unreachable (${err && err.name ? err.name : 'fetch error'})`, models: [] };
  }
}

module.exports = { listNvidiaModels };
