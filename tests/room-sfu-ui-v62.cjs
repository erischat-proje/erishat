'use strict';

const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

const source=fs.readFileSync(
  'frontend/room-rtc-live.js','utf8'
);

function setup(cameraEnabled=false){
  const calls=[];
  const noop=()=>{};

  let state={
    status:'idle',
    microphone:false,
    pending:false,
    output:true
  };

  const client={
    state:()=>({...state}),
    async connect(id){
      calls.push(['connect',id]);
      state.status='connected';
    },
    async close(){
      calls.push(['close']);
      state.status='idle';
      state.microphone=false;
    },
    async startMicrophone(){
      calls.push(['mic-on']);
      state.microphone=true;
      return true;
    },
    async stopMicrophone(){
      calls.push(['mic-off']);
      state.microphone=false;
    },
    setOutput(value){
      calls.push(['output',value]);
      state.output=value;
    },
    refreshBlocks:noop,
    async unlockAudio(){}
  };

  if(cameraEnabled){
    client.startCamera=async facing=>{
      calls.push(['camera-on',facing]);
      state.camera=true;
      return true;
    };

    client.stopCamera=async()=>{
      calls.push(['camera-off']);
      state.camera=false;
    };

    client.cameraState=()=>({
      camera:state.camera===true,
      pending:false
    });
  }

  const win={
    ErisCurrentRoomId:'r1',
    __erisRoomPermissions:{
      current_user_seat:null
    },
    __erisRoomSocket:{
      readyState:1,
      __erisRoomId:'r1',
      send:noop
    },
    LivekitClient:{Room:function(){}},
    LidyaSFUClient:{
      createClient:()=>client
    },
    LidyaSFUMicrophone:{
      createMicrophone:noop
    },
    ErisPlatform:{
      api:async()=>({
        ice_servers:[{urls:'stun:test'}]
      })
    },
    addEventListener:noop,
    dispatchEvent:noop,
    setInterval:noop,
    toast:noop
  };

  vm.runInNewContext(source,{
    window:win,
    document:{
      head:{append:noop},
      body:{},
      getElementById:()=>null,
      querySelectorAll:()=>[],
      createElement:()=>({}),
      addEventListener:noop
    },
    navigator:{},
    localStorage:{
      getItem:()=>null,
      setItem:noop
    },
    WebSocket:{OPEN:1},
    CustomEvent:function(){},
    setInterval:noop,
    setTimeout:()=>1,
    clearTimeout:noop,
    AbortController,
    console
  });

  const rtc=win.ErisRoomRTC;

  async function ready(seat=null){
    rtc.prepareVoice('r1');

    await rtc.message({
      type:'rtc_ready',
      room_id:'r1',
      user_id:'u1',
      voice_provider:'livekit',
      peers:['u2'],
      mic_states:[]
    });
    win.__erisRoomPermissions.current_user_seat=seat;
  }

  return {rtc,win,calls,ready};
}

test('SFU provider selected',async()=>{
  const {rtc,calls,ready}=setup();
  await ready();
  assert.equal(rtc.state().provider,'livekit');
  assert.equal(rtc.microphoneOn(),false);
  assert.equal(calls.filter(x=>x[0]==='connect').length,1);
});

test('microphone toggle',async()=>{
  const {rtc,ready}=setup();
  await ready(1);
  await rtc.toggle();
  assert.equal(rtc.microphoneOn(),true);
  await rtc.toggle();
  assert.equal(rtc.microphoneOn(),false);
});

test('listener microphone denied',async()=>{
  const {rtc,win,calls,ready}=setup();
  await ready();
  win.__erisRoomPermissions.current_user_seat=null;
  await rtc.toggle();
  assert.equal(calls.some(x=>x[0]==='mic-on'),false);
});

test('seat departure stops microphone',async()=>{
  const {rtc,win,ready}=setup();
  await ready(1);
  await rtc.toggle();
  win.__erisRoomPermissions.current_user_seat=null;
  rtc.syncSeatMicrophone();
  assert.equal(rtc.microphoneOn(),false);
});

test('output preference',async()=>{
  const {rtc,calls,ready}=setup();
  await ready();
  await rtc.toggleOutput();
  assert.equal(rtc.state().output,false);
  assert.ok(calls.some(x=>x[0]==='output'&&x[1]===false));
});

test('legacy media ignored in SFU',async()=>{
  const {rtc,ready}=setup();
  await ready();
  for(const type of [
    'rtc_offer','rtc_answer','rtc_ice',
    'rtc_peer_joined','rtc_roster'
  ]){
    await rtc.message({
      type,user_id:'u2',
      from_user_id:'u2',peers:['u2']
    });
  }
  assert.equal(rtc.diagnostics().peers.length,0);
});

test('duplicate ready keeps connection',async()=>{
  const {calls,ready}=setup();
  await ready();
  await ready();
  assert.equal(calls.filter(x=>x[0]==='connect').length,1);
});

test('terminal close releases SFU',async()=>{
  const {rtc,calls,ready}=setup();
  await ready(1);
  await rtc.toggle();
  rtc.transportClosed(true);
  assert.equal(rtc.microphoneOn(),false);
  assert.equal(rtc.state().provider,'pending');
  assert.ok(calls.some(x=>x[0]==='close'));
});

test('transient close stops microphone',async()=>{
  const {rtc,calls,ready}=setup();
  await ready(1);
  await rtc.toggle();
  rtc.transportClosed(false);
  assert.equal(rtc.microphoneOn(),false);
  assert.equal(calls.some(x=>x[0]==='close'),false);
});

test('missing SDK never falls back',async()=>{
  const {rtc,win,calls,ready}=setup();
  delete win.LivekitClient;
  await ready(1);
  await rtc.toggle();
  assert.equal(rtc.state().provider,'livekit');
  assert.equal(calls.some(x=>x[0]==='connect'),false);
  assert.equal(rtc.microphoneOn(),false);
});

