'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createMicrophone
} = require('../frontend/room-sfu-microphone.js');

function setup(options = {}) {

  const calls = [];

  const track = {
    mediaStreamTrack: {enabled: true},

    stop() {

      this.mediaStreamTrack.enabled = false;
      this.stopped = true;

      calls.push('stop');
    }
  };

  const localParticipant = {

    permissions: {canPublish: false},

    async publishTrack(value, config) {

      assert.equal(value, track);

      assert.equal(
        config.source, 'microphone'
      );

      assert.equal(
        this.permissions.canPublish,
        true
      );

      calls.push('publish');
    },

    async unpublishTrack() {

      calls.push('unpublish');
    }
  };

  const mic = createMicrophone({

    sdk: {

      Track: {
        Source: {Microphone: 'microphone'}
      },

      async createLocalAudioTrack() {

        calls.push('capture');

        if (options.captureWait) {
          await options.captureWait;
        }

        return track;
      }
    },

    room: {localParticipant},

    roomId: 'room-1',

    api: async (path, request) => {

      assert.equal(
        path,
        '/rooms/room-1/sfu-microphone'
      );

      const {enabled} = JSON.parse(
        request.body
      );

      calls.push(
        enabled ? 'grant' : 'revoke'
      );

      if (enabled && options.deny) {
        throw new Error('denied');
      }

      if (!enabled && options.failRevoke) {
        throw new Error('network error');
      }

      if (enabled && options.grantWait) {
        await options.grantWait;
      }

      localParticipant.permissions.canPublish =
        enabled;

      return {
        can_publish: enabled,
        can_subscribe: true
      };
    },

    capturePermission: async () =>
      options.fast === true,

    onUnsafe() {

      calls.push('unsafe');
    }
  });

  return {mic, track, calls};
}

test('default listener only', () => {

  const {mic, calls} = setup();

  assert.equal(
    mic.state().microphone, false
  );

  assert.deepEqual(calls, []);
});

test('server grant before publication', async () => {

  const {mic, calls, track} = setup();

  assert.equal(await mic.start(), true);

  assert.deepEqual(
    calls,
    ['capture', 'grant', 'publish']
  );

  assert.equal(
    track.mediaStreamTrack.enabled, true
  );

  await mic.stop();
});

test('stop revokes publication', async () => {

  const {mic, calls, track} = setup();

  await mic.start();

  const stopped = mic.stop();

  assert.equal(
    track.mediaStreamTrack.enabled, false
  );

  await stopped;

  assert.equal(
    mic.state().microphone, false
  );

  assert.ok(calls.includes('unpublish'));
  assert.ok(calls.includes('revoke'));
});

test('denied microphone never published', async () => {

  const {mic, calls, track} = setup({
    deny: true
  });

  await assert.rejects(mic.start());

  assert.equal(
    calls.includes('publish'), false
  );

  assert.equal(track.stopped, true);
});

test('cancel during capture', async () => {

  let release;

  const captureWait = new Promise(
    resolve => {release = resolve;}
  );

  const {mic, calls, track} = setup({
    captureWait
  });

  const starting = mic.start();

  while (!calls.includes('capture')) {
    await new Promise(setImmediate);
  }

  const stopping = mic.stop();

  release();

  assert.equal(await starting, false);

  await stopping;

  assert.equal(track.stopped, true);
  assert.equal(calls.includes('grant'), false);
  assert.equal(calls.includes('publish'), false);
});

test('cancel during server grant', async () => {

  let release;

  const grantWait = new Promise(
    resolve => {release = resolve;}
  );

  const {mic, calls} = setup({grantWait});

  const starting = mic.start();

  while (!calls.includes('grant')) {
    await new Promise(setImmediate);
  }

  const stopping = mic.stop();

  release();

  assert.equal(await starting, false);

  await stopping;

  assert.ok(calls.includes('revoke'));

  assert.equal(
    calls.includes('publish'), false
  );
});

test('failed revocation signals unsafe', async () => {

  const {mic, calls, track} = setup({
    failRevoke: true
  });

  await mic.start();

  await assert.rejects(mic.stop());

  assert.ok(calls.includes('unsafe'));

  assert.equal(
    track.mediaStreamTrack.enabled, false
  );
});

test('dispose stops local capture', async () => {

  const {mic, track} = setup();

  await mic.start();

  mic.dispose();

  assert.equal(track.stopped, true);

  assert.equal(
    mic.state().microphone, false
  );

  assert.equal(await mic.start(), false);
});

test('duplicate starts ignored', async () => {

  const {mic, calls} = setup();

  const first = mic.start();

  assert.equal(await mic.start(), false);

  assert.equal(await first, true);

  assert.equal(
    calls.filter(x => x === 'publish').length,
    1
  );

  await mic.stop();
});


test('authorized capture and grant overlap',async()=>{
  let release;

  const captureWait=new Promise(
    resolve=>{release=resolve;}
  );

  const {mic,track,calls}=setup({
    fast:true,
    captureWait
  });

  const starting=mic.start();

  while(!calls.includes('grant')){
    await new Promise(setImmediate);
  }

  assert.ok(calls.includes('capture'));
  assert.equal(calls.includes('publish'),false);

  release();

  assert.equal(await starting,true);
  assert.equal(track.mediaStreamTrack.enabled,true);

  await mic.stop();
});

test('fast capture cancellation never publishes',async()=>{
  let release;

  const captureWait=new Promise(
    resolve=>{release=resolve;}
  );

  const {mic,track,calls}=setup({
    fast:true,
    captureWait
  });

  const starting=mic.start();

  while(!calls.includes('grant')){
    await new Promise(setImmediate);
  }

  const stopping=mic.stop();

  release();

  assert.equal(await starting,false);

  await stopping;

  assert.equal(track.stopped,true);
  assert.equal(calls.includes('publish'),false);
  assert.ok(calls.includes('revoke'));
});
