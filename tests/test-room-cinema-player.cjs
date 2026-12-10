const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeState,
  createStateGate,
  createCinemaAPI,
  createPlayerAdapter
} = require('../frontend/room-cinema-player.js');

const roomId = 'cinema-room';
const epoch = 'cinema-test-epoch-001';

function state(fields = {}) {
  return {
    room_id: roomId,
    activation_epoch: epoch,
    revision: 1,
    server_now: 1000,
    video_id: 'abcdefghijk',
    duration_seconds: 300,
    position: 30,
    playing: true,
    ended: false,
    ...fields
  };
}

function mockPlayer() {
  const calls = [];
  const player = {};

  for (const name of [
    'loadVideoById', 'cueVideoById',
    'playVideo', 'pauseVideo',
    'seekTo', 'stopVideo', 'destroy'
  ]) {
    player[name] = (...args) =>
      calls.push([name, ...args]);
  }

  return {player, calls};
}

test('valid server state', () => {
  assert.equal(
    normalizeState(state(), roomId).position,
    30
  );
});

test('foreign room rejected', () => {
  assert.throws(() => normalizeState(
    state({room_id: 'foreign-room'}), roomId
  ));
});

test('invalid state rejected', () => {
  for (const fields of [
    {revision: true},
    {revision: -1},
    {position: NaN},
    {position: 301},
    {video_id: 'https://example.com'},
    {playing: 'true'},
    {duration_seconds: 0},
    {ended: true}
  ]) {
    assert.throws(() => normalizeState(
      state(fields), roomId
    ));
  }
});

test('older revision rejected', () => {
  const gate = createStateGate({roomId});

  assert.equal(
    gate.accept(state({revision: 3})), true
  );

  assert.equal(
    gate.accept(state({revision: 2})), false
  );
});

test('older snapshot rejected', () => {
  const gate = createStateGate({roomId});

  gate.accept(state());

  assert.equal(
    gate.accept(state({server_now: 999})),
    false
  );
});

test('epoch change requires explicit permission', () => {
  const gate = createStateGate({roomId});

  gate.accept(state());

  const next = state({
    activation_epoch: 'cinema-test-epoch-002'
  });

  assert.equal(gate.accept(next), false);

  assert.equal(
    gate.accept(next, {
      allowEpochChange: true
    }),
    true
  );
});

test('monotonic elapsed time', () => {
  let now = 1000;

  const gate = createStateGate({
    roomId, clock: () => now
  });

  gate.accept(state());
  now += 5000;

  assert.equal(gate.current().position, 35);
});

test('paused position remains unchanged', () => {
  let now = 1000;

  const gate = createStateGate({
    roomId, clock: () => now
  });

  gate.accept(state({playing: false}));
  now += 5000;

  assert.equal(gate.current().position, 30);
});

test('video end clamps position', () => {
  let now = 1000;

  const gate = createStateGate({
    roomId, clock: () => now
  });

  gate.accept(state({position: 299}));
  now += 5000;

  assert.equal(gate.current().position, 300);
  assert.equal(gate.current().playing, false);
  assert.equal(gate.current().ended, true);
});

test('no automatic playback without consent', () => {
  const {player, calls} = mockPlayer();

  const adapter = createPlayerAdapter({
    player, roomId, isVisible: () => true
  });

  adapter.apply(state());

  assert.equal(calls[0][0], 'cueVideoById');

  assert.equal(
    calls.some(c => c[0] === 'playVideo'),
    false
  );
});

test('explicit visible join enables playback', () => {
  const {player, calls} = mockPlayer();

  const adapter = createPlayerAdapter({
    player, roomId, isVisible: () => true
  });

  adapter.joinPlayback(state());

  assert.equal(
    calls[0][0], 'loadVideoById'
  );
});

test('hidden player never starts', () => {
  const {player, calls} = mockPlayer();

  const adapter = createPlayerAdapter({
    player, roomId, isVisible: () => false
  });

  assert.equal(
    adapter.joinPlayback(state()), false
  );

  adapter.apply(state());

  assert.equal(
    calls.some(c => c[0] === 'loadVideoById'),
    false
  );
});

test('duplicate revision does not interrupt player', () => {
  const {player, calls} = mockPlayer();

  const adapter = createPlayerAdapter({
    player, roomId, isVisible: () => true
  });

  adapter.joinPlayback(state());

  assert.equal(
    adapter.apply(state({server_now: 1001})),
    false
  );

  assert.equal(calls.length, 1);
});

test('dispose is idempotent', () => {
  const {player, calls} = mockPlayer();

  const adapter = createPlayerAdapter({
    player, roomId
  });

  adapter.dispose();
  adapter.dispose();

  assert.deepEqual(calls, [['destroy']]);

  assert.equal(adapter.apply(state()), false);
});

test('command carries server revision and epoch', async () => {
  const calls = [];

  const api = createCinemaAPI({
    roomId,
    api: async (path, options) => {
      calls.push([path, options]);
      return {ok: true};
    }
  });

  await api.command(
    'seek', state(), {position: 120}
  );

  assert.equal(
    calls[0][0],
    '/rooms/cinema-room/cinema/playback'
  );

  assert.deepEqual(
    JSON.parse(calls[0][1].body),
    {
      action: 'seek',
      expected_epoch: epoch,
      expected_revision: 1,
      position: 120
    }
  );
});

