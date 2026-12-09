const test = require('node:test');
const assert = require('node:assert/strict');

const {
  loadYouTubeAPI,
  playerError,
  validViewport,
  createYouTubePlayer
} = require('../frontend/room-cinema-youtube.js');

function fixture() {
  const calls = [];
  let config;

  function element() {
    return {
      style: {},
      isConnected: true,

      appendChild() {},

      remove() {
        calls.push('remove');
      },

      getBoundingClientRect() {
        return {
          width: 320,
          height: 240
        };
      }
    };
  }

  const mount = element();

  const doc = {
    hidden: false,
    createElement: element
  };

  class Player {
    constructor(target, options) {
      config = options;
      calls.push('create');

      queueMicrotask(() => {
        config.events.onReady({
          target: this
        });
      });
    }

    destroy() {
      calls.push('destroy');
    }
  }

  const win = {
    location: {
      protocol: 'https:',
      origin: 'https://www.lidyachat.com'
    },
    YT: {Player}
  };

  return {
    mount, doc, win, calls,
    config: () => config
  };
}

test('existing official API reused', async () => {
  const f = fixture();

  assert.equal(
    await loadYouTubeAPI(f),
    f.win.YT
  );
});

test('official identity errors recognized', () => {
  assert.equal(
    playerError(153),
    'cinema_youtube_identity_required'
  );

  assert.equal(
    playerError(150),
    'cinema_youtube_embedding_denied'
  );
});

test('valid visible viewport', () => {
  const f = fixture();

  assert.equal(
    validViewport(f.mount, f.doc),
    true
  );
});

test('undersized player rejected', () => {
  const f = fixture();

  f.mount.getBoundingClientRect = () => ({
    width: 199,
    height: 240
  });

  assert.throws(
    () => createYouTubePlayer(f),
    /cinema_youtube_viewport_required/
  );
});

test('background player rejected', () => {
  const f = fixture();

  f.doc.hidden = true;

  assert.throws(
    () => createYouTubePlayer(f),
    /cinema_youtube_viewport_required/
  );
});

test('invalid origin rejected', () => {
  const f = fixture();

  f.win.location.protocol = 'file:';
  f.win.location.origin = 'null';

  assert.throws(
    () => createYouTubePlayer(f),
    /cinema_youtube_origin_required/
  );
});

test('official controls and origin preserved', async () => {
  const f = fixture();

  const handle = createYouTubePlayer(f);

  await handle.ready;

  const options = f.config().playerVars;

  assert.equal(options.autoplay, 0);
  assert.equal(options.controls, 1);
  assert.equal(options.playsinline, 1);
  assert.equal(options.fs, 0);

  assert.equal(
    options.origin,
    'https://www.lidyachat.com'
  );

  handle.dispose();
});

test('autoplay block reported', async () => {
  const f = fixture();

  let blocked = 0;

  const handle = createYouTubePlayer({
    ...f,
    onAutoplayBlocked: () => blocked++
  });

  await handle.ready;

  f.config().events.onAutoplayBlocked();

  assert.equal(blocked, 1);

  handle.dispose();
});

test('YouTube player error reported', async () => {
  const f = fixture();

  const errors = [];

  const handle = createYouTubePlayer({
    ...f,
    onError: code => errors.push(code)
  });

  await handle.ready;

  f.config().events.onError({
    data: 153
  });

  assert.deepEqual(errors, [
    'cinema_youtube_identity_required'
  ]);

  handle.dispose();
});

test('player disposal is idempotent', async () => {
  const f = fixture();

  const handle = createYouTubePlayer(f);

  await handle.ready;

  handle.dispose();
  handle.dispose();

  assert.equal(
    f.calls.filter(
      value => value === 'destroy'
    ).length,
    1
  );
});

test('disposed player cannot initialize', async () => {
  const f = fixture();

  const handle = createYouTubePlayer(f);

  handle.dispose();

  await assert.rejects(
    handle.ready,
    /cinema_player_disposed/
  );

  await Promise.resolve();

  assert.equal(
    f.calls.includes('create'),
    false
  );
});

test('failed loader rejects player', async () => {
  const f = fixture();

  const handle = createYouTubePlayer({
    ...f,
    loader: async () => {
      throw new Error('Network unavailable');
    }
  });

  await assert.rejects(
    handle.ready,
    /cinema_youtube_init_failed/
  );

  assert.equal(
    f.calls.includes('create'),
    false
  );
});

test('disposed callbacks ignored', async () => {
  const f = fixture();

  let events = 0;

  const handle = createYouTubePlayer({
    ...f,
    onStateChange: () => events++
  });

  await handle.ready;

  handle.dispose();

  f.config().events.onStateChange({
    data: 1
  });

  assert.equal(events, 0);
});
