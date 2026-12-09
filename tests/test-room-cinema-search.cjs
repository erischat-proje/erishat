const test = require('node:test');
const assert = require('node:assert/strict');

const {
  normalizeResults
} = require('../frontend/room-cinema-search.js');

const item = {
  video_id: 'abcdefghijk',
  source: 'youtube',
  title: 'Example',
  channel: 'Channel',
  duration_seconds: 120
};

function payload(results = [item]) {
  return {room_id: 'room-a', results};
}

test('valid search metadata preserved', () => {
  const result = normalizeResults(
    payload(), 'room-a'
  );

  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Example');
  assert.equal(result[0].duration_seconds, 120);
});

test('foreign search room rejected', () => {
  assert.throws(() => normalizeResults(
    payload(), 'room-b'
  ));
});

test('untrusted thumbnail URL ignored', () => {
  const result = normalizeResults(
    payload([{
      ...item,
      thumbnail: 'https://example.com/track'
    }]), 'room-a'
  );

  assert.equal(
    result[0].thumbnail,
    'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg'
  );
});

test('invalid video metadata rejected', () => {
  const result = normalizeResults(payload([
    {...item, video_id: 'invalid'},
    {...item, duration_seconds: -1},
    {...item, duration_seconds: 86401},
    {...item, source: 'unknown'}
  ]), 'room-a');

  assert.equal(result.length, 0);
});

test('duplicate video IDs removed', () => {
  assert.equal(normalizeResults(
    payload([item, item]), 'room-a'
  ).length, 1);
});
