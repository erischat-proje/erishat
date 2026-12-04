(() => {
  'use strict';
  const platform=()=>window.ErisPlatform,token=()=>platform()?.getAccessToken?.()||'';
  const api=(path,options)=>platform().api(path,options);
  const makeKey=()=> 'http_'+(crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join(''));
  let key=makeKey(),socket=null,session='',retry=null,loading=null,generation=0,stopped=false,fallback=false,lastBeat=0;
  const fingerprints=new WeakMap();let latestSnapshot=null;
  const fold=value=>String(value||'').toLocaleLowerCase('tr-TR');
  const roomListTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomListFormat(key,args=[]){
    return window.LidyaI18n?.format(key,args)
      ??String(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>{
          const value=args[Number(i)];
          return String(
            (typeof value==='function'
              ?value():value)??''
          );
        }
      );
  }

  function roomListText(
    node,key,args=[],attr='textContent'
  ){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(
        node,key,args,attr
      );
      return;
    }

    const value=roomListFormat(key,args);

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  function message(root,text){const note=document.createElement('div');note.className='card ec-discovery-empty';const art=document.createElement('span');art.className='ec-empty-art';art.innerHTML=window.ErisSocialMedia?.icon?.('people')||'';const title=document.createElement('b');roomListText(title,'Yeni sohbetlere yer aç');const copy=document.createElement('p');roomListText(copy,text);note.append(art,title,copy);root.replaceChildren(note);}
  function paintDiscoveryPortrait(avatar,user){
    const paintPortrait=()=>{
      avatar.classList.remove(
        'lidya-social-royal-portrait'
      );

      avatar.textContent=user.avatar||String(user.nickname||'?').slice(0,1).toUpperCase();

    const royal=window.LidyaNobilityAppearance?.royalPortrait?.(user);

    const asset=value=>{
      if(!value)return '';
      const url=window.ErisChatCosmetics
        ?.assetUrl?.(value)||String(value);
      return /^(https?:[/][/]|[/]|[.][/])/i.test(url)
        && !url.startsWith('//') ? url : '';
    };

    const normalAvatar=asset(user.avatar_asset);
    const nobleFrame=window.LidyaNobilityAppearance
      ?.resolve?.(user.nobility,'frame');

    const normalFrame=asset(nobleFrame||user.frame_asset);

    avatar.style.position='relative';
    avatar.style.overflow='visible';

    if(!royal?.avatar&&normalAvatar){
      const image=document.createElement('img');
      image.className='ec-discovery-avatar-img';
      image.src=normalAvatar;
      image.alt='';
      image.draggable=false;
      image.style.cssText='width:100%;height:100%;border-radius:50%;object-fit:cover';
      image.onerror=()=>{
        image.remove();
        avatar.prepend(document.createTextNode(
          user.avatar||String(user.nickname||'?').slice(0,1)
        ));
      };
      avatar.replaceChildren(image);
    }

    if(royal?.avatar){
      const image=document.createElement('img');
      image.src=royal.avatar;
      image.alt='';
      image.style.cssText='width:100%;height:100%;border-radius:50%;object-fit:cover';
      avatar.replaceChildren(image);
    }

    window.LidyaNobilityAppearance
      ?.appendRoyalFrame?.(avatar,royal);

    if(!royal?.embedded&&!royal?.frame&&normalFrame){
      const frame=document.createElement('img');
      frame.className='ec-discovery-frame-img';
      frame.src=normalFrame;
      frame.alt='';
      frame.draggable=false;
      frame.style.cssText='position:absolute;inset:-15%;width:130%;height:130%;max-width:none;object-fit:contain;pointer-events:none;z-index:2';
      frame.onerror=()=>frame.remove();
      avatar.append(frame);
    }


    };

    paintPortrait();

    window.LidyaNobilityAppearance
      ?.watchKingExpiryFor?.(avatar,user.nobility,user.user_id,paintPortrait
      );

  }

  function personCard(user){const button=document.createElement('button');button.type='button';button.className='item card ec-person-card';const avatar=document.createElement('span');avatar.className='ec-person-avatar';avatar.textContent=String(user.nickname||'?').slice(0,1).toUpperCase();

    paintDiscoveryPortrait(avatar,user);
    button.append(avatar);const name=document.createElement('b');name.textContent=user.nickname;window.ErisRoleBadges?.bind(name,user);const detail=document.createElement('small');if(user.online===false){roomListText(detail,'Çevrim dışı');}else if(user.distance_km!=null&&Number.isFinite(Number(user.distance_km))){roomListText(detail,'Çevrim içi • {0} km',[()=>Number(user.distance_km).toLocaleString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR',{minimumFractionDigits:1,maximumFractionDigits:1})]);}else roomListText(detail,'Çevrim içi');const info=document.createElement('span');info.append(name,detail);button.append(info);button.onclick=()=>window.openUserProfile?.(user.user_id);return button;}

  function followControl(card,item,kind){
    const wrapper=document.createElement('div');
    wrapper.className='ec-discovery-follow-row';
    wrapper.style.cssText='display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:6px';
    wrapper.append(card);

    const id=kind==='rooms'?item.id:item.user_id;
    if(!id)return wrapper;
    if(kind==='rooms'&&item.owner_id&&
       item.owner_id===window.ErisAuth?.user?.id)
      return wrapper;

    const follow=document.createElement('button');
    follow.type='button';
    follow.className='tab ec-discovery-follow';
    follow.style.cssText='min-height:42px;max-width:110px';

    let active=item.is_following===true;

    const paint=()=>{
      roomListText(follow,active?'Takibi bırak':'＋ Takip et');
      follow.setAttribute('aria-pressed',String(active));
    };

    paint();

    follow.onclick=async()=>{
      const stamp=generation;
      const sessionToken=token();
      if(!sessionToken||follow.disabled)return;

      follow.disabled=true;

      try{
        const result=await api(
          '/'+kind+'/'+encodeURIComponent(id)+'/follow',
          {method:active?'DELETE':'POST'}
        );

        if(stamp!==generation||token()!==sessionToken)return;

        if(result?.requested){
          follow.disabled=true;
          window.toast?.(roomListTr('Takip isteği gönderildi.'));
          return;
        }

        active=result?.following===true||
          result?.is_following===true;

        paint();
        await load();

      }catch(error){
        if(stamp===generation)
          window.toast?.(error.message||roomListTr('Keşfet bağlantısı kurulamadı.'));
      }finally{
        if(stamp===generation)follow.disabled=false;
      }
    };

    wrapper.append(follow);
    return wrapper;
  }

  function roomCard(room){
    const button=document.createElement('button');button.type='button';button.className='room card';
    window.LidyaNobilityAppearance?.decorateRoomCard(
      button,room.owner_nobility
    );

    const art=document.createElement('span');art.className='ec-room-art';art.innerHTML=window.ErisSocialMedia?.icon?.('room')||'';if(room.owner_avatar_asset||room.owner_frame_asset||room.owner_avatar||room.owner_nobility){
      art.style.borderRadius='50%';
      paintDiscoveryPortrait(art,{
        user_id:room.owner_id,
        nickname:room.name,
        avatar:room.owner_avatar,
        avatar_asset:room.owner_avatar_asset,
        frame_asset:room.owner_frame_asset,
        nobility:room.owner_nobility
      });
    }
    button.append(art);const info=document.createElement('span');info.className='grow roomText';const title=document.createElement('b');title.textContent=(room.locked?'🔒 ':'')+room.name;
    window.LidyaRoomUnicode?.mark(title);
    const detail=document.createElement('small');roomListText(
      detail,
      '{0} çevrim içi • Bugün {1} Lidya',
      [room.member_count,room.daily_gift_lidya]
    );
    const id=document.createElement('small');id.textContent='ID: '+(room.public_id||'');info.append(title,detail,id);button.append(info);const badge=document.createElement('span');badge.className='ec-room-live';roomListText(badge,Number(room.member_count)>0?'CANLI':'Çevrim dışı');button.append(badge);
    button.onclick=()=>{window.ErisCurrentRoomId=room.id;window.currentRoomId=room.id;window.openRoom?.(room.id,room.name);};return button;
  }
  function renderRooms(id,rows,empty){
    const root=document.getElementById(id);if(!root)return;
    if(id==='realRooms'){const hash=JSON.stringify(rows);if(fingerprints.get(root)===hash)return;fingerprints.set(root,hash);root.replaceChildren();rows.forEach(room=>root.append(roomCard(room)));if(!rows.length)message(root,empty);return}
    let tools=root.querySelector('[data-room-tools]');if(!tools){tools=document.createElement('div');tools.dataset.roomTools='';tools.className='ec-directory-tools';tools.innerHTML='<input type="search" maxlength="512" aria-label="Oda adı veya ID ara" placeholder="Oda adı veya ID ara"><select aria-label="Oda erişimi"><option value="all">Tüm odalar</option><option value="open">Şifresiz odalar</option></select><select aria-label="Oda sıralaması"><option value="active">En kalabalık</option><option value="name">Oda adı</option></select><small data-result role="status"></small>';for(const node of tools.querySelectorAll(
      '[aria-label],[placeholder],option'
    )){
      for(const attr of ['aria-label','placeholder']){
        const key=node.getAttribute(attr);

        if(key!==null)
          roomListText(node,key,[],attr);
      }

      if(node.tagName==='OPTION')
        roomListText(node,node.textContent);
    }

    root.replaceChildren(tools);tools.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',()=>{if(latestSnapshot)render(latestSnapshot)}))}
    let list=root.querySelector('[data-room-list]');if(!list){list=document.createElement('div');list.dataset.roomList='';list.className='list';root.append(list)}
    const text=fold(tools.querySelector('input').value),selects=tools.querySelectorAll('select');
    rows=rows.filter(r=>(!text||(window.LidyaRoomUnicode?.matches(r.name,text)
      ??fold(r.name).includes(text))||String(r.public_id||'').includes(text))&&(selects[0].value!=='open'||!r.locked));
    if(selects[1].value==='name')rows=[...rows].sort((a,b)=>a.name.localeCompare(b.name,'tr'));
    roomListText(
      tools.querySelector('[data-result]'),
      '{0} aktif oda',[rows.length]
    );const hash=JSON.stringify(rows);if(fingerprints.get(list)===hash)return;fingerprints.set(list,hash);list.replaceChildren();rows.forEach(room=>list.append(
      followControl(roomCard(room),room,'rooms')
    ));if(!rows.length)message(list,text||selects[0].value==='open'?'Bu filtrelerle aktif oda bulunamadı.':empty);
  }
  function controls(root){
    let box=root.querySelector('[data-discovery-controls]');if(box)return box;
    box=document.createElement('div');box.dataset.discoveryControls='';box.className='card';box.style.padding='12px';
    const label=document.createElement('label');const caption=document.createElement('span');roomListText(caption,'Göster: ');label.append(caption);const select=document.createElement('select');roomListText(select,'Cinsiyet tercihi',[],'aria-label');
    for(const [value,text] of [['any','Herkes'],['female','Kadınlar'],['male','Erkekler']]){const option=document.createElement('option');option.value=value;roomListText(option,text);select.append(option);}label.append(select);
    select.onchange=async()=>{select.disabled=true;try{await platform().setDiscovery({gender_filter:select.value});await load();}catch(e){window.toast?.(roomListTr(e.message||'Keşfet bağlantısı kurulamadı.'));}finally{select.disabled=false;}};
    const location=document.createElement('button');location.type='button';roomListText(location,'Konumumu güncelle');location.className='tab';location.style.marginLeft='8px';
    location.onclick=()=>{if(!navigator.geolocation){window.toast?.(roomListTr('Bu cihazda konum kullanılamıyor.'));return;}location.disabled=true;navigator.geolocation.getCurrentPosition(async position=>{try{await platform().setLocation({latitude:position.coords.latitude,longitude:position.coords.longitude,city:'Yakınım'});await load();}catch(e){window.toast?.(roomListTr(e.message||'Keşfet bağlantısı kurulamadı.'));}finally{location.disabled=false;}},()=>{location.disabled=false;window.toast?.(roomListTr('Yakındaki kişileri görmek için konum izni gerekli.'));},{enableHighAccuracy:true,timeout:15000,maximumAge:60000});};
    const filters=document.createElement('div');filters.className='ec-directory-tools';filters.innerHTML='<input type="search" maxlength="80" aria-label="Çevrim içi kişi ara" placeholder="Çevrim içi kişi ara"><select aria-label="Mesafe filtresi"><option value="0">Tüm mesafeler</option><option value="5">5 km içinde</option><option value="25">25 km içinde</option><option value="100">100 km içinde</option></select><select aria-label="Kişi sıralaması"><option value="distance">En yakın</option><option value="name">Ada göre</option></select><small data-people-result role="status"></small>';
    for(const node of filters.querySelectorAll('[aria-label],[placeholder],option')){
      for(const attr of ['aria-label','placeholder']){
        const key=node.getAttribute(attr);
        if(key!==null)roomListText(node,key,[],attr);
      }
      if(node.tagName==='OPTION')roomListText(node,node.textContent);
    }
    filters.querySelectorAll('input,select').forEach(el=>el.addEventListener('input',()=>{if(latestSnapshot)render(latestSnapshot)}));box.append(label,location,filters);root.prepend(box);return box;
  }
  function render(data){
    latestSnapshot=data;
    renderRooms('rooms',data.rooms||[],'Şu anda çevrim içi katılımcısı olan oda yok.');renderRooms('realRooms',data.rooms||[],'Şu anda aktif oda yok.');renderRooms('followingRooms',data.following||[],'Takip ettiğin çevrim içi kişilerin bulunduğu aktif oda yok.');
    const followedRoot=document.getElementById('followingRooms');
    if(followedRoot){
      let section=followedRoot.querySelector('[data-following-people]');
      if(!section){
        section=document.createElement('section');
        section.dataset.followingPeople='';
        followedRoot.append(section);
      }
      const rows=data.following_people||[];
      const hash=JSON.stringify(rows);
      if(fingerprints.get(section)!==hash){
        fingerprints.set(section,hash);
        section.replaceChildren();
        const heading=document.createElement('h3');
        roomListText(heading,'Kişiler');
        section.append(heading);
        const list=document.createElement('div');
        list.className='list';
        rows.forEach(user=>list.append(
          followControl(personCard(user),user,'users')
        ));
        if(!rows.length)message(list,'Eşleşme bulunamadı.');
        section.append(list);
      }
    }
    const root=document.getElementById('people');if(!root)return;const box=controls(root);if(!box.querySelector('select').disabled)box.querySelector('select').value=data.gender_filter||'any';
    let list=root.querySelector('[data-discovery-people]');if(!list){list=document.createElement('div');list.dataset.discoveryPeople='';list.className='list';Array.from(root.children).filter(x=>x!==box).forEach(x=>x.remove());root.append(list);}
    const filters=box.querySelector('.ec-directory-tools'),text=fold(filters.querySelector('input').value),selects=filters.querySelectorAll('select'),radius=Number(selects[0].value);let people=(data.people||[]).filter(u=>(!text||fold(u.nickname).includes(text))&&(!radius||(u.distance_km!=null&&Number(u.distance_km)<=radius)));people=[...people].sort(selects[1].value==='name'?(a,b)=>a.nickname.localeCompare(b.nickname,'tr'):(a,b)=>(a.distance_km??Infinity)-(b.distance_km??Infinity));roomListText(filters.querySelector('[data-people-result]'),'{0} çevrim içi kişi',[people.length]);
    const hash=JSON.stringify([people,data.location_required]);if(fingerprints.get(list)===hash)return;fingerprints.set(list,hash);list.replaceChildren();
    people.forEach(user=>list.append(
      followControl(personCard(user),user,'users')
    ));
    if(!list.children.length)message(list,data.location_required?'Yakındaki kişileri görmek için konum izni ver.':'Tercihine uygun çevrim içi kullanıcı yok.');
  }
  async function presence(active){await api('/discover/presence',{method:'POST',body:JSON.stringify({connection_id:key,active})});fallback=active;lastBeat=Date.now();}
  async function load(){
    if(!token())return;if(loading)return loading;const stamp=generation;
    loading=(async()=>{try{if(socket?.readyState!==1&&!document.hidden)await presence(true);const data=await api('/discover/snapshot');if(stamp===generation&&token())render(data);}catch(e){if(stamp===generation)window.toast?.(roomListTr(e.message||'Keşfet bağlantısı kurulamadı.'));}finally{loading=null;}})();return loading;
  }
  function connect(){
    if(stopped||!token()||socket||document.hidden)return;
    const stamp=generation;let ws;
    try{ws=new WebSocket(platform().getRealtimeUrl('/ws/discovery'),['erischat','token.'+token()]);}catch{load();retry=setTimeout(connect,5000);return;}
    socket=ws;
    ws.onopen=()=>{if(stamp!==generation)return ws.close();ws.send(JSON.stringify({type:'presence',active:!document.hidden}));if(fallback)presence(false).catch(()=>{});};
    ws.onmessage=event=>{if(stamp!==generation)return;try{const data=JSON.parse(event.data);if(data.type==='discovery_snapshot')render(data);}catch{}};
    ws.onclose=()=>{if(socket===ws)socket=null;if(stamp!==generation||stopped)return;load();clearTimeout(retry);retry=setTimeout(connect,5000);};ws.onerror=()=>ws.close();
  }
  function start(){const value=token();if(value===session&&!stopped){connect();return;}generation++;latestSnapshot=null;for(const id of ['rooms','realRooms','followingRooms','people'])document.getElementById(id)?.replaceChildren();key=makeKey();fallback=false;session=value;stopped=false;clearTimeout(retry);const old=socket;socket=null;old?.close();fingerprints.delete(document.getElementById('rooms'));if(value){connect();load();}else{for(const id of ['rooms','realRooms','followingRooms','people']){const root=document.getElementById(id);if(root){fingerprints.delete(root);message(root,'Görmek için giriş yap.');}}}}
  window.ErisDiscovery={load};
  window.addEventListener('erischat:auth-state',start);window.addEventListener('erischat:auth',start);
  // Existing auth modules dispatch auth-ready and auth-state-changed in different flows.
  window.addEventListener('erischat:auth-ready',start);window.addEventListener('erischat:auth-state-changed',start);
  document.addEventListener('visibilitychange',()=>{if(socket?.readyState===1)socket.send(JSON.stringify({type:'presence',active:!document.hidden}));else if(document.hidden&&fallback)presence(false).catch(()=>{});if(!document.hidden){start();load();}});
  window.addEventListener('pagehide',()=>{stopped=true;generation++;clearTimeout(retry);socket?.close();if(fallback&&token()){const base=(window.ERIS_API||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'');fetch(base+'/discover/presence',{method:'POST',keepalive:true,headers:{Authorization:'Bearer '+token(),'Content-Type':'application/json'},body:JSON.stringify({connection_id:key,active:false})}).catch(()=>{});}});
  window.addEventListener('pageshow',start);
  setInterval(()=>{if(token()!==session){start();return;}if(!token()||stopped||document.hidden)return;if(socket?.readyState!==1)load();else if(fallback&&Date.now()-lastBeat>20000)presence(false).catch(()=>{});},3000);
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
