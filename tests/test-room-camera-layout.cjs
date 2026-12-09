const test = require('node:test');
const assert = require('node:assert/strict');

const {
  layoutSize,
  normalizeSlots,
  buildLayout
} = require('../frontend/room-camera-layout.js');

function slots(count) {
  return Array.from({length: count}, (_, i) => ({
    slot_number: i,
    user_id: 'user-' + i,
    camera_enabled: true
  }));
}

test('automatic layout sizes', () => {
  assert.deepEqual(
    [0,1,2,3,4,5,6].map(layoutSize),
    [1,1,2,4,4,6,6]
  );
});

test('maximum six participants', () => {
  assert.throws(() => buildLayout(slots(7)));
});

test('host always first', () => {
  const result = buildLayout(slots(6).reverse());
  assert.equal(result.slots[0].is_host, true);
});

test('duplicate user rejected', () => {
  const rows = slots(2);
  rows[1].user_id = rows[0].user_id;
  assert.throws(() => normalizeSlots(rows));
});

test('duplicate slot rejected', () => {
  const rows = slots(2);
  rows[1].slot_number = 0;
  assert.throws(() => normalizeSlots(rows));
});

test('host required', () => {
  assert.throws(() => buildLayout(slots(3).slice(1)));
});

test('three participants use four cells', () => {
  const result = buildLayout(slots(3));
  assert.equal(result.size, 4);
  assert.equal(result.slots[3], null);
});

test('automatic shrinking', () => {
  assert.deepEqual(
    [6,5,4,3,2,1].map(n => buildLayout(slots(n)).size),
    [6,6,4,4,2,1]
  );
});

test('camera off preserves participant', () => {
  const rows = slots(2);
  rows[1].camera_enabled = false;

  const result = buildLayout(rows);

  assert.equal(result.size, 2);
  assert.equal(result.slots[1].camera_enabled, false);
});


const {
  buildBroadcastLayout
} = require('../frontend/room-camera-layout.js');

test('broadcast only uses active cameras',()=>{
  for(let count=1;count<=6;count++){
    const model=buildBroadcastLayout(slots(count));
    assert.equal(model.size,count);
    assert.equal(model.slots.length,count);
    assert.ok(model.slots.every(Boolean));
  }
});

test('reserved guest does not split screen',()=>{
  const rows=slots(2);
  rows[1].camera_enabled=false;

  const model=buildBroadcastLayout(rows);

  assert.equal(model.size,1);
  assert.equal(model.slots[0].user_id,'user-0');
});

test('closed camera shrinks broadcast',()=>{
  const rows=slots(6);
  rows[3].camera_enabled=false;

  assert.equal(
    buildBroadcastLayout(rows).size,5
  );
});

test('active guest remains when host camera closes',()=>{
  const rows=slots(2);
  rows[0].camera_enabled=false;

  const model=buildBroadcastLayout(rows);

  assert.equal(model.size,1);
  assert.equal(model.slots[0].user_id,'user-1');
});

test('no active camera produces no empty tiles',()=>{
  const rows=slots(2);
  rows.forEach(row=>row.camera_enabled=false);

  const model=buildBroadcastLayout(rows);

  assert.equal(model.size,0);
  assert.deepEqual(model.slots,[]);
});
