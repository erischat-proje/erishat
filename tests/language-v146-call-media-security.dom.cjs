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
  let tick,current;
  let pendingMedia,pendingDisplay;
  let mediaRequests=0;

  const q=s=>d.querySelector(s);
  const pause=()=>new Promise(r=>setTimeout(r,10));

  const makeTrack=kind=>({
    kind,
    enabled:true,
    stopped:false,
    stop(){this.stopped=true}
  });

  const makeStream=tracks=>({
    getTracks:()=>[...tracks],
    getAudioTracks:()=>tracks.filter(
      t=>t.kind==='audio'
    ),
    getVideoTracks:()=>tracks.filter(
      t=>t.kind==='video'
    ),
    addTrack(t){tracks.push(t)},
    removeTrack(t){
      const i=tracks.indexOf(t);
      if(i>=0)tracks.splice(i,1);
    }
  });

  const sender={
    track:null,
    async replaceTrack(track){
      this.track=track;
    }
  };

  w.RTCPeerConnection=class{
    addTrack(){}
    addTransceiver(){}
    getSenders(){return [sender]}
    getTransceivers(){
      return [{
        sender,
        receiver:{track:{kind:'video'}}
      }];
    }
    close(){}
  };

  w.ErisApiTransport={
    poll(fn){tick=fn}
  };

  w.toast=()=>{};
  w.ErisChatDM={load(){}};

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      getUserMedia(){
        mediaRequests++;

        return new Promise(resolve=>{
          pendingMedia=resolve;
        });
      },

      getDisplayMedia(){
        return new Promise(resolve=>{
          pendingDisplay=resolve;
        });
      }
    }
  });

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    async api(path,opts){
      calls.push([path,opts]);

      if(path==='/calls/active')
        return current||{};

      if(path==='/calls/rtc-config')
        return {ice_servers:[]};

      if(path.endsWith('/respond')){
        current={
          ...current,
          status:'active',
          accepted_at:new Date().toISOString()
        };

        return current;
      }

      if(path.endsWith('/signals'))return {};

      if(path.endsWith('/end')){
        current=null;
        return {};
      }

      if(path.includes('/events?after='))
        return {
          call:current,
          cursor:0,
          events:[]
        };

      throw Error('Unexpected API: '+path);
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  const incoming=async id=>{
    current={
      id,
      kind:'video',
      status:'ringing',
      incoming:true,
      peer_id:'peer',
      peer_name:'Test',
      conversation_id:'dm'
    };

    await tick();

    assert(q('.eris-call'));
  };

  await incoming('late-accept');

  q('[data-accept]').click();
  q('[data-accept]').click();

  assert.equal(mediaRequests,1);

  const delayedAudio=makeTrack('audio');
  const delayedVideo=makeTrack('video');

  await w.ErisCalls.end();

  assert.equal(q('.eris-call'),null);

  pendingMedia(makeStream([
    delayedAudio,delayedVideo
  ]));

  await pause();

  assert(delayedAudio.stopped);
  assert(delayedVideo.stopped);

  assert.equal(
    calls.filter(([path])=>
      path==='/calls/late-accept/respond'
    ).length,
    0
  );

  assert.equal(q('.eris-call'),null);

  console.log('PASS: Duplicate accept and late media permission blocked');

  async function activate(id){
    await incoming(id);

    q('[data-incoming-camera]').click();
    q('[data-accept]').click();

    const audio=makeTrack('audio');

    pendingMedia(makeStream([audio]));

    await pause();
    await tick();

    assert.equal(
      q('[data-camera]').getAttribute('aria-pressed'),
      'false'
    );

    return audio;
  }

  const audio=await activate('late-camera');

  const beforeCamera=mediaRequests;

  q('[data-camera]').click();
  q('[data-camera]').click();

  assert.equal(
    mediaRequests,
    beforeCamera+1
  );

  const lateCamera=makeTrack('video');

  await w.ErisCalls.end();

  assert(audio.stopped);

  pendingMedia(makeStream([lateCamera]));

  await pause();

  assert(lateCamera.stopped);
  assert.equal(q('.eris-call'),null);

  const cameraSignals=calls
    .filter(([p])=>
      p==='/calls/late-camera/signals')
    .map(([,o])=>JSON.parse(o.body));

  assert(!cameraSignals.some(x=>
    x.kind==='video-state'
    &&x.payload.enabled
  ));

  console.log('PASS: Late camera permission and duplicate capture blocked');

  const audio2=await activate('late-screen');

  q('[data-share]').click();

  assert.equal(typeof pendingDisplay,'function');

  const lateScreen=makeTrack('video');

  lateScreen.getSettings=()=>({
    displaySurface:'browser'
  });

  lateScreen.getCaptureHandle=()=>({
    handle:'erischat-current-tab',
    origin:w.location.origin
  });

  await w.ErisCalls.end();

  pendingDisplay(makeStream([lateScreen]));

  await pause();

  assert(audio2.stopped);
  assert(lateScreen.stopped);

  assert(!calls.some(([p,o])=>
    p==='/calls/late-screen/signals'
    &&JSON.parse(o.body).kind==='screen-state'
  ));

  assert.equal(q('.eris-call'),null);
  assert.equal(w.ErisCalls.isActive(),false);

  console.log('PASS: Late display permission stopped without signaling');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
