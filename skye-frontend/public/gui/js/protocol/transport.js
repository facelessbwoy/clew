/**
 * Resilient WebSocket transport speaking Skye Agent's `stream-json` protocol over `/ws/stdio`.
 * - Sends application-level JSON keepalive pings every 15s (keeps Render/mobile proxies alive)
 * - Auto-reconnects with exponential backoff on unexpected drops (and on tab wake / online)
 * - Queues outgoing prompts briefly while reconnecting so messages are never lost
 */
const KEEPALIVE_MS = 15000;
const MAX_BACKOFF_MS = 15000;
// Server heartbeats every 15s — if nothing arrives for this long the link is
// dead (mobile network switch, captive portal) and we force a reconnect.
const STALE_CONNECTION_MS = 45000;

// Context resume: when the GUI reconnects inside an active chat (model /
// effort change), pass the CLI session id so the backend restores history
// under the new spawn settings instead of starting a blank conversation.
let resumeIdGetter = null;

export function setResumeIdGetter(fn) {
  resumeIdGetter = fn;
}

// Always-on rejoin info: which live CLI session this page belongs to and the
// last event seq it processed, so a reload/reconnect attaches + replays.
let rejoinInfoGetter = null;

export function setRejoinInfoGetter(fn) {
  rejoinInfoGetter = fn;
}

function buildWsUrl(prefs, { attach = true } = {}) {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const params = new URLSearchParams();
  if (attach && rejoinInfoGetter) {
    let info = null;
    try {
      info = rejoinInfoGetter();
    } catch {
      info = null;
    }
    const sid = info && typeof info.sessionId === 'string' ? info.sessionId : '';
    if (/^[a-zA-Z0-9_-]{1,64}$/.test(sid)) {
      params.set('sessionId', sid);
      const seq = info && Number.isFinite(Number(info.lastSeq)) ? Math.max(0, Math.floor(Number(info.lastSeq))) : 0;
      params.set('lastSeq', String(seq));
    }
  }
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
  if (resumeIdGetter) {
    let rid = '';
    try {
      rid = String(resumeIdGetter() || '');
    } catch {
      rid = '';
    }
    if (/^[a-zA-Z0-9_-]{1,64}$/.test(rid)) params.set('resume', rid);
  }
  const qs = params.toString();
  return `${proto}//${location.host}/ws/stdio${qs ? `?${qs}` : ''}`;
}

