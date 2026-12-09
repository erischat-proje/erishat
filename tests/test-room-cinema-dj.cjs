const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeRoles,
  normalizeMembers
} = require('../frontend/room-cinema-dj.js');

const role = {
  room_id: 'room-a',
  owner_id: 'owner',
  dj_user_id: null,
  is_owner: true,
  is_dj: false,
  can_control: true,
  can_assign_dj: true
};

test('valid owner role', () => {
  assert.equal(
    normalizeRoles(role, 'room-a').can_assign_dj,
    true
  );
});

test('foreign room role rejected', () => {
  assert.throws(() =>
    normalizeRoles(role, 'room-b')
  );
});

test('inconsistent controller privilege rejected', () => {
  assert.throws(() => normalizeRoles({
    ...role,
    is_owner: false,
    is_dj: false
  }, 'room-a'));
});

test('DJ cannot assign another DJ', () => {
  assert.throws(() => normalizeRoles({
    ...role,
    is_owner: false,
    is_dj: true
  }, 'room-a'));
});

test('owner ghost and duplicate candidates excluded', () => {
  const rows = [
    {user_id: 'owner'},
    {user_id: 'ghost', ghost: true},
    {user_id: 'guest', nickname: 'Guest'},
    {user_id: 'guest'}
  ];

  assert.deepEqual(
    normalizeMembers(rows, 'owner'),
    [{id: 'guest', name: 'Guest'}]
  );
});