test('client supplied duration rejected', () => {
  const api = createCinemaAPI({
    roomId, api: async () => ({})
  });

  assert.throws(() => api.command(
    'load', state(), {
      video_id: 'ABCDEFGHIJK',
      duration_seconds: 500
    }
  ));
});

test('disposed API rejects requests', async () => {
  const api = createCinemaAPI({
    roomId, api: async () => ({})
  });

  api.dispose();

  await assert.rejects(
    api.playback(), /cinema_disposed/
  );
});

test('Prepared video revision does not start playback',()=>{
  const {player,calls}=mockPlayer();

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.apply(state());

  adapter.apply(state({
    revision:2,
    position:120
  }));

  assert.deepEqual(
    calls.map(c=>c[0]),
    ['cueVideoById','cueVideoById']
  );

  adapter.dispose();
});

test('Paused seek before consent remains cued',()=>{
  const {player,calls}=mockPlayer();

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.apply(state({playing:false}));

  adapter.apply(state({
    revision:2,
    playing:false,
    position:150
  }));

  assert.equal(
    calls.at(-1)[1].startSeconds,150
  );

  assert.equal(
    calls.some(c=>[
      'playVideo','seekTo','loadVideoById'
    ].includes(c[0])),
    false
  );

  adapter.dispose();
});

test('Paused shared video never resumes on seek',()=>{
  const {player,calls}=mockPlayer();

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());

  calls.length=0;

  adapter.apply(state({
    revision:2,
    position:120,
    playing:false
  }));

  assert.deepEqual(
    calls.map(c=>c[0]),
    ['pauseVideo','cueVideoById']
  );

  adapter.dispose();
});

test('Manual resync uses latest shared position',()=>{
  const {player,calls}=mockPlayer();

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());

  calls.length=0;

  adapter.joinPlayback(state({
    position:145,
    server_now:1115
  }));

  assert.deepEqual(calls,[
    ['seekTo',145,true],
    ['playVideo']
  ]);

  adapter.dispose();
});

test('Periodic same revision does not force local seek',()=>{
  const {player,calls}=mockPlayer();

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());

  for(let i=1;i<=20;i++){
    adapter.apply(state({
      position:30+i,
      server_now:1000+i
    }));
  }

  assert.equal(calls.length,1);

  adapter.dispose();
});

test('Shared drift correction seeks to server position',()=>{
  const {player,calls}=mockPlayer();

  player.getCurrentTime=()=>30;
  player.getPlayerState=()=>1;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());
  calls.length=0;

  adapter.reconcile(state({
    position:90,
    server_now:1060
  }));

  assert.deepEqual(calls,[
    ['seekTo',90,true]
  ]);

  adapter.dispose();
});

test('Shared synchronized player is not interrupted',()=>{
  const {player,calls}=mockPlayer();

  player.getCurrentTime=()=>89;
  player.getPlayerState=()=>1;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());
  calls.length=0;

  adapter.reconcile(state({
    position:90,
    server_now:1060
  }));

  assert.deepEqual(calls,[]);
  adapter.dispose();
});

test('Shared buffering player is not repeatedly seeked',()=>{
  const {player,calls}=mockPlayer();

  player.getCurrentTime=()=>30;
  player.getPlayerState=()=>3;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());
  calls.length=0;

  adapter.reconcile(state({
    position:90,
    server_now:1060
  }));

  assert.deepEqual(calls,[]);
  adapter.dispose();
});

test('Shared reconciliation restores paused local player',()=>{
  const {player,calls}=mockPlayer();

  player.getCurrentTime=()=>30;
  player.getPlayerState=()=>2;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());
  calls.length=0;

  adapter.reconcile(state({
    position:90,
    server_now:1060
  }));

  assert.deepEqual(calls,[
    ['seekTo',90,true],
    ['playVideo']
  ]);

  adapter.dispose();
});

test('Shared reconciliation stops at video end',()=>{
  const {player,calls}=mockPlayer();

  player.getCurrentTime=()=>299;
  player.getPlayerState=()=>1;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>true
  });

  adapter.joinPlayback(state());
  calls.length=0;

  adapter.reconcile(state({
    position:300,
    playing:false,
    ended:true,
    server_now:1270
  }));

  assert.deepEqual(calls,[['pauseVideo']]);

  adapter.dispose();
});

test('Shared hidden player cannot reconcile',()=>{
  const {player,calls}=mockPlayer();

  let visible=true;

  player.getCurrentTime=()=>30;
  player.getPlayerState=()=>2;

  const adapter=createPlayerAdapter({
    player,roomId,isVisible:()=>visible
  });

  adapter.joinPlayback(state());
  calls.length=0;
  visible=false;

  adapter.reconcile(state({
    position:90,
    server_now:1060
  }));

  assert.deepEqual(calls,[]);
  adapter.dispose();
});
