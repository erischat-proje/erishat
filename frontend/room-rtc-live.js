(() => {
  'use strict';
  const peers=new Map(), known=new Set(), sounds=new Map(), pendingIce=new Map(), reconnectTimers=new Map();
  let stream=null, iceServers=[{urls:'stun:stun.l.google.com:19302'}], myId=null;
  let microphoneSeat=null;
  let roomGeneration=0, configRoom=null, configPromise=null, seatCheckBusy=false, micBusy=false;
  let messageQueue=Promise.resolve(), configRetryTimer=null;
  const peerQueues=new Map(), signalCounts=new Map(), recoveryAttempts=new Map();
  // Invalidate queued work when a participant leaves and rejoins.
  const peerEpochs=new Map();
  function retireMember(id){
    peerEpochs.set(id,(peerEpochs.get(id)||0)+1);
    recoveryAttempts.delete(id);
    offerJobs.delete(id);
    // A returning participant must not wait for old peer jobs.
    peerQueues.delete(id);
    signalCounts.delete(id);
  }
  let autoSeat=null, autoRoom=null, manualMicOff=false, autoAttempted=false;
  let micRequest=0, outputResumeBusy=false, lastAudioNotice=0, configFetchedAt=0;
  // New captures must wait until the previous microphone is detached.
  let microphoneCleanup=Promise.resolve();
  // Tracks waiting for cleanup, including from an old room.
  const pendingMicTracks=new Set();
  // Identify the capture operation independently of cancellation.
  let activeMicStart=0;
  // Keep automatic seat cancellation separate from manual mute.
  let seatCancellationRequest=0;
  const diagnostics={configErrors:0,signalErrors:0,audioBlocked:0,recoveries:0};
  async function rtcConfigRequest(room){
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10000);
    try{return await window.ErisPlatform.api('/rooms/'+encodeURIComponent(room)+'/rtc-config',{signal:controller.signal})}
    finally{clearTimeout(timer)}
  }
  function enqueuePeer(id,operation){
    const generation=roomGeneration, epoch=peerEpochs.get(id)||0;
    const count=signalCounts.get(id)||0;
    if(count>=128){diagnostics.signalErrors++;return Promise.resolve()}
    signalCounts.set(id,count+1);
    const job=(peerQueues.get(id)||Promise.resolve()).then(()=>{
      if(generation===roomGeneration&&
         epoch===(peerEpochs.get(id)||0)&&
         known.has(id))return operation();
    }).catch(e=>{
      if(generation!==roomGeneration||
         epoch!==(peerEpochs.get(id)||0))return;
      diagnostics.signalErrors++;
      console.warn('[LidyaChat] ses bağlantı işlemi',e);
      const pc=peers.get(id);
      if(pc)scheduleRecovery(id,pc,1500);
    })
      .finally(()=>{
        // Old participant jobs cannot alter a new epoch's counters.
        if(generation!==roomGeneration||
           epoch!==(peerEpochs.get(id)||0))return;
        signalCounts.set(
          id,Math.max(0,(signalCounts.get(id)||1)-1)
        );
        if(peerQueues.get(id)===job){
          peerQueues.delete(id);
          signalCounts.delete(id);
        }
      });
    peerQueues.set(id,job);return job;
  }
  const offerJobs=new Map();
  // Limit repeated network recovery signals per peer.
  const networkRecoveryAt=new Map();
  const NETWORK_RECOVERY_COOLDOWN=5000;
  const currentRoom=()=>String(window.ErisCurrentRoomId||window.currentRoomId||'');
  async function loadConfig(){
    const room=currentRoom(), generation=roomGeneration;
    if(!room)throw new Error('Oda açık değil.');
    if(configRoom===room && configPromise&&(configFetchedAt===0||Date.now()-configFetchedAt<300000))return configPromise;
    configRoom=room;configFetchedAt=0;
    const job=rtcConfigRequest(room).then(cfg=>{
      if(generation!==roomGeneration||currentRoom()!==room)throw new Error('Oda değişti.');
      if(!Array.isArray(cfg.ice_servers)||!cfg.ice_servers.length)throw new Error('Ses bağlantı ayarları alınamadı.');
      iceServers=cfg.ice_servers;
      configFetchedAt=Date.now();
      for(const pc of peers.values()){try{pc.setConfiguration({iceServers})}catch{}}
      return cfg;
    });
    configPromise=job;
    try{return await job}catch(error){if(configPromise===job){configPromise=null;configRoom=null}diagnostics.configErrors++;throw error}
  }
  const audioConstraints={echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1};
  const analysers=new Map();
  let audioContext=null,speakingFrame=0;
  const micStates=new Map();
  let micSessionRoom=null,micViewRoom=null;
  let lastMicSocket=null,lastMicValue=null,micRetryTimer=null;

  let voiceMode='pending',voiceRoom=null,voiceReady=false;
  let sfuClient=null,sfuSeat=null;
  let sfuObservedSeat=null;
  let sfuManualOff=false;
  let sfuAutoAttempted=false;
  let sfuSeatMuted=false;

  // CAMERA_V116B4
  const CAMERA_MIC_SEAT='camera';
  let cameraMic=null;

  function currentCameraMic(){
    return cameraMic?.roomId===voiceRoom
      ? cameraMic : null;
  }

  function updateCameraMicrophone(roomId,state){
    if(String(roomId)!==voiceRoom)return false;

    const previous=currentCameraMic();

    const next=state?.enabled===true &&
      state.mode==='camera'
      ? {
          roomId:String(roomId),
          allowed:
            state.cameraMicEnabled===true &&
            state.cameraMicAllowed===true &&
            state.hasSlot===true
        }
      : null;

    cameraMic=next;

    if(!previous&&!next)return true;

    // Mode changes and moderation never auto-start
    // microphone capture.

    if(!previous||!next||!next.allowed){
      sfuManualOff=true;
      sfuAutoAttempted=true;
    }

    const local=sfuClient?.state();

    if(local?.microphone||local?.pending){
      if(next){
        if(!next.allowed||sfuSeat!==CAMERA_MIC_SEAT)
          stop().catch(()=>{});
      }else if(previous){
        stop().catch(()=>{});
      }
    }

    return true;
  }
  let sfuStopping=null;
  let sfuCleanup=Promise.resolve();
  const sfuSpeakers=new Set();

  function clearSfuSpeakers(){
    for(const id of sfuSpeakers)markSpeaking(id,false);
    sfuSpeakers.clear();
  }

  function releaseSfu(){
    const old=sfuClient;
    sfuClient=null;
    sfuSeat=null;
    clearSfuSpeakers();
    if(old){
      sfuCleanup=Promise.allSettled([
        sfuCleanup,old.close()
      ]);
    }
    return sfuCleanup;
  }

  function prepareVoice(roomId){
    const id=String(roomId||'');
    if(voiceRoom!==id){
      if(voiceRoom)leaveRoom();
      voiceRoom=id;
      voiceMode='pending';
    }
    voiceReady=false;
  }

  function transportClosed(terminal){
    voiceReady=false;
    if(voiceMode!=='livekit')return;
    if(terminal)leaveRoom();
    else {
      const state=sfuClient?.state();
      if(state?.microphone||state?.pending)
        sfuManualOff=true;
      stop().catch(()=>{});
      sfuClient?.stopCamera?.()?.catch(()=>{});
    }
  }

  async function beginSfu(d,id){
    voiceMode='livekit';
    voiceRoom=id;
    voiceReady=true;
    myId=String(d.user_id);
    micSessionRoom=id;
    micViewRoom=currentRoom();
    micStates.clear();
    applyMicSnapshot(d);
    lastMicSocket=null;
    lastMicValue=null;

    if(['connected','connecting','reconnecting']
       .includes(sfuClient?.state().status)){
      show();showOutput();
      syncSeatMicrophone();
      return;
    }

    releaseSfu();

    if(!window.LivekitClient?.Room||
       !window.LidyaSFUClient?.createClient||
       !window.LidyaSFUMicrophone?.createMicrophone){
      roomRtcToast('Oda bağlantısı henüz hazır değil.');
      return;
    }

    const cameraFactory =
      window.LidyaCameraFactory?.createFactory({
        captureModule: window.LidyaCameraCapture,
        publisherModule: window.LidyaCameraPublisher,
        permissionModule: window.LidyaCameraPermission,
        apiModule: window.LidyaCameraAPI
      }) || null;

    const client=window.LidyaSFUClient.createClient({
      sdk:window.LivekitClient,
      api:(path,options)=>window.ErisPlatform.api(path,options),
      audioHost:document.body,
      isBlocked:id=>isBlocked(id),
      outputEnabled,
      cameraFactory,
      microphoneFactory:
        window.LidyaSFUMicrophone.createMicrophone,
      onState:()=>{
        if(sfuClient!==client)return;
        if(client.state().status!=='connected')
          clearSfuSpeakers();
        show();showOutput();
      },
      onSpeakers:people=>{
        if(sfuClient!==client)return;
        const fresh=new Set();
        for(const person of people){
          const uid=person.identity;
          if(isBlocked(uid))continue;
          if(uid===myId&&!microphoneOn())continue;
          fresh.add(uid);
          markSpeaking(uid,true,
            Math.min(1,Math.max(0,person.level)));
        }
        for(const uid of sfuSpeakers){
          if(!fresh.has(uid))markSpeaking(uid,false);
        }
        sfuSpeakers.clear();
        for(const uid of fresh)sfuSpeakers.add(uid);
      }
    });

    sfuClient=client;

    try{
      await sfuCleanup;
      if(sfuClient!==client||
         voiceRoom!==id||!voiceReady)return;
      await client.connect(id);
      if(sfuClient===client&&voiceReady)
        syncSeatMicrophone();
    }catch{
      if(sfuClient===client)
        roomRtcToast('Odaya bağlanılamadı.');
    }

    if(sfuClient===client){
      show();showOutput();
    }
  }

  async function startSfuMicrophone(seat){
    const client=sfuClient;

    const camera=currentCameraMic();

    const denied=seat===CAMERA_MIC_SEAT
      ? camera?.allowed!==true
      : Boolean(camera)||sfuSeatMuted;

    if(!voiceReady||!client||!seat||
       denied||sfuStopping||
       client.state().status!=='connected')
      return false;

    if(client.state().microphone||
       client.state().pending)
      return false;

    sfuSeat=seat;
    sfuAutoAttempted=true;

    try{
      const started=await client.startMicrophone();

      if(sfuClient===client&&
         sfuSeat===seat&&!started)
        sfuSeat=null;

      return started;

    }catch{
      if(sfuClient===client&&sfuSeat===seat){
        sfuSeat=null;
        roomRtcToast('Mikrofon açılamadı.');
      }
      return false;
    }
  }

  async function toggleSfuMicrophone(){
    const client=sfuClient;

    if(!voiceReady||!client||
       client.state().status!=='connected')
      return roomRtcToast(
        'Oda bağlantısı henüz hazır değil.'
      );

    const state=client.state();

    if(state.microphone||state.pending){
      sfuManualOff=true;
      return stop();
    }

    const camera=currentCameraMic();

    if(camera){
      if(camera.allowed!==true)
        return roomRtcToast(
          'Mikrofon için yayına katıl.'
        );

      sfuManualOff=false;

      return startSfuMicrophone(
        CAMERA_MIC_SEAT
      );
    }

    const seat=Number(
      window.__erisRoomPermissions?.current_user_seat
    );

    if(!seat)
      return roomRtcToast(
        'Mikrofon için önce boş bir koltuğa otur.'
      );

    if(sfuSeatMuted)
      return roomRtcToast(
        'Bu koltuğun mikrofonu susturuldu.'
      );

    sfuManualOff=false;

    return startSfuMicrophone(seat);
  }

  function microphoneOn(){
    if(voiceMode==='livekit'){
      return sfuClient?.state().microphone===true;
    }
    return !!stream&&stream.getAudioTracks().some(
      t=>t.enabled&&t.readyState==='live'
    );
  }

  function roomRtcTr(key){
    return typeof window!=='undefined'
      ?window.LidyaI18n?.t(key)??key:key;
  }

  function roomRtcLabel(node,key){
    if(!node)return;
    node.setAttribute('data-l10n-title',key);
    node.setAttribute('data-l10n-aria-label',key);
    node.title=roomRtcTr(key);
    node.setAttribute('aria-label',roomRtcTr(key));
    // V1413A1: replace the initial reference-UI dynamic bindings as well.
    window.LidyaI18n?.bindText?.(node,key,[],'title');
    window.LidyaI18n?.bindText?.(node,key,[],'aria-label');
  }

  function roomRtcToast(key){
    window.toast?.(roomRtcTr(key));
  }

  function paintMicBadges(){
    document.querySelectorAll('#erisRoomSurface .eris-seat').forEach(seat=>{
      const uid=String(seat.dataset.userId||'');
      const moderated=seat.dataset.muted==='true';
      const local=uid&&uid===myId&&micViewRoom===currentRoom();
      const status=local?microphoneOn():(
        micViewRoom===currentRoom()?micStates.get(uid):undefined
      );
      const off=!!uid&&(moderated||status===false);
      let badge=seat.querySelector('.lidya-mic-off');
      if(!off){
        badge?.remove();
        return;
      }
      if(!badge){
        badge=document.createElement('span');
        badge.className='lidya-mic-off';
        badge.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8M3 3l18 18"/></svg>';
        seat.querySelector('.seat-pod')?.append(badge);
      }
      const label=moderated?
        'Yönetim tarafından susturuldu':'Mikrofon kapalı';
      roomRtcLabel(badge,label);
      markSpeaking(uid,false);
    });
  }

  function publishMicState(force=false,retry=true){
    paintMicBadges();
    const ws=socket();
    if(!myId||!currentRoom()||micViewRoom!==currentRoom()||!ws||
       ws.readyState!==WebSocket.OPEN)return;
    const value=microphoneOn();
    if(!force&&ws===lastMicSocket&&value===lastMicValue)return;
    try{
      ws.send(JSON.stringify({
        type:'rtc_mic_state',mic_on:value
      }));
      lastMicSocket=ws;
      lastMicValue=value;
      clearTimeout(micRetryTimer);
      micRetryTimer=null;
      if(value&&retry){
        const room=currentRoom();
        micRetryTimer=setTimeout(()=>{
          micRetryTimer=null;
          if(socket()===ws&&currentRoom()===room&&
             microphoneOn())publishMicState(true,false);
        },650);
      }
    }catch{}
  }

  function applyMicSnapshot(d){
    if(!Array.isArray(d.mic_states))return;
    if(String(d.room_id)!==micSessionRoom||
       micViewRoom!==currentRoom())return;

    micStates.clear();
    for(const row of d.mic_states){
      if(row&&typeof row.mic_on==='boolean'&&row.user_id){
        micStates.set(String(row.user_id),row.mic_on);
      }
    }
    paintMicBadges();
  }

  function speakingStyle(){
    if(document.getElementById('eris-rtc-speaking-style'))return;
    const x=document.createElement('style');x.id='eris-rtc-speaking-style';
    x.textContent=`
      #erisRoomSurface .lidya-mic-off{
        position:absolute;
        right:0;
        bottom:0;
        width:20px;
        height:20px;
        border:1.5px solid #fff;
        border-radius:50%;
        background:#c62838;
        color:#fff;
        display:grid;
        place-items:center;
        z-index:12;
        pointer-events:none;
        box-shadow:0 2px 6px #0005;
        box-sizing:border-box;
      }
      #erisRoomSurface .lidya-mic-off svg{
        width:13px;height:13px;
      }

      #erisRoomSurface .eris-seat.rtc-speaking{animation:none!important}
      #erisRoomSurface .eris-seat .eris-voice-ring{
        position:absolute;inset:-3%;border:2px solid #c6afff;
        border-radius:50%;pointer-events:none;z-index:4;
        opacity:var(--eris-voice-opacity,0);
        transform:scale(var(--eris-voice-scale,1));
        transition:opacity .12s linear,transform .07s linear;
        box-shadow:0 0 10px #a57cff44;
      }

      @media(prefers-reduced-motion:reduce){
        #erisRoomSurface .eris-seat .eris-voice-ring{
          transform:none;transition:opacity .12s linear
        }
      }
    `;
    document.head.append(x);
  }
  function markSpeaking(id,on,level=0){
    document.querySelectorAll('#erisRoomSurface .eris-seat').forEach(seat=>{
      if(String(seat.dataset.userId||'')!==String(id))return;
      if(seat.dataset.muted==='true'||
         (String(id)!==myId&&micViewRoom===currentRoom()&&
          micStates.get(String(id))===false))on=false;
      seat.classList.remove('rtc-speaking');
      let ring=seat.querySelector('.eris-voice-ring');
      if(!ring&&on){
        ring=document.createElement('span');
        ring.className='eris-voice-ring';
        ring.setAttribute('aria-hidden','true');
        seat.append(ring);
      }
      if(!ring)return;
      ring.style.setProperty('--eris-voice-opacity',on?String(.4+level*.5):'0');
      ring.style.setProperty('--eris-voice-scale',String(1+level*.07));
    });
  }
  function watchLevel(id,media){
    try{
      unwatchLevel(id);
      audioContext ||= new (window.AudioContext||window.webkitAudioContext)();
      audioContext.resume?.().catch(()=>{});
      const source=audioContext.createMediaStreamSource(media);
      const analyser=audioContext.createAnalyser();
      analyser.fftSize=512;
      source.connect(analyser);
      analysers.set(String(id),{
        source,analyser,media,
        data:new Uint8Array(analyser.fftSize),
        level:0,lastVoice:0
      });
      if(!speakingFrame)scanLevels();
    }catch(e){console.warn('[LidyaChat] konuşma göstergesi başlatılamadı',e)}
  }
  function scanLevels(){
    speakingFrame=requestAnimationFrame(scanLevels);
    const now=performance.now();
    for(const [id,x] of analysers){
      x.analyser.getByteTimeDomainData(x.data);
      let sum=0;
      for(const v of x.data){const n=(v-128)/128;sum+=n*n}
      const audible=audioContext.state==='running'&&
        x.media.getAudioTracks().some(t=>t.enabled&&!t.muted&&t.readyState==='live');
      const rms=audible?Math.sqrt(sum/x.data.length):0;
      const threshold=(x.lastVoice&&now-x.lastVoice<160) ? .012 : .018;
      if(rms>threshold)x.lastVoice=now;
      const on=audible&&x.lastVoice>0&&now-x.lastVoice<160;
      const target=on?Math.min(1,Math.max(0,(rms-.012)/.16)):0;
      x.level+=(target-x.level)*(target>x.level ? .6 : .22);
      markSpeaking(id,on,x.level);
    }
  }
  function unwatchLevel(id){
    const x=analysers.get(String(id));
    if(x){
      try{x.source.disconnect();x.analyser.disconnect()}catch{}
      analysers.delete(String(id));
    }
    markSpeaking(id,false);
    if(!analysers.size&&speakingFrame){
      cancelAnimationFrame(speakingFrame);speakingFrame=0;
    }
  }
  async function checkMicrophoneSeat(){
    if(voiceMode!=='webrtc'){
      syncSeatMicrophone();return;
    }
    if(!stream){syncSeatMicrophone();return}if(seatCheckBusy)return;
    const checkedStream=stream, room=currentRoom(), generation=roomGeneration;
    if(!room)return;
    seatCheckBusy=true;
    try{
      const cfg=await rtcConfigRequest(room);
      if(generation!==roomGeneration||stream!==checkedStream||currentRoom()!==room)return;
      if(cfg.muted||!cfg.seat_number||Number(cfg.seat_number)!==Number(microphoneSeat)){
        await stop();
        roomRtcToast(cfg.muted?'Koltuk mikrofonun yetkili tarafından susturuldu.':'Koltuktan ayrıldığın için mikrofon kapandı.');
      }
    }catch(e){
      if(generation===roomGeneration&&stream===checkedStream&&[401,403,404].includes(e.status)){
        await stop();roomRtcToast('Oda erişimi sona erdi; mikrofon kapatıldı.');
      }
    }finally{seatCheckBusy=false}
  }
  window.setInterval(checkMicrophoneSeat,2500);

  let outputEnabled=(()=>{try{return localStorage.getItem('eris_room_audio_output')!=='false'}catch{return true}})();
  const blockedAudio=new Set();
  function audioState(){
    if(voiceMode==='livekit'){
      const state=sfuClient?.state();
      return {
        microphone:state?.microphone===true,
        pending:state?.pending===true,
        output:outputEnabled,
        blocked:state?.blocked===true,
        provider:'livekit'
      };
    }
    return {
      microphone:!!stream,pending:micBusy,
      output:outputEnabled,
      blocked:blockedAudio.size>0,
      provider:voiceMode
    };
  }
  function notifyAudio(){window.dispatchEvent(new CustomEvent("erischat:room-audio-state",{detail:audioState()}))}
  // LIDYA_AUDIO_HARDENING_V4: do not reset saved output preference.
  const isBlocked=id=>!!window.ErisRoomBlocks?.has?.(String(id));
  function syncBlockedAudio(){
    if(voiceMode==='livekit'){
      sfuClient?.refreshBlocks();
      for(const id of sfuSpeakers){
        if(isBlocked(id))markSpeaking(id,false);
      }
      return;
    }
    for(const [id,audio] of sounds){
      audio.muted=!outputEnabled||isBlocked(id);
      if(!audio.muted)playAudio(audio);
    }
  }

  async function resumeRoomAudio(){
    if(voiceMode==='livekit'){
      sfuClient?.refreshBlocks();return;
    }
    if(!outputEnabled||outputResumeBusy)return;
    outputResumeBusy=true;
    try{
      try{await audioContext?.resume?.()}catch{}
      await Promise.allSettled([...sounds].map(async([id,audio])=>{
        audio.muted=!outputEnabled||isBlocked(id);
        if(!audio.muted && audio.srcObject)await playAudio(audio);
      }));
    }finally{outputResumeBusy=false}
  }
  async function playAudio(audio){
    const generation=roomGeneration;
    try{await audio.play();if(generation!==roomGeneration||![...sounds.values()].includes(audio))return;blockedAudio.delete(audio);showOutput()}catch(e){
      if(e.name==='AbortError'||generation!==roomGeneration||![...sounds.values()].includes(audio))return;
      blockedAudio.add(audio);showOutput();diagnostics.audioBlocked++;
      if(Date.now()-lastAudioNotice>15000){lastAudioNotice=Date.now();roomRtcToast('Oda sesini başlatmak için ses düğmesine dokun.')}
    }
  }
  function unlockRoomAudio(){
    if(voiceMode==='livekit'){
      sfuClient?.unlockAudio().catch(()=>{});
      return;
    }
    if(!currentRoom())return;
    try{audioContext ||= new (window.AudioContext||window.webkitAudioContext)();audioContext.resume?.().catch(()=>{})}catch{}
    resumeRoomAudio().catch(()=>{});
  }

  document.addEventListener('pointerdown',unlockRoomAudio,{passive:true});
  document.addEventListener('touchstart',unlockRoomAudio,{passive:true});
  document.addEventListener('keydown',unlockRoomAudio);
  window.addEventListener('erischat:room-blocks-updated',syncBlockedAudio);
  const socket=()=>window.__erisRoomSocket;
  const signal=(type,to_user_id,payload)=>{const ws=socket();if(ws?.readyState!==WebSocket.OPEN)return false;try{ws.send(JSON.stringify({type,to_user_id,payload}));return true}catch{return false}};
  const button=()=>document.getElementById('erisRoomMicInline');
  const outputButton=()=>document.getElementById('erisRoomAudioOutput');
  function show(){publishMicState();notifyAudio();const b=button();if(!b)return;b.classList.toggle('on',audioState().microphone);b.textContent='🎙️';b.setAttribute('aria-pressed',String(audioState().microphone));roomRtcLabel(b,audioState().pending?'Mikrofon izni bekleniyor':audioState().microphone?'Mikrofon açık — kapat':'Mikrofon kapalı — aç')}
  function showOutput(){notifyAudio();const b=outputButton();if(!b)return;b.textContent=outputEnabled?'🔊':'🔈';b.classList.toggle('on',outputEnabled&&!audioState().blocked);b.setAttribute('aria-pressed',String(outputEnabled));roomRtcLabel(b,audioState().blocked&&outputEnabled?'Oda sesini başlat':outputEnabled?'Oda sesini kapat':'Oda sesini aç')}
  async function toggleOutput(){
    if(outputEnabled&&audioState().blocked){unlockRoomAudio();return}
    outputEnabled=!outputEnabled;localStorage.setItem('eris_room_audio_output',String(outputEnabled));
    for(const [id,audio] of sounds)audio.muted=!outputEnabled||isBlocked(id);
    if(voiceMode==='livekit'){
      sfuClient?.setOutput(outputEnabled);
    }
    if(outputEnabled)await resumeRoomAudio();
    showOutput();roomRtcToast(outputEnabled?'Oda sesleri açıldı.':'Oda sesleri kapatıldı.');
  }
  function shouldInitiate(id){return Boolean(myId&&id&&myId<id)}
  // Connected transport alone does not guarantee incoming audio.
  // A silent or muted speaker still has a valid live audio track.
  function hasLiveRemoteAudio(pc){
    try{
      return pc.getReceivers().some(r=>
        r.track?.kind==='audio' &&
        r.track.readyState==='live'
      );
    }catch{return false}
  }
  async function flushIce(id,pc){
    if(peers.get(id)!==pc)return;
    const queued=pendingIce.get(id)||[];
    pendingIce.delete(id);
    for(const candidate of queued){
      // Stop if this connection was replaced during an await.
      if(peers.get(id)!==pc||
         pc.signalingState==='closed')return;
      if(candidate._eris_offer&&pc._erisOffer&&
         candidate._eris_offer!==pc._erisOffer)continue;
      try{
        await pc.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      }catch(e){
        console.warn(
          '[LidyaChat] ICE aday sinyali uygulanamadi',e
        );
      }
    }
  }
  function drop(id){
    networkRecoveryAt.delete(id);
    unwatchLevel(id);clearTimeout(reconnectTimers.get(id));reconnectTimers.delete(id);pendingIce.delete(id);
    const pc=peers.get(id);peers.delete(id);
    if(pc){pc.onicecandidate=null;pc.ontrack=null;pc.onnegotiationneeded=null;pc.onconnectionstatechange=null;pc.oniceconnectionstatechange=null;try{pc.close()}catch{}}
    const audio=sounds.get(id);if(audio){audio.pause?.();audio.srcObject=null;audio.remove()}sounds.delete(id);if(audio)blockedAudio.delete(audio);showOutput();
  }
  function peer(id){
    const previous=peers.get(id);if(previous&&previous.signalingState!=='closed')return previous;
    if(previous)drop(id);
    const pc=new RTCPeerConnection({iceServers});peers.set(id,pc);
    pc.onicecandidate=e=>{if(peers.get(id)===pc&&e.candidate)signal('rtc_ice',id,{...e.candidate.toJSON(),_eris_offer:pc._erisOffer})};
    pc.ontrack=e=>{
      if(peers.get(id)!==pc||e.track.kind!=='audio')return;pc._erisTrackEnded=false;
      let audio=sounds.get(id);
      if(!audio){audio=document.createElement('audio');audio.autoplay=true;audio.playsInline=true;audio.setAttribute('playsinline','');audio.volume=1;audio.dataset.rtcUser=id;audio.style.display='none';document.body.append(audio);sounds.set(id,audio)}
      const media=e.streams?.[0]||new MediaStream([e.track]);
      audio.muted=!outputEnabled||isBlocked(id);audio.srcObject=media;
      unwatchLevel(id);watchLevel(id,media);
      e.track.addEventListener('unmute',()=>{if(peers.get(id)===pc&&outputEnabled&&!isBlocked(id))playAudio(audio)});
      e.track.addEventListener('ended',()=>{if(peers.get(id)===pc){pc._erisTrackEnded=true;scheduleRecovery(id,pc,1000)}},{once:true});
      if(outputEnabled&&!isBlocked(id))playAudio(audio);
    };
    pc.onnegotiationneeded=()=>{if(shouldInitiate(id))offer(id)};
    const connectionChanged=()=>{
      if(peers.get(id)!==pc)return;
      if(pc.connectionState==='connected'&&pc.iceConnectionState!=='failed'&&!pc._erisTrackEnded&&hasLiveRemoteAudio(pc)){
        clearTimeout(reconnectTimers.get(id));reconnectTimers.delete(id);recoveryAttempts.delete(id);resumeRoomAudio();return;
      }
      if(pc.connectionState==='connected'&&!hasLiveRemoteAudio(pc)){
        // Wait for the incoming track before attempting recovery.
        scheduleRecovery(id,pc,10000);
        return;
      }
      if(pc.connectionState==='failed'||pc.iceConnectionState==='failed'){scheduleRecovery(id,pc,1000)}
      else if(pc.connectionState==='disconnected'||pc.iceConnectionState==='disconnected'){scheduleRecovery(id,pc,3000)}
    };
    pc.onconnectionstatechange=connectionChanged;pc.oniceconnectionstatechange=connectionChanged;
    // The incoming offer supplies the receiving transceiver. Creating another
    // before SRD can leave the microphone attached to an unused audio m-line.
    if(shouldInitiate(id))pc.addTransceiver('audio',{direction:'sendrecv'});
    scheduleRecovery(id,pc,20000);
    return pc;
  }
  async function attachMicrophone(id){
    if(!stream)return;
    const pc=peer(id);
    const track=stream.getAudioTracks()[0];
    if(!track)return;

    let trx=pc.getTransceivers().find(t=>
      t.receiver?.track?.kind==='audio' && !t.stopped
    );

    if(!trx){
      trx=pc.addTransceiver('audio',{direction:'sendrecv'});
    }

    if(trx.sender.track!==track){
      await trx.sender.replaceTrack(track);
    }

    if(!trx.stopped && trx.direction!=='sendrecv'){
      try{trx.direction='sendrecv'}catch{}
    }
  }

  function scheduleRecovery(id,pc,delay){
    const deadline=Date.now()+delay;

    if(reconnectTimers.has(id)){
      if((pc._erisRecoveryDeadline??Infinity)<=deadline)return;

      clearTimeout(reconnectTimers.get(id));
      reconnectTimers.delete(id);
    }

    pc._erisRecoveryDeadline=deadline;
    const generation=roomGeneration;
    reconnectTimers.set(id,setTimeout(()=>{
      reconnectTimers.delete(id);
      if(generation!==roomGeneration||peers.get(id)!==pc||!known.has(id))return;
      if(pc.connectionState==='connected'&&pc.iceConnectionState!=='failed'&&!pc._erisTrackEnded&&hasLiveRemoteAudio(pc))return;
      // Do not consume recovery attempts while signaling is offline.
      // Room websocket reconnect will also refresh the RTC roster.
      if(socket()?.readyState!==WebSocket.OPEN){
        scheduleRecovery(id,pc,5000);
        return;
      }
      enqueuePeer(id,async()=>{
        if(socket()?.readyState!==WebSocket.OPEN)return;
        if(peers.get(id)!==pc)return;
        const attempts=(recoveryAttempts.get(id)||0)+1;recoveryAttempts.set(id,attempts);diagnostics.recoveries++;
        if(attempts%3===0||pc._erisTrackEnded){
          drop(id);
          // Keep recovery alive even if the reset signal is lost.
          // Listening must not depend on owning a microphone.
          if(!known.has(id)||socket()?.readyState!==WebSocket.OPEN)return;
          peer(id);
          if(shouldInitiate(id)){
            await makeOffer(id,true);
          }else{
            signal('rtc_reconnect',id,{reset:true});
          }
          return;
        }
        if(shouldInitiate(id)){
          if(pc.signalingState==='have-local-offer')await pc.setLocalDescription({type:'rollback'});
          try{pc.restartIce?.()}catch{}
          await makeOffer(id,true);
        }else signal('rtc_reconnect',id,{reset:false});
        const active=peers.get(id);if(active)scheduleRecovery(id,active,Math.min(30000,5000*attempts));
      });
    },delay));
  }
  function offer(id,restart=false){
    if(offerJobs.has(id))return offerJobs.get(id);
    const job=enqueuePeer(id,()=>makeOffer(id,restart)).finally(()=>{if(offerJobs.get(id)===job)offerJobs.delete(id)});
    offerJobs.set(id,job);return job;
  }
  async function makeOffer(id,restart=false){
    if(id===myId||!shouldInitiate(id)||!socket()||socket().readyState!==WebSocket.OPEN)return;

    const generation=roomGeneration, signalingSocket=socket();
    const epoch=peerEpochs.get(id)||0;
    await loadConfig();
    if(generation!==roomGeneration||
       epoch!==(peerEpochs.get(id)||0)||
       socket()!==signalingSocket)return;
    if(!known.has(id)||socket()?.readyState!==WebSocket.OPEN)return;
    const pc=peer(id);

    if(stream){
      for(const track of stream.getTracks()){
        if(pc.getSenders().some(sender=>sender.track===track))continue;

        const reusable=pc.getTransceivers().find(t=>
          t.receiver?.track?.kind==='audio' &&
          !t.sender?.track &&
          !t.stopped
        );

        if(reusable){
          await reusable.sender.replaceTrack(track);
          try{reusable.direction='sendrecv'}catch{}
        }else{
          pc.addTrack(track,stream);
        }
      }
    }

    if(generation!==roomGeneration||
       epoch!==(peerEpochs.get(id)||0)||
       peers.get(id)!==pc||
       socket()!==signalingSocket)return;
    if(pc.signalingState!=='stable')return;

    pc._erisOffer=String(roomGeneration)+'-'+Date.now()+'-'+Math.random().toString(36).slice(2);
    const desc=await pc.createOffer({
      iceRestart:restart||pc.iceConnectionState==='failed'
    });

    if(generation!==roomGeneration||
       epoch!==(peerEpochs.get(id)||0)||
       peers.get(id)!==pc||
       socket()!==signalingSocket)return;
    await pc.setLocalDescription(desc);
    if(generation!==roomGeneration||
       epoch!==(peerEpochs.get(id)||0)||
       peers.get(id)!==pc||
       socket()!==signalingSocket)return;
    signal('rtc_offer',id,{type:pc.localDescription.type,sdp:pc.localDescription.sdp,_eris_offer:pc._erisOffer});
  }

  function message(d){
    if(!d||typeof d.type!=='string')return Promise.resolve();

    if(d.type==='rtc_ready'){
      const id=String(
        d.room_id||socket()?.__erisRoomId||currentRoom()
      );
      if(!id||(socket()?.__erisRoomId&&
         String(socket().__erisRoomId)!==id))
        return Promise.resolve();

      const provider=d.voice_provider??'webrtc';

      if(voiceRoom!==id||
         (voiceMode!=='pending'&&voiceMode!==provider)){
        leaveRoom();
      }

      voiceRoom=id;

      if(provider==='livekit')return beginSfu(d,id);

      if(provider!=='webrtc'){
        voiceMode='pending';voiceReady=false;
        return Promise.resolve();
      }

      voiceMode='webrtc';voiceReady=true;

    }else if(voiceMode==='livekit'){
      if(d.type==='rtc_mic_snapshot')applyMicSnapshot(d);
      if(d.type==='room_seat_muted')return handleMessage(d);
      return Promise.resolve();
    }else if(voiceMode==='pending'){
      return Promise.resolve();
    }
    if(d.type==='rtc_mic_snapshot'){
      applyMicSnapshot(d);
      return Promise.resolve();
    }
    if(d.type==='rtc_ready'){
      micStates.clear();
      micSessionRoom=String(d.room_id||currentRoom());
      micViewRoom=currentRoom();
      lastMicSocket=null;lastMicValue=null;
      applyMicSnapshot(d);
      // A new signaling session must not wait for an old queue.
      // Old queued operations are invalidated by roomGeneration.
      roomGeneration++;
      peerQueues.clear();
      signalCounts.clear();
      messageQueue=Promise.resolve();
    }
    const generation=roomGeneration;
    if(d.type==='rtc_ready'){
      messageQueue=messageQueue.then(()=>{if(generation===roomGeneration)return handleMessage(d)}).catch(e=>console.warn('[LidyaChat] ses başlangıcı',e));
      return messageQueue;
    }
    if(d.type==='room_seat_muted')return handleMessage(d);
    const id=String(d.from_user_id||d.user_id||'');
    const epoch=peerEpochs.get(id)||0;
    return messageQueue.then(()=>{
      if(generation!==roomGeneration)return;
      if(d.type!=='rtc_peer_joined'&&
         d.type!=='rtc_peer_left'&&
         d.type!=='rtc_roster'&&
         epoch!==(peerEpochs.get(id)||0))return;
      if(d.type==='rtc_peer_joined'||d.type==='rtc_peer_left'||d.type==='rtc_roster')return handleMessage(d);
      if(!id||id===myId||!known.has(id))return;
      return enqueuePeer(id,()=>handleMessage(d));
    });
  }
  async function handleMessage(d){if(d.type==='rtc_ready'){
      // Preserve healthy media when signaling reconnects in the same room.
      const sameSession=myId===String(d.user_id)&&
        configRoom===currentRoom();
      myId=String(d.user_id);publishMicState(true);autoAttempted=false;configPromise=null;configRoom=null;offerJobs.clear();
      const fresh=new Set((d.peers||[]).map(String).filter(id=>id&&id!==myId));

      for(const [id,pc] of [...peers]){
        const healthy=sameSession&&fresh.has(id)&&
          pc.connectionState==='connected'&&
          pc.iceConnectionState!=='failed'&&
          pc.signalingState==='stable'&&
          !pc._erisTrackEnded&&hasLiveRemoteAudio(pc);
        if(!healthy){
          drop(id);
        }else{
          // Replace the old generation's recovery timer.
          clearTimeout(reconnectTimers.get(id));
          reconnectTimers.delete(id);
          scheduleRecovery(id,pc,20000);
        }
      }

      known.clear();
      for(const id of fresh)known.add(id);
      // Candidates from an old signaling session must not be reused.
      pendingIce.clear();
      try{await loadConfig()}catch(e){
        const generation=roomGeneration;clearTimeout(configRetryTimer);
        configRetryTimer=setTimeout(()=>{
          configRetryTimer=null;
          if(generation===roomGeneration&&socket()?.readyState===WebSocket.OPEN)message(d);
        },3000);
        throw e;
      }
      clearTimeout(configRetryTimer);configRetryTimer=null;
      resumeRoomAudio().catch(()=>{});
      syncSeatMicrophone();
      for(const id of known){
        // Keep healthy media; recover only missing connections.
        if(peers.has(id))continue;
        peer(id);
        if(shouldInitiate(id)){
          offer(id).catch(()=>{});
        }else{
          // Answerers need an offer from the remote peer.
          signal('rtc_reconnect',id,{reset:false});
        }
      }
      return;
    }
    if(d.type==='rtc_peer_joined'){
      const id=String(d.user_id||'');
      if(id&&id!==myId){
        const isNew=!known.has(id);
        known.add(id);
        const existing=peers.get(id);
        if(isNew||!existing||existing.signalingState==='closed'){
          recoveryAttempts.delete(id);
          if(existing)drop(id);
          const pc=peer(id);
          if(shouldInitiate(id)){
            offer(id).catch(()=>{});
          }else{
            // Allow the remote offer to arrive first.
            // Recover missing offers without waiting 20s.
            scheduleRecovery(id,pc,5000);
          }
        }
      }
      return;
    }
    if(d.type==='rtc_roster'){
      const fresh=new Set((d.peers||[]).map(String).filter(id=>id&&id!==myId));
      for(const id of known)if(!fresh.has(id)){
        known.delete(id);
        retireMember(id);
        drop(id);
      }
      for(const id of fresh){
        known.add(id);
        const existing=peers.get(id);
        if(!existing||existing.signalingState==='closed'){
          if(existing)drop(id);
          recoveryAttempts.delete(id);
          peer(id);
          if(shouldInitiate(id)){
            offer(id).catch(()=>{});
          }else{
            // Request an offer when a roster reveals a missing peer.
            signal('rtc_reconnect',id,{reset:false});
          }
        }else if(existing.connectionState==='failed'||existing.iceConnectionState==='failed'){
          scheduleRecovery(id,existing,1000);
        }else if(existing.connectionState==='disconnected'||
                 existing.iceConnectionState==='disconnected'){
          scheduleRecovery(id,existing,3000);
        }else if(existing._erisTrackEnded){
          scheduleRecovery(id,existing,1000);
        }else if(existing.connectionState==='connected'&&!hasLiveRemoteAudio(existing)){
          scheduleRecovery(id,existing,10000);
        }
      }
      return;
    }
    if(d.type==='rtc_peer_left'){
      const id=String(d.user_id||'');
      micStates.delete(id);
      paintMicBadges();
      if(id&&id!==myId){
        known.delete(id);
        retireMember(id);
        drop(id);
        setTimeout(()=>window.ErisRoomUI?.refresh?.().catch?.(()=>{}),150);
      }
      return;
    }
    if(d.type==='room_seat_muted'){
  if(d.user_id&&String(d.user_id)!==myId)return;
  if(d.muted&&(!d.user_id||String(d.user_id)===myId)){
    if(voiceMode==='livekit'){
      sfuManualOff=true;
      sfuSeatMuted=true;
    }
    await stop();
    roomRtcToast('Oda yönetimi mikrofonunuzu kapattı.');
  }else{
    roomRtcToast('Mikrofon susturmanız kaldırıldı. Mikrofonu tekrar açabilirsiniz.');
  }
  window.ErisRoomUI?.refresh?.().catch?.(()=>{});
  return;
}
const id=String(d.from_user_id||'');if(!id||id===myId||!known.has(id))return;
    if(d.type==='rtc_leave'){
      drop(id);
      return;
    }
    if(d.type==='rtc_reconnect'){
      if(!shouldInitiate(id))return;
      if(d.payload?.reset)drop(id);
      const pc=peers.get(id);
      if(pc?.signalingState==='have-local-offer')await pc.setLocalDescription({type:'rollback'});
      await makeOffer(id,true);return;
    }
    const generation=roomGeneration, ws=socket();
    const epoch=peerEpochs.get(id)||0;
    const stillCurrent=pc=>
      generation===roomGeneration&&
      epoch===(peerEpochs.get(id)||0)&&
      ws===socket()&&known.has(id)&&
      (!pc||peers.get(id)===pc);
    try{
      await loadConfig();
      if(!stillCurrent())return;
      if(d.type==='rtc_offer'){
        const pc=peer(id);
        if(pc.signalingState==='have-local-offer'){
          if(shouldInitiate(id))return;
          await pc.setLocalDescription({type:'rollback'});
          // A peer can be retired while rollback is pending.
          if(!stillCurrent(pc))return;
        }
        pc._erisOffer=d.payload?._eris_offer||null;
        await pc.setRemoteDescription(new RTCSessionDescription(d.payload));
        if(!stillCurrent(pc))return;
        await attachMicrophone(id);
        if(!stillCurrent(pc))return;
        await flushIce(id,pc);
        if(!stillCurrent(pc))return;
        const desc=await pc.createAnswer();
        if(!stillCurrent(pc))return;
        await pc.setLocalDescription(desc);
        if(!stillCurrent(pc))return;
        signal('rtc_answer',id,{type:pc.localDescription.type,sdp:pc.localDescription.sdp,_eris_offer:pc._erisOffer});
      }else if(d.type==='rtc_answer'){
        const pc=peers.get(id);
        if(pc?.signalingState==='have-local-offer'&&
           (!d.payload?._eris_offer||
            d.payload._eris_offer===pc._erisOffer)){
          // Capture the offer this answer is supposed to complete.
          const offerId=pc._erisOffer;
          await pc.setRemoteDescription(
            new RTCSessionDescription(d.payload)
          );
          if(!stillCurrent(pc)||pc._erisOffer!==offerId)return;
          await flushIce(id,pc);
        }
      }else if(d.type==='rtc_ice'){
        const pc=peers.get(id);
        // Reject candidates from an older known offer, even
        // before the current remote description is installed.
        if(d.payload?._eris_offer&&pc?._erisOffer&&
           d.payload._eris_offer!==pc._erisOffer)return;
        if(pc?.remoteDescription){
          if(d.payload?._eris_offer&&pc._erisOffer&&d.payload._eris_offer!==pc._erisOffer)return;
          try{await pc.addIceCandidate(new RTCIceCandidate(d.payload))}catch(e){diagnostics.signalErrors++;console.warn('[LidyaChat] eski/geçersiz ICE adayı',e)}
        }else{
          const queue=pendingIce.get(id)||[];if(d.payload&&queue.length<64)queue.push(d.payload);pendingIce.set(id,queue);
        }
      }
    }catch(e){diagnostics.signalErrors++;console.warn('[LidyaChat] RTC bağlantısı kurulamadı',e);const pc=peers.get(id);if(pc)scheduleRecovery(id,pc,1500)}
  }
  async function stop(){
    if(voiceMode==='livekit'){
      sfuSeat=null;

      if(sfuStopping)return sfuStopping;

      const client=sfuClient;

      if(!client)return;

      const job=Promise.resolve(
        client.stopMicrophone()
      ).catch(()=>{}).finally(()=>{
        if(sfuStopping!==job)return;
        sfuStopping=null;

        if(sfuClient===client&&voiceReady)
          syncSeatMicrophone();
      });

      sfuStopping=job;
      return job;
    }
    micRequest++;microphoneSeat=null;
    if(myId)unwatchLevel(myId);
    const oldStream=stream;stream=null;show();
    // Even without a current stream, an earlier cleanup may be running.
    if(!oldStream)return microphoneCleanup;
    const oldTracks=oldStream.getTracks();
    const cleanupGeneration=roomGeneration;
    const cleanupPeers=[...peers];
    oldTracks.forEach(track=>pendingMicTracks.add(track));
    // Mute immediately; keep inbound audio connections alive.
    oldTracks.forEach(track=>{
      try{track.enabled=false}catch{}
    });
    // Serialize all microphone shutdowns. A later shutdown must not
    // hide an earlier outstanding sender cleanup.
    const previousCleanup=microphoneCleanup;
    const cleanup=previousCleanup.catch(e=>{
      console.warn('[LidyaChat] onceki mikrofon temizligi',e);
    }).then(async()=>{
      try{
        // Never detach a microphone from a different room.
        if(cleanupGeneration!==roomGeneration)return;
        await Promise.allSettled(
          cleanupPeers.map(([id,pc])=>enqueuePeer(id,async()=>{
            if(cleanupGeneration!==roomGeneration||
               peers.get(id)!==pc)return;
            for(const transceiver of pc.getTransceivers()){
              if(oldTracks.includes(transceiver.sender?.track)){
                await transceiver.sender.replaceTrack(null);
              }
            }
          }))
        );
      }finally{
        oldTracks.forEach(track=>{
          try{track.stop()}catch{}
          pendingMicTracks.delete(track);
        });
      }
    });
    microphoneCleanup=cleanup;
    await cleanup;
  }

  async function toggle(){
    if(voiceMode==='livekit')return toggleSfuMicrophone();
    if(voiceMode!=='webrtc'||!voiceReady)
      return roomRtcToast('Oda bağlantısı henüz hazır değil.');
manualMicOff=!!stream||micBusy;autoAttempted=false;return startMicrophone()}
  async function startMicrophone(){
    if(voiceMode!=='webrtc')return;
if(stream){await stop();return}if(micBusy){micRequest++;manualMicOff=true;roomRtcToast('Mikrofon açma işlemi iptal edildi.');return}if(!window.__erisRoomPermissions?.current_user_seat)return roomRtcToast('Mikrofon için önce boş bir koltuğa otur.');if(!window.RTCPeerConnection||!navigator.mediaDevices?.getUserMedia)return roomRtcToast('Bu tarayıcı sesli sohbeti desteklemiyor.');if(socket()?.readyState!==WebSocket.OPEN)return roomRtcToast('Oda bağlantısı henüz hazır değil.');
    micBusy=true;
    const request=++micRequest,generation=roomGeneration;
    const room=currentRoom();
    activeMicStart=request;
    show();
    // Keep ownership of the captured stream until adopted.
    let captured=null;
    try{
      await microphoneCleanup;
      if(request!==micRequest||generation!==roomGeneration||currentRoom()!==room)return;
      const cfg=await rtcConfigRequest(room);
      if(request!==micRequest||generation!==roomGeneration||currentRoom()!==room)return;
      if(Array.isArray(cfg.ice_servers)){iceServers=cfg.ice_servers;for(const pc of peers.values()){try{pc.setConfiguration({iceServers})}catch{}}}
      if(cfg.muted)return roomRtcToast('Bu koltuğun mikrofonu susturuldu.');
      if(!cfg.seat_number)return roomRtcToast('Mikrofon için önce koltuğa otur.');
      // Do not capture for a seat that has already changed.
      if(Number(window.__erisRoomPermissions?.current_user_seat)!==
         Number(cfg.seat_number))return;
      microphoneSeat=Number(cfg.seat_number);
      try{captured=await navigator.mediaDevices.getUserMedia({audio:audioConstraints,video:false})}
      catch(e){if(e.name!=='OverconstrainedError')throw e;captured=await navigator.mediaDevices.getUserMedia({audio:true,video:false})}
      if(request!==micRequest||generation!==roomGeneration||currentRoom()!==room||socket()?.readyState!==WebSocket.OPEN){captured.getTracks().forEach(t=>t.stop());return}
      let verified;
      try{verified=await rtcConfigRequest(room)}catch(e){captured.getTracks().forEach(t=>t.stop());throw e}
      if(request!==micRequest||generation!==roomGeneration||currentRoom()!==room||socket()?.readyState!==WebSocket.OPEN||verified.muted||Number(verified.seat_number)!==Number(cfg.seat_number)||!verified.seat_number||
         Number(window.__erisRoomPermissions?.current_user_seat)!==
         Number(verified.seat_number)){
        captured.getTracks().forEach(t=>t.stop());
        return;
      }
      stream=captured;
      await checkMicrophoneSeat();
      // Do not resume a cancelled or replaced capture.
      if(request!==micRequest||
         generation!==roomGeneration||
         currentRoom()!==room||
         stream!==captured)return;
      const activeStream=captured;watchLevel(myId,stream);stream.getAudioTracks()[0]?.addEventListener('ended',()=>{if(stream===activeStream)stop()},{once:true});show();
      for(const peerId of known){
        if(request!==micRequest||
           generation!==roomGeneration||
           stream!==activeStream)return;
        try{await enqueuePeer(peerId,()=>attachMicrophone(peerId))}
        catch(e){console.warn('[LidyaChat] mikrofon peer bağlantısı başarısız',peerId,e)}
      }
      for(const peerId of known){
        if(request!==micRequest||
           generation!==roomGeneration||
           stream!==activeStream)break;
        if(shouldInitiate(peerId))await offer(peerId);
      }
      if(request===micRequest&&stream===activeStream)roomRtcToast('Mikrofon açıldı')}
    catch(e){if(request===micRequest&&generation===roomGeneration){
      if(stream===captured)await stop();
      const notices={NotAllowedError:window.ErisChatAndroid ? 'Mikrofon izni verilmedi. Android Ayarlar → Uygulamalar → LidyaChat → İzinler bölümünden mikrofonu açıp yeniden dene.' : 'Mikrofon izni verilmedi.',NotFoundError:'Mikrofon bulunamadı.',NotReadableError:'Mikrofon başka bir uygulamada kullanılıyor veya erişilemiyor.',SecurityError:'Güvenli bağlantı veya uygulama mikrofon izni gerekli.',AbortError:'Mikrofon başlatılamadı; yeniden dene.'};roomRtcToast(notices[e.name]||e.message||'Mikrofon açılamadı.')}}finally{
      // Release captured audio if no active room owns it.
      if(captured&&stream!==captured){
        captured.getTracks().forEach(track=>{
          try{track.stop()}catch{}
        });
      }
      // A cancelled capture must release its busy state when it settles.
      // Do not clear a newer capture operation.
      if(activeMicStart===request){
        activeMicStart=0;
        micBusy=false;
        show();
        // The permission request may belong to a room already left.
        // Check the current room instead of requiring the old room.
        // Respect manual mute and avoid duplicate auto-start attempts.
        if(currentRoom()&&!manualMicOff&&!autoAttempted)
          syncSeatMicrophone();
      }
    }
  }
  function leaveRoom(){
    cameraMic=null;
    voiceMode='pending';
    voiceRoom=null;
    voiceReady=false;
    releaseSfu();

    sfuObservedSeat=null;
    sfuManualOff=false;
    sfuAutoAttempted=false;
    sfuSeatMuted=false;
    sfuStopping=null;

    clearTimeout(micRetryTimer);
    micRetryTimer=null;
    micStates.clear();
    micSessionRoom=null;micViewRoom=null;
    lastMicSocket=null;lastMicValue=null;
    clearTimeout(foregroundRecoveryTimer);
    foregroundRecoveryTimer=null;
    autoSeat=null;autoRoom=null;manualMicOff=false;autoAttempted=false;blockedAudio.clear();
    clearTimeout(configRetryTimer);configRetryTimer=null;
    roomGeneration++;configRoom=null;configPromise=null;offerJobs.clear();peerEpochs.clear();networkRecoveryAt.clear();peerQueues.clear();signalCounts.clear();recoveryAttempts.clear();messageQueue=Promise.resolve();micRequest++;
    microphoneSeat=null;
    // Old-room sender operations must not block the next room.
    microphoneCleanup=Promise.resolve();
    for(const track of pendingMicTracks){
      try{track.stop()}catch{}
    }
    pendingMicTracks.clear();

    if(stream){
      stream.getTracks().forEach(track=>{
        try{track.stop()}catch{}
      });
      stream=null;
    }

    for(const id of known){
      signal('rtc_leave',id,null);
    }

    for(const id of [...peers.keys()]){
      drop(id);
    }

    known.clear();
    pendingIce.clear();
    lastPacketSnapshot.clear();

    for(const timer of reconnectTimers.values()){
      clearTimeout(timer);
    }
    reconnectTimers.clear();

    if(myId)unwatchLevel(myId);myId=null;
    for(const id of [...analysers.keys()])unwatchLevel(id);
    try{audioContext?.close?.().catch(()=>{})}catch{}audioContext=null;
    show();
  }

  function recoverNetwork(){
    if(voiceMode!=='webrtc'){
      if(voiceMode==='livekit')sfuClient?.refreshBlocks();
      return;
    }
    if(!currentRoom()||socket()?.readyState!==WebSocket.OPEN)return;
    resumeRoomAudio();
    // A missed join notification must not leave the listener without a peer.
    // Listener-only peers still need an audio receive transceiver and an offer.
    for(const id of known){
      const pc=peers.get(id);
      if(!pc||pc.signalingState==='closed'){
        if(pc)drop(id);
        peer(id);
        // Recover both offerers and answerers immediately.
        if(shouldInitiate(id)){
          offer(id).catch(()=>{});
        }else{
          // A listener that cannot initiate an offer should not
          // wait for the periodic recovery timer.
          signal('rtc_reconnect',id,{reset:false});
        }
        continue;
      }
      if(pc.connectionState==='connected'&&pc.iceConnectionState!=='failed'&&hasLiveRemoteAudio(pc)){
        networkRecoveryAt.delete(id);
        continue;
      }
      // A negotiation already in progress must not be interrupted.
      if(pc.signalingState!=='stable')continue;
      const now=Date.now();
      if(now-(networkRecoveryAt.get(id)||0)<NETWORK_RECOVERY_COOLDOWN)continue;
      networkRecoveryAt.set(id,now);
      if(shouldInitiate(id))offer(id,true).catch(()=>{});
      else signal('rtc_reconnect',id,{reset:false});
    }
    checkMicrophoneSeat();
  }
  // Local-only WebRTC health diagnostics. No audio samples or account tokens are stored.
  async function audioHealth(){
    const items=[];
    for(const [id,pc] of peers){
      const entry={id,connection:pc.connectionState,ice:pc.iceConnectionState,
        signaling:pc.signalingState,inboundPackets:0,outboundPackets:0,
        inboundBytes:0,outboundBytes:0,remoteAudioTracks:0,
        remoteTrackMuted:false,playback:'missing',
        packetsStalled:false,jitterMs:null,
        roundTripMs:null,packetsLost:0,
        packetLossPercent:null,
        localCandidateType:null,
        remoteCandidateType:null,
        transportProtocol:null,
        relayProtocol:null};
      try{
        const stats=await pc.getStats();
        stats.forEach(v=>{
          if(v.type==='inbound-rtp'&&(v.kind==='audio'||v.mediaType==='audio')){
            entry.inboundPackets+=Number(v.packetsReceived)||0;
            entry.packetsLost+=Number(v.packetsLost)||0;
            entry.inboundBytes+=Number(v.bytesReceived)||0;
            if(Number.isFinite(v.jitter))
              entry.jitterMs=Math.round(v.jitter*1000);
          }
          if(v.type==='outbound-rtp'&&(v.kind==='audio'||v.mediaType==='audio')){
            entry.outboundPackets+=Number(v.packetsSent)||0;
            entry.outboundBytes+=Number(v.bytesSent)||0;
          }
        });
        const totalPackets=entry.inboundPackets+
          Math.max(0,entry.packetsLost);
        if(totalPackets>0){
          entry.packetLossPercent=Math.round(
            Math.max(0,entry.packetsLost)/
            totalPackets*10000
          )/100;
        }

        let pair=null;
        stats.forEach(v=>{
          if(v.type==='transport'&&
             v.selectedCandidatePairId){
            pair=stats.get?.(v.selectedCandidatePairId)||pair;
          }
        });

        if(!pair){
          stats.forEach(v=>{
            if(!pair&&v.type==='candidate-pair'&&
               v.state==='succeeded'&&v.nominated){
              pair=v;
            }
          });
        }

        if(pair){
          if(Number.isFinite(pair.currentRoundTripTime)){
            entry.roundTripMs=Math.round(
              pair.currentRoundTripTime*1000
            );
          }

          const local=stats.get?.(pair.localCandidateId);
          const remote=stats.get?.(pair.remoteCandidateId);

          entry.localCandidateType=local?.candidateType||null;
          entry.remoteCandidateType=remote?.candidateType||null;
          entry.transportProtocol=local?.protocol||null;
          entry.relayProtocol=local?.relayProtocol||null;
        }

        const tracks=pc.getReceivers()
          .map(r=>r.track)
          .filter(t=>t?.kind==='audio'&&t.readyState==='live');
        entry.remoteAudioTracks=tracks.length;
        entry.remoteTrackMuted=tracks.length>0&&tracks.every(t=>t.muted);
        const audio=sounds.get(id);
        entry.playback=!audio?'missing':
          audio.muted?'muted':
          audio.paused?'paused':'playing';
        entry.packetsStalled=!!lastPacketSnapshot.get(id)?.stalled;
      }catch(e){entry.statsError=e?.name||'unavailable'}
      items.push(entry);
    }
    return {roomActive:!!currentRoom(),microphone:!!stream,
      microphoneTrack:stream?.getAudioTracks()?.[0]?.readyState||'none',
      outputEnabled,blockedPlayback:blockedAudio.size,
      errors:{...diagnostics},relayConfigured:iceServers.some(s=>[].concat(s.urls||[]).some(u=>/^turns?:/i.test(u))),peers:items};
  }
  // V4.4: non-overlapping media watchdog.
  let audioMonitorTimer=null, lastPacketSnapshot=new Map();
  let audioMonitorJob=null;

  async function monitorAudioPackets(){
    if(!currentRoom()||document.visibilityState==='hidden')return;

    const generation=roomGeneration;
    const room=currentRoom();

    if(audioMonitorJob?.generation===generation)return;

    const job={generation};
    audioMonitorJob=job;

    const current=()=>generation===roomGeneration&&
      currentRoom()===room;

    try{
      for(const [id,pc] of [...peers]){
        if(!current())return;
        if(peers.get(id)!==pc)continue;

        if(pc.connectionState==='failed'||
           pc.iceConnectionState==='failed'){
          lastPacketSnapshot.delete(id);
          scheduleRecovery(id,pc,1000);
          continue;
        }

        if(pc.connectionState==='disconnected'||
           pc.iceConnectionState==='disconnected'){
          lastPacketSnapshot.delete(id);
          scheduleRecovery(id,pc,3000);
          continue;
        }

        if(pc.connectionState!=='connected'){
          lastPacketSnapshot.delete(id);
          continue;
        }

        const audio=sounds.get(id);

        // Never override manual mute or user blocks.
        if(audio){
          audio.muted=!outputEnabled||isBlocked(id);

          if(!audio.muted&&audio.srcObject&&audio.paused&&
             !blockedAudio.has(audio)){
            playAudio(audio).catch(()=>{});
          }
        }

        if(pc._erisTrackEnded){
          scheduleRecovery(id,pc,1000);
        }else if(!hasLiveRemoteAudio(pc)){
          scheduleRecovery(id,pc,5000);
        }

        try{
          let packets=0;
          const stats=await pc.getStats();

          if(!current())return;
          if(peers.get(id)!==pc)continue;

          stats.forEach(v=>{
            if(v.type==='inbound-rtp'&&
               (v.kind==='audio'||v.mediaType==='audio')){
              packets+=Number(v.packetsReceived)||0;
            }
          });

          const tracks=pc.getReceivers().filter(r=>
            r.track?.kind==='audio'&&
            r.track.readyState==='live'&&
            !r.track.muted
          ).length;

          const prev=lastPacketSnapshot.get(id);
          const now=Date.now();

          const stalled=!!(
            prev&&tracks&&packets===prev.packets&&
            now-prev.lastProgress>20000
          );

          lastPacketSnapshot.set(id,{
            packets,
            lastProgress:!prev||packets!==prev.packets?
              now:prev.lastProgress,
            stalled
          });

          // Silence or Opus DTX alone must not restart ICE.

        }catch{
          if(current()&&peers.get(id)===pc){
            lastPacketSnapshot.delete(id);
          }
        }
      }

      if(current()){
        for(const id of lastPacketSnapshot.keys()){
          if(!peers.has(id))lastPacketSnapshot.delete(id);
        }
      }

    }finally{
      if(audioMonitorJob===job)audioMonitorJob=null;
    }
  }

  audioMonitorTimer=setInterval(()=>{
    if(currentRoom()&&peers.size){
      monitorAudioPackets().catch(()=>{});
    }
  },5000);

  function audioPacketStatus(){return [...lastPacketSnapshot].map(([,v])=>({stalled:v.stalled,lastProgressMs:Date.now()-v.lastProgress}))}
  // Android/WebView foreground recovery: merge repeated wake events.
  let foregroundRecoveryTimer=null;
  function scheduleForegroundRecovery(){
    if(!currentRoom()||document.visibilityState==='hidden')return;
    const generation=roomGeneration, room=currentRoom();
    clearTimeout(foregroundRecoveryTimer);
    foregroundRecoveryTimer=setTimeout(()=>{
      foregroundRecoveryTimer=null;
      if(generation!==roomGeneration||currentRoom()!==room)return;
      resumeRoomAudio().catch(()=>{});
      if(socket()?.readyState===WebSocket.OPEN)recoverNetwork();
    },700);
  }
  window.addEventListener('online',scheduleForegroundRecovery);
  window.addEventListener('focus',scheduleForegroundRecovery);
  window.addEventListener('pageshow',scheduleForegroundRecovery);
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')scheduleForegroundRecovery();
  });
  navigator.mediaDevices?.addEventListener?.('devicechange',()=>{resumeRoomAudio();checkMicrophoneSeat()});
  function syncSeatMicrophone(room){
    if(voiceMode==='pending')return;

    if(voiceMode==='livekit'){
      if(room&&String(room.id)!==voiceRoom)return;

      const camera=currentCameraMic();

      if(camera){
        const local=sfuClient?.state();

        if(local?.microphone||local?.pending){
          if(!camera.allowed||
             sfuSeat!==CAMERA_MIC_SEAT){
            sfuManualOff=true;
            stop().catch(()=>{});
          }
        }

        // Camera microphone requires explicit user action.
        return;
      }

      const seat=Number(
        room
          ?room.current_user_seat
          :window.__erisRoomPermissions?.current_user_seat
      )||null;

      const own=(room?.seats||[]).find(
        item=>String(item.user_id)===myId
      );

      if(sfuObservedSeat!==seat){
        sfuObservedSeat=seat;
        sfuAutoAttempted=false;
        sfuSeatMuted=false;
      }

      if(own){
        sfuSeatMuted=Boolean(
          own.muted||own.locked
        );
      }

      if(sfuSeatMuted)sfuManualOff=true;

      const state=sfuClient?.state();

      if(state?.microphone||state?.pending){
        if(!seat||sfuSeatMuted||seat!==sfuSeat)
          stop().catch(()=>{});
        return;
      }

      if(!voiceReady||!seat||sfuSeatMuted||
         sfuManualOff||sfuAutoAttempted||
         sfuStopping||
         state?.status!=='connected')
        return;

      startSfuMicrophone(seat).catch(()=>{});
      return;
    }
    const id=currentRoom();if(!id)return;
    if(room&&String(room.id)!==id)return;
    const seat=Number(room?.current_user_seat??window.__erisRoomPermissions?.current_user_seat)||null;
    const own=(room?.seats||[]).find(s=>String(s.user_id)===String(myId||window.ErisCurrentUserId));
    if(autoRoom!==id||autoSeat!==seat){
      const roomChanged=autoRoom!==id;
      autoRoom=id;
      autoSeat=seat;
      // A seat change must not undo the user's manual mute.
      if(roomChanged)manualMicOff=false;
      autoAttempted=false;
      if(stream&&Number(microphoneSeat)!==seat){
        // Retry auto-start only after the previous mic has detached.
        const generation=roomGeneration;
        stop().catch(e=>console.warn(
          '[LidyaChat] koltuk mikrofon temizligi',e
        )).finally(()=>{
          if(generation!==roomGeneration||
             currentRoom()!==id)return;
          // Recheck the latest seat and manual mute preference.
          syncSeatMicrophone();
        });
      }else if(micBusy){
        // Seat or room changed while microphone permission is pending.
        // Invalidate the old request without starting another capture.
        stop().catch(e=>console.warn(
          '[LidyaChat] bekleyen mikrofon iptali',e
        ));
      }
    }
    if(!seat||own?.muted){
      if(stream){
        stop().catch(e=>console.warn(
          '[LidyaChat] mikrofon kapatma',e
        ));
      }else if(micBusy&&
               seatCancellationRequest!==activeMicStart){
        // System cancellation is not a user mute preference.
        seatCancellationRequest=activeMicStart;
        stop().catch(e=>console.warn(
          '[LidyaChat] mikrofon izin iptali',e
        ));
      }
      return;
    }
    if(stream||micBusy||manualMicOff||autoAttempted||!myId||socket()?.readyState!==WebSocket.OPEN)return;
    autoAttempted=true;
    startMicrophone().catch(()=>{});
  }
  window.addEventListener('erischat:room-state-updated',event=>{
    syncSeatMicrophone(event.detail?.room);
    paintMicBadges();
    resumeRoomAudio().catch(()=>{});
  });
  function cameraClient(roomId){
    if(voiceMode!=='livekit' || !voiceReady ||
       voiceRoom!==String(roomId) ||
       sfuClient?.state().status!=='connected')
      return null;
    return sfuClient;
  }

  const cameraControls=Object.freeze({
    updateMicrophoneState: updateCameraMicrophone,
    bindDisplay(roomId, factory) {
      return cameraClient(roomId)
        ?.bindCameraDisplay?.(roomId, factory) ?? null;
    },

    start: (roomId,facing='user') =>
      cameraClient(roomId)?.startCamera(facing) ||
      Promise.resolve(false),

    stop: roomId =>
      voiceRoom===String(roomId)
        ? sfuClient?.stopCamera() || Promise.resolve(true)
        : Promise.resolve(false),

    switchCamera: roomId =>
      cameraClient(roomId)?.switchCamera() ||
      Promise.resolve(false),

    state: roomId =>
      (voiceMode === 'livekit' &&
       voiceRoom === String(roomId)
        ? sfuClient?.cameraState?.()
        : null) ||
      {camera:false,pending:false}
  });

  speakingStyle();window.ErisRoomRTC={cameraControls,prepareVoice,transportClosed,toggle,stop,message,toggleOutput,showOutput,leaveRoom,syncSeatMicrophone,unlockAudio:unlockRoomAudio,
    state:audioState,microphoneOn,audioHealth,audioPacketStatus,recover:recoverNetwork,diagnostics:()=>({...diagnostics,peers:[...peers].map(([id,pc])=>({id,connection:pc.connectionState,ice:pc.iceConnectionState,signaling:pc.signalingState})),microphone:microphoneOn(),output:outputEnabled,provider:voiceMode,sfu:sfuClient?.state()||null})};
  window.addEventListener('erischat:room-opened',event=>{
    // Do not override the user's output mute preference on room entry.
    show();
    showOutput();
    syncSeatMicrophone(event.detail?.room);
    paintMicBadges();
    resumeRoomAudio().catch(()=>{});
  });

  window.addEventListener('erischat:room-closed',leaveRoom);
})();
