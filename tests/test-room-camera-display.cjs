const test = require('node:test');
const assert = require('node:assert/strict');
const {EventEmitter} = require('node:events');
const {createDisplay} =
  require('../frontend/room-camera-display.js');

function setup() {
  const room = new EventEmitter();
  const calls = [];
  let active = true;
  let combined;

  const slots = [
    {user_id:'u1',camera_enabled:true},
    {user_id:'u2',camera_enabled:true}
  ];

  const motor = name => ({
    sync(room, slots) {
      calls.push([name,slots.map(s => s.user_id)]);
    },
    clear() {calls.push(name+'-clear');},
    dispose() {calls.push(name+'-dispose');}
  });

  const modules = {
    LidyaCameraSubscriptions: {
      createSubscriptions: () => ({
        sync() {},
        clear() {},
        dispose() {}
      })
    },
    LidyaCameraVideo: {
      createVideoRegistry: () => ({clear() {}})
    },
    LidyaCameraPreview: {
      createPreview: () => motor('local')
    },
    LidyaCameraRemote: {
      createRemote: () => motor('remote')
    },
    LidyaCameraEvents: {
      createEvents({remote}) {
        combined = remote;
        return {
          refresh: () => remote.sync(room,slots),
          dispose: () => remote.dispose()
        };
      }
    }
  };

  const display = createDisplay({
    modules,room,userId:'u1',
    sdk:{RoomEvent:{
      LocalTrackPublished:'published',
      LocalTrackUnpublished:'unpublished'
    }},
    getSlots: () => slots,
    getContainer: () => ({}),
    isActive: () => active
  });

  return {
    display,room,calls,combined,
    deactivate: () => {active = false;}
  };
}

test('local and remote identities separated', () => {
  const s = setup();
  s.display.refresh();

  assert.deepEqual(s.calls,[
    ['local',['u1','u2']],
    ['remote',['u2']]
  ]);
});

test('local publication refreshes display', () => {
  const s = setup();
  s.room.emit('published');
  assert.equal(s.calls.length,2);
});

test('local unpublication refreshes display', () => {
  const s = setup();
  s.room.emit('unpublished');
  assert.equal(s.calls.length,2);
});

test('connection cleanup clears both displays', () => {
  const s = setup();
  s.combined.clear();
  assert.deepEqual(s.calls,[
    'local-clear','remote-clear'
  ]);
});

test('inactive session rejects refresh', () => {
  const s = setup();
  s.deactivate();
  s.display.refresh();
  assert.equal(s.calls.length,0);
});

test('dispose removes all local listeners', () => {
  const s = setup();
  s.display.dispose();
  assert.equal(s.room.listenerCount('published'),0);
  assert.equal(s.room.listenerCount('unpublished'),0);
  assert.deepEqual(s.calls,[
    'local-dispose','remote-dispose'
  ]);
});

test('disposed display cannot restart', () => {
  const s = setup();
  s.display.dispose();
  s.calls.length = 0;
  s.display.refresh();
  s.room.emit('published');
  assert.equal(s.calls.length,0);
});

test('connection loss clears subscriptions and video',()=>{
  const {createEvents} =
    require('../frontend/room-camera-events.js');

  const room = new EventEmitter();
  const calls = [];

  const events = createEvents({
    sdk:{RoomEvent:{
      Reconnecting:'reconnecting',
      Reconnected:'reconnected',
      Disconnected:'disconnected'
    }},
    room,
    getSlots:()=>[],
    remote:{
      sync(){},
      offline(){calls.push('offline');},
      clear(){calls.push('clear');},
      dispose(){}
    }
  });

  room.emit('reconnecting');
  room.emit('disconnected');

  assert.deepEqual(calls,[
    'offline','clear','offline','clear'
  ]);

  events.dispose();
});
