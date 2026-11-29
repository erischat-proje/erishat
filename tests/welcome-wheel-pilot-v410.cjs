'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(
  'frontend/welcome-wheel-live.js',
  'utf8'
);

const start = source.indexOf(
  'async function wheelMode(){'
);

const end = source.indexOf(
  'async function open(){', start
);

assert(start >= 0 && end > start);

async function mode({
  paid = {},
  legacy = {},
  owned = 0,
  pending = false
} = {}) {

  return vm.runInNewContext(
    source.slice(start, end) + '\nwheelMode()',
    {
      readPaidPending: () => pending,

      api: async path => {
        if(path === '/welcome-wheel/paid/status')
          return paid;

        if(path === '/welcome-wheel/status')
          return legacy;

        if(path === '/welcome-wheel/paid/collections')
          return {owned_count: owned};

        throw Error('Unexpected endpoint');
      }
    }
  );
}

test('pilot sees wheel before rotation', async () => {
  assert.equal(await mode({
    paid: {available:false,pilot_access:true}
  }), 'paid');
});

test('pilot sees active paid wheel', async () => {
  assert.equal(await mode({
    paid: {available:true}
  }), 'paid');
});

test('non pilot cannot see wheel', async () => {
  assert.equal(await mode({
    paid: {available:false,reason:'pilot_only'},
    legacy: {available:false,paid_only:true}
  }), 'off');
});

test('disabled sales hide empty collections', async () => {
  assert.equal(await mode({
    paid: {available:false,reason:'disabled'}
  }), 'off');
});

test('existing owners retain collection access', async () => {
  assert.equal(await mode({
    owned: 1
  }), 'paid');
});

test('pending payment remains recoverable', async () => {
  assert.equal(await mode({
    paid: {
      available:false,
      account_public_id:'9900000001'
    },
    pending:true
  }), 'paid');
});

test('legacy flag alone cannot expose paid wheel', async () => {
  assert.equal(await mode({
    legacy: {paid_only:true,available:false}
  }), 'off');
});

test('original legacy compatibility preserved', async () => {
  assert.equal(await mode({
    legacy: {available:true}
  }), 'legacy');
});
