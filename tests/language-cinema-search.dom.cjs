const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

const {
  createSearch
} = require('../frontend/room-cinema-search.js');

function fixture() {
  const dom = new JSDOM('<main></main>');
  const win = dom.window;
  const doc = win.document;

  let language = 'tr';
  let resolve;

  const calls = [];

  win.LidyaI18n = {
    language: () => language
  };

  const search = createSearch({
    mount: doc.querySelector('main'),
    win, doc,
    isActive: () => true,

    view: {
      current: () => ({room_id: 'room-a'}),

      search(...args) {
        calls.push(args);

        return new Promise(r => {
          resolve = r;
        });
      }
    }
  });

  const input = search.root.querySelector('input');
  input.value = 'film';

  return {
    search, input, calls,

    az() {
      language = 'az';

      win.dispatchEvent(new win.Event(
        'lidyachat:language-change'
      ));
    },

    complete() {
      resolve({
        room_id: 'room-a',
        results: [{
          video_id: 'abcdefghijk',
          source: 'youtube',
          title: '<script>unsafe</script>',
          channel: 'Channel',
          duration_seconds: 120
        }]
      });
    },

    close() {
      search.dispose();
      win.close();
    }
  };
}

test('Cinema search live Azerbaijani localization', () => {
  const f = fixture();

  try {
    f.az();

    assert.equal(
      f.search.root.querySelector('h3').textContent,
      'YouTube video axtarışı'
    );
  } finally {
    f.close();
  }
});

test('Cinema category and language forwarded', async () => {
  const f = fixture();

  try {
    f.az();

    f.search.root.querySelector(
      '[data-category="music"]'
    ).click();

    const task = f.search.search();

    assert.deepEqual(
      f.calls[0], ['film', 'music', 'az']
    );

    f.complete();
    await task;
  } finally {
    f.close();
  }
});

test('Cinema metadata rendered as safe text', async () => {
  const f = fixture();

  try {
    const task = f.search.search();
    f.complete();
    await task;

    assert.equal(
      f.search.root.querySelector('strong').textContent,
      '<script>unsafe</script>'
    );

    assert.equal(
      f.search.root.querySelector('script'), null
    );
  } finally {
    f.close();
  }
});

test('Cinema invalidated search ignores late results', async () => {
  const f = fixture();

  try {
    const task = f.search.search();

    f.search.invalidate();
    f.complete();

    await task;

    assert.equal(
      f.search.root.querySelectorAll(
        '.lc-video-card'
      ).length, 0
    );
  } finally {
    f.close();
  }
});

test('Cinema duplicate requests blocked', async () => {
  const f = fixture();

  try {
    const task = f.search.search();

    await f.search.search();

    assert.equal(f.calls.length, 1);

    f.complete();
    await task;
  } finally {
    f.close();
  }
});


test('Cinema search YouTube source attribution TR/AZ', async () => {
  const f = fixture();

  try {
    assert.equal(
      f.search.root.querySelector('h3').textContent,
      'YouTube video arama'
    );

    const task = f.search.search();
    f.complete();
    await task;

    const source = f.search.root.querySelector(
      '.lc-result-source'
    );

    assert.ok(source);
    assert.equal(source.textContent, 'Kaynak: YouTube');

    f.az();

    assert.equal(source.textContent, 'Mənbə: YouTube');

    assert.equal(
      f.search.root.querySelector('h3').textContent,
      'YouTube video axtarışı'
    );

    console.log('PASS: YouTube result attribution');
    console.log('PASS: Search live TR/AZ localization');

  } finally {
    f.close();
  }
});
