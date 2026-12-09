const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createCinemaView
} = require('../frontend/room-cinema-view.js');

function fixture(autoWatch = false) {
  const calls = [];
  const statuses = [];

  let hooks;
  let playerOptions;
  let active = true;
  let visible = true;

  let current = {
    room_id: 'canonical-room',
    activation_epoch: 'cinema-test-epoch-001',
    revision: 1,
    server_now: 1000,
    video_id: 'abcdefghijk',
    duration_seconds: 300,
    position: 30,
    playing: true,
    ended: false
  };

  const win = new EventTarget();
  const doc = new EventTarget();

  doc.hidden = false;

  const mount = {
    isConnected: true,

    getBoundingClientRect() {
      return {
        width: 320,
        height: 240
      };
    }
  };

  const player = {};

  for (const name of [
    'loadVideoById',
    'cueVideoById',
    'playVideo',
    'pauseVideo',
    'seekTo',
    'stopVideo',
    'destroy'
  ]) {
    player[name] = (...args) =>
      calls.push([name, ...args]);
  }

  let resolvePlayer;

  const playerReady = new Promise(resolve => {
    resolvePlayer = resolve;
  });

  const session = {
    current: () => current,

    refresh: async () => current,

    async command(action, fields) {
      calls.push([
        'command', action, fields
      ]);

      return current;
    }
  };

  const bridge = {
    open(options) {
      hooks = options;

      return {
        session,
        ready: Promise.resolve(current),

        close() {
          calls.push(['session-close']);
        }
      };
    }
  };

  const view = createCinemaView({
    roomId: 'public-room',
    bridge, mount, win, doc,
    autoWatch,

    isActive: () => active,
    isVisible: () => visible,

    onStatus: value =>
      statuses.push(value),

    createPlayer(options) {
      playerOptions = options;

      calls.push(['player-create']);

      return {
        ready: playerReady,

        dispose() {
          player.destroy();
        }
      };
    }
  });

  return {
    view, win, doc, calls, statuses,

    options: () => playerOptions,

    complete() {
      resolvePlayer(player);
    },

    async prepare() {
      const task = view.prepare();

      resolvePlayer(player);

      return task;
    },

    update(fields) {
      current = {
        ...current, ...fields
      };

      hooks.onState(current);
    },

    revoke() {
      current = null;
      hooks.onState(null);
    },

    deactivate() {
      active = false;
    },

    hide() {
      visible = false;
      doc.dispatchEvent(
        new Event('visibilitychange')
      );
    }
  };
}

test('no player before explicit preparation', () => {
  const f = fixture();

  assert.deepEqual(f.calls, []);

  f.view.dispose();
});

test('prepare cues video without autoplay', async () => {
  const f = fixture();

  assert.equal(await f.prepare(), true);

  assert.equal(
    f.calls[1][0], 'cueVideoById'
  );

  assert.equal(
    f.calls.some(c => c[0] === 'playVideo'),
    false
  );

  f.view.dispose();
});

test('join applies latest room position', async () => {
  const f = fixture();

  await f.prepare();

  f.update({
    revision: 2,
    position: 90
  });

  assert.equal(f.view.join(), true);

  assert.ok(f.calls.some(
    c => c[0] === 'seekTo' && c[1] === 90
  ));

  assert.ok(f.calls.some(
    c => c[0] === 'playVideo'
  ));

  f.view.dispose();
});

test('server pause applied to player', async () => {
  const f = fixture();

  await f.prepare();
  f.view.join();

  f.update({
    revision: 2,
    playing: false
  });

  assert.ok(f.calls.some(
    c => c[0] === 'pauseVideo'
  ));

  f.view.dispose();
});

test('revoked access destroys player', async () => {
  const f = fixture();

  await f.prepare();
  f.revoke();

  assert.equal(
    f.calls.at(-1)[0], 'destroy'
  );

  assert.equal(f.view.join(), false);

  f.view.dispose();
});

test('background closes player', async () => {
  const f = fixture();

  await f.prepare();

  f.doc.hidden = true;

  f.doc.dispatchEvent(
    new Event('visibilitychange')
  );

  assert.equal(
    f.calls.at(-1)[0], 'destroy'
  );

  assert.equal(f.view.join(), false);

  f.view.dispose();
});

