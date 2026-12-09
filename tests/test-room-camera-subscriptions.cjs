const test = require('node:test');
const assert = require('node:assert/strict');
const {createSubscriptions} =
  require('../frontend/room-camera-subscriptions.js');

function setup() {
  let active = true;
  const blocked = new Set();

  function publication(kind, source) {
    return {
      kind, source,
      isDesired: false,
      calls: 0,
      setSubscribed(value) {
        this.isDesired = value;
        this.calls++;
      }
    };
  }

  const camera = publication('video','camera');
  const audio = publication('audio','microphone');
  const screen = publication('video','screen_share');

  const tracks = new Map([
    ['camera',camera],
    ['audio',audio],
    ['screen',screen]
  ]);

  const room = {
    remoteParticipants: new Map([
      ['u2',{
        identity:'u2',
        trackPublications:tracks
      }]
    ])
  };

  const slots = [
    {user_id:'u2',camera_enabled:true}
  ];

  const motor = createSubscriptions({
    sdk:{Track:{Source:{Camera:'camera'}}},
    room,
    isBlocked: id => blocked.has(id),
    isActive: () => active
  });

  return {
    motor,camera,audio,screen,slots,blocked,
    tracks,publication,
    deactivate: () => {active = false;}
  };
}

test('authorized camera subscribed', () => {
  const s = setup();
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,true);
  assert.equal(s.audio.isDesired,true);
});

test('hidden panel releases video only', () => {
  const s = setup();
  s.motor.sync(s.slots);
  s.motor.clear();
  assert.equal(s.camera.isDesired,false);
  assert.equal(s.audio.isDesired,true);
});

test('blocked camera unsubscribed', () => {
  const s = setup();
  s.motor.sync(s.slots);
  s.blocked.add('u2');
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,false);
});

test('disabled camera rejected', () => {
  const s = setup();
  s.motor.sync(s.slots);
  s.slots[0].camera_enabled = false;
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,false);
});

test('screen sharing rejected', () => {
  const s = setup();
  s.screen.isDesired = true;
  s.motor.sync(s.slots);
  assert.equal(s.screen.isDesired,false);
});

test('duplicate camera publications rejected', () => {
  const s = setup();
  const extra = s.publication('video','camera');
  s.tracks.set('extra',extra);
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,false);
  assert.equal(extra.isDesired,false);
});

test('unchanged subscription not repeated', () => {
  const s = setup();
  for(let i=0;i<100;i++) s.motor.sync(s.slots);
  assert.equal(s.camera.calls,1);
  assert.equal(s.audio.calls,1);
});

test('inactive room releases camera', () => {
  const s = setup();
  s.motor.sync(s.slots);
  s.deactivate();
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,false);
});

test('disposed motor cannot subscribe again', () => {
  const s = setup();
  s.motor.sync(s.slots);
  s.motor.dispose();
  s.motor.sync(s.slots);
  assert.equal(s.camera.isDesired,false);
  assert.equal(s.audio.isDesired,true);
});
