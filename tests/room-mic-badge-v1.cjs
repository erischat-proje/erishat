'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const source = fs.readFileSync(
  'frontend/room-rtc-live.js', 'utf8'
);

const start = source.indexOf('  const micStates=new Map();');
const end = source.indexOf('  function speakingStyle(){');

assert(start>=0 && end>start);

function seat(id, muted=false){
  const s = {
    dataset: {
      userId:id,
      muted:String(muted)
    },
    badge:null,
    querySelector(selector){
      if(selector==='.lidya-mic-off')return this.badge;
      if(selector==='.seat-pod'){
        return {
          append:badge=>{
            this.badge=badge;
            badge.remove=()=>{this.badge=null};
          }
        };
      }
      return null;
    }
  };
  return s;
}

const own=seat('me');
const remote=seat('other');
const empty=seat('');
const seats=[own,remote,empty];

const sent=[];
const timers=new Map();
let counter=0;

const ws={
  readyState:1,
  send:x=>sent.push(JSON.parse(x))
};

const context={
  window:{},
  document:{
    querySelectorAll:()=>seats,
    createElement:()=>({
      setAttribute(){}
    })
  },
  WebSocket:{OPEN:1},
  setTimeout:fn=>{
    timers.set(++counter,fn);
    return counter;
  },
  clearTimeout:id=>timers.delete(id),
  ws,
};

vm.createContext(context);

vm.runInContext(`
  let myId='me',stream=null,room='a';
  const currentRoom=()=>room;
  const socket=()=>ws;
  const markSpeaking=()=>{};
`+source.slice(start,end)+`
  micSessionRoom='a';
  micViewRoom='a';

  globalThis.paint=paintMicBadges;
  globalThis.apply=applyMicSnapshot;
  globalThis.publish=publishMicState;
  globalThis.changeRoom=id=>{room=id};
  globalThis.capture=enabled=>{
    stream=enabled?{
      getAudioTracks:()=>[{
        enabled:true,
        readyState:'live'
      }]
    }:null;
  };
`,context);

function snapshot(value,room='a'){
  context.apply({
    room_id:room,
    mic_states:[
      {user_id:'other',mic_on:value}
    ]
  });
}

context.paint();
assert(own.badge);
assert(!empty.badge);
assert(!remote.badge);
console.log('PASS: Local mute and empty seat');

snapshot(false);
assert(remote.badge);
console.log('PASS: Remote microphone off');

snapshot(true);
assert(!remote.badge);
console.log('PASS: Remote microphone on');

snapshot(false,'b');
assert(!remote.badge);
console.log('PASS: Foreign room ignored');

remote.dataset.muted='true';
context.paint();
assert(remote.badge);
assert.equal(
  remote.badge.title,
  'Yönetim tarafından susturuldu'
);
console.log('PASS: Moderator mute priority');

remote.dataset.muted='false';
context.paint();
assert(!remote.badge);

context.publish();
assert.equal(sent.at(-1).mic_on,false);

context.capture(true);
context.publish();
assert.equal(sent.at(-1).mic_on,true);
assert(!own.badge);

const retry=[...timers.values()].at(-1);
assert(retry);
retry();
assert.equal(sent.at(-1).mic_on,true);
console.log('PASS: Local state and retry');

context.capture(false);
context.publish();
assert.equal(sent.at(-1).mic_on,false);
assert(own.badge);
console.log('PASS: Immediate local mute');

snapshot(false);
context.changeRoom('b');
context.paint();
assert(!remote.badge);
assert(!own.badge);

const before=sent.length;
context.publish(true);
assert.equal(sent.length,before);
console.log('PASS: Cross-room cleanup');

console.log('=== ROOM MIC BADGE: 8/8 PASS ===');
