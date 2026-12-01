const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
  const dom=new JSDOM('<html><body></body></html>',{
    url:'https://eris.test',
    runScripts:'outside-only',
    pretendToBeVisual:true
  });

  const w=dom.window,d=w.document;
  const calls=[];

  let tick,handler;
  let token='token-A',cid='dm-A';
  let pendingConversation=null;
  let mediaRequests=0,connections=0;

  const q=s=>d.querySelector(s);
  const pause=()=>new Promise(r=>setTimeout(r,0));

  w.ErisAuth={user:{id:'A'}};

  function switchUser(id){
    token='token-'+id;
    w.ErisAuth.user={id};

    w.dispatchEvent(new w.CustomEvent(
      'erischat:auth',{
        detail:{
          state:'ready',
          user:{id}
        }
      }
    ));
  }

  w.toast=()=>{};

  w.ErisApiTransport={
    poll(fn){tick=fn}
  };

  w.ErisChatDM={
    activeId:()=>cid,
    load(){}
  };

  const track={
    kind:'audio',
    enabled:true,
    stopped:false,
    stop(){this.stopped=true}
  };

  const stream={
    getTracks:()=>[track],
    getAudioTracks:()=>[track],
    getVideoTracks:()=>[]
  };

  w.RTCPeerConnection=class{
    constructor(){connections++}
    addTrack(){}
    addTransceiver(){}
    close(){}
  };

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      async getUserMedia(){
        mediaRequests++;
        return stream;
      }
    }
  });

  w.ErisPlatform={
    getAccessToken:()=>token,

    getMe:async()=>w.ErisAuth.user,

    conversation(id){
      if(pendingConversation)
        return pendingConversation;

      return Promise.resolve({
        id,type:'dm',
        members:[
          {user_id:w.ErisAuth.user.id},
          {user_id:'peer'}
        ]
      });
    },

    async api(path,opts){
      calls.push([path,opts,token]);

      return handler
        ?handler(path,opts)
        :{};
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  // Duplicate start attempts must share one consent.

  const first=w.ErisCalls.start('voice');
  const duplicate=w.ErisCalls.start('video');

  assert.equal(
    d.querySelectorAll('.eris-call-consent').length,
    1
  );

  const oldConsent=q('.eris-call-consent .agree');

  switchUser('B');

  await first;
  await duplicate;

  oldConsent.click();
  await pause();

  assert.equal(q('.eris-call-consent'),null);
  assert.equal(calls.length,0);
  assert.equal(mediaRequests,0);

  console.log('PASS: Account change closes stale fee consent');

  // Chat changes while conversation lookup is pending.

  let resolveConversation;

  pendingConversation=new Promise(resolve=>{
    resolveConversation=resolve;
  });

  const delayedStart=w.ErisCalls.start('voice');

  q('.eris-call-consent .agree').click();

  await pause();

  cid='dm-B';

  resolveConversation({
    type:'dm',
    members:[
      {user_id:'B'},
      {user_id:'old-peer'}
    ]
  });

  await delayedStart;

  pendingConversation=null;

  assert.equal(calls.length,0);
  assert.equal(mediaRequests,0);

  console.log('PASS: Stale conversation cannot initiate paid call');

  // A late active-call poll must not reopen an old call.

  let resolvePoll;

  handler=path=>{
    assert.equal(path,'/calls/active');

    return new Promise(resolve=>{
      resolvePoll=resolve;
    });
  };

  const delayedPoll=tick();

  switchUser('C');

  resolvePoll({
    id:'old-call',
    kind:'voice',
    incoming:true,
    status:'ringing',
    peer_name:'Old peer'
  });

  await delayedPoll;

  assert.equal(q('.eris-call'),null);
  assert.equal(w.ErisCalls.isActive(),false);

  console.log('PASS: Old-account polling result ignored');

  // End call while RTC configuration is still pending.

  let resolveRTC;

  const incoming={
    id:'rtc-pending',
    kind:'voice',
    incoming:true,
    status:'ringing',
    peer_id:'peer',
    peer_name:'Peer',
    conversation_id:'dm-C'
  };

  handler=(path,opts)=>{
    if(path==='/calls/active')
      return incoming;

    if(path.endsWith('/respond')){
      assert.deepEqual(
        JSON.parse(opts.body),
        {action:'accept'}
      );

      return {...incoming,status:'active'};
    }

    if(path==='/calls/rtc-config'){
      return new Promise(resolve=>{
        resolveRTC=resolve;
      });
    }

    if(path.endsWith('/end'))return {};

    throw Error('Unexpected API: '+path);
  };

  await tick();

  q('[data-accept]').click();

  await pause();

  assert.equal(typeof resolveRTC,'function');
  assert.equal(mediaRequests,1);

  await w.ErisCalls.end();

  assert(track.stopped);

  switchUser('D');

  resolveRTC({ice_servers:[]});

  await pause();

  assert.equal(connections,0);
  assert.equal(q('.eris-call'),null);

  assert(!calls.some(([path])=>
    path==='/calls/rtc-pending/signals'
  ));

  console.log('PASS: Late RTC configuration cannot recreate connection');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
