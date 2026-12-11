'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const {
  create,
  approvedMedia,
  sameIdentity
}=require('../frontend/room-radio-session.js');

const {
  validPlayback
}=require('../frontend/room-radio-player.js');

function fixture(){
  let now=10000;

  let identity={
    platform:{},
    token:'token1',
    roomId:'room1',
    userId:'user1'
  };

  let fail=false;
  let response;
  let requests=0;

  const player={
    resets:0,
    ticks:0,
    applied:0,

    reset(){this.resets++;},
    setScope(){},
    apply(){this.applied++;return true;},
    tick(){this.ticks++;},
    unlock(){return true;},
    status(){return {};},
    setVolume(){return true;},
    setMuted(){return true;}
  };

  function state(overrides={}){
    return {
      available:true,
      active:true,
      room_id:'room1',
      session_id:'a'.repeat(32),
      revision:1,
      catalog_available:true,

      playback:{
        state:'playing',
        kind:'finite',
        source_id:'track1',
        duration_ms:180000,
        effective_position_ms:10000,
        server_time_ms:100000
      },

      media:{
        id:'track1',
        kind:'finite',
        url:'https://media.example.org/a.mp3'
      },

      ...overrides
    };
  }

  response=state();

  const session=create({
    now:()=>now,
    identity:()=>identity,
    player,
    validPlayback,

    request(){
      requests++;

      if(fail)throw Error('Network error');

      return response;
    }
  });

  return {
    session,
    player,
    state,

    advance(ms){now+=ms;},

    response(value){response=value;},

    failure(value){fail=value;},

    changeIdentity(value){
      identity=value;
    },

    identity(){return identity;},

    requests(){return requests;}
  };
}

test('automatic room playback',async()=>{
  const f=fixture();

  await f.session.step();

  assert.equal(f.player.applied,1);
  assert.equal(f.session.state().active,true);
});

test('approved media adapter',async()=>{
  const f=fixture();

  await f.session.step();

  const source=f.session.mediaFor(
    'track1','finite'
  );

  assert.equal(
    source.url,
    'https://media.example.org/a.mp3'
  );
});

test('unapproved media id denied',async()=>{
  const f=fixture();

  await f.session.step();

  assert.equal(
    f.session.mediaFor('other','finite'),
    null
  );
});

test('unapproved media kind denied',async()=>{
  const f=fixture();

  await f.session.step();

  assert.equal(
    f.session.mediaFor('track1','live'),
    null
  );
});

test('polling interval bounded',async()=>{
  const f=fixture();

  await f.session.step();

  f.advance(1000);
  await f.session.step();

  assert.equal(f.requests(),1);

  f.advance(2000);
  await f.session.step();

  assert.equal(f.requests(),2);
});

test('room leave clears playback',async()=>{
  const f=fixture();

  await f.session.step();

  f.changeIdentity(null);
  f.session.step();

  assert.equal(f.session.state(),null);
  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );
});

test('room change rejects old state',async()=>{
  const f=fixture();

  await f.session.step();

  f.changeIdentity({
    ...f.identity(),
    roomId:'room2'
  });

  await f.session.step();

  assert.equal(f.session.state(),null);
});

test('account change isolates old audio',async()=>{
  const f=fixture();

  await f.session.step();

  const resets=f.player.resets;

  f.changeIdentity({
    ...f.identity(),
    userId:'user2',
    token:'token2'
  });

  await f.session.step();

  assert.ok(f.player.resets>resets);
});

test('network failure stops audio',async()=>{
  const f=fixture();

  await f.session.step();

  f.failure(true);
  f.advance(3000);

  await f.session.step();

  assert.equal(f.session.state(),null);
  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );
});

test('network recovery restores playback',async()=>{
  const f=fixture();

  await f.session.step();

  f.failure(true);
  f.advance(3000);
  await f.session.step();

  f.failure(false);
  f.advance(8000);
  await f.session.step();

  assert.equal(f.session.state().active,true);
});

test('disabled radio stops playback',async()=>{
  const f=fixture();

  await f.session.step();

  f.response({available:false});
  await f.session.refresh();

  assert.equal(f.session.state(),null);
});

