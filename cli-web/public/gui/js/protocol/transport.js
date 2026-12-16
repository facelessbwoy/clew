/**
 * WebSocket transport speaking Claude Code's structured `stream-json` protocol
 * over the existing server's `/ws/stdio` endpoint.
 */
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

  function connect() {
    disconnect();
    onStateChange('connecting');
    const socket = new WebSocket(buildWsUrl(getPrefs()));
    ws = socket;

    socket.onopen = () => {
      if (ws === socket) onStateChange('live');
    };
    socket.onmessage = (ev) => {
      if (ws === socket) onMessage(String(ev.data || ''));
    };
    socket.onclose = () => {
      if (ws === socket) onStateChange('closed');
    };
    socket.onerror = () => {
      if (ws === socket) onStateChange('error');
    };
  }

  function disconnect() {
    if (!ws) return;
    const prev = ws;
    ws = null;
    try { prev.close(); } catch {}
  }

  function sendJson(obj) {
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(obj));
    return true;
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
    interrupt() {
      return sendJson({ type: 'signal', signal: 'SIGINT' });
    },
  };
}
