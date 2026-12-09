const test = require('node:test');
const assert = require('node:assert/strict');
const {createPreview} =
  require('../frontend/room-camera-preview.js');

function setup() {
  let attached = false;
  let active = true;

  const track = {
    kind: 'video',
    mediaStreamTrack: {enabled: true}
  };

  const pub = {track, isMuted: false};

  const room = {
    localParticipant: {
      identity: 'u1',
      getTrackPublication: () => pub
    }
  };

  const slots = [
    {user_id: 'u1', camera_enabled: true}
  ];

  const preview = createPreview({
    sdk: {Track: {Source: {Camera: 'camera'}}},
    userId: 'u1',
    getContainer: () => ({}),
    isActive: () => active,
    registry: {
      attach() {attached = true;},
      retain() {},
      clear() {attached = false;}
    }
  });

  return {
    preview, room, slots, track, pub,
    attached: () => attached,
    deactivate: () => {active = false;}
  };
}

test('authorized local camera preview', () => {
  const s = setup();
  assert.equal(s.preview.sync(s.room,s.slots),true);
  assert.equal(s.attached(),true);
});

test('removed slot clears preview', () => {
  const s = setup();
  s.preview.sync(s.room,s.slots);
  assert.equal(s.preview.sync(s.room,[]),false);
  assert.equal(s.attached(),false);
});

test('disabled camera clears preview', () => {
  const s = setup();
  s.preview.sync(s.room,s.slots);
  s.slots[0].camera_enabled = false;
  s.preview.sync(s.room,s.slots);
  assert.equal(s.attached(),false);
});

test('wrong identity rejected', () => {
  const s = setup();
  s.room.localParticipant.identity = 'u2';
  assert.equal(s.preview.sync(s.room,s.slots),false);
});

test('disabled media track rejected', () => {
  const s = setup();
  s.track.mediaStreamTrack.enabled = false;
  assert.equal(s.preview.sync(s.room,s.slots),false);
});

test('audio track rejected', () => {
  const s = setup();
  s.track.kind = 'audio';
  assert.equal(s.preview.sync(s.room,s.slots),false);
});

test('inactive room clears preview', () => {
  const s = setup();
  s.preview.sync(s.room,s.slots);
  s.deactivate();
  s.preview.sync(s.room,s.slots);
  assert.equal(s.attached(),false);
});

test('disposed preview cannot restart', () => {
  const s = setup();
  s.preview.sync(s.room,s.slots);
  s.preview.dispose();
  assert.equal(s.preview.sync(s.room,s.slots),false);
  assert.equal(s.attached(),false);
});

test('muted publication rejected', () => {
  const s = setup();
  s.pub.isMuted = true;
  assert.equal(s.preview.sync(s.room,s.slots),false);
});
