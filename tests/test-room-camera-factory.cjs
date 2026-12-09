const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createFactory
} = require('../frontend/room-camera-factory.js');

function setup() {
  const calls = [];
  const sdk = {};
  const room = {};
  const api = async () => {};
  const isActive = () => true;

  const factory = createFactory({
    captureModule: {
      createCapture(options) {
        assert.equal(options.sdk, sdk);
        return {
          dispose() {
            calls.push('capture-dispose');
          }
        };
      }
    },
    apiModule: {
      createCameraAPI(options) {
        assert.equal(options.roomId, 'r1');
        assert.equal(options.api, api);

        return {
          authorize: async enabled => {
            calls.push(enabled);
            return {camera_allowed: enabled};
          }
        };
      }
    },
    permissionModule: {
      cameraPermitted: () => true,
      waitForPermission: async (target, valid) =>
        target === room && valid()
    },
    publisherModule: {
      createPublisher(options) {
        assert.equal(options.room, room);
        assert.equal(options.isActive, isActive);

        return {
          async start(facing) {
            calls.push(facing);
            await options.authorize(true);
            return options.waitForPermission(isActive);
          },
          stop: () => options.authorize(false),
          switchCamera: async () => true,
          state: () => ({camera: true}),
          dispose() {
            calls.push('publisher-dispose');
          }
        };
      }
    }
  });

  const camera = factory({
    sdk, room, roomId: 'r1', api, isActive
  });

  return {camera, calls};
}

test('factory never starts camera automatically', () => {
  const {calls} = setup();
  assert.deepEqual(calls, []);
});

test('factory connects camera authorization', async () => {
  const {camera, calls} = setup();

  assert.equal(await camera.start('user'), true);
  assert.deepEqual(calls, ['user', true]);
});

test('factory forwards camera stop', async () => {
  const {camera, calls} = setup();

  await camera.stop();

  assert.deepEqual(calls, [false]);
});

test('factory forwards camera controls', async () => {
  const {camera} = setup();

  assert.equal(await camera.switchCamera(), true);
  assert.equal(camera.state().camera, true);
});

test('factory disposes both camera engines', async () => {
  const {camera, calls} = setup();

  await camera.dispose();

  assert.deepEqual(calls, [
    'capture-dispose', 'publisher-dispose'
  ]);
});
