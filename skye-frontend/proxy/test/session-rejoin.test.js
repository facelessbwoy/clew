'use strict';

/**
 * Always-on session tests (Phases 1-3):
 *  1. event buffer replay semantics
 *  2. session manager attach/detach/supersede/idle-GC (fake procs)
 *  3. mapper meta turn-state restore (busy spinner across reloads)
 *  4. full integration: real server + real CLI — socket detach does NOT kill
 *     the agent, reattach replays missed events, same pid keeps working.
 */

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { createEventBuffer } = require('../../server-modules/session/buffer.js');
const { createSessionManager } = require('../../server-modules/session/manager.js');

// ---------------------------------------------------------------------------
// 1. Buffer
// ---------------------------------------------------------------------------

test('event buffer: since(seq) returns only newer envelopes, ring caps hold', () => {
  const buf = createEventBuffer({ maxEvents: 3, maxBytes: 1024 * 1024 });
  for (let i = 1; i <= 5; i += 1) buf.push({ type: 'stdout', data: `e${i}`, seq: i });
  assert.equal(buf.length, 3, 'ring keeps only the last maxEvents');
  assert.equal(buf.firstSeq, 3);
  assert.deepEqual(buf.since(2).map((e) => e.seq), [3, 4, 5]);
  assert.deepEqual(buf.since(5), [], 'client at head gets nothing');
  assert.deepEqual(buf.since(0).map((e) => e.seq), [3, 4, 5], 'stale client replays what remains');
  buf.clear();
  assert.equal(buf.length, 0);
  assert.equal(buf.since(0).length, 0);
});

test('event buffer: byte cap evicts oldest', () => {
  const buf = createEventBuffer({ maxEvents: 1000, maxBytes: 500 });
  for (let i = 1; i <= 20; i += 1) buf.push({ type: 'stdout', data: 'x'.repeat(80), seq: i });
  assert.ok(buf.byteSize <= 500 + 96, `bytes bounded (got ${buf.byteSize})`);
  assert.ok(buf.firstSeq > 1, 'oldest events evicted');
});

// ---------------------------------------------------------------------------
// 2. Manager
// ---------------------------------------------------------------------------

function fakeProc(pid = 4242) {
  return {
    pid,
    exitCode: null,
    killed: false,
    kill() {
      this.killed = true;
      this.exitCode = 0;
    },
    stdin: { destroyed: false, write() {}, end() {} },
  };
}

function fakeWs() {
  return {
    readyState: 1,
    sent: [],
    send(raw) {
      this.sent.push(JSON.parse(raw));
    },
    close() {
      this.readyState = 3;
    },
  };
}

test('manager: detach never kills the proc (always-on), broadcast fans out with seq', () => {
  let clock = 1000;
  const mgr = createSessionManager({ idleTtlMs: 60_000, log: () => {}, now: () => clock });
  const proc = fakeProc();
  const session = mgr.create({ proc, requestedId: 'chat-abc', meta: { provider: 'nim' } });
  assert.ok(session);
  assert.equal(mgr.get('chat-abc'), session, 'requested id resolves before init');

  const ws1 = fakeWs();
  const ws2 = fakeWs();
  mgr.attach(session, ws1);
  mgr.attach(session, ws2);

  mgr.broadcast(session, { type: 'stdout', data: '{"type":"result"}' });
  mgr.broadcast(session, { type: 'stdout', data: '{"type":"assistant"}' });
  assert.equal(session.seq, 2);
  assert.equal(ws1.sent.length, 2);
  assert.equal(ws2.sent.length, 2, 'multi-tab fanout');
  assert.equal(ws1.sent[0].seq, 1);
  assert.equal(ws2.sent[1].seq, 2);

  // Detach both sockets — the process must survive.
  mgr.detach(session, ws1);
  mgr.detach(session, ws2);
  assert.equal(proc.killed, false, 'detach must not kill the agent');
  assert.equal(session.sockets.size, 0);

  // Idle TTL reaps detached sessions with no turn in flight.
  clock += 61_000;
  mgr.sweep();
  assert.equal(proc.killed, true, 'idle detached session reaped after TTL');
  assert.equal(mgr.get('chat-abc'), null, 'session unregistered after idle kill');
});

