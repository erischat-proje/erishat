const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createCapture
} = require('../frontend/room-camera-capture.js');

function setup() {
  const track = {
    mediaStreamTrack: {enabled: true},
    stopped: false,
    stop() { this.stopped = true; }
  };

  let calls = 0;

  const sdk = {
    async createLocalVideoTrack(options) {
      calls++;
      track.options = options;
      return track;
    }
  };

  return {
    track,
    sdk,
    capture: createCapture({sdk}),
    calls: () => calls
  };
}

test('camera starts disabled before authorization', async () => {
  const {capture, track} = setup();

  await capture.start();

  assert.equal(track.mediaStreamTrack.enabled, false);
});

test('front camera default', async () => {
  const {capture, track} = setup();

  await capture.start();

  assert.equal(track.options.facingMode, 'user');
});

test('rear camera supported', async () => {
  const {capture, track} = setup();

  await capture.start('environment');

  assert.equal(track.options.facingMode, 'environment');
});

test('duplicate capture prevented', async () => {
  const {capture, calls} = setup();

  await capture.start();
  await capture.start();

  assert.equal(calls(), 1);
});

test('stop releases camera', async () => {
  const {capture, track} = setup();

  await capture.start();
  capture.stop();

  assert.equal(track.stopped, true);
  assert.equal(capture.current(), null);
});

test('disposed capture cannot restart', async () => {
  const {capture, calls} = setup();

  capture.dispose();

  assert.equal(await capture.start(), null);
  assert.equal(calls(), 0);
});

test('cancel pending capture releases late track', async () => {
  const {sdk, track} = setup();

  let resolve;

  sdk.createLocalVideoTrack = () =>
    new Promise(r => { resolve = r; });

  const capture = createCapture({sdk});

  const pending = capture.start();

  capture.stop();
  resolve(track);

  assert.equal(await pending, null);
  assert.equal(track.stopped, true);
});

test('invalid camera direction rejected', async () => {
  const {capture} = setup();

  await assert.rejects(
    capture.start('invalid')
  );
});
