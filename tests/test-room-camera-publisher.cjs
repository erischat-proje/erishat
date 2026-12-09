const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');

const {
  createPublisher
} = require('../frontend/room-camera-publisher.js');

function setup() {
  const calls = [];
  const room = new EventEmitter();

  const track = {
    mediaStreamTrack: {enabled: false}
  };

  room.localParticipant = {
    allowed: false,

    async publishTrack() {
      calls.push('publish');
    },

    async unpublishTrack() {
      calls.push('unpublish');
    }
  };

  room.disconnect = async () => {
    calls.push('disconnect');
  };

  const capture = {
    async start() {
      calls.push('capture');
      return track;
    },
    stop() {
      track.mediaStreamTrack.enabled = false;
    },
    dispose() {}
  };

  const publisher = createPublisher({
    sdk: {
      Track: {Source: {Camera: 'camera'}},
      RoomEvent: {
        ParticipantPermissionsChanged: 'permission',
        Disconnected: 'disconnected',
        Reconnecting: 'reconnecting',
        Reconnected: 'reconnected'
      }
    },
    room,
    capture,

    async authorize(enabled) {
      calls.push(enabled ? 'grant' : 'revoke');
      room.localParticipant.allowed = enabled;
      return {camera_allowed: enabled};
    },

    cameraPermitted: p => p.allowed,
    waitForPermission: async valid => valid()
  });

  return {publisher, room, track, calls};
}

test('server grant precedes publication', async () => {
  const {publisher, calls} = setup();

  assert.equal(await publisher.start(), true);
  assert.deepEqual(calls, ['capture','grant','publish']);
});

test('camera stop revokes permission', async () => {
  const {publisher, track, calls} = setup();

  await publisher.start();
  await publisher.stop();

  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);
  assert.ok(calls.includes('revoke'));
});

test('permission removal stops camera immediately', async () => {
  const {publisher, room, track} = setup();

  await publisher.start();

  room.localParticipant.allowed = false;
  room.emit('permission', null, room.localParticipant);

  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);

  await publisher.dispose();
});

test('disposed publisher cannot restart', async () => {
  const {publisher} = setup();

  await publisher.dispose();

  assert.equal(await publisher.start(), false);
});

test('failed publication releases camera', async () => {
  const {publisher, room, track, calls} = setup();

  room.localParticipant.publishTrack = async () => {
    throw new Error('Publication failed');
  };

  assert.equal(await publisher.start(), false);
  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);
  assert.ok(calls.includes('revoke'));
});

test('cancel during publication', async () => {
  const {publisher, room, track} = setup();

  let entered, resume;

  const started = new Promise(r => { entered = r; });

  room.localParticipant.publishTrack = () =>
    new Promise(r => {
      resume = r;
      entered();
    });

  const pending = publisher.start();

  await started;

  const stopped = publisher.stop();

  resume();

  assert.equal(await pending, false);

  await stopped;

  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);
});

test('failed cleanup disconnects media', async () => {
  const {publisher, room, calls, track} = setup();

  await publisher.start();

  room.localParticipant.unpublishTrack = async () => {
    throw new Error('Cleanup failed');
  };

  await assert.rejects(publisher.stop());

  assert.ok(calls.includes('disconnect'));
  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(await publisher.start(), false);
});

test('duplicate start prevents second publication', async () => {
  const {publisher, calls} = setup();

  const first = publisher.start();
  const second = publisher.start();

  assert.equal(await first, true);
  assert.equal(await second, false);

  assert.equal(
    calls.filter(x => x === 'publish').length, 1
  );

  await publisher.stop();
});

test('disconnect immediately stops camera', async () => {
  const {publisher, room, track} = setup();

  await publisher.start();

  room.emit('disconnected');

  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);

  await publisher.dispose();
});

test('reconnecting stops camera', async () => {
  const {publisher, room, track} = setup();

  await publisher.start();

  room.emit('reconnecting');

  assert.equal(track.mediaStreamTrack.enabled, false);
  assert.equal(publisher.state().camera, false);

  await publisher.dispose();
});

