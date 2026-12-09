const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

const {
  createPanel
} = require('../frontend/room-cinema-panel.js');

function fixture() {
  const dom = new JSDOM(
    '<button id="open">Open</button><section id="erisRoomSurface"><div id="erisLiveSeats"></div></section>',
    {url: 'https://lidyachat.com'}
  );

  const win = dom.window;
  const doc = win.document;

  let language = 'tr';
  let hooks;
  let closed = 0;
  let joined = 0;

  win.ErisCurrentRoomId = 'room-a';

  win.LidyaI18n = {
    language: () => language
  };

  // JSDOM does not implement native dialog.
  win.HTMLDialogElement.prototype.showModal =
    function () {
      this.setAttribute('open', '');
    };

  win.HTMLDialogElement.prototype.close =
    function () {
      this.removeAttribute('open');
    };

  const state = {
    video_id: 'abcdefghijk',
    position: 90,
    duration_seconds: 300,
    playing: true,
    ended: false
  };

  const panel = createPanel({
    roomId: 'room-a',
    win,
    doc,
    bridge: {},

    createView(options) {
      hooks = options;

      return {
        ready: Promise.resolve(state),

        async prepare() {
          hooks.onStatus(
            'cinema_player_ready'
          );

          return true;
        },

        join() {
          joined++;
          return true;
        },

        leavePlayback() {
          hooks.onStatus(
            'cinema_player_closed'
          );
        },

        refresh: async () => state,

        dispose() {
          closed++;
        }
      };
    }
  });

  return {
    panel, win, doc,

    closed: () => closed,
    joined: () => joined,

    setLanguage(value) {
      language = value;

      win.dispatchEvent(new win.Event(
        'lidyachat:language-change'
      ));
    },

    revoke() {
      hooks.onState(null);
    },

    cleanup() {
      panel.close();
      dom.window.close();
    }
  };
}

test('Cinema panel live TR/AZ/TR localization', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    const title = f.panel.root.querySelector(
      '.lc-title'
    );

    assert.equal(title.textContent, 'Sinema');

    f.setLanguage('az');

    assert.equal(title.textContent, 'Kino');

    f.setLanguage('tr');

    assert.equal(title.textContent, 'Sinema');
  } finally {
    f.cleanup();
  }
});

test('Cinema button icons follow text', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    for (const button of
      f.panel.root.querySelectorAll('button')
    ) {
      assert.ok(
        button.firstElementChild
          .hasAttribute('data-lc-text')
      );

      assert.equal(
        button.lastElementChild.className,
        'lc-icon'
      );
    }
  } finally {
    f.cleanup();
  }
});

test('Cinema requires preparation before join', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    const prepare = f.panel.root.querySelector(
      '[data-lc-action="prepare"]'
    );

    const join = f.panel.root.querySelector(
      '[data-lc-action="join"]'
    );

    assert.equal(join.hidden, true);

    await prepare.onclick();

    assert.equal(join.hidden, false);
    assert.equal(f.joined(), 0);

    join.click();

    assert.equal(f.joined(), 1);
  } finally {
    f.cleanup();
  }
});

test('Cinema revoked access disables playback', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    f.revoke();

    assert.equal(
      f.panel.root.querySelector(
        '[data-lc-action="prepare"]'
      ).disabled,
      true
    );

    assert.equal(
      f.panel.root.querySelector(
        '[data-lc-action="join"]'
      ).hidden,
      true
    );
  } finally {
    f.cleanup();
  }
});

test('Cinema room close cleans panel exactly once', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    f.win.dispatchEvent(new f.win.Event(
      'erischat:room-closed'
    ));

    f.panel.close();

    assert.equal(f.closed(), 1);
    assert.equal(f.panel.root.isConnected, false);
  } finally {
    f.cleanup();
  }
});


test('Cinema inline stage lifecycle', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    const surface = f.doc.getElementById(
      'erisRoomSurface'
    );

    assert.equal(f.panel.root.parentElement, surface);
    assert.equal(f.panel.root.tagName, 'SECTION');
    assert.equal(surface.dataset.cinemaStage, 'true');

    const manage = f.panel.root.querySelector(
      '[data-lc-action="manage"]'
    );

    assert.equal(f.panel.extensions.hidden, true);

    manage.click();

    assert.equal(f.panel.extensions.hidden, false);

    f.panel.close();

    assert.equal(surface.dataset.cinemaStage, undefined);
    assert.equal(f.panel.root.isConnected, false);
  } finally {
    f.cleanup();
  }
});
