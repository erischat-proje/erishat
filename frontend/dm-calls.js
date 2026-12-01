(() => {
  'use strict';
  const api=()=>window.ErisPlatform;
  let call=null,pc=null,local=null,screen=null,remote=null,timer=null,ui=null,cursor=0;
  let cameraOn=true,micOn=true,face='user',controlsVisible=true,mini=false,offering=false,ending=false,polling=false,pendingIce=[],disconnectTimer=null,remoteVideoOn=true,remoteScreenOn=false,audioOutput="speaker",ringTimer=null,ringContext=null;
  const showToast=text=>window.toast?.(text);

  const callTr=key=>window.LidyaI18n?.t(key)??key;

  function callPaint(node,key,attr='textContent'){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,[],attr);
    }else if(attr==='textContent'){
      node.textContent=callTr(key);
    }else{
      node.setAttribute(attr,callTr(key));
    }
  }
  const request=(path,method='GET',body)=>api().api('/calls'+path,{method, ...(body?{body:JSON.stringify(body)}:{})});
  try{navigator.mediaDevices?.setCaptureHandleConfig?.({handle:'erischat-current-tab',exposeOrigin:true,permittedOrigins:[location.origin]})}catch{}
  let callGeneration=0,captureGeneration=0;
  let mediaPromise=null,captureJob=null;
  let responding=false;
  let startJob=null,closeConsent=null;

  function authIdentity(){
    const user=window.ErisAuth?.user?.id;

    return user!=null
      ?'user:'+String(user)
      :'token:'+(api()?.getAccessToken?.()||'');
  }

  let lastIdentity=authIdentity();

  function validStart(job){
    return startJob===job
      &&job.generation===callGeneration
      &&job.identity===authIdentity()
      &&job.cid===window.ErisChatDM?.activeId?.()
      &&!call&&!ending;
  }

  function callContext(){
    return {
      generation:callGeneration,
      id:call?.id,
      identity:authIdentity()
    };
  }

  function validCall(ctx){
    return !!ctx?.id
      &&ctx.generation===callGeneration
      &&ctx.id===call?.id
      &&ctx.identity===authIdentity()
      &&!ending;
  }

  function stopTracks(value){
    value?.getTracks().forEach(track=>{
      try{track.stop()}catch{}
    });
  }

  const humanTime=seconds=>`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  function install(){
    if(document.getElementById('eris-call-style'))return;
    const style=document.createElement('style');style.id='eris-call-style';style.textContent=`
      #chat .chatHead .grow{min-width:0;overflow:hidden}#chat .chatHead .grow b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#chat .dm-call-head{display:flex;gap:5px;flex:none;margin-left:auto}#chat .dm-call-head[hidden]{display:none!important}#chat .dm-call-head button{width:35px;height:35px;flex:none;border:1px solid var(--ui-line);border-radius:11px;background:color-mix(in srgb, var(--ui-raised) 4%, transparent);color:var(--ui-ink);font-size:18px}
      .eris-call{position:fixed;inset:0;z-index:21000;background:radial-gradient(circle at 50% 25%,var(--ui-overlay),var(--ui-overlay) 58%);color:var(--ui-ink);display:flex;flex-direction:column;align-items:center;padding:calc(24px + env(safe-area-inset-top)) 18px calc(24px + env(safe-area-inset-bottom));font-family:inherit}.eris-call [hidden],.eris-call[hidden]{display:none!important}
      .eris-call .call-status{font-size:13px;color:var(--ui-muted)}.eris-call .call-time{font-size:16px;margin:6px}.eris-call .call-peer{display:flex;flex-direction:column;align-items:center;gap:12px;margin:8vh 0 20px}.eris-call .call-portrait{width:120px;height:120px;position:relative;display:grid;place-items:center}.eris-call .call-portrait .call-avatar{width:84px;height:84px;border-radius:50%;object-fit:cover;background:var(--ui-button)}.eris-call .call-portrait .call-frame{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}.eris-call .call-name{font-size:23px;font-weight:800}.eris-call button{border:1px solid var(--ui-line);border-radius:16px;background:color-mix(in srgb, var(--ui-raised) 8%, transparent);color:var(--ui-ink);padding:12px;font-weight:700}.eris-call .call-stage{position:relative;flex:1;align-self:stretch;min-height:0;overflow:hidden;border-radius:18px}.eris-call .call-remote{width:100%;height:100%;object-fit:cover;background:var(--ui-panel)}.eris-call .call-self{position:absolute;right:12px;top:12px;width:105px;height:145px;object-fit:cover;border:2px solid var(--ui-line);border-radius:15px;background:var(--ui-panel);touch-action:none;z-index:3}.eris-call .call-self[hidden],.eris-call .call-remote[hidden]{display:none!important}.eris-call .call-flip{position:absolute;right:15px;top:15px;z-index:4;padding:5px 8px}.eris-call .call-actions{display:flex;justify-content:center;gap:12px;align-items:center;width:100%;flex-wrap:wrap;margin-top:auto;padding-top:18px;z-index:2}.eris-call .call-actions button{width:52px;height:52px;border-radius:50%;font-size:21px;padding:0}.eris-call .call-actions button[aria-pressed=true]{border-color:var(--ui-line);background:var(--ui-button)}.eris-call .call-actions .end,.eris-call .reject{background:var(--ui-danger-bg);border-color:var(--ui-danger)}.eris-call .accept{background:var(--ui-ok-bg);border-color:var(--ui-ok)}.eris-call .call-incoming{display:grid;gap:12px;width:min(300px,100%);margin:auto 0}.eris-call .call-incoming .call-choice{display:flex;gap:12px}.eris-call .call-incoming .call-choice button{flex:1}.eris-call.mini{inset:12px 12px auto auto;width:96px;height:96px;min-height:0;padding:6px;border:1px solid var(--ui-line);border-radius:50%;overflow:hidden;box-shadow:0 12px 32px var(--ui-shadow);touch-action:none;cursor:grab}.eris-call.mini>*{display:none!important}.eris-call.mini .call-bubble{display:grid!important;place-items:center;width:100%;height:100%;border-radius:50%;background:var(--ui-button);font-size:24px}.eris-call .call-bubble{display:none}
      .eris-call .call-phone{position:absolute;inset:0;display:grid;place-items:center;background:var(--ui-panel);font-size:76px;z-index:1}.eris-call .call-phone[hidden]{display:none!important}
      .eris-call-consent{position:fixed;inset:0;z-index:22000;display:grid;place-items:center;padding:20px;background:var(--ui-overlay);backdrop-filter:blur(10px)}.eris-call-consent section{width:min(360px,100%);padding:24px;border:1px solid var(--ui-line);border-radius:24px;background:linear-gradient(145deg,color-mix(in srgb, var(--ui-panel) 87%, transparent),color-mix(in srgb, var(--ui-panel) 94%, transparent));color:var(--ui-ink);text-align:center}.eris-call-consent img{width:22px;height:22px;vertical-align:middle}.eris-call-consent nav{display:flex;gap:12px;margin-top:20px}.eris-call-consent button{flex:1;padding:12px;border-radius:13px;color:var(--ui-ink);font-weight:800;border:0}.eris-call-consent .agree{background:var(--ui-ok-bg)}.eris-call-consent .decline{background:var(--ui-danger-bg)}
    `;document.head.append(style);
  }
  function portrait(host){
    const wrap=host.querySelector('.call-portrait');wrap.replaceChildren();
    const avatar=document.createElement('img');avatar.className='call-avatar';avatar.alt='';
    const asset=call.avatar_asset&&window.ErisChatCosmetics?.assetUrl?.(call.avatar_asset);
    if(asset)avatar.src=asset;else avatar.alt='👤';wrap.append(avatar);
    const frame=call.frame_asset&&window.ErisChatCosmetics?.assetUrl?.(call.frame_asset);
    if(frame){const img=document.createElement('img');img.className='call-frame';img.alt='';img.src=frame;wrap.append(img)}
  }
  function build(){
    install();ui=document.createElement('section');ui.className='eris-call';ui.setAttribute('role','dialog');callPaint(ui,'Arama ekranı','aria-label');
    ui.innerHTML='<div class="call-time"></div><div class="call-status"></div><div class="call-peer"><div class="call-portrait"></div><div class="call-name"></div></div><div class="call-stage"><video class="call-remote" autoplay playsinline></video><div class="call-phone" hidden aria-label="Karşı tarafın kamerası kapalı">📱</div><video class="call-self" autoplay playsinline muted hidden></video><button type="button" class="call-flip" hidden aria-label="Kamerayı değiştir">↺</button></div><audio class="call-audio" autoplay></audio><div class="call-incoming" hidden><button type="button" data-incoming-camera>Kameramı kapat</button><button type="button" data-unavailable>Müsait değilim</button><div class="call-choice"><button type="button" class="accept" data-accept>☎ Kabul et</button><button type="button" class="reject" data-reject>☎ Reddet</button></div></div><div class="call-actions"><button type="button" data-mic aria-label="Mikrofonu kapat">🎙</button><button type="button" data-output aria-label="Hoparlör ve ahize arasında geçiş">🔊</button><button type="button" data-camera aria-label="Kamerayı aç">📷</button><button type="button" data-share aria-label="Ekranı paylaş">▣</button><button type="button" class="end" data-end aria-label="Aramayı bitir"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h4l2 5-3 2a16 16 0 0 0 6 6l2-3 5 2v4c0 2-3 2-5 1C8 17 3 12 3 5c0-1 1-2 2-2Z"/></svg></button><button type="button" data-message aria-label="Mesajlara dön">✉</button></div><div class="call-bubble">☎</div>';
    document.body.append(ui);

    for(const [selector,key] of [
      ['[data-accept]','☎ Kabul et'],
      ['[data-reject]','☎ Reddet'],
      ['[data-unavailable]','Müsait değilim']
    ]){
      callPaint(ui.querySelector(selector),key);
    }

    ui.querySelector('[data-accept]').onclick=()=>accept();ui.querySelector('[data-reject]').onclick=()=>respond('reject');ui.querySelector('[data-unavailable]').onclick=()=>respond('unavailable');
    ui.querySelector('[data-incoming-camera]').onclick=()=>{cameraOn=!cameraOn;render()};
    ui.querySelector('[data-end]').onclick=()=>end();ui.querySelector('[data-mic]').onclick=toggleMic;ui.querySelector('[data-output]').onclick=toggleOutput;ui.querySelector('[data-camera]').onclick=toggleCamera;ui.querySelector('[data-share]').onclick=toggleShare;ui.querySelector('[data-message]').onclick=minimize;ui.querySelector('.call-flip').onclick=flipCamera;
    ui.querySelector('.call-bubble').onclick=()=>{if(!mini)return;mini=false;ui.classList.remove('mini');ui.style.left='';ui.style.top='';ui.style.right='';render();ui.querySelector(call.kind==='voice'?'.call-audio':'.call-remote')?.play?.().catch(()=>{})};
    ui.querySelector('.call-stage').onclick=e=>{if(call?.kind==='video'&&call?.status==='active'&&!e.target.closest('button')&&!e.target.classList.contains('call-self')){controlsVisible=!controlsVisible;render()}};
    for(const [selector,key] of [
      ['[data-end]','Aramayı bitir'],
      ['[data-message]','Mesajlara dön'],
      ['[data-output]',
       'Hoparlör ve ahize arasında geçiş'],
      ['.call-bubble','Aramaya dön'],
      ['.call-time','Görüşme süresi']
    ]){
      const node=ui.querySelector(selector);

      callPaint(node,key,'aria-label');

      if(selector!=='.call-time')
        callPaint(node,key,'title');
    }

    for(const [selector,key] of [
      ['.call-flip','Kamerayı değiştir'],
      ['.call-phone','Karşı tarafın kamerası kapalı']
    ]){
      const node=ui.querySelector(selector);

      callPaint(node,key,'aria-label');
      callPaint(node,key,'title');
    }

    drag(ui.querySelector('.call-self'),ui.querySelector('.call-stage'));drag(ui,document.body,true);
  }
  function drag(element,bounds,bubble=false){let sx=0,sy=0,moved=false;
    element.addEventListener('pointerdown',e=>{if(bubble&&!mini)return;if(e.target.closest('button'))return;sx=e.clientX;sy=e.clientY;moved=false;element.setPointerCapture(e.pointerId)});
    element.addEventListener('pointermove',e=>{if(!element.hasPointerCapture(e.pointerId))return;const dx=e.clientX-sx,dy=e.clientY-sy;if(Math.abs(dx)+Math.abs(dy)<4)return;moved=true;sx=e.clientX;sy=e.clientY;const box=element.getBoundingClientRect(),limit=bounds.getBoundingClientRect();const x=Math.max(limit.left,Math.min(box.left+dx,limit.right-box.width)),y=Math.max(limit.top,Math.min(box.top+dy,limit.bottom-box.height));element.style.left=(bubble?x:x-limit.left)+'px';element.style.top=(bubble?y:y-limit.top)+'px';element.style.right='auto'});
    element.addEventListener('pointerup',e=>{if(element.hasPointerCapture(e.pointerId))element.releasePointerCapture(e.pointerId);if(moved){e.preventDefault();e.stopPropagation()}},true);
  }
  function render(){if(!call)return;if(!ui)build();ui.classList.toggle('mini',mini);ui.classList.toggle('video',call.kind==='video');
    ui.querySelector('.call-name').textContent=call.peer_name;window.ErisRoleBadges?.bind(ui.querySelector('.call-name'),call.peer_id);portrait(ui);
    const active=call.status==='active',
      ring=call.status==='ringing';

    const status=ui.querySelector('.call-status');

    if(ring){
      callPaint(status,call.incoming
        ?(call.kind==='video'
          ?'Gelen görüntülü arama'
          :'Gelen sesli arama')
        :'Karşı taraf aranıyor…');
    }else if(active){
      callPaint(status,'Görüşme sürüyor');
    }else{
      if(window.LidyaI18n?.rawText)
        window.LidyaI18n.rawText(status,call.status);
      else status.textContent=call.status;
    }
    ui.querySelector('.call-incoming').hidden=!(ring&&call.incoming);ui.querySelector('.call-actions').hidden=ring&&call.incoming;
    const incomingCamera=ui.querySelector('[data-incoming-camera]');incomingCamera.hidden=call.kind!=='video';callPaint(incomingCamera,
      cameraOn?'Kameramı kapat':'Kameramı aç');

    incomingCamera.setAttribute(
      'aria-pressed',String(cameraOn)
    );

    callPaint(incomingCamera,
      cameraOn?'Kameramı kapat':'Kameramı aç',
      'aria-label');
    ui.querySelector('[data-end]').hidden=ring&&call.incoming;
    const camera=ui.querySelector('[data-camera]');camera.hidden=ring&&call.kind==='voice';camera.textContent=cameraOn?'📷':'📷̸';camera.setAttribute('aria-pressed',String(cameraOn));

    const cameraLabel=cameraOn
      ?'Kamerayı kapat':'Kamerayı aç';

    callPaint(camera,cameraLabel,'aria-label');
    callPaint(camera,cameraLabel,'title');
    ui.querySelector('.call-phone').hidden=!(active&&(call.kind==='video'||remoteScreenOn)&&!remoteVideoOn);ui.querySelector('[data-output]').hidden=!active||call.kind!=='voice';const output=ui.querySelector('[data-output]');

    output.textContent=
      audioOutput==='speaker'?'🔊':'📱';

    output.setAttribute(
      'aria-pressed',
      String(audioOutput==='speaker')
    );

    callPaint(output,
      audioOutput==='speaker'
        ?'Hoparlör açık.':'Ahize açık.',
      'title');const share=ui.querySelector('[data-share]');

    share.hidden=!active;
    share.setAttribute('aria-pressed',String(!!screen));

    const shareLabel=screen
      ?'Ekran paylaşımını durdur'
      :'Ekranı paylaş';

    callPaint(share,shareLabel,'aria-label');
    callPaint(share,shareLabel,'title');
    const mic=ui.querySelector('[data-mic]');mic.hidden=!active;mic.textContent=micOn?'🎙':'🎙̸';mic.setAttribute('aria-pressed',String(micOn));callPaint(mic,
      micOn?'Mikrofonu kapat':'Mikrofonu aç',
      'aria-label');

    callPaint(mic,
      micOn?'Mikrofonu kapat':'Mikrofonu aç',
      'title');
    ui.querySelector('[data-message]').hidden=!active;ui.querySelector('.call-flip').hidden=!local?.getVideoTracks().length||!!screen||!cameraOn;
    const video=active&&(call.kind==='video'||remoteScreenOn||!!screen);ui.querySelector('.call-peer').hidden=video;ui.querySelector('.call-stage').hidden=!video&&!local?.getVideoTracks().length;
    ui.querySelector('.call-self').hidden=!local?.getVideoTracks().length||!cameraOn;
    ui.querySelector('.call-actions').style.visibility=video&&!controlsVisible?'hidden':'';
    ui.querySelector('.call-status').style.visibility=video&&!controlsVisible?'hidden':'';
    if(video){ui.querySelector('.call-name').textContent=call.peer_name;window.ErisRoleBadges?.bind(ui.querySelector('.call-name'),call.peer_id);ui.querySelector('.call-name').style.position='absolute';ui.querySelector('.call-name').style.top='16px';ui.querySelector('.call-name').style.left='16px';ui.querySelector('.call-name').style.zIndex='2';ui.querySelector('.call-peer').hidden=false;ui.querySelector('.call-portrait').hidden=true;ui.querySelector('.call-peer').style.margin='0';ui.querySelector('.call-peer').style.alignSelf='flex-start'}else{ui.querySelector('.call-portrait').hidden=false;ui.querySelector('.call-name').style.position='';ui.querySelector('.call-peer').style.margin='8vh 0 20px'}
    ui.querySelector('.call-time').textContent=active&&call.accepted_at?humanTime(Math.max(0,Math.floor((Date.now()-Date.parse(call.accepted_at))/1000))):'';
  }
  async function media(){
    const ctx=callContext();

    if(!validCall(ctx))return false;
    if(local)return true;
    if(mediaPromise)return mediaPromise;

    const job=(async()=>{
      const acquired=await navigator.mediaDevices
        .getUserMedia({
          audio:{
            echoCancellation:true,
            noiseSuppression:true,
            autoGainControl:true,
            channelCount:1
          },
          video:call.kind==='video'&&cameraOn
            ?{facingMode:face}:false
        });

      if(!validCall(ctx)||!ui){
        stopTracks(acquired);
        return false;
      }

      local=acquired;

      local.getAudioTracks().forEach(
        track=>track.enabled=micOn
      );

      if(!cameraOn){
        local.getVideoTracks().forEach(track=>{
          track.stop();
          local.removeTrack(track);
        });
      }

      ui.querySelector('.call-self').srcObject=local;
      render();

      return true;
    })();

    mediaPromise=job;

    try{return await job}
    finally{
      if(mediaPromise===job)mediaPromise=null;
    }
  }

  let connectionJob=null;

  async function signal(kind,payload,ctx=callContext()){
    if(validCall(ctx)&&call.status==='active')
      await request('/'+ctx.id+'/signals','POST',{
        kind,payload
      });
  }

  async function connection(){
    if(pc)return pc;
    if(connectionJob)return connectionJob;

    const ctx=callContext();

    if(!validCall(ctx))return null;

    const job=(async()=>{
      const cfg=await request('/rtc-config');

      if(!validCall(ctx))return null;

      if(!await media()||!validCall(ctx))
        return null;

      const peer=new RTCPeerConnection({
        iceServers:cfg.ice_servers
      });

      pc=peer;

      const validPeer=()=>validCall(ctx)
        &&pc===peer&&!!ui;

      peer.onicecandidate=e=>{
        if(validPeer()&&e.candidate)
          signal('ice',
            e.candidate.toJSON(),ctx
          ).catch(()=>{});
      };

      peer.ontrack=e=>{
        if(!validPeer())return;

        if(!remote)remote=new MediaStream();

        if(!remote.getTracks().some(
          track=>track.id===e.track.id
        ))remote.addTrack(e.track);

        const element=ui.querySelector('.call-remote');
        const audio=ui.querySelector('.call-audio');

        element.srcObject=remote;
        element.muted=call.kind==='voice';

        audio.srcObject=remote;
        audio.muted=call.kind==='video';

        if(call.kind==='video')
          element.play().catch(()=>{});
        else audio.play().catch(()=>{
          if(validPeer())showToast(callTr(
            'Sesi duymak için arama ekranına dokunun.'
          ));
        });
      };

      peer.onconnectionstatechange=()=>{
        if(!validPeer())return;

        clearTimeout(disconnectTimer);

        if(peer.connectionState==='connected')return;

        if(['failed','disconnected'].includes(
          peer.connectionState
        )){
          if(peer.signalingState==='stable')
            offer(true).catch(()=>{});

          disconnectTimer=setTimeout(()=>{
            if(validPeer()
              &&peer.connectionState!=='connected'){
              showToast(callTr(
                'Arama bağlantısı kesildi.'
              ));

              end();
            }
          },15000);
        }
      };

      try{
        for(const track of local.getTracks())
          peer.addTrack(track,local);

        if(!local.getVideoTracks().length)
          peer.addTransceiver('video',{
            direction:'sendrecv'
          });

        return peer;
      }catch(e){
        if(pc===peer)pc=null;
        peer.close();
        throw e;
      }
    })();

    connectionJob=job;

    try{return await job}
    finally{
      if(connectionJob===job)
        connectionJob=null;
    }
  }

  async function offer(restart=false){
    const ctx=callContext();

    if(offering||!validCall(ctx)
      ||call.status!=='active')return;

    offering=true;

    try{
      const peer=await connection();

      if(!peer||!validCall(ctx)||pc!==peer)
        return;

      if(peer.signalingState!=='stable')return;

      if(restart){
        try{peer.restartIce?.()}catch{}
      }

      const desc=await peer.createOffer(
        restart?{iceRestart:true}:undefined
      );

      if(!validCall(ctx)||pc!==peer)return;

      await peer.setLocalDescription(desc);

      if(!validCall(ctx)||pc!==peer)return;

      await signal(
        'offer',peer.localDescription.toJSON(),ctx
      );
    }finally{
      if(ctx.generation===callGeneration)
        offering=false;
    }
  }

  async function receive(event){
    const ctx=callContext();
    const peer=await connection();

    const valid=()=>!!peer
      &&validCall(ctx)&&pc===peer;

    if(!valid())return;

    if(event.kind==='offer'){
      await peer.setRemoteDescription(
        new RTCSessionDescription(event.payload)
      );

      if(!valid())return;

      for(const ice of pendingIce.splice(0)){
        if(!valid())return;

        await peer.addIceCandidate(
          new RTCIceCandidate(ice)
        ).catch(()=>{});
      }

      if(!valid())return;

      const answer=await peer.createAnswer();

      if(!valid())return;

      await peer.setLocalDescription(answer);

      if(!valid())return;

      await signal(
        'answer',peer.localDescription.toJSON(),ctx
      );
    }else if(event.kind==='answer'){
      if(peer.signalingState==='have-local-offer'){
        await peer.setRemoteDescription(
          new RTCSessionDescription(event.payload)
        );

        if(!valid())return;

        for(const ice of pendingIce.splice(0)){
          if(!valid())return;

          await peer.addIceCandidate(
            new RTCIceCandidate(ice)
          ).catch(()=>{});
        }
      }
    }else if(event.kind==='ice'){
      if(peer.remoteDescription)
        await peer.addIceCandidate(
          new RTCIceCandidate(event.payload)
        ).catch(()=>{});
      else if(pendingIce.length<64)
        pendingIce.push(event.payload);
    }else if(event.kind==='screen-stop'){
      remoteScreenOn=false;
      remoteVideoOn=!!event.payload?.camera;

      render();

      showToast(callTr(
        'Karşı taraf ekran paylaşımını kapattı.'
      ));
    }else if(event.kind==='video-state'
          ||event.kind==='screen-state'){
      if(event.kind==='screen-state'){
        remoteScreenOn=!!event.payload?.enabled;

        if(remoteScreenOn)
          ui?.querySelector('.call-remote')
            ?.play?.().catch(()=>{});
      }

      remoteVideoOn=!!event.payload?.enabled;

      render();
    }
  }

  async function tick(){if(polling||ending||responding||startJob||document.visibilityState!=='visible'||!api()?.getAccessToken?.())return;polling=true;

    const generation=callGeneration;
    const identity=authIdentity();

    const valid=()=>generation===callGeneration
      &&identity===authIdentity()
      &&!ending;

    try{
    if(!call){const found=await request('/active');
      if(!valid()||call||startJob)return;
if(found.id){call=found;cursor=0;cameraOn=call.kind==='video';remoteVideoOn=call.kind==='video';micOn=true;mini=false;render();startRing(call.incoming)}return}
    const ctx=callContext();

    const data=await request(
      '/'+ctx.id+'/events?after='+cursor
    );

    if(!validCall(ctx)||responding)return;
cursor=data.cursor||cursor;const was=call.status;call=data.call;
    if(call.status==='active'&&was==='ringing'&&!call.incoming){stopRing();
      if(!await media()||!validCall(ctx))return;
      await offer();
      if(!validCall(ctx))return;}
    if(call.status==='active'){stopRing();for(const event of data.events){
      if(!validCall(ctx))return;
      await receive(event);
      if(!validCall(ctx))return;
    }}
    if(!['active','ringing'].includes(call.status)){if(call.status==='reject')showToast(callTr('Meşgul'));if(call.status==='missed'||(call.status==='ended'&&was==='ringing'))showToast(callTr('Ulaşılamıyor. 40 Lidya iade edildi.'));if(call.status==='unavailable')showToast(callTr('Şu anda müsait değil.'));cleanup();window.ErisChatDM?.load?.();return}
    render();
  }catch(error){console.warn('[LidyaChat] call poll',error)}finally{polling=false}}
  function cleanup(){
    callGeneration++;
    startJob=null;
    closeConsent?.(false);
    closeConsent=null;
    captureGeneration++;
    stopTracks(captureJob?.acquired);
    captureJob=null;
    mediaPromise=null;
    connectionJob=null;
    responding=false;
    stopRing();clearTimeout(disconnectTimer);disconnectTimer=null;if(pc){pc.close();pc=null}local?.getTracks().forEach(t=>t.stop());local=null;screen?.getTracks().forEach(t=>t.stop());screen=null;remote=null;cursor=0;pendingIce=[];call=null;mini=false;ui?.remove();ui=null;offering=false;ending=false}
  async function end(){
    if(!call||ending)return;

    const id=call.id;

    cleanup();

    const generation=callGeneration;
    ending=true;

    try{await request('/'+id+'/end','POST')}
    catch{}
    finally{
      if(generation===callGeneration)
        ending=false;
    }
  }

  async function respond(action){
    const ctx=callContext();

    if(!validCall(ctx)||responding
       ||call.status!=='ringing'||!call.incoming)
      return;

    responding=true;

    try{
      if(action==='accept'&&!await media())return;

      if(!validCall(ctx))return;

      const result=await request(
        '/'+ctx.id+'/respond','POST',{action}
      );

      if(!validCall(ctx))return;

      call=result;

      if(action==='accept'){
        stopRing();

        const peer=await connection();

        if(!peer||!validCall(ctx))return;

        await signal('video-state',{
          enabled:cameraOn
        });
      }else{
        cleanup();
        window.ErisChatDM?.load?.();
      }
    }catch(e){
      if(validCall(ctx)){
        showToast(
          e.message||callTr('Çağrı yanıtlanamadı.')
        );

        await end();
      }
    }finally{
      if(ctx.generation===callGeneration)
        responding=false;
    }
  }

  async function accept(){await respond('accept')}
  async function start(kind){
    if(window.ErisLocationCalls?.isActive?.())
      return showToast(callTr(
        'Önce konuma göre eşleşmenizi sonlandırın.'
      ));

    if(window.ErisAnonymousCalls?.isActive?.())
      return showToast(callTr(
        'Önce anonim aramanızı kapatın.'
      ));

    const id=window.ErisChatDM?.activeId?.();

    if(!id)return showToast(callTr(
      'Birebir konuşma açın.'
    ));

    if(call||ending||startJob)
      return showToast(callTr(
        'Zaten bir arama devam ediyor.'
      ));

    if(!window.RTCPeerConnection
       ||!navigator.mediaDevices?.getUserMedia)
      return showToast(callTr(
        'Bu tarayıcı aramaları desteklemiyor.'
      ));

    const job={
      generation:callGeneration,
      identity:authIdentity(),
      cid:id
    };

    startJob=job;

    let started=null;

    try{
      if(!await consent(kind)||!validStart(job))
        return;

      const conversation=await api().conversation(id);

      if(!validStart(job))return;

      if(conversation.type!=='dm')
        return showToast(callTr(
          'Arama yalnızca birebir sohbetlerde kullanılabilir.'
        ));

      const me=await api().getMe();

      if(!validStart(job))return;

      const target=conversation.members?.find(
        member=>String(member.user_id)!==String(me.id)
      )?.user_id;

      if(!target)return showToast(callTr(
        'Aranacak kişi bulunamadı.'
      ));

      if(window.ErisAnonymousCalls?.isActive?.()
        ||window.ErisLocationCalls?.isActive?.())
        return;

      const result=await request('','POST',{
        conversation_id:id,
        target_id:target,
        kind
      });

      if(!validStart(job))return;

      window.__erisActiveDmUserId=target;

      call=result;
      started=callContext();

      cameraOn=kind==='video';
      remoteVideoOn=kind==='video';
      micOn=true;
      mini=false;

      render();
      startRing(false);

      if(await media()&&validCall(started))
        window.ErisRoomRTC?.stop?.();

    }catch(e){
      if(validStart(job)||validCall(started)){
        showToast(
          e.message||callTr('Arama başlatılamadı.')
        );

        if(validCall(started))await end();
      }
    }finally{
      if(startJob===job)startJob=null;
    }
  }

  async function toggleMic(){micOn=!micOn;local?.getAudioTracks().forEach(t=>t.enabled=micOn);render();showToast(callTr(
      micOn?'Mikrofon açıldı.':'Mikrofon kapatıldı.'
    ))}
  function beginCapture(){
    const ctx=callContext();

    if(!validCall(ctx)||captureJob)return null;

    const job={
      ctx,
      generation:captureGeneration,
      acquired:null
    };

    captureJob=job;
    return job;
  }

  function validCapture(job){
    return captureJob===job
      &&job.generation===captureGeneration
      &&validCall(job.ctx)
      &&!!ui;
  }

  function finishCapture(job){
    if(captureJob===job)captureJob=null;
  }

  function videoSender(){
    const senders=pc?.getSenders?.()||[];
    const transceivers=pc?.getTransceivers?.()||[];

    return senders.find(
      sender=>sender.track?.kind==='video'
    )||transceivers.find(
      item=>item.receiver?.track?.kind==='video'
    )?.sender;
  }

  async function changeCamera(enable,flip=false){
    if(screen||mini)return;

    const job=beginCapture();
    if(!job)return;

    try{
      if(!enable||flip){
        const old=local?.getVideoTracks()[0];
        const sender=videoSender();

        cameraOn=false;

        if(old){
          local.removeTrack(old);
          old.stop();

          if(sender)
            await sender.replaceTrack(null);
        }

        if(!validCapture(job))return;
      }

      if(flip)
        face=face==='user'?'environment':'user';

      if(enable){
        job.acquired=await navigator.mediaDevices
          .getUserMedia({
            video:{facingMode:face}
          });

        if(!validCapture(job)){
          stopTracks(job.acquired);
          return;
        }

        const track=job.acquired.getVideoTracks()[0];

        if(!track)throw Error('Missing video track');

        if(!local)local=new MediaStream();

        const old=local.getVideoTracks()[0];

        if(old){
          local.removeTrack(old);
          old.stop();
        }

        local.addTrack(track);

        const sender=videoSender();

        if(sender)
          await sender.replaceTrack(track);

        if(!validCapture(job)){
          stopTracks(job.acquired);
          return;
        }

        cameraOn=true;

        ui.querySelector('.call-self')
          .srcObject=local;

        job.acquired=null;
      }
    }catch(e){
      stopTracks(job.acquired);

      if(validCapture(job)){
        cameraOn=false;

        local?.getVideoTracks().forEach(track=>{
          local.removeTrack(track);
          track.stop();
        });

        showToast(callTr('Kamera açılamadı.'));
      }
    }finally{
      if(validCapture(job)){
        if(call.status==='active'&&!screen){
          await signal('video-state',{
            enabled:cameraOn
          }).catch(()=>{});
        }

        if(validCapture(job))render();
      }

      finishCapture(job);
    }
  }

  async function toggleCamera(){
    return changeCamera(!cameraOn);
  }

  async function flipCamera(){
    if(!cameraOn||screen)return;
    return changeCamera(true,true);
  }

  async function toggleShare(){
    if(call?.status!=='active'||mini)return;

    const job=beginCapture();

    if(!job)return;

    try{
      if(screen){
        const previous=screen;
        screen=null;

        stopTracks(previous);

        const sender=videoSender();

        if(sender){
          await sender.replaceTrack(
            cameraOn
              ?local?.getVideoTracks()[0]||null
              :null
          );
        }

        if(!validCapture(job))return;

        await signal('screen-stop',{
          camera:cameraOn
        });

        return;
      }

      if(!navigator.mediaDevices?.getDisplayMedia){
        showToast(callTr(
          'Bu tarayıcı ekran paylaşımını desteklemiyor.'
        ));

        return;
      }

      job.acquired=await navigator.mediaDevices
        .getDisplayMedia({
          video:{displaySurface:'browser'},
          audio:false,
          preferCurrentTab:true,
          selfBrowserSurface:'include'
        });

      if(!validCapture(job)){
        stopTracks(job.acquired);
        return;
      }

      const track=job.acquired.getVideoTracks()[0];
      const handle=track?.getCaptureHandle?.();

      if(track?.getSettings().displaySurface!=='browser'
        ||handle?.handle!=='erischat-current-tab'
        ||handle?.origin!==location.origin){

        stopTracks(job.acquired);
        job.acquired=null;

        showToast(callTr(
          'Yalnızca bu LidyaChat sekmesi paylaşılabilir; tarayıcınız bunu doğrulayamadı.'
        ));

        return;
      }

      const sender=pc?.getTransceivers()
        .find(x=>x.receiver.track.kind==='video')
        ?.sender;

      if(!sender){
        stopTracks(job.acquired);
        job.acquired=null;

        showToast(callTr(
          'Görüntü bağlantısı hazır değil.'
        ));

        return;
      }

      await sender.replaceTrack(track);

      if(!validCapture(job)){
        stopTracks(job.acquired);
        return;
      }

      screen=job.acquired;
      job.acquired=null;

      const shared=screen;

      track.onended=()=>{
        if(screen===shared&&validCall(job.ctx))
          toggleShare().catch(()=>{});
      };

      await signal('screen-state',{
        enabled:true
      });

    }catch(e){
      stopTracks(job.acquired);

      if(validCapture(job)){
        stopTracks(screen);
        screen=null;

        try{
          await videoSender()?.replaceTrack(
            cameraOn
              ?local?.getVideoTracks()[0]||null
              :null
          );
        }catch{}

        if(validCapture(job)){
          showToast(callTr(
            'Ekran paylaşımı başlatılamadı.'
          ));
        }
      }
    }finally{
      if(validCapture(job))render();

      finishCapture(job);
    }
  }

  function stopRing(){if(ringTimer){clearInterval(ringTimer);ringTimer=null}ringContext?.close?.().catch(()=>{});ringContext=null}
  function startRing(incoming){stopRing();try{ringContext=new (window.AudioContext||window.webkitAudioContext)();const play=()=>{if(!ringContext||!call||call.status!=='ringing')return;ringContext.resume().then(()=>{const oscillator=ringContext.createOscillator(),gain=ringContext.createGain();oscillator.type='sine';oscillator.frequency.value=incoming?660:440;gain.gain.value=.045;oscillator.connect(gain).connect(ringContext.destination);oscillator.start();oscillator.stop(ringContext.currentTime+.28)}).catch(()=>{})};play();ringTimer=setInterval(play,incoming?1500:2200)}catch{}}
  function consent(kind){return new Promise(resolve=>{install();const modal=document.createElement('div');modal.className='eris-call-consent';modal.innerHTML='<section role="dialog" aria-modal="true" aria-label="Arama ücreti"><h2>Aramayı başlat</h2><p><span data-call-fee-kind></span> <strong>40 <img src="./lidya-coin.png" alt="Lidya"></strong> <span data-call-fee-terms>tahsil edilir. Arama kabul edilirse karşı tarafa 20 Lidya aktarılır; kabul edilmez veya ulaşılmazsa 40 Lidya iade edilir.</span></p><nav><button class="decline" type="button">Reddet</button><button class="agree" type="button">Kabul et</button></nav></section>';document.body.append(modal);

    callPaint(modal.querySelector('section'),
      'Arama ücreti','aria-label');

    callPaint(modal.querySelector('h2'),
      'Aramayı başlat');

    callPaint(modal.querySelector('[data-call-fee-kind]'),
      kind==='video'
        ?'Görüntülü arama için'
        :'Sesli arama için');

    callPaint(modal.querySelector('[data-call-fee-terms]'),
      'tahsil edilir. Arama kabul edilirse karşı tarafa 20 Lidya aktarılır; kabul edilmez veya ulaşılmazsa 40 Lidya iade edilir.');

    callPaint(modal.querySelector('.decline'),'Reddet');
    callPaint(modal.querySelector('.agree'),'Kabul et');

    let finished=false;

    const done=value=>{
      if(finished)return;
      finished=true;

      if(closeConsent===done)
        closeConsent=null;

      modal.remove();
      resolve(value);
    };

    closeConsent=done;modal.querySelector('.decline').onclick=()=>done(false);modal.querySelector('.agree').onclick=()=>done(true);modal.onclick=e=>{if(e.target===modal)done(false)};modal.onkeydown=e=>{if(e.key==='Escape')done(false)};modal.querySelector('.agree').focus()})}
  async function toggleOutput(){const audio=ui?.querySelector('.call-audio');if(!audio)return;try{if(typeof audio.setSinkId!=='function')throw Error(callTr('Bu tarayıcı ahize yönlendirmesini desteklemiyor.'));const devices=await navigator.mediaDevices.enumerateDevices();const outputs=devices.filter(d=>d.kind==='audiooutput');const target=audioOutput==='speaker'?outputs.find(d=>/earpiece|receiver|ahize/i.test(d.label)):outputs.find(d=>/speaker|hoparlör/i.test(d.label));if(!target)throw Error(callTr('Bu cihazda ayrı ahize ve hoparlör çıkışı bulunamadı.'));await audio.setSinkId(target.deviceId);audioOutput=audioOutput==='speaker'?'earpiece':'speaker';render();showToast(callTr(
      audioOutput==='speaker'
        ?'Hoparlör açık.':'Ahize açık.'
    ))}catch(e){showToast(e.message||callTr('Ses çıkışı değiştirilemedi.'))}}
  function minimize(){
    const ctx=callContext();

    if(!validCall(ctx))return;

    captureGeneration++;
    stopTracks(captureJob?.acquired);

    const shared=!!screen;

    cameraOn=false;

    stopTracks(screen);
    screen=null;

    const track=local?.getVideoTracks()[0];

    if(track){
      local.removeTrack(track);
      track.stop();
    }

    videoSender()?.replaceTrack(null).catch(()=>{});

    if(call.status==='active'){
      signal(
        shared?'screen-stop':'video-state',
        shared?{camera:false}:{enabled:false}
      ).catch(()=>{});
    }

    mini=true;
    render();

    window.ErisChatDM?.open?.(
      call.conversation_id,
      call.peer_name,
      call.avatar_asset||'',
      call.peer_id
    )?.catch?.(()=>{});
  }

  function syncChat(){install();const chat=document.getElementById('chat'),head=chat?.querySelector('.chatHead');if(!head)return;let actions=head.querySelector('.dm-call-head');if(!actions){actions=document.createElement('div');actions.className='dm-call-head';actions.innerHTML='<button type="button" data-video aria-label="Görüntülü ara" title="Görüntülü ara"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="12" height="14" rx="3"/><path d="m15 10 6-4v12l-6-4"/></svg></button><button type="button" data-voice aria-label="Sesli ara" title="Sesli ara"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3h4l2 5-3 2a16 16 0 0 0 6 6l2-3 5 2v4c0 2-3 2-5 1C8 17 3 12 3 5c0-1 1-2 2-2Z"/></svg></button>';head.insertBefore(actions,head.querySelector('.close'));actions.querySelector('[data-voice]').onclick=()=>start('voice');actions.querySelector('[data-video]').onclick=()=>start('video')}for(const [selector,key] of [
      ['[data-video]','Görüntülü ara'],
      ['[data-voice]','Sesli ara']
    ]){
      const button=actions.querySelector(selector);

      callPaint(button,key,'aria-label');
      callPaint(button,key,'title');
    }

    actions.hidden=false;const id=window.ErisChatDM?.activeId?.();if(id)api()?.conversation?.(id).then(conversation=>{if(window.ErisChatDM?.activeId?.()===id)actions.hidden=conversation.type!=='dm'}).catch(()=>{})}
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&call){render();tick()}});window.addEventListener('pagehide',()=>{if(call){const id=call.id;cleanup();const token=api()?.getAccessToken?.();fetch((window.ERIS_API||'https://erischat-api-production.up.railway.app/v1')+'/calls/'+encodeURIComponent(id)+'/end',{method:'POST',headers:{Authorization:'Bearer '+token},keepalive:true}).catch(()=>{})}});
  window.ErisCalls={start,syncChat,end,closeForLogout:()=>{
    const pending=call?end():undefined;

    if(!pending)cleanup();

    return Promise.allSettled([
      pending,
      window.ErisAnonymousCalls?.closeForLogout?.(),
      window.ErisLocationCalls?.closeForLogout?.()
    ]);
  },isActive:()=>!!call};timer=window.ErisApiTransport.poll(tick,3000);setTimeout(tick,600);
  window.addEventListener('erischat:auth',event=>{
    const identity=authIdentity();
    const state=event.detail?.state;

    if(state==='logged_out'
      ||state==='login_required'
      ||(state==='ready'&&identity!==lastIdentity)){
      cleanup();
    }

    lastIdentity=identity;
  });
})();