test('manager: active turn keeps a detached session alive past the idle TTL', () => {
  let clock = 1000;
  const mgr = createSessionManager({ idleTtlMs: 60_000, log: () => {}, now: () => clock });
  const proc = fakeProc();
  const session = mgr.create({ proc, requestedId: 'busy-1' });
  const ws = fakeWs();
  mgr.attach(session, ws);
  mgr.setTurnActive(session, true);
  mgr.detach(session, ws);
  clock += 10 * 60_000;
  mgr.sweep();
  assert.equal(proc.killed, false, 'turn in flight survives idle sweeps');
  assert.equal(mgr.get('busy-1'), session);
  // Turn completes -> next sweep reaps it.
  mgr.setTurnActive(session, false);
  mgr.sweep();
  assert.equal(mgr.get('busy-1'), null);
});

test('manager: respawn of the same CLI session id supersedes the old proc', () => {
  const mgr = createSessionManager({ log: () => {} });
  const procA = fakeProc(1);
  const oldSession = mgr.create({ proc: procA, requestedId: 'same-id' });
  mgr.registerCliId(oldSession, 'same-id');
  const wsOld = fakeWs();
  mgr.attach(oldSession, wsOld);

  // Model/effort change: new spawn claims the same id (via --resume).
  const procB = fakeProc(2);
  const newSession = mgr.create({ proc: procB, requestedId: 'same-id' });
  assert.equal(mgr.get('same-id'), oldSession, 'old mapping intact until init');
  mgr.registerCliId(newSession, 'same-id');

  assert.equal(mgr.get('same-id'), newSession, 'new process owns the id');
  assert.equal(procA.killed, true, 'old proc superseded');
  assert.equal(procB.killed, false);
  assert.equal(newSession.sockets.size, 0);
  const exitEnv = wsOld.sent.find((m) => m.type === 'exit');
  assert.ok(exitEnv, 'old tab told the session was superseded');
});

test('manager: proc exit broadcasts exit envelope and unregisters the session', () => {
  const mgr = createSessionManager({ log: () => {} });
  const session = mgr.create({ proc: fakeProc(), requestedId: 'x' });
  const ws = fakeWs();
  mgr.attach(session, ws);
  mgr.broadcast(session, { type: 'stdout', data: 'a' });
  mgr.end(session, { type: 'exit', code: 0, signal: null });
  assert.equal(mgr.get('x'), null);
  const exitEnv = ws.sent.find((m) => m.type === 'exit');
  assert.ok(exitEnv, 'sockets receive the exit');
  assert.equal(exitEnv.seq, 2, 'exit is sequenced after buffered events');
  assert.equal(ws.readyState, 3, 'sockets closed on session end');
});

// ---------------------------------------------------------------------------
// 3. Mapper meta turn-state
// ---------------------------------------------------------------------------

test('mapper meta: restores busy spinner when a turn is live, clears it when not', async () => {
  const { createEventMapper } = await import('../../public/gui/js/protocol/mapper.js');

  const state = {
    connection: 'connecting',
    busy: false,
    items: [],
    session: { sessionId: '', model: '', provider: '', reasoningEffort: '', permissionMode: '', cwd: '', tools: [], hasApiKey: false },
    thinkingVerb: '',
    activeAssistantId: null,
    activeTurnStartedAt: 0,
    activeStreamBlocks: {},
    usage: { turns: 0, inputTokens: 0, outputTokens: 0, totalCostUsd: 0, lastDurationMs: 0 },
    buddy: { quip: '' },
  };
  const store = {
    getState: () => state,
    update: (fn) => {
      const next = typeof fn === 'function' ? fn(state) : fn;
      Object.keys(next).forEach((k) => {
        state[k] = next[k];
      });
    },
    pushItem: (it) => state.items.push(it),
    mutateItem: () => {},
    ensureActiveAssistant: () => ({ id: 'asst_1' }),
    makeId: (p) => `${p}_x`,
  };
  const mapper = createEventMapper(store, {});
  const feed = (outer) => mapper.handleServerMessage(JSON.stringify(outer));

  // Reattach while a turn runs: busy spinner comes back.
  feed({ type: 'meta', sessionId: 'cli-1', turnActive: true, lastSeq: 42, provider: 'nim' });
  assert.equal(state.busy, true, 'live turn -> spinner restored');
  assert.ok(state.thinkingVerb, 'spinner verb set');
  assert.equal(state.session.sessionId, 'cli-1');

  // Reattach with no turn: spinner must not spin forever.
  state.busy = true;
  state.thinkingVerb = 'Befuddling…';
  state.activeAssistantId = 'asst_old';
  feed({ type: 'meta', sessionId: 'cli-1', turnActive: false, lastSeq: 99 });
  assert.equal(state.busy, false, 'no live turn -> spinner cleared');
  assert.equal(state.thinkingVerb, '');
  assert.equal(state.activeAssistantId, null);

  // A page restored with a live card but NO live turn (busy still false)
  // must clear the restored card too — otherwise the next turn reuses it.
  state.busy = false;
  state.thinkingVerb = '';
  state.activeAssistantId = 'asst_restored';
  state.activeTurnStartedAt = Date.now();
  feed({ type: 'meta', sessionId: 'cli-1', turnActive: false, lastSeq: 99 });
  assert.equal(state.activeAssistantId, null, 'idle meta clears a restored card');
  assert.equal(state.activeTurnStartedAt, 0, 'idle meta clears the turn clock');
});

