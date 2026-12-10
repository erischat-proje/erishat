(() => {
  'use strict';
  const base=()=>String(window.ERIS_API||window.ERISCHAT_API||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'');
  const token=()=>localStorage.getItem('erischat_access_token')||localStorage.getItem('erischat.accessToken.v1')||localStorage.getItem('token')||'';
  const api=(path,opts)=>window.ErisPlatform.api(path,opts);
  const path=id=>'/rooms/'+encodeURIComponent(id)+'/music';
  let roomId=null, audio=null, currentId=null, currentUrl=null, loading=false;
  let tracks=[];
  let musicEpoch=0;
  let audioEpoch=0;
  let musicDeniedUntil=0;
  const musicTr=key=>
    window.LidyaI18n?.t(key)??key;

  function musicFormat(key,args=[]){
    return window.LidyaI18n?.format(key,args)
      ??musicTr(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>String(args[Number(i)]??'')
      );
  }

  function musicText(
    node,key,args=[],attr='textContent'
  ){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(
        node,key,args,attr
      );
      return;
    }

    const value=musicFormat(key,args);

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  function musicRaw(node,value){
    if(!node)return;

    if(window.LidyaI18n?.rawText)
      window.LidyaI18n.rawText(node,value);
    else
      node.textContent=value;
  }

  function musicEmpty(box,key){
    const note=document.createElement('div');
    musicText(note,key);
    box.replaceChildren(note);
  }


  const volume=()=>Number(localStorage.getItem('eris_room_music_volume')||70)/100;
  async function setPlayback(track,action,scope=musicScope()){
    if(!track||!musicValid(scope))return;
    if(action==='play')await ensureAudio(track,scope);
    if(!musicValid(scope))return;
    await api(path(scope.id)+'/'+track.id+'/playback',{
      method:'POST',
      body:JSON.stringify({
        action,
        position_seconds:Math.floor(currentId===track.id&&audio?audio.currentTime:track.position_seconds||0)
      })
    });
    if(musicValid(scope))await load();
  }
  async function skipTrack(step){
    const scope=musicScope();

    if(!musicValid(scope)||!tracks.length)return;
    const index=tracks.findIndex(x=>x.id===currentId||x.is_playing);
    const next=tracks[(Math.max(index,0)+step+tracks.length)%tracks.length];
    if(!next||next.needs_reupload)return window.toast?.(musicTr('Bu parça yeniden yüklenmeli.'));
    const active=tracks.find(x=>x.is_playing);
    if(active&&active.id!==next.id)await setPlayback(active,'stop',scope);
    if(musicValid(scope))
      await setPlayback(next,'play',scope);
  }
  function updatePlayer(){
    const panel=document.getElementById('erisMusicPanel');
    if(!panel)return;
    const track=tracks.find(x=>x.id===currentId)||tracks.find(x=>x.is_playing);
    const name=panel.querySelector('#erisMusicNow');
    if(name){
      if(track?.title)
        musicRaw(name,track.title);
      else
        musicText(name,'Çalan parça yok');
    }
    const toggle=panel.querySelector('[data-toggle]');
    if(toggle){toggle.textContent=track?.is_playing?'⏸':'▶';musicText(toggle,track?.is_playing?'Duraklat':'Oynat',[],'aria-label');musicText(toggle,track?.is_playing?'Duraklat':'Oynat',[],'title');}
    const progress=panel.querySelector('#erisMusicProgress');
    if(progress&&!progress.matches(':active')&&audio?.duration&&Number.isFinite(audio.duration))
      progress.value=String(Math.round(audio.currentTime/audio.duration*100));
  }

  const room=()=>window.ErisCurrentRoomId||window.currentRoomId||null;

  function musicScope(){
    if(!room()||!token()||
       !document.querySelector('#erisRoomSurface.show'))
      return null;

    return {
      id:String(room()),
      access:token(),
      epoch:musicEpoch
    };
  }

  function musicValid(scope){
    return Boolean(
      scope&&scope.epoch===musicEpoch&&
      scope.id===String(room())&&
      scope.access===token()&&
      document.querySelector('#erisRoomSurface.show')
    );
  }

  function resetMusic(){
    window.LidyaLocalMusicUI?.reset();
    musicEpoch++;
    musicDeniedUntil=0;
    loading=false;
    roomId=null;
    tracks=[];
    clearAudio();

    const panel=document.getElementById('erisMusicPanel');

    if(panel){
      panel.style.setProperty('display','none','important');
      panel.querySelector('[data-title]').value='';
      panel.querySelector('[data-file]').value='';
      panel.querySelector('[data-add]').disabled=false;
      panel.querySelector('[data-upload]').style.pointerEvents='none';
    }

    document.getElementById('erisMusicList')
      ?.replaceChildren();

    updatePlayer();
  }

  const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function clearAudio(){audioEpoch++;audio?.pause();audio?.remove();audio=null;currentId=null;if(currentUrl)URL.revokeObjectURL(currentUrl);currentUrl=null}
  async function ensureAudio(track,scope=musicScope()){
    if(!musicValid(scope))throw Error('Room changed');
    if(currentId===track.id&&audio)return audio;

    clearAudio();
    const generation=audioEpoch;
    if(track.audio_url){
      const res=await fetch(base()+track.audio_url,{headers:{Authorization:'Bearer '+scope.access},cache:'no-store'});
      if(!res.ok)throw new Error(musicFormat(
        'Müzik dosyası açılamadı ({0}).',
        [res.status]
      ));
      const blob=await res.blob();

      if(!musicValid(scope)||generation!==audioEpoch)
        throw Error('Room changed');

      currentUrl=URL.createObjectURL(blob);
      audio=new Audio(currentUrl);
    } else throw new Error(musicTr(
      'Eski URL kaydı çalınamaz. Bu parçayı telefondan yeniden yükle.'
    ));
    currentId=track.id;audio.volume=volume();audio.style.display='none';document.body.append(audio);
    audio.onended=()=>{
      if(!musicValid(scope)||
         generation!==audioEpoch||
         currentId!==track.id)return;

      api(path(scope.id)+'/'+track.id+'/playback',{
        method:'POST',
        body:JSON.stringify({
          action:'stop',
          position_seconds:0
        })
      }).catch(()=>{});

      load();
    };
    return audio;
  }
  async function load(){
    const scope=musicScope();

    if(!scope)return;
    if(Date.now()<musicDeniedUntil)return;
    if(loading||!document.getElementById('erisMusicList'))return;

    const flight={};
    loading=flight;
    try{
      const rows=await api(path(scope.id));
      if(!musicValid(scope))return;
      musicDeniedUntil=0;
      tracks=Array.isArray(rows)?rows:[];const box=document.getElementById('erisMusicList');if(!box)return;
      box.replaceChildren();
      if(!rows.length)
        musicEmpty(box,'Müzik kuyruğu boş.');
      for(const x of rows){const item=document.createElement('div');item.style.cssText="display:flex;gap:8px;align-items:center;padding:9px;border:1px solid var(--ui-line);border-radius:10px;margin:6px 0";item.innerHTML='<span style="flex:1"><b>'+escape(x.title)+'</b><small style="display:block">'+(x.needs_reupload?'⚠ Telefondan yeniden yükle':x.is_playing?'▶ Oynuyor':'⏸ Durdu')+'</small></span>';
        musicText(
          item.querySelector('small'),
          x.needs_reupload
            ?'⚠ Telefondan yeniden yükle':
            x.is_playing?'▶ Oynuyor':'⏸ Durdu'
        );

        const play=document.createElement('button');play.textContent=x.is_playing?'⏸':'▶';musicText(play,x.is_playing?'Duraklat':'Oynat',[],'aria-label');musicText(play,x.is_playing?'Duraklat':'Oynat',[],'title');play.disabled=!!x.needs_reupload;play.onclick=async()=>{
          try{
            if(!musicValid(scope))return;

            await setPlayback(
              x,
              x.is_playing?'pause':'play',
              scope
            );
          }catch(e){
            if(musicValid(scope))
              window.toast?.(musicTr(e.message));
          }
        };item.append(play);
        const del=document.createElement('button');del.textContent='🗑️';musicText(del,'Müziği sil',[],'aria-label');del.onclick=async()=>{
          if(!musicValid(scope))return;

          try{
            await api(path(scope.id)+'/'+x.id,{
              method:'DELETE'
            });

            if(!musicValid(scope))return;

            if(currentId===x.id)clearAudio();
            await load();

          }catch(e){
            if(musicValid(scope))
              window.toast?.(musicTr(e.message));
          }
        };item.append(del);box.append(item)}
      const active=rows.find(x=>x.is_playing);
      window.LidyaLocalMusicUI?.setRoomPlayback(
        Boolean(active)
      );
      if(active){try{const player=await ensureAudio(active,scope);
      if(!musicValid(scope)||player!==audio)return;
      const position=Number(active.position_seconds||0)+(active.started_at?Math.max(0,(Date.now()-Date.parse(active.started_at))/1000):0);if(Number.isFinite(position)&&Math.abs(player.currentTime-position)>3)player.currentTime=position;if(player.paused)await player.play()}catch(e){if(musicValid(scope)&&e.name!=='NotAllowedError')
        window.toast?.(musicTr(e.message));
      }
    }else audio?.pause();

    if(musicValid(scope))updatePlayer();
    }catch(e){
      if(!musicValid(scope))return;

      if([401,403].includes(e.status)){
        musicDeniedUntil=Date.now()+30000;
        tracks=[];
        clearAudio();
        updatePlayer();
      }

      const box=document.getElementById('erisMusicList');if(box)musicEmpty(
        box,e.message||'Müzikler yüklenemedi.'
      )}finally{if(loading===flight)loading=false}
  }
  async function refreshAccess(){
    const scope=musicScope();
    if(!scope)return;

    const panel=document.getElementById('erisMusicPanel');
    if(!panel)return;
    const label=panel.querySelector('[data-pass-state]');
    const upload=panel.querySelector('[data-upload]');
    try{
      const access=await api('/rooms/music-access/status');
      if(!musicValid(scope))return;
      const active=!!access.active;
      musicText(
        label,
        active
          ?'✓ Ücretsiz müzik erişimi açık'
          :'Müzik erişimi kullanılamıyor'
      );
      upload.style.filter=active?'none':'blur(3px)';
      upload.style.pointerEvents=active?'auto':'none';
      upload.style.opacity=active?'1':'.55';
    }catch(error){
      if(!musicValid(scope))return;
      musicText(
        label,
        error.message||'Müzik erişimi kontrol edilemedi.'
      );
      upload.style.filter='blur(3px)';
      upload.style.pointerEvents='none';
    }
  }
  function mount(){if(document.getElementById('erisMusicPanel'))return;const panel=document.createElement('div');panel.id='erisMusicPanel';panel.style.cssText="display:none;position:fixed;inset:0;z-index:40050;pointer-events:auto;background:var(--ui-overlay);align-items:flex-end;justify-content:center;color:var(--ui-ink)";panel.innerHTML="<div style=\"width:min(520px,100%);max-height:82vh;overflow:auto;background:var(--ui-panel);border-radius:24px 24px 0 0;padding:15px\"><div style=\"display:flex;justify-content:space-between\"><b data-l10n=\"🎵 Oda Müziği\">🎵 Oda Müziği</b><button data-close aria-label=\"Kapat\" data-l10n-aria-label=\"Kapat\">×</button></div><p data-l10n=\"Telefonundan MP3, M4A, OGG, FLAC veya WAV seç. En fazla 8 MB. Müziği ücretsiz ekleyebilirsin. Oynatmak için koltuğa oturman ve susturulmamış olman gerekir.\">Telefonundan MP3, M4A, OGG, FLAC veya WAV seç. En fazla 8 MB. Müziği ücretsiz ekleyebilirsin. Oynatmak için koltuğa oturman ve susturulmamış olman gerekir.</p><div data-pass style=\"padding:13px;border-radius:17px;border:1px solid var(--ui-line);background:linear-gradient(130deg,var(--ui-panel),var(--ui-panel));margin:13px 0\"><strong data-pass-state>🎵 Müzik erişimi kontrol ediliyor…</strong></div><div data-upload><input data-title placeholder=\"Parça adı\" data-l10n-placeholder=\"Parça adı\" maxlength=\"128\" style=\"width:100%;box-sizing:border-box\"><input data-file type=\"file\" accept=\".mp3,.m4a,.ogg,.flac,.wav,audio/*\" style=\"width:100%;margin:10px 0\"><button data-add type=\"button\" data-l10n=\"Müziği odaya ekle\">Müziği odaya ekle</button></div>"+"<section id=\"erisMusicPlayer\" style=\"margin:16px 0;padding:15px;border:1px solid var(--ui-line);border-radius:20px;background:linear-gradient(145deg,var(--ui-panel),var(--ui-panel))\">\n<b id=\"erisMusicNow\" style=\"display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis\">Çalan parça yok</b>\n<input id=\"erisMusicProgress\" aria-label=\"Parçada ilerle\" data-l10n-aria-label=\"Parçada ilerle\" type=\"range\" min=\"0\" max=\"100\" value=\"0\" style=\"width:100%;accent-color:var(--ui-gold);margin:14px 0\">\n<div style=\"display:flex;gap:10px;align-items:center;justify-content:center\">\n<button type=\"button\" data-prev aria-label=\"Önceki parça\" data-l10n-aria-label=\"Önceki parça\" style=\"min-width:48px;min-height:46px\">⏮</button>\n<button type=\"button\" data-toggle aria-label=\"Oynat veya duraklat\" data-l10n-aria-label=\"Oynat veya duraklat\" style=\"min-width:54px;min-height:50px;border-radius:50%;background:linear-gradient(120deg,var(--ui-button),var(--ui-danger-bg));color:var(--ui-ink)\">▶</button>\n<button type=\"button\" data-next aria-label=\"Sonraki parça\" data-l10n-aria-label=\"Sonraki parça\" style=\"min-width:48px;min-height:46px\">⏭</button>\n</div>\n<label style=\"display:flex;gap:12px;align-items:center;margin-top:14px\">🔊 <input id=\"erisMusicVolume\" aria-label=\"Müzik ses düzeyi\" data-l10n-aria-label=\"Müzik ses düzeyi\" type=\"range\" min=\"0\" max=\"100\" value=\"70\" style=\"flex:1;accent-color:var(--ui-gold)\"></label>\n</section>"+'<div id="erisMusicList" role="status"></div></div>';document.body.append(panel);
    window.LidyaLocalMusicUI?.mount(panel);

    window.LidyaI18n?.apply(panel);

    musicText(
      panel.querySelector('#erisMusicNow'),
      'Çalan parça yok'
    );

    musicText(
      panel.querySelector('[data-pass-state]'),
      '🎵 Müzik erişimi kontrol ediliyor…'
    );
    panel.querySelector('[data-prev]').onclick=()=>skipTrack(-1).catch(e=>window.toast?.(musicTr(e.message)));
    panel.querySelector('[data-next]').onclick=()=>skipTrack(1).catch(e=>window.toast?.(musicTr(e.message)));
    panel.querySelector('[data-toggle]').onclick=()=>{
      const track=tracks.find(x=>x.is_playing)||tracks.find(x=>x.id===currentId)||tracks[0];
      if(track)setPlayback(track,track.is_playing?'pause':'play').catch(e=>window.toast?.(musicTr(e.message)));
    };
    panel.querySelector('#erisMusicVolume').value=String(Math.round(volume()*100));
    panel.querySelector('#erisMusicVolume').oninput=event=>{
      const value=Number(event.target.value)/100;
      localStorage.setItem('eris_room_music_volume',String(Math.round(value*100)));
      if(audio)audio.volume=value;
    };
    panel.querySelector('#erisMusicProgress').onchange=event=>{
      const scope=musicScope();
      if(!musicValid(scope))return;
      const track=tracks.find(x=>x.id===currentId);
      if(!track||!audio?.duration)return;
      const position=Math.floor(audio.duration*Number(event.target.value)/100);
      audio.currentTime=position;
      api(path(scope.id)+'/'+track.id+'/playback',{
        method:'POST',body:JSON.stringify({action:'seek',position_seconds:position})
      }).then(()=>{
        if(musicValid(scope))return load();
      }).catch(e=>{
        if(musicValid(scope))
          window.toast?.(musicTr(e.message));
      });
    };
    panel.querySelector('[data-close]').onclick=()=>{
      window.LidyaLocalMusicUI?.close();
      panel.style.display='none';
    };
    panel.querySelector('[data-add]').onclick=async()=>{
      const scope=musicScope();
      if(!scope||!musicValid(scope))return;
      const file=panel.querySelector('[data-file]').files[0],button=panel.querySelector('[data-add]');if(!file)return window.toast?.(musicTr('Telefonundan bir müzik seç.'));if(file.size>8*1024*1024)return window.toast?.(musicTr('Müzik en fazla 8 MB olabilir.'));const form=new FormData();form.append('file',file);form.append('title',panel.querySelector('[data-title]').value.trim()||file.name);button.disabled=true;try{const res=await fetch(base()+path(scope.id),{method:'POST',headers:{Authorization:'Bearer '+scope.access},body:form});const result=await res.json().catch(()=>({}));
      if(!musicValid(scope))return;
      if(!res.ok)throw new Error(musicTr(result.detail||'Müzik eklenemedi.'));panel.querySelector('[data-file]').value='';panel.querySelector('[data-title]').value='';window.toast?.(musicTr('Müzik oda kuyruğuna eklendi.'));if(loading){
        setTimeout(()=>{
          if(musicValid(scope))load();
        },250);
      }else await load();
      }catch(e){
        if(musicValid(scope))
          window.toast?.(musicTr(e.message));
      }finally{
        if(musicValid(scope))button.disabled=false;
      }
    };
  }
  window.ErisChatMusic={open(){
    const scope=musicScope();
    if(!scope)return;
    const nextRoom=scope.id;
    musicDeniedUntil=0;
    if(roomId&&nextRoom&&String(roomId)!==String(nextRoom)){
      clearAudio();
      tracks=[];
    }
    roomId=nextRoom;
    mount();const panel=document.getElementById('erisMusicPanel');panel.style.setProperty('display','flex','important');panel.style.setProperty('z-index','40050','important');panel.style.setProperty('pointer-events','auto','important');window.LidyaLocalMusicUI?.open(
      panel,scope,musicValid
    );
    window.LidyaLocalMusicUI?.setRoomPlayback(
      tracks.some(x=>x.is_playing)
    );
    refreshAccess();load()}};
  window.ErisRoom=window.ErisRoom||{};window.ErisRoom.music=id=>api(path(id));
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
  window.addEventListener(
    'erischat:room-closing',resetMusic
  );

  window.addEventListener(
    'erischat:room-closed',resetMusic
  );

  window.addEventListener(
    'erischat:auth',resetMusic
  );

  window.ErisApiTransport.poll(
    load,10000,()=>Boolean(musicScope())
  );
  document.addEventListener('pointerdown',()=>{if(audio?.paused&&tracks.some(x=>x.id===currentId&&x.is_playing))audio.play().catch(()=>{})});
})();

// Room music controls use the same dark theme as the room center.
(() => {
  const style=document.createElement('style');
  style.textContent="#erisMusicPanel button,#erisMusicPanel input:not([type=file]){border:1px solid var(--ui-line);border-radius:13px;background:var(--ui-raised);color:var(--ui-ink);min-height:42px;padding:8px;font:600 14px system-ui}#erisMusicPanel [data-add],#erisMusicPanel [data-unlock]{background:linear-gradient(115deg,var(--ui-primary),var(--ui-danger-bg));border:0;color:var(--ui-primary-ink);font-weight:750}#erisMusicPanel input[type=file]{color:var(--ui-ink);background:var(--ui-panel);border:1px solid var(--ui-line);border-radius:12px;padding:10px;box-sizing:border-box}";
  document.head.append(style);
  window.ErisRoomMusicUI=Object.assign(window.ErisRoomMusicUI||{},{
    close(){
      const panel=document.getElementById('erisMusicPanel');
      window.LidyaLocalMusicUI?.close();
      if(panel)panel.style.display='none';
    }
  });
})();
