'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(
  'frontend/home-my-room-v3.js', 'utf8'
);

const couple = {
  id: 'couple_a',
  name: 'Çift odası',
  role: 'owner',
  is_owner: true,
  room_type: 'couple',
  couple_id: 'house_a'
};

const personal = {
  id: 'room_a',
  name: 'Normal odam',
  role: 'owner',
  is_owner: true,
  room_type: 'personal',
  couple_id: null
};

async function check(name, rows, expected) {
  let click;
  const opened = [];

  const button = {
    hidden: true,
    addEventListener(type, fn) {
      if (type === 'click') click = fn;
    }
  };

  const window = {
    ErisPlatform: {
      api: async path => {
        assert.equal(path, '/rooms/me/rooms');
        return rows;
      }
    },
    addEventListener() {},
    toast() {},
    openRoom(id) {
      opened.push(id);
    }
  };

  const document = {
    getElementById: () => button,
    addEventListener() {}
  };

  vm.runInNewContext(source, {
    window, document, console
  });

  await new Promise(resolve => setImmediate(resolve));

  assert.equal(button.hidden, !expected);

  await click();

  assert.deepEqual(
    opened,
    expected ? [expected] : []
  );

  console.log('PASS:', name);
}

(async () => {
  await check('Couple only', [couple], null);

  await check('Personal only', [personal], 'room_a');

  await check(
    'Couple first',
    [couple, personal],
    'room_a'
  );

  await check(
    'Personal first',
    [personal, couple],
    'room_a'
  );

  await check('No rooms', [], null);

  await check('Moderator only', [{
    ...personal,
    role: 'moderator',
    is_owner: false
  }], null);

  await check('Legacy couple', [{
    ...couple,
    room_type: undefined
  }], null);

  await check('Legacy personal', [{
    ...personal,
    room_type: undefined
  }], 'room_a');

  await check('Historical couple', [{
    ...couple,
    couple_id: null,
    room_type: undefined
  }], null);

  await check('Unknown type', [{
    ...personal,
    room_type: 'unknown'
  }], null);

  console.log('=== HOME MY ROOM: 10/10 PASS ===');
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
