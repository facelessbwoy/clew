'use strict';

// Ephemeral in-memory API key store (per server process).
// Keys configured in Settings live ONLY in RAM — never written to disk,
// browser localStorage, query strings, logs, or GET API responses.
const runtimeKeys = new Map();

function maskKeyHint(key) {
  const s = String(key || '');
  if (!s) return '';
  if (s.length <= 6) return '••••';
  return `••••${s.slice(-4)}`;
}

function validateApiKeyInput(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'API key must be a string.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'API key cannot be empty.' };
  }
  if (trimmed.length < 8) {
    return { ok: false, error: 'API key looks too short.' };
  }
  if (trimmed.length > 512) {
    return { ok: false, error: 'API key is too long.' };
  }
  if (/[\r\n\0]/.test(trimmed)) {
    return { ok: false, error: 'API key contains invalid control characters.' };
  }
  return { ok: true, value: trimmed };
}

function setRuntimeKey(providerId, rawKey) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!id) return { ok: false, error: 'Missing provider.' };
  const check = validateApiKeyInput(rawKey);
  if (!check.ok) return check;
  runtimeKeys.set(id, check.value);
  return {
    ok: true,
    provider: id,
    keyConfigured: true,
    keySource: 'settings',
    keyHint: maskKeyHint(check.value),
  };
}

function clearRuntimeKey(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  if (!id) return false;
  return runtimeKeys.delete(id);
}

function getRuntimeKey(providerId) {
  const id = String(providerId || '').trim().toLowerCase();
  return runtimeKeys.get(id) || '';
}

function getKeyInfo(providerId, envName) {
  const id = String(providerId || '').trim().toLowerCase();
  const mem = runtimeKeys.get(id) || '';
  if (mem) {
    return {
      keyConfigured: true,
      keySource: 'settings',
      keyHint: maskKeyHint(mem),
    };
  }
  const envVal = envName ? String(process.env[envName] || '').trim() : '';
  if (envVal) {
    return {
      keyConfigured: true,
      keySource: 'env',
      keyHint: maskKeyHint(envVal),
    };
  }
  return {
    keyConfigured: false,
    keySource: 'none',
    keyHint: '',
  };
}

module.exports = {
  setRuntimeKey,
  clearRuntimeKey,
  getRuntimeKey,
  getKeyInfo,
  maskKeyHint,
  validateApiKeyInput,
};
