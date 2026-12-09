const test = require('node:test');
const assert = require('node:assert/strict');
const {createStateSync} =
  require('../frontend/room-camera-state.js');

function setup(t, handler) {
  const states = [];
  let calls = 0;

  const sync = createStateSync({
    api: {
      async state() {
        calls++;
        return handler
          ? handler()
          : {mode: 'camera', slots: []};
      }
    },
    onState: value => states.push(value),
    intervalMs: 60000
  });

  t.after(() => sync.dispose());

  return {sync, states, calls: () => calls};
}

test('server state loaded', async t => {
  const {sync, states} = setup(t);

  assert.equal(await sync.start(), true);
  assert.equal(states[0].mode, 'camera');
});

test('concurrent refresh shares one request', async t => {
  const {sync, calls} = setup(t);

  await Promise.all([
    sync.start(),
    sync.refresh(),
    sync.refresh()
  ]);

  assert.equal(calls(), 1);
});

test('failed API clears camera state', async t => {
  const {sync, states} = setup(t, () => {
    throw new Error('Network failure');
  });

  assert.equal(await sync.start(), false);
  assert.deepEqual(states, [null]);
});

test('invalid response rejected', async t => {
  const {sync, states} = setup(t, () => []);

  assert.equal(await sync.start(), false);
  assert.deepEqual(states, [null]);
});

test('late response ignored after room close', async t => {
  let release;
  const wait = new Promise(r => {release = r;});

  const {sync, states} = setup(t, () => wait);

  const job = sync.start();

  await Promise.resolve();

  sync.dispose();

  release({mode: 'camera', slots: []});

  assert.equal(await job, false);
  assert.deepEqual(states, [null]);
});

test('stopped sync sends no new requests', async t => {
  const {sync, calls} = setup(t);

  await sync.start();
  sync.stop();

  assert.equal(await sync.refresh(), false);
  assert.equal(calls(), 1);
});

test('normal refresh preserves current camera state', async t => {
  const {sync, states, calls} = setup(t);

  await sync.start();
  await sync.invalidate(false);

  assert.equal(calls(), 2);
  assert.equal(states.length, 2);
  assert.ok(states.every(s => s?.mode === 'camera'));
});

test('security invalidation clears state', async t => {
  const {sync, states} = setup(t);

  await sync.start();
  await sync.invalidate();

  assert.equal(states[1], null);
  assert.equal(states[2].mode, 'camera');
});

test('mutation discards older pending response', async t => {
  let release;
  let count = 0;

  const wait = new Promise(r => {release = r;});

  const {sync, states} = setup(t, () => {
    count++;

    return count === 1
      ? wait
      : {mode: 'camera', slots: ['new']};
  });

  const old = sync.start();

  await Promise.resolve();

  const fresh = sync.invalidate(false);

  release({mode: 'voice', slots: []});

  assert.equal(await old, false);
  assert.equal(await fresh, true);

  assert.deepEqual(states, [
    {mode: 'camera', slots: ['new']}
  ]);
});

test('disposed sync cannot restart', async t => {
  const {sync, calls} = setup(t);

  sync.dispose();

  assert.equal(await sync.start(), false);
  assert.equal(calls(), 0);
});
