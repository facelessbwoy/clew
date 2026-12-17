/**
 * Resilient WebSocket transport speaking Claude Code's `stream-json` protocol over `/ws/stdio`.
 * - Sends application-level JSON keepalive pings every 15s (keeps Render/mobile proxies alive)
 * - Auto-reconnects with exponential backoff on unexpected drops (and on tab wake / online)
 * - Queues outgoing prompts briefly while reconnecting so messages are never lost
 */
const KEEPALIVE_MS = 15000;
const MAX_BACKOFF_MS = 15000;

function buildWsUrl(prefs) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams();
  if (prefs.provider && prefs.provider !== 'anthropic') {
    params.set('provider', prefs.provider);
    if (prefs.reasoningEffort && prefs.reasoningEffort !== 'high') {
      params.set('reasoningEffort', prefs.reasoningEffort);
    }
  }
  if (prefs.permissionMode) params.set('permissionMode', prefs.permissionMode);
  if (prefs.model && prefs.model.trim()) params.set('model', prefs.model.trim());
  if (prefs.baseUrl && prefs.baseUrl.trim()) params.set('baseUrl', prefs.baseUrl.trim());
  if (prefs.useDefaultConfig) params.set('useDefaultConfig', '1');
  const qs = params.toString();
  return `${proto}//${location.host}/ws/stdio${qs ? `?${qs}` : ''}`;
}

export function createStdioTransport({ getPrefs, onMessage, onStateChange }) {
  let ws = null;
  let intentionalClose = false;
  let keepaliveTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let pendingQueue = [];
  let listenersBound = false;

  function clearTimers() {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function startKeepalive(socket) {
    if (keepaliveTimer) clearInterval(keepaliveTimer);
    keepaliveTimer = setInterval(() => {
      if (ws === socket && socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        } catch {
          // onclose handles reconnect
        }
      }
    }, KEEPALIVE_MS);
  }

  function flushQueue(socket) {
    if (pendingQueue.length === 0 || socket.readyState !== WebSocket.OPEN) return;
    const queued = pendingQueue;
    pendingQueue = [];
    for (const payload of queued) {
      try {
        socket.send(JSON.stringify(payload));
      } catch {
        pendingQueue.unshift(payload);
        break;
      }
    }
  }

  function scheduleReconnect() {
    if (intentionalClose || reconnectTimer) return;
    const delay = Math.min(MAX_BACKOFF_MS, 1000 * (2 ** Math.min(reconnectAttempt, 4)));
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!intentionalClose && (!ws || ws.readyState === WebSocket.CLOSED)) {
        openSocket();
      }
    }, delay);
  }

  function bindWakeListeners() {
    if (listenersBound || typeof window === 'undefined') return;
    listenersBound = true;
    const revive = () => {
      if (intentionalClose) return;
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        reconnectAttempt = 0;
        openSocket();
      } else if (ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('online', revive);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') revive();
      });
    }
  }

  function closeSocketOnly() {
    if (!ws) return;
    const prev = ws;
    ws = null;
    try { prev.close(); } catch {}
  }

  function openSocket() {
    closeSocketOnly();
    onStateChange('connecting');
    const socket = new WebSocket(buildWsUrl(getPrefs()));
    ws = socket;

    socket.onopen = () => {
      if (ws !== socket) return;
      reconnectAttempt = 0;
      onStateChange('live');
      startKeepalive(socket);
      flushQueue(socket);
    };
    socket.onmessage = (ev) => {
      if (ws === socket) onMessage(String(ev.data || ''));
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      if (keepaliveTimer) {
        clearInterval(keepaliveTimer);
        keepaliveTimer = null;
      }
      if (intentionalClose) {
        onStateChange('closed');
      } else {
        onStateChange('connecting');
        scheduleReconnect();
      }
    };
    socket.onerror = () => {
      if (ws === socket && intentionalClose) onStateChange('error');
    };
  }

  function connect() {
    bindWakeListeners();
    intentionalClose = false;
    reconnectAttempt = 0;
    clearTimers();
    openSocket();
  }

  function disconnect() {
    intentionalClose = true;
    clearTimers();
    pendingQueue = [];
    closeSocketOnly();
  }

  function sendJson(obj, { queueIfClosed = false } = {}) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
      return true;
    }
    if (queueIfClosed && !intentionalClose) {
      pendingQueue.push(obj);
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        openSocket();
      }
      return true;
    }
    return false;
  }

  return {
    connect,
    disconnect,
    isOpen: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    sendUserMessage(text) {
      return sendJson({
        type: 'user',
        message: { role: 'user', content: String(text || '') },
        parent_tool_use_id: null,
        session_id: '',
      }, { queueIfClosed: true });
    },
    sendPermissionResponse(requestId, result) {
      const payload = typeof result === 'boolean'
        ? (result ? { behavior: 'allow', updatedInput: {} } : { behavior: 'deny', message: 'Denied by user in GUI.' })
        : result;
      return sendJson({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: requestId,
          response: payload,
        },
      });
    },
    setPermissionMode(mode) {
      const reqId = `perm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return sendJson({
        type: 'control_request',
        request_id: reqId,
        request: {
          subtype: 'set_permission_mode',
          mode: String(mode || 'default'),
        },
      });
    },
    reloadPlugins() {
      const reqId = `rplg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      return sendJson({
        type: 'control_request',
        request_id: reqId,
        request: {
          subtype: 'reload_plugins',
        },
      });
    },
    interrupt() {
      return sendJson({ type: 'signal', signal: 'SIGINT' });
    },
  };
}
