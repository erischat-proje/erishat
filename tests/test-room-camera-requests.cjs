const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createRequests
} = require('../frontend/room-camera-requests.js');

function setup() {
  const calls = [];

  const api = {
    async decide(id, accept) {
      calls.push({id, accept});
    }
  };

  const requests = createRequests({
    api, userId: 'guest'
  });

  const row = {
    id: 'request1',
    kind: 'invite',
    status: 'pending',
    recipient_id: 'guest',
    expires_at: new Date(Date.now() + 60000).toISOString()
  };

  requests.update([row]);

  return {requests, row, calls, api};
}

test('accept invitation', async () => {
  const {requests, calls} = setup();

  assert.equal(
    await requests.decide('request1', true), true
  );

  assert.equal(calls[0].accept, true);
  assert.equal(requests.incoming().length, 0);
});

test('reject invitation', async () => {
  const {requests, calls} = setup();

  await requests.decide('request1', false);

  assert.equal(calls[0].accept, false);
});

test('expired invitation hidden', () => {
  const {requests, row} = setup();

  row.expires_at = new Date(Date.now() - 1000).toISOString();

  assert.equal(requests.update([row]).length, 0);
});

test('other user invitation rejected', () => {
  const {requests, row} = setup();

  row.recipient_id = 'other';

  assert.equal(requests.update([row]).length, 0);
});

test('duplicate decision prevented', async () => {
  const {requests, calls} = setup();

  const first = requests.decide('request1', true);
  const second = requests.decide('request1', true);

  assert.equal(await first, true);
  assert.equal(await second, false);
  assert.equal(calls.length, 1);
});

test('unknown request rejected', async () => {
  const {requests, calls} = setup();

  assert.equal(
    await requests.decide('unknown', true), false
  );

  assert.equal(calls.length, 0);
});

test('disposed requests cannot be accepted', async () => {
  const {requests, calls} = setup();

  requests.dispose();

  assert.equal(
    await requests.decide('request1', true), false
  );

  assert.equal(calls.length, 0);
});
