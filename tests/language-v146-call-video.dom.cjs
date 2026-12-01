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
  const calls=[],toasts=[],configs=[],replacements=[];
  let pollTick,connections=0,serial=0;
  let events=[],validCapture=false;

  const pause=()=>new Promise(r=>setTimeout(r,10));

  const makeTrack=kind=>({
    id:kind+'-'+(++serial),
    kind,
    enabled:true,
    stopped:false,
    stop(){this.stopped=true}
  });

  const makeStream=tracks=>({
    getTracks:()=>[...tracks],
    getAudioTracks:()=>tracks.filter(t=>t.kind==='audio'),
    getVideoTracks:()=>tracks.filter(t=>t.kind==='video'),
    addTrack(t){tracks.push(t)},
    removeTrack(t){
      const index=tracks.indexOf(t);
      if(index>=0)tracks.splice(index,1);
    }
  });

  const audioTrack=makeTrack('audio');
  const firstCamera=makeTrack('video');

  const localStream=makeStream([
    audioTrack,firstCamera
  ]);

  let lastCamera=firstCamera;
  let captureTrack;

  const sender={
    track:firstCamera,

    async replaceTrack(track){
      this.track=track;
      replacements.push(track);
    }
  };

  w.RTCPeerConnection=class{
    constructor(){connections++}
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

  w.HTMLMediaElement.prototype.play=
    async function(){};

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,

    value:{
      getUserMedia:async config=>{
        configs.push(config);

        if(config.audio)return localStream;

        lastCamera=makeTrack('video');

        return makeStream([lastCamera]);
      },

      getDisplayMedia:async config=>{
        assert.equal(config.audio,false);

        captureTrack=makeTrack('video');

        captureTrack.getSettings=()=>({
          displaySurface:validCapture
            ?'browser':'monitor'
        });

        captureTrack.getCaptureHandle=()=>({
          handle:'erischat-current-tab',
          origin:w.location.origin
        });

        return makeStream([captureTrack]);
      }
    }
  });

  const ringing={
    id:'video-call',
    kind:'video',
    status:'ringing',
    incoming:true,
    peer_id:'peer',
    peer_name:'<img src=x> Kamera',
    conversation_id:'dm'
  };

  const active={
    ...ringing,
    status:'active',
    accepted_at:new Date().toISOString()
  };

  let current=ringing;

  w.toast=text=>toasts.push(text);

  w.ErisApiTransport={
    poll(fn){pollTick=fn}
  };

  w.ErisChatDM={load(){}};

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    api:async(path,opts)=>{
      calls.push([path,opts]);

      if(path==='/calls/active')return current;

      if(path==='/calls/video-call/respond'){
        assert.deepEqual(
          JSON.parse(opts.body),
          {action:'accept'}
        );

        current=active;
        return active;
      }

      if(path==='/calls/rtc-config')
        return {ice_servers:[]};

      if(path==='/calls/video-call/signals')
        return {};

      if(path.startsWith('/calls/video-call/events?')){
        return {
          call:current,
          cursor:0,
          events:events.splice(0)
        };
      }

      if(path==='/calls/video-call/end')
        return {};

      throw new Error('Unexpected API: '+path);
    }
  };

  w.eval(fs.readFileSync(
    'frontend/lidya-i18n.js','utf8'
  ));

  w.LidyaI18n.setLanguage('tr');

  w.eval(fs.readFileSync(
    'frontend/dm-calls.js','utf8'
  ));

  await pollTick();

  d.querySelector('[data-accept]').click();

  await pause();
  await pollTick();

  const ui=d.querySelector('.eris-call');
  assert(ui);

  const camera=ui.querySelector('[data-camera]');
  const flip=ui.querySelector('.call-flip');
  const share=ui.querySelector('[data-share]');
  const remote=ui.querySelector('.call-remote');
  const self=ui.querySelector('.call-self');
  const phone=ui.querySelector('.call-phone');

  const signals=()=>calls
    .filter(([path])=>
      path==='/calls/video-call/signals')
    .map(([,opts])=>JSON.parse(opts.body));

  assert.equal(connections,1);
  assert.equal(configs.length,1);
  assert.equal(configs[0].video.facingMode,'user');
  assert.equal(self.srcObject,localStream);

  w.LidyaI18n.setLanguage('az');

  const previousSignals=signals().length;
  const previousReplacements=replacements.length;

  validCapture=false;

  share.click();
  await pause();

  assert.equal(captureTrack.stopped,true);
  assert.equal(signals().length,previousSignals);

  assert.equal(
    replacements.length,
    previousReplacements
  );

  assert(toasts.includes(
    'Yalnız bu LidyaChat vərəqi paylaşıla bilər; brauzeriniz bunu təsdiqləyə bilmədi.'
  ));

  assert.equal(
    share.getAttribute('aria-pressed'),
    'false'
  );

  console.log('PASS: Unapproved screen capture rejected');

  validCapture=true;

  share.click();
  await pause();

  assert.equal(captureTrack.stopped,false);

  assert.equal(
    share.getAttribute('aria-pressed'),
    'true'
  );

  assert.equal(
    share.getAttribute('aria-label'),
    'Ekran paylaşımını dayandır'
  );

  assert.deepEqual(signals().at(-1),{
    kind:'screen-state',
    payload:{enabled:true}
  });

  const sharedTrack=captureTrack;
  const beforeShareLanguage=calls.length;

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    share.getAttribute('aria-label'),
    'Ekran paylaşımını durdur'
  );

  assert.equal(sharedTrack.stopped,false);
  assert.equal(sender.track,sharedTrack);

  assert.equal(
    calls.length,beforeShareLanguage
  );

  console.log('PASS: Active screen sharing survives language switching');

  share.click();
  await pause();

  assert.equal(sharedTrack.stopped,true);
  assert.equal(sender.track,lastCamera);

  assert.equal(
    share.getAttribute('aria-pressed'),
    'false'
  );

  assert.deepEqual(signals().at(-1),{
    kind:'screen-stop',
    payload:{camera:true}
  });

  console.log('PASS: Stop sharing restores camera and original signal');

  w.LidyaI18n.setLanguage('az');

  events.push({
    kind:'screen-stop',
    payload:{camera:false}
  });

  await pollTick();

  assert(toasts.includes(
    'Qarşı tərəf ekran paylaşımını dayandırdı.'
  ));

  assert.equal(phone.hidden,false);

  assert.equal(
    ui.querySelector('.call-name').textContent,
    '<img src=x> Kamera'
  );

  assert.equal(
    ui.querySelector('.call-name img'),
    null
  );

  ui.querySelector('[data-end]').click();

  await pause();

  assert.equal(d.querySelector('.eris-call'),null);
  assert.equal(audioTrack.stopped,true);
  assert.equal(lastCamera.stopped,true);

  assert.equal(connections,1);

  console.log('PASS: Remote share-stop, safe identity and media cleanup');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
