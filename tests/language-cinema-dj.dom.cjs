const test = require('node:test');
const assert = require('node:assert/strict');
const {JSDOM} = require('jsdom');

const {
  createDJ
} = require('../frontend/room-cinema-dj.js');

function fixture(owner = true) {
  const dom = new JSDOM('<main></main>');
  const win = dom.window;
  const doc = win.document;

  let language = 'tr';

  let state = {
    room_id: 'room-a',
    activation_epoch: 'cinema-test-epoch'
  };

  let djId = null;
  const calls = [];

  win.LidyaI18n = {
    language: () => language
  };

  const panel = createDJ({
    mount: doc.querySelector('main'),
    win, doc,
    isActive: () => true,

    onlineMembers: async () => [{
      user_id: 'guest',
      nickname: '<script>Guest</script>'
    }],

    view: {
      current: () => state,

      roles: async () => ({
        room_id: 'room-a',
        owner_id: 'owner',
        dj_user_id: djId,
        is_owner: owner,
        is_dj: false,
        can_control: owner,
        can_assign_dj: owner
      }),

      async setDJ(uid) {
        calls.push(uid);
        djId = uid;
      }
    }
  });

  const get = s => panel.root.querySelector(s);

  return {
    panel, get, calls,

    ready: () => panel.sync(state),

    az() {
      language = 'az';

      win.dispatchEvent(new win.Event(
        'lidyachat:language-change'
      ));
    },

    revokeAccess() {
      state = null;
      panel.sync(null);
    },

    close() {
      panel.dispose();
      win.close();
    }
  };
}

test('Cinema owner assigns and removes DJ', async () => {
  const f = fixture();

  try {
    await f.ready();

    f.get('select').value = 'guest';
    f.get('select').onchange();

    await f.get('[data-dj="assign"]').onclick();

    assert.deepEqual(f.calls, ['guest']);

    await f.get('[data-dj="revoke"]').onclick();

    assert.deepEqual(f.calls, ['guest', null]);
  } finally {
    f.close();
  }
});

test('Cinema viewer cannot assign DJ', async () => {
  const f = fixture(false);

  try {
    await f.ready();

    assert.equal(
      f.get('.lc-dj-owner').hidden, true
    );

    await f.get('[data-dj="assign"]').onclick();

    assert.equal(f.calls.length, 0);
    assert.equal(f.panel.canControl(), false);
  } finally {
    f.close();
  }
});

test('Cinema DJ localization switches live', async () => {
  const f = fixture();

  try {
    await f.ready();
    f.az();

    assert.equal(
      f.get('h3').textContent,
      'DJ idarəetməsi'
    );
  } finally {
    f.close();
  }
});

test('Cinema candidate nickname is safe text', async () => {
  const f = fixture();

  try {
    await f.ready();

    assert.equal(
      f.get('option[value="guest"]').textContent,
      '<script>Guest</script>'
    );

    assert.equal(
      f.get('script'), null
    );
  } finally {
    f.close();
  }
});

test('Cinema access loss removes controller privileges', async () => {
  const f = fixture();

  try {
    await f.ready();

    assert.equal(f.panel.canControl(), true);

    f.revokeAccess();

    assert.equal(f.panel.canControl(), false);

    await f.get('[data-dj="revoke"]').onclick();

    assert.equal(f.calls.length, 0);
  } finally {
    f.close();
  }
});


test('Shared moderator has playback authority',()=>{
  const {normalizeRoles}=require(
    '../frontend/room-cinema-dj.js'
  );

  const role={
    room_id:'room-a',
    owner_id:'owner',
    dj_user_id:null,
    is_owner:false,
    is_moderator:true,
    is_dj:false,
    can_control:true,
    can_assign_dj:false
  };

  assert.equal(
    normalizeRoles(role,'room-a').can_control,true
  );

  assert.throws(()=>normalizeRoles({
    ...role,is_moderator:false
  },'room-a'),/cinema_invalid_roles/);
});
