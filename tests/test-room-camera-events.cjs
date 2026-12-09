const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');

const {
  createEvents
} = require('../frontend/room-camera-events.js');

const tick = () => Promise.resolve();

function setup() {
  const room = new EventEmitter();
  const calls = [];

  const names = [
    'TrackSubscribed', 'TrackUnsubscribed',
    'TrackMuted', 'TrackUnmuted',
    'TrackUnpublished', 'ParticipantConnected',
    'ParticipantDisconnected', 'Reconnecting',
    'Reconnected', 'Disconnected'
  ];

  let active = true;

  const events = createEvents({
    sdk: {
      RoomEvent: Object.fromEntries(
        names.map(name => [name, name])
      )
    },
    room,
    getSlots: () => [],
    isActive: () => active,
    remote: {
      sync() {
        calls.push('sync');
        return 1;
      },
      clear() {
        calls.push('clear');
      },
      dispose() {
        calls.push('dispose');
      }
    }
  });

  return {
    room, calls, events, names,
    deactivate: () => {active = false;}
  };
}

test('new camera refreshes display', async () => {
  const {room, calls} = setup();

  room.emit('TrackSubscribed');
  await tick();

  assert.deepEqual(calls, ['sync']);
});

test('duplicate events combined', async () => {
  const {room, calls} = setup();

  room.emit('TrackSubscribed');
  room.emit('TrackUnmuted');
  await tick();

  assert.deepEqual(calls, ['sync']);
});

test('removed camera cleared immediately', async () => {
  const {room, calls} = setup();

  room.emit('TrackUnsubscribed');

  assert.deepEqual(calls, ['clear']);

  await tick();

  assert.deepEqual(calls, ['clear', 'sync']);
});

test('reconnecting prevents video refresh', async () => {
  const {room, calls} = setup();

  room.emit('Reconnecting');
  room.emit('TrackSubscribed');
  await tick();

  assert.deepEqual(calls, ['clear']);
});

test('reconnected refreshes authorized video', async () => {
  const {room, calls} = setup();

  room.emit('Reconnecting');
  room.emit('Reconnected');
  await tick();

  assert.deepEqual(calls, ['clear', 'sync']);
});

test('inactive room cannot refresh video', () => {
  const {events, calls, deactivate} = setup();

  deactivate();

  assert.equal(events.refresh(), 0);
  assert.deepEqual(calls, ['clear']);
});

test('dispose removes all event listeners', async () => {
  const {room, events, calls, names} = setup();

  room.emit('TrackSubscribed');
  events.dispose();

  await tick();

  for (const name of names) {
    assert.equal(room.listenerCount(name), 0);
  }

  assert.deepEqual(calls, ['dispose']);
});