test('legacy server compatibility',async()=>{
  const {rtc,win,calls}=setup();
  win.__erisRoomPermissions.current_user_seat=null;
  rtc.prepareVoice('r1');
  await rtc.message({
    type:'rtc_ready',
    room_id:'r1',
    user_id:'u1',
    peers:[]
  });
  assert.equal(rtc.state().provider,'webrtc');
  assert.equal(calls.some(x=>x[0]==='connect'),false);
});


test('automatic microphone on new seat',async()=>{
  const {rtc,win,ready,calls}=setup();
  await ready();

  win.__erisRoomPermissions.current_user_seat=1;
  rtc.syncSeatMicrophone({
    id:'r1',
    current_user_seat:1,
    seats:[{user_id:'u1',muted:false}]
  });

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),true);
  assert.equal(
    calls.filter(x=>x[0]==='mic-on').length,1
  );

  await rtc.toggle();
  rtc.syncSeatMicrophone();

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),false);
});

test('muted seat never starts automatically',async()=>{
  const {rtc,win,ready,calls}=setup();
  await ready();

  win.__erisRoomPermissions.current_user_seat=1;

  rtc.syncSeatMicrophone({
    id:'r1',
    current_user_seat:1,
    seats:[{user_id:'u1',muted:true}]
  });

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),false);
  assert.equal(
    calls.some(x=>x[0]==='mic-on'),false
  );
});

test('RTC camera requires explicit start',async()=>{
  const {calls,ready}=setup(true);

  await ready();

  assert.equal(
    calls.some(x=>x[0]==='camera-on'),false
  );
});

test('RTC rejects wrong camera room',async()=>{
  const {rtc,calls,ready}=setup(true);

  await ready();

  assert.equal(
    await rtc.cameraControls.start('r2'),false
  );

  assert.equal(
    calls.some(x=>x[0]==='camera-on'),false
  );
});

test('RTC starts camera in current room',async()=>{
  const {rtc,ready}=setup(true);

  await ready();

  assert.equal(
    await rtc.cameraControls.start('r1'),true
  );

  assert.equal(
    rtc.cameraControls.state('r1').camera,true
  );
});

test('transient close stops camera and microphone',async()=>{
  const {rtc,calls,ready}=setup(true);

  await ready(1);
  await rtc.toggle();
  await rtc.cameraControls.start('r1');

  rtc.transportClosed(false);

  assert.ok(calls.some(x=>x[0]==='camera-off'));
  assert.equal(rtc.microphoneOn(),false);
  assert.equal(
    calls.some(x=>x[0]==='close'),false
  );

  assert.equal(
    await rtc.cameraControls.start('r1'),false
  );
});


function broadcastMic(allowed=true){
  return {
    enabled:true,
    mode:'camera',
    hasSlot:allowed,
    cameraMicEnabled:true,
    cameraMicAllowed:allowed
  };
}

test('camera participant speaks without voice seat',async()=>{
  const {rtc,ready}=setup(true);
  await ready();

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic()
  );

  assert.equal(rtc.microphoneOn(),false);

  await rtc.toggle();

  assert.equal(rtc.microphoneOn(),true);

  rtc.syncSeatMicrophone();

  assert.equal(rtc.microphoneOn(),true);
});

test('camera viewer cannot use old voice seat',async()=>{
  const {rtc,ready,calls}=setup(true);
  await ready(1);

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic(false)
  );

  await rtc.toggle();

  assert.equal(rtc.microphoneOn(),false);

  assert.equal(
    calls.some(x=>x[0]==='mic-on'),false
  );
});

test('camera microphone is explicitly activated',async()=>{
  const {rtc,ready,calls}=setup(true);
  await ready(1);

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic()
  );

  for(let i=0;i<10;i++)
    rtc.syncSeatMicrophone();

  await new Promise(setImmediate);

  assert.equal(
    calls.some(x=>x[0]==='mic-on'),false
  );
});

test('camera moderation stops local microphone',async()=>{
  const {rtc,ready}=setup(true);
  await ready();

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic()
  );

  await rtc.toggle();
  assert.equal(rtc.microphoneOn(),true);

  rtc.cameraControls.updateMicrophoneState(
    'r1',{
      ...broadcastMic(),
      cameraMicAllowed:false
    }
  );

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),false);
});

test('unmute never restarts camera microphone',async()=>{
  const {rtc,ready}=setup(true);
  await ready();

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic(false)
  );

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic()
  );

  rtc.syncSeatMicrophone();

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),false);
});

test('return to voice stops camera microphone',async()=>{
  const {rtc,ready}=setup(true);
  await ready();

  rtc.cameraControls.updateMicrophoneState(
    'r1',broadcastMic()
  );

  await rtc.toggle();

  rtc.cameraControls.updateMicrophoneState(
    'r1',{enabled:true,mode:'voice'}
  );

  await new Promise(setImmediate);

  assert.equal(rtc.microphoneOn(),false);
});

test('stale camera room cannot grant microphone',async()=>{
  const {rtc,ready}=setup(true);
  await ready();

  assert.equal(
    rtc.cameraControls.updateMicrophoneState(
      'r2',broadcastMic()
    ),false
  );

  await rtc.toggle();

  assert.equal(rtc.microphoneOn(),false);
});

test('camera microphone feature disabled',async()=>{
  const {rtc,ready}=setup(true);
  await ready(1);

  rtc.cameraControls.updateMicrophoneState(
    'r1',{
      ...broadcastMic(),
      cameraMicEnabled:false
    }
  );

  await rtc.toggle();

  assert.equal(rtc.microphoneOn(),false);
});
