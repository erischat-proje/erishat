'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');

const player=require(
  '../frontend/room-radio-player.js'
);

const {install}=require(
  '../frontend/room-radio-session.js'
);

class Audio extends EventTarget{
  constructor(){
    super();

    this.currentTime=0;
    this.duration=180;
    this.readyState=4;
    this.paused=true;
    this.ended=false;
    this.volume=1;
    this.muted=false;
    this.playbackRate=1;
    this.style={};
    this.removed=false;
    this.src='';
    this.loads=0;
    this.plays=0;
  }

  play(){
    this.paused=false;
    this.plays++;

    return Promise.resolve();
  }

  pause(){
    this.paused=true;
  }

  load(){
    this.loads++;
  }

  removeAttribute(name){
    if(name==='src')this.src='';
  }

  remove(){
    this.removed=true;
  }
}

function fixture(t){
  let now=10000;
  let response;
  let visible=true;

  const audios=[];
  const events=new Map();

  const doc={
    hidden:false,

    body:{
      append(audio){
        audios.push(audio);
      }
    },

    getElementById(){
      return {
        classList:{
          contains:()=>visible
        }
      };
    },

    createElement(tag){
      assert.equal(tag,'audio');

      return new Audio();
    },

    addEventListener(){}
  };

  const win={
    document:doc,
    LidyaRadioPlayer:player,

    performance:{
      now:()=>now
    },

    ErisCurrentRoomId:'room1',
    ErisCurrentUserId:'user1',

    ErisPlatform:{
      getAccessToken:()=> 'test_token',

      api(path,options){
        assert.equal(options.method,'GET');

        assert.equal(
          path,
          '/rooms/'+win.ErisCurrentRoomId+'/radio'
        );

        return Promise.resolve(response);
      }
    },

    CustomEvent:class{
      constructor(type,options){
        this.type=type;
        this.detail=options?.detail;
      }
    },

    setInterval(){return 1;},

    addEventListener(name,fn){
      events.set(name,fn);
    },

    dispatchEvent(){}
  };

  function state(extra={}){
    return {
      available:true,
      active:true,
      room_id:win.ErisCurrentRoomId,
      session_id:'a'.repeat(32),
      revision:1,
      catalog_available:true,

      playback:{
        state:'playing',
        kind:'finite',
        source_id:'track1',
        duration_ms:180000,
        position_ms:10000,
        effective_position_ms:10000,
        anchor_ms:100000,
        server_time_ms:100000
      },

      media:{
        id:'track1',
        kind:'finite',
        url:'https://media.example.org/a.mp3'
      },

      ...extra
    };
  }

  response=state();

  const session=install(win,doc);

  t.after(()=>session.close());

  return {
    session,win,state,audios,

    advance(ms){
      now+=ms;
    },

    response(value){
      response=value;
    },

    audio(){
      return audios.at(-1);
    },

    emit(name){
      events.get(name)?.();
    },

    hideRoom(){
      visible=false;
    }
  };
}

function released(audio){
  assert.equal(audio.paused,true);
  assert.equal(audio.src,'');
  assert.equal(audio.removed,true);
  assert.ok(audio.loads>=1);
}

test('actual player starts approved media',async t=>{
  const f=fixture(t);

  await f.session.step();

  assert.equal(f.audios.length,1);
  assert.equal(f.audio().paused,false);

  assert.equal(
    f.audio().src,
    'https://media.example.org/a.mp3'
  );
});

test('listener volume reaches actual media',async t=>{
  const f=fixture(t);

  await f.session.step();

  f.session.setVolume(.35);

  assert.equal(f.audio().volume,.35);
});

test('listener mute reaches actual media',async t=>{
  const f=fixture(t);

  await f.session.step();

  f.session.setMuted(true);

  assert.equal(f.audio().muted,true);

  f.session.setMuted(false);

  assert.equal(f.audio().muted,false);
});

test('normal room closure releases media',async t=>{
  const f=fixture(t);

  await f.session.step();

  const audio=f.audio();

  f.emit('erischat:room-closed');

  released(audio);

  assert.equal(f.session.state(),null);
});

test('room switch releases previous media',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.win.ErisCurrentRoomId='room2';

  f.response(f.state({
    session_id:'b'.repeat(32)
  }));

  await f.session.step();

  released(old);

  assert.equal(f.audios.length,2);
  assert.equal(f.audio().paused,false);
});

test('stop command releases actual audio',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.response(f.state({
    revision:2,

    playback:{
      state:'idle',
      server_time_ms:101000
    },

    media:null
  }));

  await f.session.refresh(true);

  released(old);
});

test('catalog removal disconnects audio',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.response(f.state({
    catalog_available:false,
    media:null
  }));

  await f.session.refresh(true);

  released(old);
});

test('live station replaces finite playback',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.response(f.state({
    revision:2,

    playback:{
      source_id:'station1',
      kind:'live',
      state:'playing',
      duration_ms:null,
      position_ms:0,
      effective_position_ms:0,
      anchor_ms:101000,
      server_time_ms:101000
    },

    media:{
      id:'station1',
      kind:'live',
      url:'https://media.example.org/radio'
    }
  }));

  await f.session.refresh(true);

  released(old);

  assert.equal(f.audios.length,2);
  assert.equal(f.audio().paused,false);
});

test('expired media authorization releases audio',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.advance(8001);

  f.response({available:false});

  await f.session.step();

  released(old);

  assert.equal(f.session.state(),null);
});

test('hidden room surface releases actual media',async t=>{
  const f=fixture(t);

  await f.session.step();

  const old=f.audio();

  f.hideRoom();
  f.session.step();

  released(old);
});
