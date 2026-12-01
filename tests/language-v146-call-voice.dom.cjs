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
  const calls=[],toasts=[],outputs=[],opened=[];

  let pollTick;
  let mediaCalls=0;
  let peerConnections=0;
  let stopped=0;

  const pause=()=>new Promise(r=>setTimeout(r,10));

  const track={
    id:'audio-track',
    kind:'audio',
    enabled:true,
    stop(){stopped++}
  };

  const stream={
    getTracks:()=>[track],
    getAudioTracks:()=>[track],
    getVideoTracks:()=>[]
  };

  const ringing={
    id:'voice-call',
    kind:'voice',
    status:'ringing',
    incoming:true,
    peer_id:'peer',
    peer_name:'<img src=x> Test',
    conversation_id:'dm'
  };

  const active={
    ...ringing,
    status:'active',
    accepted_at:new Date(Date.now()-65000).toISOString()
  };

  let current=ringing;

  w.toast=text=>toasts.push(text);

  w.ErisApiTransport={
    poll(fn){pollTick=fn}
  };

  w.ErisChatDM={
    open(...args){
      opened.push(args);
      return Promise.resolve();
    },
    load(){}
  };

  w.RTCPeerConnection=class {
    constructor(){peerConnections++}
    addTrack(){}
    addTransceiver(){}
    close(){}
  };

  Object.defineProperty(w.navigator,'mediaDevices',{
    configurable:true,
    value:{
      getUserMedia:async config=>{
        mediaCalls++;

        assert.equal(config.video,false);
        assert(config.audio.echoCancellation);

        return stream;
      },

      enumerateDevices:async()=>[
        {
          kind:'audiooutput',
          label:'earpiece',
          deviceId:'earpiece-id'
        },
        {
          kind:'audiooutput',
          label:'speaker',
          deviceId:'speaker-id'
        }
      ]
    }
  });

  w.HTMLMediaElement.prototype.setSinkId=
    async function(id){outputs.push(id)};

  w.HTMLMediaElement.prototype.play=
    async function(){};

  w.ErisPlatform={
    getAccessToken:()=>'fixture-token',

    api:async(path,opts)=>{
      calls.push([path,opts]);

      if(path==='/calls/active')
        return current;

      if(path==='/calls/voice-call/respond'){
        assert.deepEqual(
          JSON.parse(opts.body),
          {action:'accept'}
        );

        current=active;
        return active;
      }

      if(path==='/calls/rtc-config')
        return {ice_servers:[]};

      if(path==='/calls/voice-call/signals')
        return {};

      if(path.startsWith('/calls/voice-call/events?'))
        return {call:current,cursor:0,events:[]};

      if(path==='/calls/voice-call/end')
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
  assert.equal(mediaCalls,1);
  assert.equal(peerConnections,1);

  const mic=ui.querySelector('[data-mic]');
  const output=ui.querySelector('[data-output]');
  const end=ui.querySelector('[data-end]');
  const message=ui.querySelector('[data-message]');
  const audio=ui.querySelector('.call-audio');
  const endIcon=end.querySelector('svg');

  const time=ui.querySelector('.call-time').textContent;

  assert(time.includes(':'));

  assert.equal(
    ui.querySelector('.call-status').textContent,
    'Görüşme sürüyor'
  );

  assert.equal(mic.hidden,false);
  assert.equal(output.hidden,false);
  assert.equal(track.enabled,true);

  const beforeLanguage=calls.length;

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    ui.querySelector('.call-status').textContent,
    'Danışıq davam edir'
  );

  assert.equal(
    mic.getAttribute('aria-label'),
    'Mikrofonu söndür'
  );

  assert.equal(
    end.getAttribute('aria-label'),
    'Zəngi bitir'
  );

  assert.equal(
    message.getAttribute('aria-label'),
    'Mesajlara qayıt'
  );

  assert.equal(
    ui.querySelector('.call-time').textContent,
    time
  );

  assert.equal(ui.querySelector('.call-audio'),audio);
  assert.equal(end.querySelector('svg'),endIcon);
  assert.equal(track.enabled,true);

  assert.equal(calls.length,beforeLanguage);
  assert.equal(mediaCalls,1);
  assert.equal(peerConnections,1);

  console.log('PASS: Active call language preserves time, audio and connection');

  mic.click();

  assert.equal(track.enabled,false);

  assert.equal(
    mic.getAttribute('aria-label'),
    'Mikrofonu aç'
  );

  assert.equal(
    mic.getAttribute('aria-pressed'),
    'false'
  );

  assert(toasts.includes('Mikrofon söndürüldü.'));

  w.LidyaI18n.setLanguage('tr');

  assert.equal(track.enabled,false);

  assert.equal(
    mic.getAttribute('aria-label'),
    'Mikrofonu aç'
  );

  mic.click();

  assert.equal(track.enabled,true);
  assert(toasts.includes('Mikrofon açıldı.'));

  console.log('PASS: Microphone track state survives AZ/TR switching');

  w.LidyaI18n.setLanguage('az');

  output.click();
  await pause();

  assert.deepEqual(outputs,['earpiece-id']);

  assert.equal(
    output.getAttribute('title'),
    'Telefon dinamiki aktivdir.'
  );

  assert.equal(
    output.getAttribute('aria-pressed'),
    'false'
  );

  w.LidyaI18n.setLanguage('tr');

  assert.equal(
    output.getAttribute('title'),
    'Ahize açık.'
  );

  assert.deepEqual(outputs,['earpiece-id']);

  output.click();
  await pause();

  assert.deepEqual(
    outputs,['earpiece-id','speaker-id']
  );

  assert.equal(
    output.getAttribute('title'),
    'Hoparlör açık.'
  );

  console.log('PASS: Audio output selection preserved across language changes');

  assert.equal(
    ui.querySelector('.call-name').textContent,
    '<img src=x> Test'
  );

  assert.equal(
    ui.querySelector('.call-name img'),
    null
  );

  message.click();
  await pause();

  assert(ui.classList.contains('mini'));
  assert.equal(opened.length,1);
  assert.equal(opened[0][0],'dm');

  w.LidyaI18n.setLanguage('az');

  assert.equal(
    ui.querySelector('.call-bubble')
      .getAttribute('aria-label'),
    'Zəngə qayıt'
  );

  ui.querySelector('.call-bubble').click();

  assert(!ui.classList.contains('mini'));
  assert.equal(mediaCalls,1);
  assert.equal(peerConnections,1);

  console.log('PASS: Minimized call and restore preserve active connection');

  end.click();
  await pause();

  assert.equal(d.querySelector('.eris-call'),null);
  assert.equal(stopped,1);

  assert(calls.some(([path,opts])=>
    path==='/calls/voice-call/end'
    &&opts.method==='POST'
  ));

  console.log('PASS: End call preserves API action and media cleanup');

  dom.window.close();
})().catch(error=>{
  console.error(error);
  process.exit(1);
});
