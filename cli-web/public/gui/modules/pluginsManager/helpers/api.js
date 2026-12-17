/**
 * Thin fetch wrapper for /api/plugins/* endpoints.
 */
async function requestJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error((data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchCatalog({ refresh = false } = {}) {
  return requestJson(`/api/plugins/catalog${refresh ? '?refresh=1' : ''}`);
}

export function fetchPluginDetail(pluginId) {
  return requestJson(`/api/plugins/detail?pluginId=${encodeURIComponent(pluginId)}`);
}

export function installPlugin(pluginId, scope = 'user') {
  return requestJson('/api/plugins/install', {
    method: 'POST',
    body: JSON.stringify({ pluginId, scope }),
  });
}

export function uninstallPlugin(pluginId, scope = 'user') {
  return requestJson('/api/plugins/uninstall', {
    method: 'POST',
    body: JSON.stringify({ pluginId, scope }),
  });
}

export function togglePlugin(pluginId, enabled) {
  return requestJson('/api/plugins/toggle', {
    method: 'POST',
    body: JSON.stringify({ pluginId, enabled }),
  });
}

export function addMarketplace({ source, scope = 'user', autoUpdate = true }) {
  return requestJson('/api/plugins/marketplace/add', {
    method: 'POST',
    body: JSON.stringify({ source, scope, autoUpdate }),
  });
}

export function removeMarketplace(name) {
  return requestJson('/api/plugins/marketplace/remove', {
    method: 'POST',
    body: JSON.stringify({ name }),
  });
}

export function updateMarketplace(name = '') {
  return requestJson('/api/plugins/marketplace/update', {
    method: 'POST',
    body: JSON.stringify(name ? { name } : {}),
  });
}

export function setMarketplaceAutoUpdate(name, autoUpdate) {
  return requestJson('/api/plugins/marketplace/auto-update', {
    method: 'POST',
    body: JSON.stringify({ name, autoUpdate }),
  });
}

export function createPlugin(payload) {
  return requestJson('/api/plugins/create', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function uploadPlugin(payload) {
  return requestJson('/api/plugins/upload', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function savePluginEnv(pluginId, vars) {
  return requestJson('/api/plugins/env', {
    method: 'POST',
    body: JSON.stringify({ pluginId, vars }),
  });
}

export function addCustomConnector(payload) {
  return requestJson('/api/plugins/mcp/add', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function removeCustomConnector(name, scope = 'user') {
  return requestJson('/api/plugins/mcp/remove', {
    method: 'POST',
    body: JSON.stringify({ name, scope }),
  });
}