// ---------------------------------------------------------------------------
// 4. Exact-page restore (view state)
// ---------------------------------------------------------------------------

test('view state helpers: save/load round-trip for exact-page restore', async () => {
  const sessions = await import('../../public/gui/js/state/sessions.js');
  const backing = new Map();
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (backing.has(k) ? backing.get(k) : null),
    setItem: (k, v) => backing.set(k, String(v)),
    removeItem: (k) => backing.delete(k),
  };
  try {
    assert.deepEqual(sessions.loadViewState(), { view: '', sidebarOpen: false });
    sessions.saveViewState({ view: 'settings', sidebarOpen: true });
    assert.deepEqual(sessions.loadViewState(), { view: 'settings', sidebarOpen: true });
    sessions.saveViewState({ view: 'plugins', sidebarOpen: false });
    assert.deepEqual(sessions.loadViewState(), { view: 'plugins', sidebarOpen: false });
    // Empty state removes the key entirely.
    sessions.saveViewState({ view: '', sidebarOpen: false });
    assert.deepEqual(sessions.loadViewState(), { view: '', sidebarOpen: false });
    assert.equal(backing.size, 0, 'empty view state must not linger in storage');
    // Corrupt storage degrades to defaults.
    backing.set('claude-skye-frontend-view-v1', '{not json');
    assert.deepEqual(sessions.loadViewState(), { view: '', sidebarOpen: false });
  } finally {
    if (prev === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prev;
  }
});

test('boot restores the EXACT chat and overlay (main.js source contract)', () => {
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'js', 'main.js'), 'utf8');
  const sessionsSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'js', 'state', 'sessions.js'), 'utf8');

  // Exact chat via the last-active marker — never "some recent session".
  assert.ok(mainSrc.includes('const lastActiveId = loadLastActiveChatId();'),
    'boot must resolve the chat by its exact last-active id');
  assert.ok(mainSrc.includes('restored = store.getState().sessions.find((c) => c.id === lastActiveId)'),
    'chat restore must match by id, not recency');

  // Overlay + sidebar restore.
  assert.ok(mainSrc.includes("if (uiViewState.view === 'settings') settingsPanel.setOpen(true);"),
    'settings sheet must reopen on reload when it was open');
  assert.ok(mainSrc.includes("trackOverlay('settings', settingsPanel);"),
    'overlay opens must be tracked');
  assert.ok(mainSrc.includes('persistViewState({ sidebarOpen: open });'),
    'sidebar state must be persisted eagerly');
  assert.ok(mainSrc.includes('const view = isViewOpen(uiViewState.view) ? uiViewState.view : readCurrentView();'),
    'unload flush must reconcile view state from the DOM');
  assert.ok(sessionsSrc.includes("'claude-skye-frontend-view-v1'"), 'view storage key missing');

  // Live-turn state rides along with the record (no split cards / dup spinners).
  assert.ok(mainSrc.includes('activeAssistantId: s.activeAssistantId || null,'),
    'persist must carry the active assistant id');
  assert.ok(mainSrc.includes('activeStreamBlocks: s.activeStreamBlocks || {},'),
    'persist must carry live stream positions');
  const storeSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'gui', 'js', 'state', 'store.js'), 'utf8');
  assert.ok(storeSrc.includes('seedItemIdCounter(next.items);'),
    'restore must re-seed the id counter above restored ids');
});

// ---------------------------------------------------------------------------
// 5. Integration: real server + real CLI process
// ---------------------------------------------------------------------------

function getJson(port, pathname) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathname }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, body: JSON.parse(body) });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
  });
}

function waitForHealth(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      getJson(port, '/healthz')
        .then(() => resolve())
        .catch(() => {
          if (Date.now() - started > timeoutMs) reject(new Error('server never became healthy'));
          else setTimeout(tick, 250);
        });
    };
    tick();
  });
}

