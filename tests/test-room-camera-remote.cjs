const test = require('node:test');
const assert = require('node:assert/strict');
const {
  createRemote
} = require('../frontend/room-camera-remote.js');

function setup() {
  const attached = new Map();
  const blocked = new Set();

  const registry = {
    attach(id, track) {
      attached.set(id, track);
    },
    detach: id => attached.delete(id),
    clear: () => attached.clear(),
    retain(ids) {
      for (const id of attached.keys()) {
        if (!ids.includes(id)) attached.delete(id);
      }
    }
  };

  const publication = {
    source: 'camera',
    isSubscribed: true,
    isMuted: false,
    track: {kind: 'video'}
  };

  const room = {
    remoteParticipants: new Map([
      ['u1', {
        identity: 'u1',
        trackPublications: new Map([
          ['p1', publication]
        ])
      }]
    ])
  };

  const slots = [{
    user_id: 'u1',
    camera_enabled: true
  }];

  const remote = createRemote({
    sdk: {Track: {Source: {Camera: 'camera'}}},
    registry,
    getContainer: () => ({}),
    isBlocked: id => blocked.has(id)
  });

  return {
    remote, room, slots,
    publication, attached, blocked
  };
}

test('authorized camera displayed', () => {
  const {remote, room, slots, attached} = setup();

  assert.equal(remote.sync(room, slots), 1);
  assert.equal(attached.size, 1);
});

test('disabled camera removed', () => {
  const {remote, room, slots, attached} = setup();

  remote.sync(room, slots);
  slots[0].camera_enabled = false;

  assert.equal(remote.sync(room, slots), 0);
  assert.equal(attached.size, 0);
});

test('blocked camera hidden', () => {
  const {remote, room, slots, blocked} = setup();

  blocked.add('u1');

  assert.equal(remote.sync(room, slots), 0);
});

test('screen sharing rejected', () => {
  const {remote, room, slots, publication} = setup();

  publication.source = 'screen_share';

  assert.equal(remote.sync(room, slots), 0);
});

test('muted camera hidden', () => {
  const {remote, room, slots, publication} = setup();

  publication.isMuted = true;

  assert.equal(remote.sync(room, slots), 0);
});

test('duplicate slots rejected', () => {
  const {remote, room, slots} = setup();

  assert.equal(remote.sync(room, [
    slots[0], slots[0]
  ]), 0);
});

test('departed participant removed', () => {
  const {remote, room, slots, attached} = setup();

  remote.sync(room, slots);
  room.remoteParticipants.clear();
  remote.sync(room, slots);

  assert.equal(attached.size, 0);
});

test('disposed engine cannot attach video', () => {
  const {remote, room, slots, attached} = setup();

  remote.sync(room, slots);
  remote.dispose();

  assert.equal(remote.sync(room, slots), 0);
  assert.equal(attached.size, 0);
});
