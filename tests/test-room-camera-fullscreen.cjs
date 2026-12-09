const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createFullscreen
} = require('../frontend/room-camera-fullscreen.js');

function element(...names) {
  const classes = new Set(names);

  return {
    classList: {
      add: name => classes.add(name),
      remove: name => classes.delete(name),
      contains: name => classes.has(name)
    }
  };
}

function setup() {
  const listeners = new Map();
  const first = element('lc-camera-tile');
  const second = element('lc-camera-tile');
  const children = new Set([first, second]);

  const root = element();

  root.contains = tile => children.has(tile);

  root.ownerDocument = {
    addEventListener: (name, fn) =>
      listeners.set(name, fn),
    removeEventListener: name =>
      listeners.delete(name)
  };

  return {
    root, first, second, children, listeners,
    fullscreen: createFullscreen({root})
  };
}

test('open fullscreen', () => {
  const {root, first, fullscreen} = setup();

  assert.equal(fullscreen.open(first), true);
  assert.equal(
    root.classList.contains('lc-camera-fullscreen'),
    true
  );
});

test('toggle restores normal layout', () => {
  const {root, first, fullscreen} = setup();

  fullscreen.open(first);
  fullscreen.toggle(first);

  assert.equal(fullscreen.current(), null);
  assert.equal(
    root.classList.contains('lc-camera-fullscreen'),
    false
  );
});

test('only one expanded camera', () => {
  const {first, second, fullscreen} = setup();

  fullscreen.open(first);
  fullscreen.open(second);

  assert.equal(fullscreen.current(), second);
  assert.equal(
    first.classList.contains('lc-camera-expanded'),
    false
  );
});

test('departed participant closes fullscreen', () => {
  const {first, children, fullscreen} = setup();

  fullscreen.open(first);
  children.delete(first);
  fullscreen.refresh();

  assert.equal(fullscreen.current(), null);
});

test('external element rejected', () => {
  const {fullscreen} = setup();

  assert.equal(
    fullscreen.open(element('lc-camera-tile')),
    false
  );
});

test('dispose cleans fullscreen and listeners', () => {
  const {first, fullscreen, listeners} = setup();

  fullscreen.open(first);
  fullscreen.dispose();

  assert.equal(fullscreen.current(), null);
  assert.equal(listeners.size, 0);
  assert.equal(fullscreen.open(first), false);
});