function openClient(url) {
  const WebSocket = require('ws');
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const envelopes = [];
    const waiters = [];
    ws.on('message', (data) => {
      let outer = null;
      try {
        outer = JSON.parse(String(data));
      } catch {
        return;
      }
      envelopes.push(outer);
      for (let i = waiters.length - 1; i >= 0; i -= 1) {
        const w = waiters[i];
        if (w.pred(outer, envelopes)) {
          waiters.splice(i, 1);
          w.resolve(outer);
        }
      }
    });
    ws.on('open', () => resolve({
      ws,
      envelopes,
      send: (obj) => ws.send(JSON.stringify(obj)),
      wait: (pred, timeoutMs = 30000, label = 'event') => new Promise((res, rej) => {
        for (const env of envelopes) {
          if (pred(env, envelopes)) return res(env);
        }
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.timer === timer);
          if (idx >= 0) waiters.splice(idx, 1);
          rej(new Error(`timed out waiting for ${label}`));
        }, timeoutMs);
        const entry = { pred, resolve: res, timer };
        waiters.push(entry);
      }),
      close: () =>
        new Promise((res) => {
          ws.once('close', () => res());
          ws.close();
        }),
    }));
    ws.on('error', reject);
  });
}

const innerOf = (outer) => {
  if (!outer || outer.type !== 'stdout') return null;
  try {
    return JSON.parse(outer.data);
  } catch {
    return null;
  }
};

