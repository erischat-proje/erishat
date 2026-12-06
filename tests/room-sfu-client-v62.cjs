'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');

const {
  createClient,
  validateAdmission
} = require('../frontend/room-sfu-client.js');

const admission = {
  provider: 'livekit',
  url: 'wss://voice-test.up.railway.app',
  token: 'synthetic-test-token',
  expires_in: 45,
  can_publish: false
};

const events = Object.fromEntries(
  [
    'TrackSubscribed',
    'TrackUnsubscribed',
    'ParticipantDisconnected',
    'Reconnecting',
    'Reconnected',
    'Disconnected'
  ].map(x => [x, x])
);

function setup(options = {}) {

  const rooms = [];
  const elements = [];
  const blocked = new Set();

  class Room extends EventEmitter {

    constructor() {

      super();

      this.closed = false;
      rooms.push(this);
    }

    async connect() {

      if (options.waitConnect) {
        await options.waitConnect;
      }
    }

    async disconnect(stopTracks) {

      assert.equal(stopTracks, true);

      this.closed = true;
    }

    async startAudio() {
      this.unlocked = true;
    }
  }

  const client = createClient({
    sdk: {
      Room,
      RoomEvent: events
    },
    api: options.api || (
      async (path, request) => {

        assert.match(path, /\/sfu-admission$/);
        assert.equal(request.method, 'POST');

        return admission;
      }
    ),
    audioHost: {
      appendChild(element) {

        elements.push(element);
      }
    },
    makeAudio: () => ({
      muted: true,
      play: async () => {},
      pause() {},
      remove() {
        this.removed = true;
      }
    }),
    isBlocked: id => blocked.has(id),
    outputEnabled: options.outputEnabled
  });

  return {client, rooms, elements, blocked};
}

function track(kind = 'audio') {

  return {
    kind,
    attach(element) {

      assert.equal(element.muted, true);
    },
    detach(element) {

      element.detached = true;
    }
  };
}

test('strict admission', () => {

  assert.equal(
    validateAdmission(admission),
    admission
  );

  for (const value of [
    {...admission, can_publish: true},
    {...admission, url: 'https://example.com'},
    {...admission, url: 'wss://example.com'},
    {...admission, url: 'wss://x.up.railway.app:444'},
    {...admission, expires_in: 3600},
    {...admission, token: ''}
  ]) {

    assert.throws(
      () => validateAdmission(value)
    );
  }
});

test('listener-only connection', async () => {

  const {client, rooms} = setup();

  assert.equal(await client.connect('r1'), true);
  assert.equal(client.state().microphone, false);
  assert.equal(client.state().status, 'connected');

  await client.close();

  assert.equal(rooms[0].closed, true);
});

test('remote audio lifecycle', async () => {

  const {client, rooms, elements} = setup();

  await client.connect('r1');

  const remote = track();

  rooms[0].emit(
    events.TrackSubscribed,
    remote, {}, {identity: 'u1'}
  );

  assert.equal(elements.length, 1);

  rooms[0].emit(
    events.TrackUnsubscribed, remote
  );

  assert.equal(elements[0].detached, true);
  assert.equal(elements[0].removed, true);

  await client.close();
});

test('video never attached', async () => {

  const {client, rooms, elements} = setup();

  await client.connect('r1');

  rooms[0].emit(
    events.TrackSubscribed,
    track('video'), {}, {identity: 'u1'}
  );

  assert.equal(elements.length, 0);

  await client.close();
});

test('output and blocked users', async () => {

  const {
    client, rooms, elements, blocked
  } = setup({outputEnabled: false});

  await client.connect('r1');

  rooms[0].emit(
    events.TrackSubscribed,
    track(), {}, {identity: 'u1'}
  );

  assert.equal(elements[0].muted, true);

  client.setOutput(true);

  assert.equal(elements[0].muted, false);

  blocked.add('u1');
  client.refreshBlocks();

  assert.equal(elements[0].muted, true);

  await client.close();
});

test('duplicate subscription ignored', async () => {

  const {client, rooms, elements} = setup();

  await client.connect('r1');

  const remote = track();

  for (let i = 0; i < 2; i++) {

    rooms[0].emit(
      events.TrackSubscribed,
      remote, {}, {identity: 'u1'}
    );
  }

  assert.equal(elements.length, 1);

  await client.close();
});

test('server removal cleans audio', async () => {

  const {client, rooms, elements} = setup();

  await client.connect('r1');

  rooms[0].emit(
    events.TrackSubscribed,
    track(), {}, {identity: 'u1'}
  );

  rooms[0].emit(events.Disconnected);

  assert.equal(elements[0].removed, true);
  assert.equal(client.state().room, null);

  assert.equal(
    client.state().status, 'disconnected'
  );
});

test('stale admission cannot reopen room', async () => {

  let release;

  const wait = new Promise(
    resolve => {release = resolve;}
  );

  const {client, rooms} = setup({
    api: () => wait
  });

  const job = client.connect('r1');

  await Promise.resolve();

  await client.close();

  release(admission);

  assert.equal(await job, false);
  assert.equal(rooms.length, 0);
});

test('room switch closes previous connection', async () => {

  const {client, rooms} = setup();

  await client.connect('r1');
  await client.connect('r2');

  assert.equal(rooms[0].closed, true);
  assert.equal(client.state().room, 'r2');

  await client.close();
});

test('late connection is destroyed', async () => {

  let release;

  const waitConnect = new Promise(
    resolve => {release = resolve;}
  );

  const {client, rooms} = setup({
    waitConnect
  });

  const job = client.connect('r1');

  while (!rooms.length) {

    await new Promise(
      resolve => setImmediate(resolve)
    );
  }

  await client.close();

  release();

  assert.equal(await job, false);
  assert.equal(rooms[0].closed, true);
});

test('connection error hides token', async () => {

  const {client} = setup({
    api: async () => {
      throw new Error('secret-token');
    }
  });

  await assert.rejects(
    client.connect('r1'),
    {message: 'Voice connection unavailable'}
  );

  assert.equal(client.state().status, 'error');
});