test('reconnect never automatically opens camera', async () => {
  const {publisher, room, calls, track} = setup();

  await publisher.start();

  room.emit('reconnecting');

  await publisher.stop();

  room.emit('reconnected');

  assert.equal(publisher.state().camera, false);
  assert.equal(track.mediaStreamTrack.enabled, false);

  assert.equal(
    calls.filter(x => x === 'publish').length, 1
  );

  await publisher.dispose();
});

test('dispose removes camera event listeners', async () => {
  const {publisher, room} = setup();

  await publisher.dispose();

  for (const event of [
    'permission', 'disconnected', 'reconnecting'
  ]) {
    assert.equal(room.listenerCount(event), 0);
  }
});

test('switch to rear camera', async () => {
  const {publisher, calls} = setup();

  await publisher.start();

  assert.equal(publisher.state().facing, 'user');
  assert.equal(await publisher.switchCamera(), true);
  assert.equal(publisher.state().facing, 'environment');
  assert.equal(publisher.state().camera, true);

  assert.deepEqual(calls, [
    'capture', 'grant', 'publish',
    'unpublish', 'revoke',
    'capture', 'grant', 'publish'
  ]);

  await publisher.dispose();
});

test('switch back to front camera', async () => {
  const {publisher} = setup();

  await publisher.start();
  await publisher.switchCamera();
  await publisher.switchCamera();

  assert.equal(publisher.state().facing, 'user');

  await publisher.dispose();
});

test('closed camera cannot switch', async () => {
  const {publisher, calls} = setup();

  assert.equal(await publisher.switchCamera(), false);
  assert.equal(calls.length, 0);
});

test('duplicate switch prevented', async () => {
  const {publisher} = setup();

  await publisher.start();

  const first = publisher.switchCamera();
  const second = publisher.switchCamera();

  assert.equal(await first, true);
  assert.equal(await second, false);

  await publisher.dispose();
});

test('cancel switch never reopens camera', async () => {
  const {publisher, track, calls} = setup();

  await publisher.start();

  const switching = publisher.switchCamera();

  await publisher.stop();

  assert.equal(await switching, false);
  assert.equal(publisher.state().camera, false);
  assert.equal(track.mediaStreamTrack.enabled, false);

  assert.equal(
    calls.filter(x => x === 'publish').length, 1
  );

  await publisher.dispose();
});

test('reconnect revokes camera without disconnecting voice', async()=>{
  const {publisher,room,track,calls} = setup();

  assert.equal(await publisher.start(),true);

  room.emit('reconnecting');

  assert.equal(track.mediaStreamTrack.enabled,false);

  await publisher.stop();

  assert.equal(room.localParticipant.allowed,false);
  assert.equal(publisher.state().camera,false);
  assert.ok(calls.includes('unpublish'));
  assert.ok(calls.includes('revoke'));
  assert.ok(!calls.includes('disconnect'));

  room.emit('reconnected');

  assert.equal(publisher.state().camera,false);

  await publisher.dispose();
});

test('repeated reconnect cleanup revokes only once', async()=>{
  const {publisher,room,calls} = setup();

  await publisher.start();

  room.emit('reconnecting');
  room.emit('reconnecting');

  await publisher.stop();
  await publisher.stop();

  assert.equal(
    calls.filter(x=>x==='revoke').length,1
  );

  assert.equal(
    calls.filter(x=>x==='unpublish').length,1
  );

  assert.ok(!calls.includes('disconnect'));

  await publisher.dispose();
});

test('reconnect during publication cancels pending camera', async()=>{
  const {publisher,room,track,calls} = setup();

  let entered,resume;

  const started = new Promise(r=>{entered=r;});

  room.localParticipant.publishTrack = () =>
    new Promise(r=>{
      resume=r;
      entered();
    });

  const pending = publisher.start();

  await started;

  room.emit('reconnecting');

  assert.equal(track.mediaStreamTrack.enabled,false);

  resume();

  assert.equal(await pending,false);

  await publisher.stop();

  room.emit('reconnected');

  assert.equal(track.mediaStreamTrack.enabled,false);
  assert.equal(publisher.state().camera,false);
  assert.equal(room.localParticipant.allowed,false);
  assert.ok(!calls.includes('disconnect'));

  await publisher.dispose();
});
