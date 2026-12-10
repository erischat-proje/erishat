const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

const {
  createPanel
} = require('../frontend/room-cinema-panel.js');

function fixture(
  sharedMode = false,
  canManage = false,
  onCloseMode = null
) {
  const dom = new JSDOM(
    '<button id="open">Open</button><section id="erisRoomSurface" class="show"><div id="erisLiveSeats"></div></section>',
    {url: 'https://lidyachat.com'}
  );

  const win = dom.window;
  const doc = win.document;

  let language = 'tr';
  let hooks;
  let closed = 0;
  let joined = 0;
  let leaves = 0;
  let prepares = 0;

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
    sharedMode,
    canManage,
    onCloseMode,
    win,
    doc,
    bridge: {},

    createView(options) {
      hooks = options;

      return {
        ready: Promise.resolve(state),

        async prepare() {
          prepares++;
          hooks.onStatus(
            'cinema_player_ready'
          );

          return true;
        },

        join() {
          joined++;
          hooks.onStatus('cinema_joined');
          return true;
        },

        leavePlayback() {
          leaves++;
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

  if (sharedMode) {
    Object.defineProperty(doc, 'hidden', {
      configurable: true,
      value: false
    });

    const rect = () => ({
      top: 0, left: 0,
      bottom: 240, right: 320,
      width: 320, height: 240
    });

    panel.root.getBoundingClientRect = rect;
    panel.root.querySelector(
      '.lc-mount'
    ).getBoundingClientRect = rect;
  }

  return {
    panel, win, doc,
    prepares: () => prepares,

    closed: () => closed,
    joined: () => joined,
    leaves: () => leaves,
    hooks: () => hooks,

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


test('Expanded mode preserves player and playback', async () => {
  const f = fixture();

  try {
    await f.panel.ready;

    Object.defineProperty(f.doc, 'hidden', {
      configurable: true,
      value: false
    });

    const get = q => f.panel.root.querySelector(q);

    const mount = get('.lc-mount');
    const player = get('.lc-player');

    const rect = () => ({
      top: 0, left: 0,
      bottom: 240, right: 320,
      width: 320, height: 240
    });

    mount.getBoundingClientRect = rect;
    f.panel.root.getBoundingClientRect = rect;

    let nativeCalls = 0;

    player.requestFullscreen = () => {
      nativeCalls++;
    };

    await get('[data-lc-action="prepare"]').onclick();

    const full = get('[data-lc-action="fullscreen"]');

    full.click();

    assert.equal(
      f.panel.root.classList.contains('lc-expanded'),
      true
    );

    assert.equal(nativeCalls, 0);
    assert.equal(get('.lc-mount'), mount);
    assert.equal(f.hooks().isVisible(), true);

    f.win.dispatchEvent(new f.win.Event('resize'));

    await new Promise(r => setTimeout(r, 220));

    assert.equal(f.leaves(), 0);

    full.click();

    assert.equal(
      f.panel.root.classList.contains('lc-expanded'),
      false
    );

    assert.equal(get('.lc-mount'), mount);

    full.click();

    f.doc.dispatchEvent(new f.win.KeyboardEvent(
      'keydown', {key: 'Escape'}
    ));

    assert.equal(
      f.panel.root.classList.contains('lc-expanded'),
      false
    );

    Object.defineProperty(f.doc, 'hidden', {
      configurable: true,
      value: true
    });

    assert.equal(f.hooks().isVisible(), false);

    f.panel.close();

    assert.equal(f.closed(), 1);
    assert.equal(f.panel.root.isConnected, false);

  } finally {
    f.cleanup();
  }
});


test('Shared guest prepares video automatically', async () => {
  const f = fixture(true);

  try {
    await f.panel.ready;
    await new Promise(setImmediate);

    assert.equal(f.prepares(), 1);
    assert.equal(f.joined(), 0);

    const join = f.panel.root.querySelector(
      '[data-lc-action="join"]'
    );

    assert.equal(join.hidden, true);

    join.onclick();
    assert.equal(f.joined(), 0);
  } finally {
    f.cleanup();
  }
});

test('Manual stop prevents automatic restart', async () => {
  const f = fixture(true,true);

  try {
    await f.panel.ready;
    await new Promise(setImmediate);

    f.panel.root.querySelector(
      '[data-lc-action="leave"]'
    ).click();

    f.win.dispatchEvent(new f.win.Event('resize'));

    await new Promise(setImmediate);

    assert.equal(f.prepares(), 1);
    assert.equal(f.leaves(), 1);
  } finally {
    f.cleanup();
  }
});

test('Room closing immediately removes iframe', async () => {
  const f = fixture(true);

  try {
    await f.panel.ready;
    await new Promise(setImmediate);

    const mount = f.panel.root.querySelector('.lc-mount');

    mount.appendChild(
      f.doc.createElement('iframe')
    );

    f.win.dispatchEvent(new f.win.Event(
      'erischat:room-closing'
    ));

    assert.equal(f.closed(), 1);
    assert.equal(mount.children.length, 0);
    assert.equal(f.panel.root.isConnected, false);
  } finally {
    f.cleanup();
  }
});

test('Hidden room surface closes cinema', async () => {
  const f = fixture(true);

  try {
    await f.panel.ready;

    f.doc.getElementById(
      'erisRoomSurface'
    ).classList.remove('show');

    await new Promise(setImmediate);

    assert.equal(f.closed(), 1);
    assert.equal(f.panel.root.isConnected, false);
  } finally {
    f.cleanup();
  }
});


test('Shared viewer sees only video and fullscreen',async()=>{
  const f=fixture(true);

  try{
    await f.panel.ready;
    await new Promise(setImmediate);

    const root=f.panel.root;
    const get=q=>root.querySelector(q);

    for(const q of [
      '.lc-head',
      '.lc-details',
      '.lc-actions',
      '.lc-status',
      '.lc-manage',
      '.lc-extensions'
    ]){
      assert.equal(get(q).hidden,true,q);
    }

    assert.equal(get('.lc-fullscreen').hidden,false);
    assert.equal(get('.lc-fullscreen').disabled,false);

    get('.lc-manage').onclick();

    assert.equal(get('.lc-extensions').hidden,true);

    get('[data-lc-action="leave"]').onclick();

    assert.equal(f.leaves(),0);
  }finally{f.cleanup()}
});

test('Moderator promotion and removal update live UI',async()=>{
  const f=fixture(true);

  try{
    await f.panel.ready;
    await new Promise(setImmediate);

    const get=q=>f.panel.root.querySelector(q);

    f.panel.setCanManage(true);

    assert.equal(get('.lc-manage').hidden,false);

    get('.lc-manage').click();

    assert.equal(f.panel.extensions.hidden,false);

    f.panel.setCanManage(false);

    assert.equal(get('.lc-manage').hidden,true);
    assert.equal(f.panel.extensions.hidden,true);
    assert.equal(get('.lc-actions').hidden,true);
    assert.equal(f.panel.root.isConnected,true);
    assert.equal(f.prepares(),1);
  }finally{f.cleanup()}
});

test('Fullscreen retries blocked shared playback',async()=>{
  const f=fixture(true);

  try{
    await f.panel.ready;
    await new Promise(setImmediate);

    f.hooks().onStatus('cinema_tap_to_play');

    const get=q=>f.panel.root.querySelector(q);

    assert.equal(get('.lc-status').hidden,false);
    assert.equal(get('.lc-actions').hidden,true);

    get('.lc-fullscreen').click();

    assert.equal(f.joined(),1);
    assert.equal(
      f.panel.root.classList.contains('lc-expanded'),
      true
    );
  }finally{f.cleanup()}
});

test('Manager can close shared Cinema',async()=>{
  let calls=0;
  const f=fixture(true,true,async()=>{calls++});
  try{
    await f.panel.ready;

    const close=f.panel.root.querySelector(
      '[data-lc-action="close"]'
    );

    assert.equal(close.hidden,false);
    await close.onclick();
    assert.equal(calls,1);

    f.panel.setCanManage(false);
    assert.equal(close.hidden,true);

    await close.onclick();
    assert.equal(calls,1);
  }finally{f.cleanup()}
});

test('Guest cannot close shared Cinema',async()=>{
  let calls=0;
  const f=fixture(true,false,async()=>{calls++});
  try{
    await f.panel.ready;

    const close=f.panel.root.querySelector(
      '[data-lc-action="close"]'
    );

    assert.equal(close.hidden,true);
    await close.onclick();
    assert.equal(calls,0);
  }finally{f.cleanup()}
});

test('YouTube requires more than half of player area visible', async () => {
  const f = fixture(true);

  try {
    await f.panel.ready;

    const mount = f.panel.root.querySelector('.lc-mount');

    mount.getBoundingClientRect = () => ({
      top: 0, left: 0,
      right: 320, bottom: 240,
      width: 320, height: 240
    });

    for (const [w,h,expected] of [
      [192,144,false],
      [320,120,false],
      [160,240,false],
      [320,121,true],
      [256,192,true],
      [320,240,true]
    ]) {
      f.panel.root.getBoundingClientRect = () => ({
        top: 0, left: 0,
        right: w, bottom: h,
        width: w, height: h
      });

      assert.equal(
        f.hooks().isVisible(),
        expected,
        `${w}x${h}`
      );
    }

    console.log('PASS: 6 YouTube viewport assertions');

  } finally {
    f.cleanup();
  }
});

test('Cinema source and privacy TR/AZ',async()=>{
  const f=fixture(true,false);

  try{
    await f.panel.ready;

    const root=f.panel.root;
    const source=root.querySelector('.lc-youtube-source');
    const privacy=root.querySelector('.lc-privacy-link');

    assert.equal(source.href,'https://www.youtube.com/');
    assert.equal(source.textContent,'Video kaynağı: YouTube');

    assert.equal(
      privacy.href,
      'https://www.lidyachat.com/privacy.html'
    );

    f.setLanguage('az');

    assert.equal(source.textContent,'Video mənbəyi: YouTube');

    assert.equal(
      privacy.href,
      'https://www.lidyachat.com/privacy-az.html'
    );

    for(const a of [source,privacy]){
      assert.equal(a.target,'_blank');
      assert.ok(a.relList.contains('noopener'));
      assert.ok(a.relList.contains('noreferrer'));
    }

    f.setLanguage('tr');

    assert.equal(privacy.textContent,'Gizlilik Politikası');

    console.log('PASS: Cinema source attribution');
    console.log('PASS: TR/AZ privacy links');
    console.log('PASS: Secure external links');

  }finally{
    f.cleanup();
  }
});
