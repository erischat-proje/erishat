const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const {
  translate,
  formatTime
} = require('../frontend/room-cinema-panel.js');

test('Turkish and Azerbaijani panel labels', () => {
  assert.equal(translate('tr', 'title'), 'Sinema');
  assert.equal(translate('az', 'title'), 'Kino');

  assert.equal(
    translate('tr', 'join'),
    'İzlemeye katıl'
  );

  assert.equal(
    translate('az', 'join'),
    'İzləməyə qoşul'
  );
});

test('unknown errors remain safe', () => {
  assert.equal(
    translate('tr', '<raw-secret>'),
    translate('tr', 'error')
  );
});

test('playback time formatting', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(125), '02:05');
  assert.equal(formatTime(3661), '1:01:01');
  assert.equal(formatTime(-10), '00:00');
});

test('both approved theme palettes exist', () => {
  const css = fs.readFileSync(
    'frontend/room-cinema-panel.css', 'utf8'
  );

  assert.ok(css.includes('#f7efdf'));
  assert.ok(css.includes('#071e17'));
  assert.ok(css.includes('#c7a36c'));
  assert.ok(css.includes('#17563f'));
  assert.ok(css.includes('data-eris-theme="dark"'));
});

test('YouTube viewport and right icons preserved', () => {
  const css = fs.readFileSync(
    'frontend/room-cinema-panel.css', 'utf8'
  );

  assert.ok(css.includes('min-width: 200px'));
  assert.ok(css.includes('min-height: 200px'));
  assert.ok(css.includes('flex-direction: row'));
  assert.ok(css.includes('space-between'));
});


test('Cinema uses inline room stage', () => {
  const css = fs.readFileSync(
    'frontend/room-cinema-panel.css', 'utf8'
  );

  assert.ok(css.includes('data-cinema-stage'));
  assert.ok(css.includes('#lidyaRoomCinemaPanel'));
  assert.ok(css.includes('visibility: hidden'));
  assert.ok(css.includes('.lc-expanded'));
});


test('Landscape layout is scoped to expanded cinema',()=>{
  const css=fs.readFileSync(
    'frontend/room-cinema-panel.css','utf8'
  );

  assert.ok(css.includes('(orientation: portrait)'));
  assert.ok(css.includes('rotate(90deg)'));
  assert.ok(css.includes('(orientation: landscape)'));
  assert.ok(css.includes('transform: none'));
});