export function createStdioTransport({ getPrefs, onMessage, onStateChange, onOAuthComplete }) {
  let ws = null;
  let intentionalClose = false;
  let keepaliveTimer = null;
  let reconnectTimer = null;
  let reconnectAttempt = 0;
  let pendingQueue = [];
  let listenersBound = false;
  let attachMode = true; // reattach-vs-fresh-spawn for the current connection
  let lastSeq = null; // highest server seq seen (null until first meta/event)
  let lastInboundAt = Date.now();
  const pendingControl = new Map(); // request_id -> { resolve, reject, timer }

  function rejectAllPendingControl(reason = 'Connection closed') {
    for (const [id, p] of pendingControl.entries()) {
      clearTimeout(p.timer);
      pendingControl.delete(id);
      p.reject(new Error(reason));
    }
  }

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
    lastInboundAt = Date.now();
    keepaliveTimer = setInterval(() => {
      if (ws !== socket || socket.readyState !== WebSocket.OPEN) return;
      if (Date.now() - lastInboundAt > STALE_CONNECTION_MS) {
        // Half-dead link (no server heartbeat): force close -> auto-reconnect
        // reattaches to the live session without losing the turn.
        try {
          socket.close();
        } catch {
          // onclose handles reconnect
        }
        return;
      }
      try {
        socket.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      } catch {
        // onclose handles reconnect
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
    const socket = new WebSocket(buildWsUrl(getPrefs(), { attach: attachMode }));
    ws = socket;

    socket.onopen = () => {
      if (ws !== socket) return;
      reconnectAttempt = 0;
      lastInboundAt = Date.now();
      onStateChange('live');
      startKeepalive(socket);
      flushQueue(socket);
    };
    socket.onmessage = (ev) => {
      if (ws !== socket) return;
      lastInboundAt = Date.now();
      const raw = String(ev.data || '');
      let handledControl = false;
      let outer = null;
      try {
        outer = JSON.parse(raw);
        // Track the server-side event seq so a reconnect replays exactly the
        // missed events (meta.lastSeq = attach point; envelope.seq = live).
        if (outer && outer.type === 'meta' && typeof outer.lastSeq === 'number') {
          lastSeq = outer.lastSeq;
        } else if (outer && typeof outer.seq === 'number') {
          lastSeq = outer.seq;
        }
        if (outer && outer.type === 'oauth_complete') {
          if (typeof onOAuthComplete === 'function') onOAuthComplete(outer);
          return;
        }
        if (outer && outer.type === 'stdout' && typeof outer.data === 'string') {
          const lines = outer.data.split('\n');
          const passthrough = [];
          for (const ln of lines) {
            if (!ln.trim()) continue;
            let resolved = false;
            try {
              const inner = JSON.parse(ln);
              if (inner && inner.type === 'control_response' && inner.response && inner.response.request_id) {
                const entry = pendingControl.get(inner.response.request_id);
                if (entry) {
                  clearTimeout(entry.timer);
                  pendingControl.delete(inner.response.request_id);
                  if (inner.response.subtype === 'error') {
                    entry.reject(new Error(inner.response.error || 'Request failed'));
                  } else {
                    entry.resolve(inner.response.response || {});
                  }
                  resolved = true;
                  handledControl = true;
                }
              }
            } catch {}
            if (!resolved) passthrough.push(ln);
          }
          if (handledControl) {
            if (passthrough.length) {
              onMessage(JSON.stringify({ ...outer, data: passthrough.join('\n') }));
            }
            return;
          }
        } else if (outer && outer.type === 'control_response' && outer.response && outer.response.request_id) {
          const entry = pendingControl.get(outer.response.request_id);
          if (entry) {
            clearTimeout(entry.timer);
            pendingControl.delete(outer.response.request_id);
            if (outer.response.subtype === 'error') {
              entry.reject(new Error(outer.response.error || 'Request failed'));
            } else {
              entry.resolve(outer.response.response || {});
            }
            return;
          }
        }
      } catch {
        // pass through raw line to onMessage
      }
      onMessage(raw);
    };
    socket.onclose = () => {
      if (ws !== socket) return;
      ws = null;
      rejectAllPendingControl('Connection to Skye closed');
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

  function connect({ attach = true } = {}) {
    attachMode = attach;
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

  function sendControlRequest(request, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return reject(new Error('Not connected to Skye session. Wait for reconnect and try again.'));
      }
      const reqId = `ctl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        if (pendingControl.has(reqId)) {
          pendingControl.delete(reqId);
          reject(new Error('Request timed out'));
        }
      }, timeoutMs);
      pendingControl.set(reqId, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({
          type: 'control_request',
          request_id: reqId,
          request,
        }));
      } catch (err) {
        clearTimeout(timer);
        pendingControl.delete(reqId);
        reject(err);
      }
    });
  }

  return {
    connect,
    disconnect,
    isOpen: () => Boolean(ws && ws.readyState === WebSocket.OPEN),
    // Seq bookkeeping for rejoin: main.js reads this when persisting a chat
    // record and resets it when switching to a different chat.
    getLastSeq: () => (lastSeq === null ? 0 : lastSeq),
    resetSeq: () => {
      lastSeq = null;
    },
    getMcpStatus: () => sendControlRequest({ subtype: 'mcp_status' }, 15000),
    mcpAuthenticate: (serverName) => sendControlRequest({ subtype: 'mcp_authenticate', serverName }, 45000),
    mcpSubmitOAuthCallback: (serverName, callbackUrl) => sendControlRequest({ subtype: 'mcp_oauth_callback_url', serverName, callbackUrl }, 45000),
    mcpReconnect: (serverName) => sendControlRequest({ subtype: 'mcp_reconnect', serverName }, 25000),
    mcpClearAuth: (serverName) => sendControlRequest({ subtype: 'mcp_clear_auth', serverName }, 25000),
    sendUserMessage(text, attachmentIds = []) {
      const payload = {
        type: 'user',
        message: { role: 'user', content: String(text || '') },
        parent_tool_use_id: null,
        session_id: '',
      };
      if (Array.isArray(attachmentIds) && attachmentIds.length > 0) {
        payload.attachmentIds = attachmentIds;
      }
      return sendJson(payload, { queueIfClosed: true });
    },
    sendControlResponse(requestId, response) {
      return sendJson({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: requestId,
          response,
        },
      });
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
      return sendControlRequest({ subtype: 'interrupt' }, 15000);
    },
  };
}
