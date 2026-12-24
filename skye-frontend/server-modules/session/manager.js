/**
 * Always-on session manager for /ws/stdio CLI processes.
 *
 * Owns the process + event stream independently of any WebSocket:
 * - sockets ATTACH / DETACH — closing a tab or dropping internet never kills
 *   the agent; the process keeps working and the next connect reattaches.
 * - every broadcast envelope gets a monotonic `seq` and lands in the session's
 *   replay buffer so reconnecting clients receive exactly what they missed.
 * - `turnActive` tracks whether a user turn is in flight (set on user stdin,
 *   cleared on the CLI `result` line) so meta can tell reattaching clients.
 * - idle GC: sessions with no sockets AND no active turn are reaped after
 *   `idleTtlMs`. Explicit kills: proc exit, supersede (same CLI session id
 *   respawned), and shutdown via killAll().
 */
'use strict';

const { createEventBuffer } = require('./buffer');

const DEFAULT_IDLE_TTL_MS = 15 * 60 * 1000; // 15 min detached + no turn

function createSessionManager({
  idleTtlMs = DEFAULT_IDLE_TTL_MS,
  sweepIntervalMs = 60 * 1000,
  maxSessions = 16,
  log = (...args) => console.log('[sessions]', ...args),
  now = Date.now,
} = {}) {
  const byId = new Map(); // requestedId | cliId -> session
  const all = new Set();
  let sweepTimer = null;

  function removeSession(session) {
    if (session.removed) return;
    session.removed = true;
    all.delete(session);
    for (const id of session.aliases) {
      if (byId.get(id) === session) byId.delete(id);
    }
    session.buffer.clear();
  }

  function safeSend(ws, envelope) {
    try {
      if (ws.readyState === 1) ws.send(JSON.stringify(envelope));
    } catch {
      // socket races are handled by the close/error handlers
    }
  }

  function closeSockets(session, code = 1000, reason = 'session ended') {
    for (const ws of [...session.sockets]) {
      session.sockets.delete(ws);
      try {
        ws.close(code, reason);
      } catch {
        // ignore
      }
    }
    session.lastDetachAt = now();
  }

  const api = {
    create({ proc, requestedId = '', meta = {} } = {}) {
      if (all.size >= maxSessions) return null;
      const session = {
        id: null,
        aliases: new Set(requestedId ? [requestedId] : []),
        proc,
        sockets: new Set(),
        seq: 0,
        buffer: createEventBuffer(),
        turnActive: false,
        lastActivity: now(),
        lastDetachAt: 0,
        createdAt: now(),
        meta,
        pendingAuthNames: new Map(), // reqId -> serverName (mcp_authenticate)
        bytesIn: 0,
        bytesOut: 0,
        lineBuf: '', // partial stdout line across chunks
        removed: false,
      };
      // Only claim the requested id when nobody live holds it. If a previous
      // process still owns the id (model/effort respawn via --resume), leave
      // the mapping alone — registerCliId() supersedes it on init.
      const prior = requestedId ? byId.get(requestedId) : null;
      if (requestedId && (!prior || prior.removed)) byId.set(requestedId, session);
      all.add(session);
      return session;
    },

    get(id) {
      if (!id) return null;
      const found = byId.get(id);
      return found && !found.removed ? found : null;
    },

    /**
     * Called when the CLI emits system/init with its session id. A respawn of
     * the same CLI session (--resume after a model/effort change) must
     * supersede the previous process instead of registering twice.
     */
    registerCliId(session, cliId) {
      if (!session || session.removed || !cliId) return;
      if (session.id === cliId) return;
      const existing = byId.get(cliId);
      if (existing && existing !== session) {
        log(`supersede id=${cliId} pid=${existing.proc?.pid ?? '?'} -> pid=${session.proc?.pid ?? '?'}`);
        api.broadcast(existing, {
          type: 'exit',
          code: 0,
          signal: 'SIGTERM',
          superseded: true,
        });
        closeSockets(existing, 1000, 'session superseded');
        removeSession(existing);
        try {
          if (existing.proc && existing.proc.exitCode === null) existing.proc.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
      session.id = cliId;
      session.aliases.add(cliId);
      byId.set(cliId, session);
    },

    attach(session, ws) {
      if (!session || session.removed) return false;
      session.sockets.add(ws);
      session.lastDetachAt = 0;
      api.noteActivity(session);
      return true;
    },

    /** Detach only — the process keeps running (always-on behavior). */
    detach(session, ws) {
      if (!session || session.removed) return;
      session.sockets.delete(ws);
      if (session.sockets.size === 0) session.lastDetachAt = now();
      api.noteActivity(session);
    },

    /** Assign seq, buffer, and fan out to every attached socket. */
    broadcast(session, envelope) {
      if (!session || session.removed) return;
      session.seq += 1;
      const env = { ...envelope, seq: session.seq };
      session.buffer.push(env);
      api.noteActivity(session);
      for (const ws of [...session.sockets]) safeSend(ws, env);
    },

    noteActivity(session) {
      if (session) session.lastActivity = now();
    },

    setTurnActive(session, active) {
      if (!session || session.removed) return;
      session.turnActive = Boolean(active);
      api.noteActivity(session);
    },

    /** The process ended: broadcast the exit, close sockets, drop the session. */
    end(session, exitEnvelope) {
      if (!session || session.removed) return;
      if (exitEnvelope) api.broadcast(session, exitEnvelope);
      closeSockets(session);
      removeSession(session);
    },

    /** Explicit kill (idle GC / supersede / shutdown). */
    kill(session, reason = 'killed') {
      if (!session || session.removed) return;
      log(`kill id=${session.id || '?'} pid=${session.proc?.pid ?? '?'} reason=${reason}`);
      removeSession(session);
      closeSockets(session, 1001, reason);
      try {
        if (session.proc && session.proc.exitCode === null) session.proc.kill('SIGTERM');
      } catch {
        // ignore
      }
    },

    /** Reap detached sessions with no turn in flight past the idle TTL. */
    sweep() {
      const t = now();
      for (const session of [...all]) {
        if (session.sockets.size > 0 || session.turnActive) continue;
        const idleSince = session.lastDetachAt || session.lastActivity;
        if (t - idleSince > idleTtlMs) api.kill(session, 'idle');
      }
    },

    startSweep() {
      if (sweepTimer) return;
      sweepTimer = setInterval(() => api.sweep(), sweepIntervalMs);
      if (typeof sweepTimer.unref === 'function') sweepTimer.unref();
    },

    killAll(reason = 'shutdown') {
      for (const session of [...all]) api.kill(session, reason);
    },

    list() {
      return [...all].map((s) => ({
        sessionId: s.id,
        aliases: [...s.aliases],
        pid: s.proc?.pid ?? null,
        turnActive: s.turnActive,
        sockets: s.sockets.size,
        lastSeq: s.seq,
        createdAt: s.createdAt,
        lastActivity: s.lastActivity,
        provider: s.meta?.provider || null,
        model: s.meta?.model || null,
        permissionMode: s.meta?.permissionMode || null,
      }));
    },

    get size() {
      return all.size;
    },
  };

  return api;
}

module.exports = { createSessionManager, DEFAULT_IDLE_TTL_MS };
