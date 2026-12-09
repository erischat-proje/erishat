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
    outputEnabled: options.outputEnabled,
    cameraFactory: options.cameraFactory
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

function cameraSetup() {
  const calls = [];
  const contexts = [];

  const result = setup({
    cameraFactory(context) {
      contexts.push(context);

      return {
        async start() {
          calls.push('start');
          return true;
        },
        async stop() {
          calls.push('stop');
          return true;
        },
        async switchCamera() {
          calls.push('switch');
          return true;
        },
        dispose() {
          calls.push('dispose');
        },
        state: () => ({camera: true})
      };
    }
  });

  return {...result, calls, contexts};
}

test('camera requires explicit start', async () => {
  const {client, calls, contexts} = cameraSetup();

  await client.connect('r1');

  assert.equal(contexts.length, 0);
  assert.equal(calls.length, 0);

  await client.close();
});

test('camera shares existing SFU room', async () => {
  const {client, rooms, contexts} = cameraSetup();

  await client.connect('r1');
  assert.equal(await client.startCamera(), true);

  assert.equal(rooms.length, 1);
  assert.equal(contexts[0].room, rooms[0]);

  await client.close();
});

test('camera stop preserves voice connection', async () => {
  const {client, rooms} = cameraSetup();

  await client.connect('r1');
  await client.startCamera();
  await client.stopCamera();

  assert.equal(rooms[0].closed, false);
  assert.equal(client.state().status, 'connected');

  await client.close();
});

test('room change disposes previous camera', async () => {
  const {client, calls, contexts} = cameraSetup();

  await client.connect('r1');
  await client.startCamera();
  await client.connect('r2');

  assert.ok(calls.includes('dispose'));
  assert.equal(contexts[0].isActive(), false);
  assert.equal(client.cameraState().camera, false);

  await client.close();
});

test('camera unavailable without factory', async () => {
  const {client} = setup();

  await client.connect('r1');

  assert.equal(await client.startCamera(), false);

  await client.close();
});

test('display requires connected room', () => {
  const {client} = setup();
  assert.equal(
    client.bindCameraDisplay('r1', () => {
      throw new Error('Unexpected factory');
    }), null
  );
});

test('display rejects wrong room', async () => {
  const {client} = setup();
  await client.connect('r1');

  assert.equal(
    client.bindCameraDisplay('r2', () => {
      throw new Error('Wrong room');
    }), null
  );

  await client.close();
});

test('display shares existing SFU connection', async () => {
  const {client, rooms} = setup();
  await client.connect('r1');

  const binding = client.bindCameraDisplay('r1', ctx => {
    assert.equal(ctx.room, rooms[0]);
    assert.equal(ctx.isActive(), true);
    return {refresh() {}, dispose() {}};
  });

  assert.ok(binding);
  assert.equal(rooms.length, 1);

  await client.close();
});

test('block changes refresh camera display', async () => {
  const {client, blocked} = setup();
  await client.connect('r1');

  let hidden = false;

  client.bindCameraDisplay('r1', ctx => ({
    refresh() {
      hidden = ctx.isBlocked('u2');
    },
    dispose() {}
  }));

  blocked.add('u2');
  client.refreshBlocks();

  assert.equal(hidden, true);

  await client.close();
});

test('room switch disposes old display', async () => {
  const {client} = setup();
  await client.connect('r1');

  let disposed = 0;
  let refreshed = 0;

  const binding = client.bindCameraDisplay('r1', () => ({
    refresh() {refreshed++;},
    dispose() {disposed++;}
  }));

  await client.connect('r2');

  binding.refresh();
  binding.dispose();

  assert.equal(disposed, 1);
  assert.equal(refreshed, 0);

  await client.close();
});

test('server disconnect clears camera display', async () => {
  const {client, rooms} = setup();
  await client.connect('r1');

  let disposed = 0;

  client.bindCameraDisplay('r1', () => ({
    refresh() {},
    dispose() {disposed++;}
  }));

  rooms[0].emit(events.Disconnected);

  assert.equal(disposed, 1);
  assert.equal(client.state().room, null);
});

Object.assign(events,{
  TrackPublished:'TrackPublished',
  ParticipantConnected:'ParticipantConnected'
});

function subscriptionTrack(kind) {
  return {
    kind,
    isDesired:false,
    calls:0,
    setSubscribed(value) {
      this.isDesired = value;
      this.calls++;
    }
  };
}

test('new microphone publication subscribed', async () => {
  const {client,rooms} = setup();
  await client.connect('r1');

  const audio = subscriptionTrack('audio');
  rooms[0].emit(events.TrackPublished,audio);

  assert.equal(audio.isDesired,true);
  await client.close();
});

test('new video never automatically subscribed', async () => {
  const {client,rooms} = setup();
  await client.connect('r1');

  const video = subscriptionTrack('video');
  rooms[0].emit(events.TrackPublished,video);

  assert.equal(video.calls,0);
  await client.close();
});

test('duplicate audio subscription prevented', async () => {
  const {client,rooms} = setup();
  await client.connect('r1');

  const audio = subscriptionTrack('audio');

  for(let i=0;i<100;i++)
    rooms[0].emit(events.TrackPublished,audio);

  assert.equal(audio.calls,1);
  await client.close();
});

test('reconnect restores audio but not video', async () => {
  const {client,rooms} = setup();
  await client.connect('r1');

  const audio = subscriptionTrack('audio');
  const video = subscriptionTrack('video');

  rooms[0].remoteParticipants = new Map([
    ['u2',{trackPublications:new Map([
      ['audio',audio],['video',video]
    ])}]
  ]);

  rooms[0].emit(events.Reconnecting);
  rooms[0].emit(events.Reconnected);

  assert.equal(audio.isDesired,true);
  assert.equal(video.calls,0);
  await client.close();
});

test('stale room cannot subscribe audio', async () => {
  const {client,rooms} = setup();
  await client.connect('r1');
  await client.connect('r2');

  const audio = subscriptionTrack('audio');
  rooms[0].emit(events.TrackPublished,audio);

  assert.equal(audio.calls,0);
  await client.close();
});
