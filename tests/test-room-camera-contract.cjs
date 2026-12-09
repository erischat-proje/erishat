const test = require('node:test');
const assert = require('node:assert/strict');

const layout =
  require('../frontend/room-camera-layout.js');

const {normalizeState} =
  require('../frontend/room-camera-contract.js');

function state(overrides = {}) {
  return {
    enabled: true,
    room_id: 'r1',
    mode: 'camera',
    max_cameras: 6,
    max_guests: 5,
    can_manage: true,
    requests_enabled: true,
    slots: [{
      slot_number: 0,
      user_id: 'owner',
      is_host: true,
      camera_enabled: false
    }],
    requests: [],
    layout: 1,
    available_slots: 5,
    host_reserved: true,
    ...overrides
  };
}

const normalize = raw =>
  normalizeState(raw, 'r1', layout);

test('valid camera state accepted', () => {
  const result = normalize(state());

  assert.equal(result.enabled, true);
  assert.equal(result.mode, 'camera');
  assert.equal(result.slots.length, 1);
  assert.equal(result.canRequest, true);
});

test('disabled feature hides camera system', () => {
  const result = normalize({
    enabled: false,
    mode: 'voice'
  });

  assert.equal(result.enabled, false);
  assert.equal(result.slots.length, 0);
});

test('wrong room rejected', () => {
  assert.equal(
    normalize(state({room_id: 'r2'})), null
  );
});

test('invalid capacity rejected', () => {
  assert.equal(
    normalize(state({max_cameras: 7})), null
  );
});

test('inconsistent layout rejected', () => {
  assert.equal(
    normalize(state({layout: 6})), null
  );
});

test('incorrect host reservation rejected', () => {
  assert.equal(
    normalize(state({host_reserved: false})), null
  );
});

test('incorrect available slots rejected', () => {
  assert.equal(
    normalize(state({available_slots: 6})), null
  );
});

test('excessive requests rejected', () => {
  assert.equal(normalize(state({
    requests: Array(31).fill({})
  })), null);
});

test('disabled join requests respected', () => {
  const result = normalize(state({
    requests_enabled: false
  }));

  assert.equal(result.canRequest, false);
});

test('voice mode clears camera information', () => {
  const result = normalize(state({mode: 'voice'}));

  assert.equal(result.slots.length, 0);
  assert.equal(result.requests.length, 0);
  assert.equal(result.canRequest, false);
});
