const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createVideoRegistry
} = require('../frontend/room-camera-video.js');

function setup() {
  const registry = createVideoRegistry({
    makeVideo: () => ({
      setAttribute() {},
      pause() {},
      remove() { this.removed = true; }
    })
  });

  const container = {
    appendChild(video) {
      video.parentNode = this;
    }
  };

  const track = {
    kind: 'video',
    attached: 0,
    detached: 0,
    attach() { this.attached++; },
    detach() { this.detached++; }
  };

  return {registry, container, track};
}

test('video attachment', () => {
  const {registry, container, track} = setup();

  const video = registry.attach('guest', track, container);

  assert.equal(registry.size(), 1);
  assert.equal(video.muted, true);
  assert.equal(video.playsInline, true);
});

test('duplicate attachment reuses video', () => {
  const {registry, container, track} = setup();

  const first = registry.attach('guest', track, container);
  const second = registry.attach('guest', track, container);

  assert.equal(first, second);
  assert.equal(track.attached, 1);
});

test('layout change preserves video', () => {
  const {registry, container, track} = setup();

  const first = registry.attach('guest', track, container);
  const next = {...container};
  const second = registry.attach('guest', track, next);

  assert.equal(first, second);
  assert.equal(track.detached, 0);
  assert.equal(second.parentNode, next);
});

test('departure removes video', () => {
  const {registry, container, track} = setup();

  registry.attach('guest', track, container);
  registry.detach('guest');

  assert.equal(registry.size(), 0);
  assert.equal(track.detached, 1);
});

test('audio attachment rejected', () => {
  const {registry, container} = setup();

  assert.throws(() =>
    registry.attach('guest', {kind:'audio'}, container)
  );
});

test('room exit clears all video', () => {
  const {registry, container, track} = setup();

  registry.attach('guest', track, container);
  registry.clear();

  assert.equal(registry.size(), 0);
  assert.equal(track.detached, 1);
});
