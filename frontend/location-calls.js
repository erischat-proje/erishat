(() => {
  'use strict';
  const platform=()=>window.ErisPlatform;
  const api=(path,method='GET',body)=>platform().api('/location-calls'+path,{method,...(body?{body:JSON.stringify(body)}:{})});
  let radius=30,locationRequired=false,locationHidden=false,ui=null,mode='voice',quota=null,call=null,phase='select',stream=null,pc=null,music=null,cursor=0,clock=0,countdown=0,generation=0,busy=false,polling=false,offered=false,ice=[],notice='',extensionKey=null,disconnect=null,lastStatus=0,connectionPromise=null,remoteStream=null,joinPromise=null,endingPromise=null,pollFailures=0;
  const dialogs=new Set(),instant=()=>Date.now()+clock;

  let sessionOwner=null;

  function identity(){
    const id=window.ErisAuth?.user?.id;

    return id!=null
      ?'user:'+String(id)
      :'token:'+(platform()?.getAccessToken?.()||'');
  }

  function validSession(stamp){
    return !!ui
      &&stamp===generation
      &&sessionOwner===identity();
  }

  function validActive(stamp,id){
    return validSession(stamp)
      &&call?.id===id
      &&call?.status==='active';
  }

  const locTr=key=>window.LidyaI18n?.t(key)??key;

  function locFormat(key,args=[]){
    if(window.LidyaI18n?.format)
      return window.LidyaI18n.format(key,args);

    return key.replace(/[{]([0-9]+)[}]/g,
      (_,i)=>String(args[Number(i)]??''));
  }

  function locPaint(node,key,args=[],attr='textContent'){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,args,attr);
    }else{
      const value=locFormat(key,args);

      if(attr==='textContent')node.textContent=value;
      else node.setAttribute(attr,value);
    }
  }

  function locRaw(node,value){
    if(!node)return;

    if(window.LidyaI18n?.rawText)
      window.LidyaI18n.rawText(node,value);
    else node.textContent=value;
  }

  function paintOnline(count){
    locPaint(ui?.querySelector('.loc-count'),
      '{0} çevrim içi',[count??0]);
  }


  const time=seconds=>`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
  function install(){
    if(document.getElementById('location-style'))return;
    const style=document.createElement('style');style.id='location-style';style.textContent=`
    .eris-location{position:fixed;inset:0;z-index:23000;display:flex;flex-direction:column;align-items:center;gap:14px;padding:calc(20px + env(safe-area-inset-top)) 18px calc(20px + env(safe-area-inset-bottom));background:radial-gradient(circle at 50% 20%,var(--ui-overlay),var(--ui-overlay) 70%);color:var(--ui-ink)}.eris-location [hidden]{display:none!important}.eris-location button{color:var(--ui-ink);background:color-mix(in srgb, var(--ui-raised) 7%, transparent);border:1px solid var(--ui-line);border-radius:14px;padding:12px}.eris-location button:disabled{opacity:.5}.loc-head{display:flex;align-items:center;justify-content:space-between;width:100%;gap:10px}.loc-count{border-radius:99px;background:var(--ui-ok-bg);padding:8px 12px;font-size:12px}.loc-title{font-size:22px;text-align:center;margin:8px 0}.loc-time{font-size:38px;font-variant-numeric:tabular-nums}.loc-status,.loc-quota{color:var(--ui-gold);text-align:center;font-size:13px}.loc-packages{display:flex;justify-content:center;align-items:center;gap:16px;flex:1;width:min(460px,100%)}.eris-location .loc-package{position:relative;border:0;background:transparent;padding:0;max-width:48%}.loc-package img{display:block;width:100%;max-height:240px;object-fit:contain}.loc-package[data-locked=true] img{opacity:.65}.loc-lock{position:absolute;right:5%;top:5%;font-size:28px}.loc-stage{position:relative;width:100%;flex:1;min-height:0;overflow:hidden;border-radius:20px;background:var(--ui-panel);display:grid;place-items:center}.loc-remote{width:100%;height:100%;object-fit:cover}.loc-self{position:absolute;right:12px;top:12px;width:95px;height:125px;object-fit:cover;border-radius:12px}.loc-voice{font-size:80px}.loc-actions{display:flex;gap:12px;align-items:center;justify-content:center;width:100%;margin-top:auto}.eris-location .loc-hangup{background:var(--ui-danger-bg);flex:1;max-width:260px}.loc-bubble{display:none}.eris-location.mini{inset:auto 12px 100px auto;width:110px;height:120px;padding:8px;gap:0;border-radius:20px;border:1px solid var(--ui-line);box-shadow:0 10px 30px var(--ui-shadow)}.eris-location.mini>*{display:none!important}.eris-location.mini .loc-bubble{display:block!important;width:100%;height:100%;font-size:24px}.loc-dialog{position:fixed;inset:0;z-index:24000;background:color-mix(in srgb, var(--ui-panel) 79%, transparent);display:grid;place-items:center;padding:20px}.loc-dialog section{position:relative;width:min(380px,100%);border:1px solid var(--ui-line);border-radius:24px;padding:52px 22px 22px;background:var(--ui-panel);color:var(--ui-ink);line-height:1.6;white-space:pre-line}.loc-dialog header{position:absolute;top:10px;left:12px;right:12px;display:flex;justify-content:space-between}.loc-dialog button{border:1px solid var(--ui-line);border-radius:12px;padding:10px 16px;background:color-mix(in srgb, var(--ui-raised) 8%, transparent);color:var(--ui-ink)}.loc-dialog nav{display:flex;gap:12px;margin-top:20px}.loc-dialog nav button{flex:1}.loc-dialog [data-yes]{background:var(--ui-ok-bg)}.loc-dialog [data-no]{background:var(--ui-danger-bg)}
    `;document.head.append(style);
  }
  function dialog(text,{info=null,confirm=true,accept='Kabul Et'}={}){
    return new Promise(resolve=>{install();const root=document.createElement('div');root.className='loc-dialog';root.innerHTML='<section role="dialog" aria-modal="true"><header><button type="button" data-info aria-label="Bilgi">?</button><button type="button" data-close aria-label="Kapat">✕</button></header><div data-text></div><nav><button type="button" data-yes></button><button type="button" data-no>Reddet</button></nav></section>';
      locPaint(root.querySelector('[data-text]'),text);
      locPaint(root.querySelector('[data-yes]'),accept);
      locPaint(root.querySelector('[data-no]'),'Reddet');
      locPaint(root.querySelector('[data-info]'),
        'Bilgi',[],'aria-label');
      locPaint(root.querySelector('[data-close]'),
        'Kapat',[],'aria-label');root.querySelector('[data-no]').hidden=!confirm;root.querySelector('[data-info]').hidden=!info;
      let done=false;const finish=value=>{if(done)return;done=true;root.remove();dialogs.delete(finish);resolve(value);};dialogs.add(finish);
      root.querySelector('[data-yes]').onclick=()=>finish(true);root.querySelector('[data-no]').onclick=()=>finish(false);root.querySelector('[data-close]').onclick=()=>finish(false);root.querySelector('[data-info]').onclick=()=>dialog(info,{confirm:false,accept:'Satın alma penceresine dön'});root.onkeydown=e=>{if(e.key==='Escape')finish(false);};document.body.append(root);root.querySelector('[data-yes]').focus();
    });
  }
  function build(){
    install();ui=document.createElement('section');ui.className='eris-location';ui.setAttribute('role','dialog');locPaint(ui,'Konuma göre eşleşme',[],'aria-label');ui.innerHTML='<header class="loc-head"><button type="button" data-peer hidden>👤 Profil</button><span class="loc-count" aria-label="Aktif kullanıcı sayısı">0 çevrim içi</span><button type="button" data-request hidden aria-label="Profil isteği gönder">👤＋</button><button type="button" data-close aria-label="Kapat">✕</button></header><h2 class="loc-title"></h2><div class="loc-status" role="status"></div><div class="loc-time"></div><div class="loc-quota"></div><div class="loc-packages"><button type="button" class="loc-package" data-standard><img alt="Standart arama"><span>Standart Eşleşme</span></button><button type="button" class="loc-package" data-premium><img alt="Premium arama"><span>Premium Eşleşme</span><span class="loc-lock">🔒</span></button></div><div class="loc-stage" hidden><video class="loc-remote" autoplay playsinline></video><video class="loc-self" autoplay playsinline muted></video><div class="loc-voice">☎</div></div><audio class="loc-audio" autoplay></audio><button type="button" data-location>Konumumu güncelle</button><button type="button" data-music hidden>Bekleme müziğini aç</button><div class="loc-actions"><button type="button" data-extend hidden aria-label="Ek süre satın al">⌛</button><button type="button" data-mic hidden aria-label="Mikrofonu kapat">🎙</button><button type="button" data-camera hidden aria-label="Kamerayı kapat">📷</button><button type="button" class="loc-hangup" data-end hidden>Eşleşmeyi Sonlandır</button></div><button type="button" class="loc-bubble" aria-label="Eşleşmeye dön">☎<small data-mini-time></small></button>';document.body.append(ui);ui.addEventListener('pointerup',()=>{const media=ui?.querySelector(mode==='video'?'.loc-remote':'.loc-audio');if(media?.srcObject)media.play().catch(()=>{})});
    for(const [selector,key,attr] of [
      ['[data-peer]','👤 Profil','textContent'],
      ['.loc-count','Aktif kullanıcı sayısı','aria-label'],
      ['[data-request]','Profil isteği gönder','aria-label'],
      ['[data-close]','Kapat','aria-label'],
      ['[data-standard] img','Standart arama','alt'],
      ['[data-premium] img','Premium arama','alt'],
      ['[data-standard] span','Standart Eşleşme','textContent'],
      ['[data-premium] span','Premium Eşleşme','textContent'],
      ['[data-music]','Bekleme müziğini aç','textContent'],
      ['[data-extend]','Ek süre satın al','aria-label'],
      ['[data-end]','Eşleşmeyi Sonlandır','textContent'],
      ['.loc-bubble','Eşleşmeye dön','aria-label']
    ]){
      locPaint(ui.querySelector(selector),key,[],attr);
    }

    paintOnline(0);

    ui.querySelector('[data-location]').onclick=async()=>{if(locationHidden){await end();window.showView?.('anon');window.ErisPrivacy?.load?.();return;}try{await updateLocation();locationRequired=false;render();}catch(e){window.toast?.(e.message);}};
    ui.querySelector('[data-standard]').onclick=start;ui.querySelector('[data-premium]').onclick=()=>quota?.premium?start():purchase();ui.querySelector('[data-close]').onclick=end;ui.querySelector('[data-end]').onclick=end;ui.querySelector('[data-extend]').onclick=extend;ui.querySelector('[data-request]').onclick=profileRequest;
    ui.querySelector('[data-peer]').onclick=()=>{if(call?.peer){ui.classList.add('mini');window.openUserProfile?.(call.peer.user_id);}};ui.querySelector('.loc-bubble').onclick=()=>ui?.classList.remove('mini');
    for(const [selector,kind,on,off] of [['[data-mic]','audio','🎙','🎙̸'],['[data-camera]','video','📷','📷̸']])ui.querySelector(selector).onclick=()=>{const track=stream?.getTracks().find(t=>t.kind===kind);if(track){track.enabled=!track.enabled;ui.querySelector(selector).textContent=track.enabled?on:off;paintMediaControls();}};
    ui.querySelector('[data-music]').onclick=()=>music?.play().then(()=>{if(ui)ui.querySelector('[data-music]').hidden=true;}).catch(()=>window.toast?.(locTr('Bekleme müziği açılamadı.')));
  }
  function paintMediaControls(){
    if(!ui)return;

    for(const [selector,kind,onKey,offKey] of [
      ['[data-mic]','audio',
       'Mikrofonu kapat','Mikrofonu aç'],
      ['[data-camera]','video',
       'Kamerayı kapat','Kamerayı aç']
    ]){
      const button=ui.querySelector(selector);
      const track=stream?.getTracks()
        .find(t=>t.kind===kind);

      const enabled=!!track?.enabled;

      button.setAttribute(
        'aria-pressed',String(enabled)
      );

      locPaint(button,
        enabled?onKey:offKey,[],'aria-label');

      locPaint(button,
        enabled?onKey:offKey,[],'title');
    }
  }

  function render(){
    if(!ui)return;if(phase==='landing')return;const selecting=phase==='select',live=call?.status==='active';locPaint(ui.querySelector('.loc-title'),
      mode==='video'?'Görüntülü Eşleşme':'Sesli Eşleşme');locPaint(ui.querySelector('.loc-status'),
      selecting
        ?(locationHidden
          ?'Konumunuz gizli. Eşleşmek için Gizlilik ayarlarından görünürlüğü açın.'
          :locationRequired
            ?'Başlamak için konum izni gerekli.'
            :'Eşleşme paketini seç')
        :phase==='countdown'
          ?'Hazırlanıyoruz... Yakınındaki uygun bir kullanıcı aranıyor.'
          :call?.status==='preparing'
            ?'Eşleşme bulundu! Hazırlanın, bağlantınız kuruluyor.'
            :live
              ?(pc?.connectionState==='connected'
                ?'Görüşme sürüyor'
                :'Canlı bağlantı kuruluyor…')
              :'Yakınındaki uygun kişi aranıyor...');

    const quotaNode=ui.querySelector('.loc-quota');

    if(quota){
      locPaint(quotaNode,
        quota.premium
          ?'Kalan {0}/{1} eşleşme hakkı • Premium • {2} km yakınlık alanı'
          :'Kalan {0}/{1} eşleşme hakkı • {2} km yakınlık alanı',
        [quota.remaining,quota.daily_limit,radius]);
    }else locRaw(quotaNode,'');

    ui.querySelector('.loc-packages').hidden=!selecting;ui.querySelector('[data-standard]').hidden=!!quota?.premium;ui.querySelector('[data-standard]').disabled=busy||locationHidden||!quota||quota.remaining<=0;ui.querySelector('[data-premium]').disabled=busy||!quota||(quota.used>=20||quota.premium&&quota.remaining<=0);ui.querySelector('[data-premium]').dataset.locked=String(!quota?.premium);ui.querySelector('.loc-lock').hidden=!!quota?.premium;ui.querySelector('[data-location]').hidden=!selecting;locPaint(ui.querySelector('[data-location]'),
      locationHidden?'Gizlilik ayarlarını aç'
        :'Konum izni ver / güncelle');ui.querySelector('[data-location]').disabled=busy;
    for(const [selector,kind] of [['[data-standard]','standard'],['[data-premium]','premium']])ui.querySelector(selector+' img').src=`./anonymous-assets/${kind}-${mode}.png`;
    ui.querySelector('[data-end]').hidden=selecting;ui.querySelector('[data-extend]').hidden=!live;ui.querySelector('[data-mic]').hidden=!live;ui.querySelector('[data-camera]').hidden=!live||mode!=='video';ui.querySelector('[data-request]').hidden=!live||call?.profile_status==='accepted';ui.querySelector('[data-request]').disabled=call?.profile_status==='pending'||busy;ui.querySelector('[data-peer]').hidden=!call?.peer;ui.querySelector('.loc-stage').hidden=!live;ui.querySelector('.loc-remote').hidden=mode!=='video';ui.querySelector('.loc-self').hidden=mode!=='video';ui.querySelector('.loc-voice').hidden=mode==='video';
    paintMediaControls();
    const seconds=phase==='countdown'?Math.max(0,Math.ceil((countdown-Date.now())/1000)):call?.status==='preparing'?Math.max(0,Math.ceil((Date.parse(call.starts_at)-instant())/1000)):call?Math.max(0,Math.ceil((Date.parse(call.ends_at)-instant())/1000)):quota?.initial_seconds||60;ui.querySelector('.loc-time').textContent=selecting?'':time(seconds);ui.querySelector('[data-mini-time]').textContent=time(seconds);
  }
  async function purchase(){
    const stamp=generation;

    if(!validSession(stamp)||busy
      ||phase!=='select'
      ||!quota||quota.premium)return;

    busy=true;
    render();

    try{
      const agreed=await dialog('Premium eşleşme özelliğini satın almak istiyor musunuz? 1.000 Lidya',{info:'Premium özellik neleri aktif eder?\n\nGünlük eşleşme hakkınız 10’dan 20’ye çıkar.\nBaşlangıç süreniz 60 saniyeden 120 saniyeye çıkar.\n200 Lidya karşılığındaki süre uzatmanız 120 yerine 240 saniye olur.\n\nPremium özelliğiniz İstanbul saatine göre gece 24.00’a veya günlük 20 hakkınız dolana kadar geçerlidir.'});

      if(!agreed||!validSession(stamp)
        ||phase!=='select'
        ||quota?.premium)return;

      const result=await api('/premium','POST');

      if(!validSession(stamp))return;

      quota=result;
    }catch(e){
      if(validSession(stamp))
        window.toast?.(e.message);
    }finally{
      if(validSession(stamp)){
        busy=false;
        render();
      }
    }
  }

  function stopMusic(){music?.pause();const button=ui?.querySelector('[data-music]');if(button)button.hidden=true;}
  function waitingMusic(){if(!music||phase!=='queued')return;music.loop=true;music.muted=false;music.play().catch(()=>{if(ui&&phase==='queued')ui.querySelector('[data-music]').hidden=false;});}
  async function updateLocation(){
    if(!navigator.geolocation)throw Error(locTr('Bu cihazda konum kullanılamıyor.'));
    const stamp=generation;
    const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,()=>reject(Error(locTr('Yakındaki kişilerle eşleşmek için konum izni gerekli.'))),{enableHighAccuracy:true,timeout:15000,maximumAge:60000}));
    if(!validSession(stamp))throw Error(locTr('Eşleşme kapatıldı.'));
    await platform().setLocation({latitude:position.coords.latitude,longitude:position.coords.longitude,city:'Yakınım'});
  }
  async function start(){
    if(busy||!ui||quota?.remaining<=0)return;if(window.ErisAnonymousCalls?.isActive?.())return window.toast?.(locTr('Önce anonim aramanızı kapatın.'));if(locationHidden)return window.toast?.(locTr('Önce konum gizliliğinizi açın.'));if(window.ErisCalls?.isActive?.())return window.toast?.(locTr('Önce devam eden aramanızı kapatın.'));if(!window.RTCPeerConnection||!navigator.mediaDevices?.getUserMedia)return window.toast?.(locTr('Bu tarayıcı sesli ve görüntülü aramayı desteklemiyor.'));
    const stamp=generation;busy=true;render();music=new Audio('./anonymous-assets/waiting.mp3');music.volume=0.6;music.muted=true;const primed=music;primed.play().then(()=>{if(primed!==music){primed.pause();return;}if(phase!=='queued'){primed.pause();primed.currentTime=0;}primed.muted=false;}).catch(()=>{});
    try{await updateLocation();if(!validSession(stamp))return;locationRequired=false;window.ErisRoomRTC?.stop?.();const media=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},video:mode==='video'?{facingMode:'user'}:false});if(!validSession(stamp)){media.getTracks().forEach(track=>track.stop());return;}stream=media;ui.querySelector('.loc-self').srcObject=stream;phase='countdown';countdown=Date.now()+3000;render();}catch(e){if(validSession(stamp)){window.toast?.(e.message||locTr('Mikrofon/kamera izni verilmedi veya cihaz açılamadı.'));phase='select';stopMusic();}}finally{if(validSession(stamp)){busy=false;render();}}
  }
  function join(){
    if(joinPromise)return joinPromise;

    const job=joinRequest().finally(()=>{
      if(joinPromise===job)joinPromise=null;
    });

    joinPromise=job;
    return job;
  }
  async function joinRequest(){
    if(busy||phase!=='countdown')return;const stamp=generation;busy=true;
    try{const data=await api('/queue','POST',{mode});if(!validSession(stamp))return;quota=data.quota||quota;phase='queued';paintOnline(data.active_users||0);if(data.call)await adopt(data.call);else waitingMusic();}catch(e){if(validSession(stamp)){window.toast?.(e.message);cleanup();}}finally{if(validSession(stamp)){busy=false;render();}}
  }
  async function send(kind,payload,stamp=generation){if(validSession(stamp)&&call)await api('/'+call.id+'/signals','POST',{kind,payload});}
  async function connection(){if(pc)return pc;if(connectionPromise)return connectionPromise;const promise=createConnection();connectionPromise=promise;try{return await promise;}finally{if(connectionPromise===promise)connectionPromise=null;}}
  async function createConnection(){
    if(pc)return pc;const stamp=generation;const config=await platform().api('/calls/rtc-config');if(!validSession(stamp)||!stream)throw Error(locTr('Eşleşme kapatıldı.'));const peer=new RTCPeerConnection({iceServers:config.ice_servers});pc=peer;stream.getTracks().forEach(track=>peer.addTrack(track,stream));
    peer.onicecandidate=e=>{if(e.candidate)send('ice',e.candidate.toJSON(),stamp).catch(()=>{});};
    peer.ontrack=e=>{if(!validSession(stamp)||!ui)return;const element=ui.querySelector(mode==='video'?'.loc-remote':'.loc-audio');if(!remoteStream)remoteStream=new MediaStream();for(const track of (e.streams[0]?.getTracks()||[e.track])){if(!remoteStream.getTracks().some(t=>t.id===track.id))remoteStream.addTrack(track)}element.srcObject=remoteStream;element.play().catch(()=>window.toast?.(locTr('Sesi açmak için arama ekranına dokunun.')));};
    disconnect=setTimeout(()=>{if(validSession(stamp)&&peer.connectionState!=='connected'){window.toast?.(locTr('Eşleşme bağlantısı kurulamadı. İnternet bağlantınızı kontrol edin.'));end();}},20000);
    peer.onconnectionstatechange=()=>{if(!validSession(stamp))return;if(peer.connectionState==='connected')clearTimeout(disconnect);else if(['failed','disconnected'].includes(peer.connectionState)){clearTimeout(disconnect);if(call?.initiator&&peer.signalingState==='stable')offer(true).catch(()=>{});disconnect=setTimeout(()=>{if(pc===peer&&peer.connectionState!=='connected'){window.toast?.(locTr('Eşleşme bağlantısı kesildi.'));end();}},10000);}render();};return peer;
  }
  async function receive(event){
    const stamp=generation;const peer=await connection();if(!validSession(stamp))return;
    if(event.kind==='ice'){if(peer.remoteDescription)await peer.addIceCandidate(event.payload).catch(()=>{});else if(ice.length<128)ice.push(event.payload);return;}
    if(event.kind==='offer'){await peer.setRemoteDescription(event.payload);for(const candidate of ice.splice(0))await peer.addIceCandidate(candidate).catch(()=>{});const answer=await peer.createAnswer();await peer.setLocalDescription(answer);await send('answer',peer.localDescription.toJSON(),stamp);}
    else if(event.kind==='answer'&&peer.signalingState==='have-local-offer'){await peer.setRemoteDescription(event.payload);for(const candidate of ice.splice(0))await peer.addIceCandidate(candidate).catch(()=>{});}
  }
  async function offer(){
    if(offered||!call?.initiator||call.status!=='active')return;const stamp=generation;offered=true;
    try{const peer=await connection();const value=await peer.createOffer();await peer.setLocalDescription(value);await send('offer',peer.localDescription.toJSON(),stamp);}catch(e){if(validSession(stamp)){window.toast?.(e.message||locTr('Canlı bağlantı kurulamadı.'));await end();}}
  }
  async function adopt(value){
    const stamp=generation;

    if(!validSession(stamp))return;call=value;mode=value.mode;phase='call';clock=value.server_now?Date.parse(value.server_now)-Date.now():0;stopMusic();render();
    if(value.status==='ended'){window.toast?.(locTr(value.reason==='time'
      ?'Eşleşme süresi doldu.':'Eşleşme sona erdi.'));cleanup();return;}
    if(!stream){window.toast?.(locTr('Eşleşme başka bir ekranınızda açık.'));cleanup();return;}if(value.status==='active')await offer();

    if(!validSession(stamp)
       ||call?.id!==value.id)return;
    if(value.profile_incoming
       &&notice!=='pending'){
      notice='pending';

      const id=value.id;

      dialog(
        'Karşı taraf profilinize erişmek istedi, onaylıyor musunuz?'
      ).then(async accepted=>{
        if(!validActive(stamp,id)
           ||!call.profile_incoming)return;

        try{
          await api('/'+id+'/profile-response','POST',{
            action:accepted?'accept':'reject'
          });
        }catch(e){
          if(validActive(stamp,id))
            window.toast?.(e.message);
        }
      });
    }
    else if(value.profile_status!=='pending')notice=value.profile_status;
  }
  async function poll(){
    if(!ui||polling||busy||phase==='countdown'||phase==='landing')return;if(phase==='select'&&Date.now()-lastStatus<5000)return;polling=true;const stamp=generation;
    try{if(phase==='select'){lastStatus=Date.now();const data=await api('/status?mode='+mode);if(!validSession(stamp))return;quota=data.quota;radius=data.radius_km||radius;locationRequired=!!data.location_required;locationHidden=!!data.location_hidden;paintOnline(data.active_users);if(data.call||data.queued){window.toast?.(locTr('Konuma göre eşleşme başka bir ekranınızda açık.'));cleanup();}}
      else if(call){const data=await api('/'+call.id+'/events?after='+cursor);if(!validSession(stamp))return;paintOnline(data.active_users);await adopt(data.call);if(!validSession(stamp)||!call)return;for(const event of data.events){
        if(!validSession(stamp)||!call)return;

        await receive(event);

        if(!validSession(stamp)||!call)return;

        if(event.id)cursor=event.id;
      }cursor=data.cursor;}
      else{const data=await api('/heartbeat','POST');if(!validSession(stamp))return;quota=data.quota;radius=data.radius_km||radius;locationRequired=!!data.location_required;locationHidden=!!data.location_hidden;paintOnline(data.active_users);if(data.call)await adopt(data.call);else if(!data.queued){window.toast?.(locTr('Eşleşme kuyruğu bağlantınız sona erdi.'));cleanup();}}
      pollFailures=0;
    }catch(e){if(validSession(stamp)&&++pollFailures>=3){window.toast?.(e.message||locTr('Eşleşme bağlantısı kurulamadı.'));await end();}}finally{
      if(validSession(stamp)){
        polling=false;
        render();
      }
    }
  }
  async function extend(){
    const stamp=generation;
    const id=call?.id;

    if(busy||!id||!validActive(stamp,id))return;

    busy=true;
    render();

    try{
      const agreed=await dialog(
        '200 Lidya karşılığında ek süre almak istiyor musunuz?'
      );

      if(!agreed||!validActive(stamp,id))return;

      extensionKey=extensionKey||crypto.randomUUID();

      const data=await api(
        '/'+id+'/extend','POST',
        {request_key:extensionKey}
      );

      if(!validActive(stamp,id))return;

      extensionKey=null;

      await adopt(data.call);

      if(validActive(stamp,id)){
        window.toast?.(locFormat(
          '{0} saniye ortak süreye eklendi.',
          [data.seconds]
        ));
      }
    }catch(e){
      if(validSession(stamp))
        window.toast?.(e.message);
    }finally{
      if(validSession(stamp)){
        busy=false;
        render();
      }
    }
  }

  async function profileRequest(){
    const stamp=generation;
    const id=call?.id;

    if(busy||!id||!validActive(stamp,id)
       ||call.profile_status==='pending'
       ||call.profile_status==='accepted')return;

    busy=true;

    try{
      await api('/'+id+'/profile-request','POST');

      if(!validActive(stamp,id))return;

      notice='';

      window.toast?.(locTr('Profil isteği gönderildi.'));
    }catch(e){
      if(validSession(stamp))
        window.toast?.(e.message);
    }finally{
      if(validSession(stamp)){
        busy=false;
        render();
      }
    }
  }

  function cleanup(){
    generation++;
    sessionOwner=null;
    quota=null;
    lastStatus=0;
    polling=false;
    joinPromise=null;
    for(const close of [...dialogs])close(false);clearTimeout(disconnect);pc?.close();pc=null;connectionPromise=null;remoteStream=null;pollFailures=0;stream?.getTracks().forEach(track=>track.stop());stream=null;stopMusic();music=null;ui?.remove();ui=null;call=null;cursor=0;ice=[];offered=false;notice='';extensionKey=null;busy=false;phase='select';}
  async function end(){
    if(endingPromise)return endingPromise;

    const owner=sessionOwner;

    const existed=phase==='queued'
      ||!!call||!!joinPromise;

    const pending=joinPromise;

    cleanup();

    const job=(async()=>{
      await pending?.catch(()=>{});

      if(existed&&owner===identity()
         &&platform()?.getAccessToken?.()){
        await api('/cancel','POST').catch(()=>{});
      }
    })();

    endingPromise=job;

    try{await job}
    finally{
      if(endingPromise===job)
        endingPromise=null;
    }
  }
  function landing(){
    install();ui=document.createElement('section');ui.className='eris-location';ui.setAttribute('role','dialog');locPaint(ui,'Konuma göre eşleşme',[],'aria-label');ui.innerHTML='<header class="loc-head"><strong>📍 Konuma Göre Eşleşme</strong><button type="button" data-close aria-label="Kapat">✕</button></header><p class="loc-status">Konumuna göre yakınındaki aktif kullanıcılarla sesli veya görüntülü olarak eşleş.</p><div class="loc-packages"><button type="button" class="loc-package" data-mode="voice"><img src="./anonymous-assets/standard-voice.png" alt="Sesli Eşleşme"><strong>Sesli Eşleşme</strong><p>Yakınındaki bir kullanıcıyla sesli bağlantı kur.</p></button><button type="button" class="loc-package" data-mode="video"><img src="./anonymous-assets/standard-video.png" alt="Görüntülü Eşleşme"><strong>Görüntülü Eşleşme</strong><p>Yakınındaki bir kullanıcıyla görüntülü bağlantı kur.</p></button></div>';document.body.append(ui);phase='landing';

    for(const [selector,key,attr] of [
      ['.loc-head strong','📍 Konuma Göre Eşleşme','textContent'],
      ['[data-close]','Kapat','aria-label'],
      ['.loc-status','Konumuna göre yakınındaki aktif kullanıcılarla sesli veya görüntülü olarak eşleş.','textContent'],
      ['[data-mode="voice"] img','Sesli Eşleşme','alt'],
      ['[data-mode="voice"] strong','Sesli Eşleşme','textContent'],
      ['[data-mode="voice"] p','Yakınındaki bir kullanıcıyla sesli bağlantı kur.','textContent'],
      ['[data-mode="video"] img','Görüntülü Eşleşme','alt'],
      ['[data-mode="video"] strong','Görüntülü Eşleşme','textContent'],
      ['[data-mode="video"] p','Yakınındaki bir kullanıcıyla görüntülü bağlantı kur.','textContent']
    ]){
      locPaint(ui.querySelector(selector),key,[],attr);
    }

    ui.querySelector('[data-close]').onclick=end;ui.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>open(button.dataset.mode));
  }
  async function open(kind){
    const owner=identity();

    if(endingPromise)await endingPromise;

    if(owner!==identity())return;

    if(ui&&phase==='landing'&&kind){ui.remove();ui=null;generation++;}
    if(ui)return ui.classList.remove('mini');
    if(!platform()?.getAccessToken?.())return window.toast?.(locTr('Önce giriş yap.'));
    sessionOwner=owner;

    if(!kind){landing();return;}
    mode=kind==='video'?'video':'voice';build();phase='select';busy=true;render();const stamp=generation;
    try{const data=await api('/status?mode='+mode);if(!validSession(stamp))return;quota=data.quota;radius=data.radius_km||radius;locationRequired=!!data.location_required;locationHidden=!!data.location_hidden;if(data.call||data.queued){window.toast?.(locTr('Konuma göre eşleşme başka bir ekranınızda açık.'));cleanup();return;}paintOnline(data.active_users||0);}catch(e){if(validSession(stamp)){window.toast?.(e.message);cleanup();}}finally{if(validSession(stamp)){busy=false;render();}}
  }
  function exit(){if(!ui)return;const active=phase==='queued'||!!call;cleanup();if(!active)return;const base=(window.ERIS_API||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'');fetch(base+'/location-calls/cancel',{method:'POST',headers:{Authorization:'Bearer '+platform()?.getAccessToken?.()},keepalive:true}).catch(()=>{});}
  window.ErisLocationCalls={open,end,closeForLogout:end,isActive:()=>!['select','landing'].includes(phase)&&!!ui};
  setInterval(()=>{if(!ui)return;render();if(phase==='countdown'&&Date.now()>=countdown)join();else poll();},1000);
  window.addEventListener('pagehide',exit);window.addEventListener('erischat:auth',event=>{
    const state=event.detail?.state;

    if(state==='logged_out'
      ||state==='login_required'
      ||(state==='ready'&&ui
        &&sessionOwner!==identity())){
      cleanup();
    }
  });
})();