test('inactive radio stops playback',async()=>{
  const f=fixture();

  await f.session.step();

  f.response(f.state({
    active:false,
    session_id:null,
    revision:2
  }));

  await f.session.refresh();

  assert.equal(f.session.state().active,false);
  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );
});

test('catalog revocation stops playback',async()=>{
  const f=fixture();

  await f.session.step();

  f.response(f.state({
    catalog_available:false,
    media:null
  }));

  await f.session.refresh();

  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );
});

test('expired media lease denied',async()=>{
  const f=fixture();

  await f.session.step();

  f.advance(8001);

  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );

  assert.equal(f.session.unlock(),false);
});

test('stale revision cannot restore state',async()=>{
  const f=fixture();

  f.response(f.state({revision:5}));

  await f.session.step();

  f.response(f.state({revision:4}));

  await f.session.refresh();

  assert.equal(f.session.state().revision,5);
});

test('insecure media URL rejected',()=>{
  const f=fixture();
  const s=f.state();

  s.media.url='http://example.org/audio';

  assert.equal(approvedMedia(s),null);
});

test('media credentials rejected',()=>{
  const f=fixture();
  const s=f.state();

  s.media.url='https://u:p@example.org/audio';

  assert.equal(approvedMedia(s),null);
});

test('media query credentials rejected',()=>{
  const f=fixture();
  const s=f.state();

  s.media.url='https://example.org/audio?token=x';

  assert.equal(approvedMedia(s),null);
});

test('mismatched media source rejected',()=>{
  const f=fixture();
  const s=f.state();

  s.media.id='other';

  assert.equal(approvedMedia(s),null);
});

test('identity includes account token',()=>{
  const f=fixture();

  assert.equal(
    sameIdentity(
      f.identity(),
      {...f.identity(),token:'other'}
    ),
    false
  );
});

test('late network response cannot restore closed room',async()=>{
  const f=fixture();

  let resolve;

  f.response(
    new Promise(r=>{resolve=r;})
  );

  const pending=f.session.step();

  await Promise.resolve();

  f.session.close();

  resolve(f.state());

  await pending;

  assert.equal(f.session.state(),null);
  assert.equal(f.player.applied,0);
});

test('timed out response cannot restore playback',async()=>{
  const f=fixture();

  let resolve;

  f.response(
    new Promise(r=>{resolve=r;})
  );

  const pending=f.session.step();

  await Promise.resolve();

  f.advance(6001);
  f.session.step();

  resolve(f.state());

  await pending;

  assert.equal(f.session.state(),null);
  assert.equal(f.player.applied,0);
});

test('changed media URL releases old audio',async()=>{
  const f=fixture();

  await f.session.step();

  const resets=f.player.resets;

  const s=f.state();
  s.media.url='https://media.example.org/b.mp3';

  f.response(s);

  await f.session.refresh();

  assert.ok(f.player.resets>resets);

  assert.equal(
    f.session.mediaFor('track1','finite').url,
    s.media.url
  );
});

test('explicit room closure clears media',async()=>{
  const f=fixture();

  await f.session.step();

  f.session.close();

  assert.equal(f.session.state(),null);

  assert.equal(
    f.session.mediaFor('track1','finite'),
    null
  );
});

test('refresh joins existing state request',async()=>{
  const f=fixture();

  let resolve;

  f.response(new Promise(r=>{resolve=r;}));

  const first=f.session.step();

  await Promise.resolve();

  const second=f.session.refresh();

  assert.equal(first,second);

  resolve(f.state());

  await Promise.all([first,second]);

  assert.equal(f.requests(),1);
  assert.equal(f.player.applied,1);
});

test('fresh refresh rejects pre-command response',async()=>{
  const f=fixture();

  let resolve;

  f.response(new Promise(r=>{resolve=r;}));

  const old=f.session.step();

  await Promise.resolve();

  f.response(f.state({revision:2}));

  await f.session.refresh(true);

  assert.equal(f.session.state().revision,2);

  resolve(f.state({revision:1}));

  await old;

  assert.equal(f.session.state().revision,2);
  assert.equal(f.player.applied,1);
  assert.equal(f.requests(),2);
});
