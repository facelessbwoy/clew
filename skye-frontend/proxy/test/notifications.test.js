'use strict';

// Notifications module tests: category files, fire-time gating, tags.

const assert = require('node:assert/strict');
const { test } = require('node:test');

function stubNotification(perm, { ctorThrows = false } = {}) {
  const calls = [];
  function FakeNotification(title, opts) {
    if (ctorThrows) throw new Error('blocked');
    this.title = title;
    this.opts = opts;
    this.onclick = null;
    this.close = () => { this.closed = true; };
    calls.push(this);
  }
  FakeNotification.permission = perm;
  FakeNotification.requestPermission = async () => perm;
  return { FakeNotification, calls };
}

test('notification categories are separate modules with correct pref keys', async () => {
  const { createNotifier, permissionState } = await import('../../public/gui/modules/notifications/index.js');
  const { finished } = await import('../../public/gui/modules/notifications/finished.js');
  const { permission } = await import('../../public/gui/modules/notifications/permission.js');

  assert.equal(finished.prefKey, 'notifyFinished');
  assert.equal(permission.prefKey, 'notifyPermission');
  assert.equal(finished.id, 'finished');
  assert.equal(permission.id, 'permission');

  const notifier = createNotifier({ getPrefs: () => ({}) });
  assert.deepEqual(notifier.categories.map((c) => c.id), ['finished', 'permission']);

  // permission build: dedupe tag per request, descriptive body
  const p = permission.build({ requestId: 'req_1', displayName: 'Bash', toolName: 'Bash' });
  assert.equal(p.title, 'Skye');
  assert.ok(p.body.includes('Bash'));
  assert.equal(p.tag, 'clew-perm-req_1');
  const p2 = permission.build({ toolName: 'Write' });
  assert.ok(p2.body.includes('Write'));
  assert.equal(p2.tag, 'clew-permission');

  // finished build
  const f = finished.build();
  assert.equal(f.title, 'Skye');
  assert.match(f.body, /finished/i);

  assert.equal(typeof permissionState(), 'string');
});

test('fire gates on pref AND permission, fires with category tag', async () => {
  const prev = globalThis.Notification;
  const { FakeNotification, calls } = stubNotification('granted');
  globalThis.Notification = FakeNotification;
  try {
    const { createNotifier } = await import('../../public/gui/modules/notifications/index.js');

    // pref OFF -> no fire
    let n = createNotifier({ getPrefs: () => ({ notifyFinished: false }) });
    assert.equal(n.fire('finished'), false);
    assert.equal(calls.length, 0);

    // pref ON + granted -> fires
    n = createNotifier({ getPrefs: () => ({ notifyFinished: true }) });
    assert.equal(n.fire('finished'), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].title, 'Skye');
    assert.match(calls[0].opts.body, /finished/i);
    assert.equal(calls[0].opts.tag, 'clew-finished');
    assert.ok(calls[0].opts.icon, 'icon attached');

    // click focuses the window
    assert.equal(typeof calls[0].onclick, 'function');
    const prevWin = globalThis.window;
    let focused = 0;
    globalThis.window = { focus: () => { focused += 1; } };
    calls[0].onclick();
    assert.equal(focused, 1);
    assert.equal(calls[0].closed, true);
    globalThis.window = prevWin;

    // permission category with payload
    n = createNotifier({ getPrefs: () => ({ notifyPermission: true }) });
    assert.equal(n.fire('permission', { requestId: 'r9', displayName: 'Bash' }), true);
    assert.equal(calls.at(-1).opts.tag, 'clew-perm-r9');
    assert.match(calls.at(-1).opts.body, /Bash/);

    // unknown category
    assert.equal(n.fire('nope'), false);
  } finally {
    if (prev === undefined) delete globalThis.Notification;
    else globalThis.Notification = prev;
  }
});

test('fire is blocked when permission denied/unsupported, and ctor throws are swallowed', async () => {
  const prev = globalThis.Notification;

  // denied
  const denied = stubNotification('denied');
  globalThis.Notification = denied.FakeNotification;
  try {
    const { createNotifier } = await import('../../public/gui/modules/notifications/index.js');
    const n = createNotifier({ getPrefs: () => ({ notifyFinished: true }) });
    assert.equal(n.fire('finished'), false);
    assert.equal(denied.calls.length, 0);
  } finally {
    if (prev === undefined) delete globalThis.Notification;
    else globalThis.Notification = prev;
  }

  // unsupported
  delete globalThis.Notification;
  try {
    const { createNotifier, isSupported } = await import('../../public/gui/modules/notifications/index.js');
    const n = createNotifier({ getPrefs: () => ({ notifyFinished: true }) });
    assert.equal(n.fire('finished'), false);
    assert.equal(isSupported(), false);
  } finally {
    // continue
  }

  // constructor throws (private mode) -> swallowed
  const throws = stubNotification('granted', { ctorThrows: true });
  globalThis.Notification = throws.FakeNotification;
  try {
    const { createNotifier } = await import('../../public/gui/modules/notifications/index.js');
    const n = createNotifier({ getPrefs: () => ({ notifyFinished: true }) });
    assert.equal(n.fire('finished'), false);
  } finally {
    if (prev === undefined) delete globalThis.Notification;
    else globalThis.Notification = prev;
  }
});
