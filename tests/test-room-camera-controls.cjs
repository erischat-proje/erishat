const test = require('node:test');
const assert = require('node:assert/strict');
const {createControls} =
  require('../frontend/room-camera-controls.js');

function setup(overrides = {}) {
  function element() {
    return {
      children: [],
      append(...items) {
        this.children.push(...items);
      },
      appendChild(item) {
        this.children.push(item);
      },
      replaceChildren() {
        this.children = [];
      },
      setAttribute() {}
    };
  }

  const root = element();
  root.ownerDocument = {createElement: element};

  const calls = [];

  const state = {
    enabled: true,
    mode: 'camera',
    canManage: false,
    hasSlot: false,
    canRequest: true,
    camera: false,
    ...overrides
  };

  const actions = Object.fromEntries([
    'setMode', 'start', 'stop',
    'switchCamera', 'leave',
    'reserveHost', 'startHost', 'joinRequest'
  ].map(name => [
    name, async (...args) => calls.push([name, ...args])
  ]));

  const controls = createControls({
    root, actions,
    translate: key => key,
    getState: () => state
  });

  controls.render();

  const find = label => root.children.find(
    button => button.children[0].textContent === label
  );

  return {root, controls, state, calls, find};
}

test('guest cannot change room mode', () => {
  const {find} = setup();
  assert.equal(find('Sesli oda'), undefined);
});

test('owner can change room mode', async () => {
  const {find, calls} = setup({canManage: true});

  await find('Sesli oda').onclick();

  assert.deepEqual(calls, [['setMode', 'voice']]);
});

test('guest without slot cannot open camera', () => {
  const {find} = setup();

  assert.equal(find('Kamera aç'), undefined);
  assert.ok(find('Kamera isteği gönder'));
});

test('disabled requests cannot be submitted', async () => {
  const {find, calls} = setup({canRequest: false});

  await find('Kamera isteği gönder').onclick();

  assert.equal(calls.length, 0);
});

test('explicit host action starts broadcast', async () => {
  const {find, calls} = setup({canManage: true});

  await find('Kamera aç').onclick();

  assert.deepEqual(calls, [['startHost']]);
});

test('reserved guest can explicitly start camera', async () => {
  const {find, calls} = setup({hasSlot: true});

  await find('Kamera aç').onclick();

  assert.deepEqual(calls, [['start']]);
});

test('stale button cannot execute action', async () => {
  const {find, controls, calls} = setup();

  const old = find('Kamera isteği gönder');

  controls.render();

  await old.onclick();

  assert.equal(calls.length, 0);
});

test('disabled feature hides controls', () => {
  const {root} = setup({enabled: false});

  assert.equal(root.hidden, true);
  assert.equal(root.children.length, 0);
});


test('pending join request disables duplicate submission',async()=>{
  const {find,calls}=setup({
    joinPending:true
  });

  const button=find('İstek bekliyor');

  assert.ok(button);
  assert.equal(button.disabled,true);

  await button.onclick();

  assert.equal(calls.length,0);
});
