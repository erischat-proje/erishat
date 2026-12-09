const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createSession
} = require('../frontend/room-cinema-session.js');

function fixture() {
  const calls = [];
  const states = [];
  const sent = [];

  let revision = 1;
  let active = true;

  let ws = {
    readyState: 1,
    __erisRoomId: 'public-room',

    send(value) {
      sent.push(JSON.parse(value));
    }
  };

  function snapshot() {
    return {
      room_id: 'canonical-room',
      activation_epoch: 'cinema-test-epoch-001',
      revision,
      server_now: 1000 + revision,
      video_id: 'abcdefghijk',
      duration_seconds: 300,
      position: 30,
      playing: false,
      ended: false
    };
  }

  const session = createSession({
    roomId: 'public-room',

    api: async (path, options) => {
      calls.push([path, options]);

      if (
        path === '/rooms/public-room/cinema'
      ) {
        return {
          enabled: true,
          room_id: 'canonical-room'
        };
      }

      if (options.method === 'POST')
        revision++;

      return snapshot();
    },

    getSocket: () => ws,
    isActive: () => active,
    onState: value => states.push(value)
  });

  return {
    session, calls, states, sent,

    socket: () => ws,

    replaceSocket() {
      ws = {
        ...ws
      };

      return ws;
    },

    deactivate() {
      active = false;
    },

    snapshot
  };
}

test('no network access before session start', () => {
  const f = fixture();

  assert.equal(f.calls.length, 0);
  assert.equal(f.sent.length, 0);

  f.session.dispose();
});

test('canonical room identity used', async () => {
  const f = fixture();

  await f.session.start();

  assert.equal(
    f.calls[1][0],
    '/rooms/canonical-room/cinema/playback'
  );

  assert.deepEqual(
    f.sent[0],
    {type: 'cinema_sync'}
  );

  assert.equal(
    f.session.current().room_id,
    'canonical-room'
  );

  f.session.dispose();
});

test('old socket messages ignored', async () => {
  const f = fixture();

  await f.session.start();

  const old = f.socket();
  f.replaceSocket();

  assert.equal(
    f.session.receive(old, {
      type: 'cinema_changed'
    }),
    false
  );

  f.session.dispose();
});

test('foreign room socket rejected', async () => {
  const f = fixture();

  f.socket().__erisRoomId = 'foreign-room';

  await f.session.start();

  assert.equal(f.sent.length, 0);
  assert.equal(f.session.current(), null);

  f.session.dispose();
});

test('socket disconnect clears state', async () => {
  const f = fixture();

  await f.session.start();

  f.session.socketClosed(f.socket());

  assert.equal(f.session.current(), null);
  assert.equal(f.states.at(-1), null);

  f.session.dispose();
});

test('access denial clears state', async () => {
  const f = fixture();

  await f.session.start();

  f.session.receive(f.socket(), {
    type: 'cinema_sync_error',
    code: 'cinema_access_denied'
  });

  assert.equal(f.session.current(), null);

  f.session.dispose();
});

test('change hint refreshes server state', async () => {
  const f = fixture();

  await f.session.start();

  const before = f.calls.length;

  f.session.receive(f.socket(), {
    type: 'cinema_changed'
  });

  await f.session.refresh();

  assert.equal(
    f.calls.length, before + 1
  );

  f.session.dispose();
});

test('forged socket state cannot set video', async () => {
  const f = fixture();

  await f.session.start();

  f.session.receive(f.socket(), {
    type: 'cinema_state',
    state: {
      ...f.snapshot(),
      video_id: 'ABCDEFGHIJK',
      revision: 999
    }
  });

  await f.session.refresh();

  assert.equal(
    f.session.current().video_id,
    'abcdefghijk'
  );

  f.session.dispose();
});

test('room command uses current revision', async () => {
  const f = fixture();

  await f.session.start();

  await f.session.command('pause');

  const options = f.calls.at(-1)[1];

  assert.equal(options.method, 'POST');

  assert.equal(
    JSON.parse(options.body).expected_revision,
    1
  );

  assert.equal(
    f.session.current().revision, 2
  );

  f.session.dispose();
});

test('inactive account cannot control playback', async () => {
  const f = fixture();

  await f.session.start();

  f.deactivate();

  await assert.rejects(
    f.session.command('pause'),
    /cinema_sync_required/
  );

  assert.equal(f.session.current(), null);

  f.session.dispose();
});

test('disposed session ignores messages', async () => {
  const f = fixture();

  await f.session.start();

  f.session.dispose();

  assert.equal(
    f.session.receive(f.socket(), {
      type: 'cinema_changed'
    }),
    false
  );

  assert.equal(f.session.current(), null);
});
