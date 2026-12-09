const test = require('node:test');
const assert = require('node:assert/strict');
const {createView} =
  require('../frontend/room-camera-view.js');

function setup() {
  const local = {camera: false, pending: false};

  const model = {
    enabled: true,
    mode: 'camera',
    canManage: true,
    slots: [{user_id: 'u1'}],
    requests: []
  };

  const noop = () => {};

  const view = createView({
    roomId: 'r1',
    userId: 'u1',
    normalizeState: raw => raw,
    grid: {
      render: () => true,
      clear: noop,
      dispose: noop
    },
    requests: {
      update: noop,
      dispose: noop
    },
    requestPanel: {
      render: noop,
      dispose: noop
    },
    rtc: {
      state: () => local,
      async stop(id) {
        assert.equal(id, 'r1');
        local.camera = false;
        local.pending = false;
      }
    },
    renderControls: noop
  });

  return {view, model, local};
}

test('valid camera panel state', () => {
  const {view, model} = setup();
  assert.equal(view.apply(model), true);
  assert.equal(view.state().hasSlot, true);
  assert.equal(view.state().camera, false);
});

test('removed slot stops camera', () => {
  const {view, model, local} = setup();
  view.apply(model);
  local.camera = true;
  view.apply({...model, slots: []});
  assert.equal(local.camera, false);
});

test('invalid state stops camera', () => {
  const {view, model, local} = setup();
  view.apply(model);
  local.camera = true;
  assert.equal(view.apply(null), false);
  assert.equal(local.camera, false);
});

test('voice mode stops camera', () => {
  const {view, model, local} = setup();
  view.apply(model);
  local.camera = true;
  view.apply({...model, mode: 'voice', slots: []});
  assert.equal(local.camera, false);
});

test('invalid state cancels pending capture', () => {
  const {view, local} = setup();
  local.pending = true;
  view.apply(null);
  assert.equal(local.pending, false);
});

test('dispose prevents stale updates', () => {
  const {view, model, local} = setup();
  view.apply(model);
  local.camera = true;
  view.dispose();
  assert.equal(local.camera, false);
  assert.equal(view.apply(model), false);
  assert.equal(view.slots().length, 0);
});

test('server revocation stops active camera',()=>{
  const {view,model,local} = setup();

  model.slots[0].camera_enabled = true;
  view.apply(model);
  local.camera = true;

  view.apply({
    ...model,
    slots:[{user_id:'u1',camera_enabled:false}]
  });

  assert.equal(local.camera,false);
});

test('authorized camera remains active',()=>{
  const {view,model,local} = setup();

  model.slots[0].camera_enabled = true;
  view.apply(model);
  local.camera = true;

  view.apply(model);

  assert.equal(local.camera,true);
});

test('pending camera grant is not interrupted',()=>{
  const {view,model,local} = setup();

  model.slots[0].camera_enabled = false;
  view.apply(model);
  local.pending = true;

  view.apply(model);

  assert.equal(local.pending,true);
});

test('removed slot cancels pending grant',()=>{
  const {view,model,local} = setup();

  view.apply(model);
  local.pending = true;

  view.apply({...model,slots:[]});

  assert.equal(local.pending,false);
});