test('integration: reload/disconnect never kills the agent; reattach replays', async () => {
  // repo root: skye-frontend/proxy/test -> ../../..
  const root = path.join(__dirname, '..', '..', '..');
  const basePort = 20000 + (process.pid % 20000);
  let serverProc = null;
  let port = 0;

  // Start the real server on a side port (retry on collision), failing fast
  // if the child dies on boot instead of waiting out the health timeout.
  for (let attempt = 0; attempt < 3 && !port; attempt += 1) {
    const candidate = basePort + attempt * 7;
    serverProc = spawn(process.execPath, [path.join(root, 'skye-frontend', 'server.js')], {
      cwd: root,
      env: { ...process.env, PORT: String(candidate) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let bootError = null;
    serverProc.once('error', (err) => {
      bootError = err;
    });
    serverProc.once('exit', (code) => {
      if (!port) bootError = bootError || new Error(`server exited early (code=${code})`);
    });
    try {
      await Promise.race([
        waitForHealth(candidate, 20000),
        new Promise((_, rej) => {
          const poll = setInterval(() => {
            if (bootError) {
              clearInterval(poll);
              rej(bootError);
            }
          }, 100);
          serverProc.once('exit', () => clearInterval(poll));
        }),
      ]);
      port = candidate;
    } catch (err) {
      try {
        serverProc.kill('SIGTERM');
      } catch {
        // ignore
      }
      if (attempt === 2) throw err;
    }
  }

  try {
    const urlBase = `ws://127.0.0.1:${port}/ws/stdio?permissionMode=auto`;

    // --- first page: send a message, receive sequenced events ---
    const page1 = await openClient(urlBase);
    const meta1 = await page1.wait((e) => e.type === 'meta', 10000, 'meta');
    assert.equal(typeof meta1.lastSeq, 'number');
    page1.send({
      type: 'user',
      message: { role: 'user', content: 'Reply with the single word OK.' },
      parent_tool_use_id: null,
      session_id: '',
    });
    await page1.wait(
      (e) => {
        const inner = innerOf(e);
        return inner && inner.type === 'result';
      },
      30000,
      'first result',
    );
    const initEnv = page1.envelopes.find((e) => {
      const inner = innerOf(e);
      return inner && inner.type === 'system' && inner.subtype === 'init';
    });
    assert.ok(initEnv, 'init event received');
    const sessionId = innerOf(initEnv).session_id;
    assert.ok(sessionId, 'CLI session id captured');
    const seqBeforeClose = Math.max(...page1.envelopes.filter((e) => typeof e.seq === 'number').map((e) => e.seq));
    assert.ok(seqBeforeClose > 0, 'envelopes carry seq');

    // --- detach: the browser goes away mid-life ---
    await page1.close();
    await new Promise((r) => setTimeout(r, 400));

    const list1 = await getJson(port, '/api/sessions');
    assert.equal(list1.status, 200);
    const surviving = list1.body.sessions.find((s) => s.sessionId === sessionId);
    assert.ok(surviving, 'session survives socket close (always-on)');
    assert.equal(surviving.sockets, 0, 'no attached sockets');
    assert.equal(surviving.turnActive, false, 'turn completed before detach');
    const pid1 = surviving.pid;
    assert.ok(pid1, 'pid recorded');

    // --- reattach with lastSeq deliberately stale (reload lost the tail) ---
    const staleSeq = Math.max(0, seqBeforeClose - 3);
    const page2 = await openClient(`${urlBase}&sessionId=${sessionId}&lastSeq=${staleSeq}`);
    const meta2 = await page2.wait((e) => e.type === 'meta', 10000, 'attach meta');
    assert.equal(meta2.sessionId, sessionId, 'meta confirms attached session');
    assert.equal(meta2.turnActive, false);
    assert.ok(meta2.lastSeq >= seqBeforeClose, 'meta.lastSeq is the session head');

    // Replay arrives right after meta — wait for the head envelope before filtering.
    if (meta2.lastSeq > staleSeq) {
      await page2.wait(
        (e) => typeof e.seq === 'number' && e.seq === meta2.lastSeq,
        5000,
        'replay tail',
      );
    }
    const replayed = page2.envelopes.filter((e) => typeof e.seq === 'number' && e.seq > staleSeq && e.seq <= meta2.lastSeq);
    assert.ok(replayed.length > 0, `missed events replayed (got ${replayed.length})`);
    const replayedResult = replayed.find((e) => {
      const inner = innerOf(e);
      return inner && inner.type === 'result';
    });
    assert.ok(replayedResult, 'the missed result event was replayed');

    // --- the reattached socket keeps working on the SAME process ---
    page2.send({
      type: 'user',
      message: { role: 'user', content: 'Reply with the single word DONE.' },
      parent_tool_use_id: null,
      session_id: '',
    });
    await page2.wait(
      (e) => {
        const inner = innerOf(e);
        return inner && inner.type === 'result' && e.seq > meta2.lastSeq;
      },
      30000,
      'second result after reattach',
    );

    const list2 = await getJson(port, '/api/sessions');
    const after = list2.body.sessions.find((s) => s.sessionId === sessionId);
    assert.ok(after, 'session still registered');
    assert.equal(after.pid, pid1, 'same CLI process — reload did not respawn');
    assert.equal(after.sockets, 1);

    await page2.close();
  } finally {
    try {
      serverProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
});


// ---------------------------------------------------------------------------
// 6. Reload id safety (dup spinner rows / transcript out of place)
// ---------------------------------------------------------------------------

test('reload id safety: restore re-seeds ids and resumes the live card', async () => {
  const { createStore, createInitialState } = await import('../../public/gui/js/state/store.js');
  const store = createStore(createInitialState({}, []));
  const asst = { id: 'asst_11', kind: 'assistant', blocks: [{ id: 'txt_13', type: 'text', text: 'yo' }] };
  const items = [{ id: 'user_9', kind: 'user', text: 'hi' }, asst];

  // Live card + stream positions travel with the record.
  store.resetConversation({}, {
    id: 'chat-a', title: 'A', items,
    activeAssistantId: 'asst_11', activeStreamBlocks: { 0: 'txt_13' }, lastSeq: 50,
  });
  const s = store.getState();
  assert.equal(s.activeAssistantId, 'asst_11', 'restored card keeps its id');
  assert.deepEqual(s.activeStreamBlocks, { 0: 'txt_13' }, 'stream positions restored');

  // A finished card must not be resumed (footer present).
  store.resetConversation({}, {
    id: 'chat-b', title: 'B',
    items: [{ id: 'user_9', kind: 'user', text: 'hi' }, { ...asst, footer: { summary: 'done' } }],
    activeAssistantId: 'asst_11',
  });
  assert.equal(store.getState().activeAssistantId, null, 'finished card not resumed');

  // Fresh ids after a restore must sit above every restored id — otherwise
  // the counter restarts at 1 and collides with the transcript (mutations
  // land in the wrong card + one spinner row per colliding item per reload).
  store.resetConversation({}, { id: 'chat-c', title: 'C', items });
  const created = store.ensureActiveAssistant();
  const n = Number(/_(\d+)$/.exec(created.id)[1]);
  assert.ok(Number.isFinite(n) && n > 13, `fresh id ${created.id} must exceed restored ids`);
});

test('queue ids: restored entries seed the counter so fresh ids never collide', async () => {
  const { createMessageQueue } = await import('../../public/gui/js/state/messageQueue.js');
  const mq = createMessageQueue();
  mq.enqueueFront({ id: 'q_7', value: 'restored' });
  const fresh = mq.enqueue({ value: 'new' });
  assert.equal(fresh.id, 'q_8', `expected q_8, got ${fresh.id}`);
  mq.dequeue();
  mq.dequeue();
});