test('hidden viewport closes player', async () => {
  const f = fixture();

  await f.prepare();
  f.hide();

  assert.equal(
    f.calls.at(-1)[0], 'destroy'
  );

  f.view.dispose();
});

test('late player ready ignored after room close', async () => {
  const f = fixture();

  const pending = f.view.prepare();

  f.win.dispatchEvent(
    new Event('erischat:room-closed')
  );

  f.complete();

  assert.equal(await pending, false);

  assert.equal(
    f.calls.some(c => c[0] === 'cueVideoById'),
    false
  );
});

test('room replacement closes player and session', async () => {
  const f = fixture();

  await f.prepare();

  f.win.dispatchEvent(
    new Event('erischat:room-opened')
  );

  assert.ok(f.calls.some(
    c => c[0] === 'destroy'
  ));

  assert.ok(f.calls.some(
    c => c[0] === 'session-close'
  ));

  assert.equal(f.view.current(), null);
});

test('autoplay blocked keeps shared state unchanged', async () => {
  const f = fixture();

  await f.prepare();

  f.options().onAutoplayBlocked();

  assert.equal(
    f.statuses.at(-1),
    'cinema_tap_to_play'
  );

  assert.equal(
    f.calls.some(c => c[0] === 'command'),
    false
  );

  f.view.dispose();
});

test('player error closes only local player', async () => {
  const f = fixture();

  await f.prepare();

  f.options().onError(
    'cinema_youtube_identity_required'
  );

  assert.equal(
    f.calls.at(-1)[0], 'destroy'
  );

  assert.equal(
    f.statuses.at(-1),
    'cinema_youtube_identity_required'
  );

  assert.equal(f.view.current().revision, 1);

  f.view.dispose();
});

test('inactive account commands rejected', async () => {
  const f = fixture();

  await f.prepare();
  f.deactivate();

  assert.throws(
    () => f.view.command('pause'),
    /cinema_disposed/
  );

  assert.equal(f.view.join(), false);

  f.view.dispose();
});

test('dispose cleans player exactly once', async () => {
  const f = fixture();

  await f.prepare();

  f.view.dispose();
  f.view.dispose();

  assert.equal(
    f.calls.filter(
      c => c[0] === 'destroy'
    ).length,
    1
  );

  assert.equal(
    f.calls.filter(
      c => c[0] === 'session-close'
    ).length,
    1
  );
});


test('Immediate room closing destroys active player',async()=>{
  const f=fixture();

  await f.prepare();
  f.view.join();

  f.win.dispatchEvent(
    new Event('erischat:room-closing')
  );

  assert.equal(
    f.calls.filter(c=>c[0]==='destroy').length,1
  );

  assert.equal(f.view.current(),null);
  assert.equal(f.view.join(),false);
});

test('Immediate closing rejects late player readiness',async()=>{
  const f=fixture();

  const pending=f.view.prepare();

  f.win.dispatchEvent(
    new Event('erischat:room-closing')
  );

  f.complete();

  assert.equal(await pending,false);

  assert.equal(
    f.calls.some(c=>c[0]==='cueVideoById'),
    false
  );
});


test('Shared guest starts at current server position', async()=>{
  const f=fixture(true);

  const pending=f.view.prepare();

  f.update({
    revision:2,
    duration_seconds:1200,
    position:755
  });

  f.complete();

  assert.equal(await pending,true);

  assert.ok(f.calls.some(c=>
    c[0]==='loadVideoById' &&
    c[1].startSeconds===755
  ));

  assert.equal(f.options().controls,0);

  assert.equal(
    f.statuses.at(-1),
    'cinema_joined'
  );

  f.view.dispose();
});

test('Shared guest follows administrator pause',async()=>{
  const f=fixture(true);

  await f.prepare();

  f.update({
    revision:2,
    playing:false,
    position:90
  });

  assert.ok(f.calls.some(c=>
    c[0]==='pauseVideo'
  ));

  f.update({
    revision:3,
    playing:true,
    position:90
  });

  assert.ok(f.calls.some(c=>
    c[0]==='playVideo'
  ));

  f.view.dispose();
});

test('Shared autoplay stops immediately on room exit',async()=>{
  const f=fixture(true);

  await f.prepare();

  f.win.dispatchEvent(
    new Event('erischat:room-closing')
  );

  assert.equal(f.view.current(),null);

  assert.equal(
    f.calls.filter(c=>c[0]==='destroy').length,
    1
  );
});
