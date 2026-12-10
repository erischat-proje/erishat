(() => {
  let joinedRoomId=null,roomOpenRequest=0;
  // Presence is a server count. Refresh it while a room is visible, not from seat occupancy.
  let roomPresenceTimer=null,roomPresenceDebounce=null;
  function stopRoomPresenceRefresh(){
    clearInterval(roomPresenceTimer);clearTimeout(roomPresenceDebounce);
    roomPresenceTimer=null;roomPresenceDebounce=null;
  }
  function queueRoomPresenceRefresh(){
    if(!joinedRoomId||document.visibilityState==='hidden')return;
    clearTimeout(roomPresenceDebounce);
    roomPresenceDebounce=setTimeout(()=>{
      roomPresenceDebounce=null;
      if(joinedRoomId&&document.getElementById('erisRoomSurface')?.classList.contains('show'))
        refreshRoom().catch(error=>console.warn('[LidyaChat] Oda sayacı yenilenemedi',error));
    },450);
  }
  function startRoomPresenceRefresh(){
    stopRoomPresenceRefresh();
    roomPresenceTimer=setInterval(queueRoomPresenceRefresh,12000);
  }
  let stopRoomHeartbeat=()=>{};
  let reconnectRoomTransport=()=>{};
  const API = (window.ERIS_API || window.ERISCHAT_API || 'https://erischat-api-production.up.railway.app/v1').replace(/\/$/, '');
  const token = () => localStorage.getItem('erischat_access_token') || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
  const headers = () => token() ? { Authorization: `Bearer ${token()}` } : {};
  const blockedUsers = new Set();
  window.ErisRoomBlocks = {has: id => blockedUsers.has(String(id||''))};
  async function loadRoomBlocks(){
    try{
      const rows=await window.ErisPlatform.api('/me/blocks');
      blockedUsers.clear();
      for(const row of rows||[])blockedUsers.add(String(row.user_id));
      document.querySelectorAll('#erisLiveChat .eris-chat-msg[data-room-sender-id]').forEach(el=>{
        el.hidden=blockedUsers.has(el.dataset.roomSenderId);
      });
      window.dispatchEvent(new CustomEvent('erischat:room-blocks-updated'));
    }catch(e){console.warn('[LidyaChat] Engellenen kullanıcılar yüklenemedi',e)}
  }

  // ROOM TURBO V1.1: parallel authorized room reads.
  async function loadRoomSnapshot(
    id,includeBlocks=false,snapshot=null
  ){
    const validSnapshot=
      snapshot&&
      Array.isArray(snapshot.seats)&&
      (
        String(snapshot.id)===String(id)||
        String(snapshot.public_id)===String(id)
      );

    const roomJob=validSnapshot
      ?Promise.resolve(snapshot)
      :window.ErisRoom.get(id);

    const [room]=await Promise.all([
      roomJob,
      includeBlocks
        ?loadRoomBlocks()
        :Promise.resolve()
    ]);

    // Modern room responses already include seat permission.
    // Only older responses need an additional request.
    if(room&&typeof room.seat_permission!=='boolean'){
      try{
        const permission=await window.ErisPlatform.api(
          '/rooms/'+encodeURIComponent(id)+'/seat-permission'
        );

        room.seat_permission=!!permission?.enabled;
      }catch(error){
        console.warn(
          '[LidyaChat] Koltuk izni okunamadi',error
        );
      }
    }

    return room;
  }

  window.addEventListener('erischat:user-block-changed',event=>{
    const id=String(event.detail?.userId||'');if(!id)return;
    if(event.detail.blocked)blockedUsers.add(id);else blockedUsers.delete(id);
    document.querySelectorAll('#erisLiveChat .eris-chat-msg[data-room-sender-id]').forEach(el=>{
      if(el.dataset.roomSenderId===id)el.hidden=blockedUsers.has(id);
    });
    window.dispatchEvent(new CustomEvent('erischat:room-blocks-updated'));
  });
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

  function roomCard(room, followed=false) {
    const id=room.id??room.room_id,name=room.name||room.title||'Oda';
    const card=document.createElement('article');card.className='room card eris-room-list-card';
    window.LidyaNobilityAppearance?.decorateRoomCard(
      card,room.owner_nobility
    );

    const open=document.createElement('button');open.type='button';open.className='eris-room-list-open';
    open.innerHTML='<span class="ava">🎙️<i class="online"></i></span><span class="grow roomText"><b></b><small class="room-meta"></small><small class="room-id"></small></span>';
    const roomName=open.querySelector('b');
    roomName.textContent=name;
    if(room.name||room.title)
      window.LidyaRoomUnicode?.mark(roomName);

    if(!room.name&&!room.title){
      roomName.replaceChildren();
      const label=document.createElement('span');
      roomListText(label,'Oda');
      roomName.append(label);
    }
    if(room.password_set||room.locked){
      const lock=document.createElement('span');
      lock.className='eris-room-lock-badge';
      lock.textContent='🔒';
      roomListText(lock,'Şifreli oda',[],'title');
      roomListText(lock,'Şifreli oda',[],'aria-label');
      open.querySelector('b').append(' ',lock);
    }
    const owner=room.owner_name||room.owner||'LidyaChat';
    const count=Number(room.member_count??room.members_count??room.online_count??0);
    roomListText(
      open.querySelector('.room-meta'),
      '{0} kişi • {1}',[count,owner]
    );
    const publicId=/^\d{12}$/.test(String(room.public_id||''))?String(room.public_id):'Oda ID yüklenemedi';
    roomListText(
      open.querySelector('.room-id'),
      'ID: {0}',[
        ()=>publicId==='Oda ID yüklenemedi'
          ?roomListTr(publicId):publicId
      ]
    );
    open.onclick=()=>{window.ErisCurrentRoomId=id;window.currentRoomId=id;window.__erisCurrentRoomUserId=localStorage.getItem('eris_user_id')||'';if(typeof window.openRoom==='function')window.openRoom(id,name);else window.toast?.(roomListFormat('{0} odasına bağlanılıyor…',[name]))};
    card.append(open);
    if(followed){
      const status=document.createElement('span');status.className='eris-room-follow-status '+(room.is_active&&count>0?'online':'offline');roomListText(
      status,
      room.is_active&&count>0
        ?'Çevrimiçi':'Çevrim dışı'
    );card.append(status);
      const menu=document.createElement('details');menu.className='eris-room-follow-menu';menu.innerHTML='<summary aria-label="Oda takip seçenekleri">•••</summary><button type="button">Takibi bırak</button>';
      roomListText(
      menu.querySelector('summary'),
      'Oda takip seçenekleri',[],'aria-label'
    );
    roomListText(
      menu.querySelector('button'),'Takibi bırak'
    );
    menu.querySelector('button').onclick=async()=>{try{await window.ErisRoom.unfollowRoom(id);menu.open=false;window.toast?.(roomListFormat('{0} takibinden çıkarıldı.',[name]));await loadFollowedRooms()}catch(e){window.toast?.(roomListTr(e.message||'Oda takibi bırakılamadı.'))}};card.append(menu);
    }else{
      const follow=document.createElement('button');follow.type='button';follow.className='eris-room-follow-button';
      const paint=()=>{roomListText(
      follow,
      room.is_following?'✓ Takipte':'＋ Takip et'
    );follow.setAttribute('aria-pressed',String(!!room.is_following))};paint();
      follow.onclick=async()=>{follow.disabled=true;try{if(room.is_following){await window.ErisRoom.unfollowRoom(id);room.is_following=false;window.toast?.(roomListTr('Oda takibinden çıkarıldı.'))}else{await window.ErisRoom.followRoom(id);room.is_following=true;window.toast?.(roomListTr('Oda takip listene eklendi.'))}paint();if(room.is_following)await loadFollowedRooms()}catch(e){window.toast?.(roomListTr(e.message||'Oda takibi güncellenemedi.'))}finally{follow.disabled=false}};card.append(follow);
    }
    return card;
  }
  function roomListStyle(){if(document.getElementById('eris-room-follow-style'))return;const style=document.createElement('style');style.id='eris-room-follow-style';style.textContent=".eris-room-list-card{gap:8px!important;padding:9px!important}.eris-room-list-open{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:58px;padding:4px;border:0;background:transparent;color:inherit;text-align:left}.eris-room-follow-button{flex:none;border:1px solid var(--ui-line);border-radius:999px;background:color-mix(in srgb, var(--ui-button) 9%, transparent);color:var(--ui-gold);padding:8px 10px;font-size:9px;font-weight:750}.eris-room-follow-button[aria-pressed=true]{border-color:var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 3%, transparent);color:var(--ui-ink)}.eris-room-follow-status{font-size:9px;white-space:nowrap;padding:6px 8px;border-radius:999px}.eris-room-follow-status.online{color:var(--ui-ok);background:color-mix(in srgb, var(--ui-ok-bg) 8%, transparent)}.eris-room-follow-status.offline{color:var(--ui-muted);background:color-mix(in srgb, var(--ui-panel) 4%, transparent)}.eris-room-follow-menu{position:relative;flex:none}.eris-room-follow-menu summary{list-style:none;color:var(--ui-ink);padding:7px;cursor:pointer}.eris-room-follow-menu button{position:absolute;right:0;top:28px;z-index:10;white-space:nowrap;padding:10px 13px;border:1px solid var(--ui-line);border-radius:11px;background:var(--ui-raised);color:var(--ui-ink)}#explore .tabs{grid-template-columns:repeat(3,minmax(0,1fr))}#explore .tabs .tab{font-size:9px;padding:9px 3px}@media(max-width:350px){.eris-room-follow-status{font-size:8px;padding:5px}.eris-room-follow-button{padding:7px;font-size:8px}}";document.head.append(style)}
  async function loadFollowedRooms(){
    if(window.ErisDiscovery)return window.ErisDiscovery.load();
    const target=document.getElementById('followingRooms');if(!target||!token())return;
    roomListStyle();target.innerHTML="<div class=\"card\" style=\"padding:14px;color:var(--ui-ink)\" data-l10n=\"Takip edilen odalar yükleniyor…\">Takip edilen odalar yükleniyor…</div>";
    try{const rows=await window.ErisRoom.listFollowing();if(window.ErisDiscovery)return window.ErisDiscovery.load();window.LidyaI18n?.rawText?.(target,'');
    target.replaceChildren();if(!rows.length){target.innerHTML="<div class=\"card\" style=\"padding:16px;color:var(--ui-ink)\" data-l10n=\"Henüz takip ettiğin oda yok. Beğendiğin bir odada “Takip et” düğmesine dokun.\">Henüz takip ettiğin oda yok. Beğendiğin bir odada “Takip et” düğmesine dokun.</div>";return}rows.forEach(room=>target.append(roomCard(room,true)))}catch(e){roomListText(target,e.message||'Takip ettiğin odalar yüklenemedi.')}
  }
  async function loadRooms() {
    if(window.ErisDiscovery)return window.ErisDiscovery.load();
    const targets = [...document.querySelectorAll('#realRooms,#rooms')]; if (!targets.length) return;
    if (!token()) { targets.forEach(el=>{roomListText(el,'Odaları görmek için giriş yap.')}); return; }
    roomListStyle();
    try {
      const r = await fetch(`${API}/rooms`, { headers: headers() }); if (!r.ok) throw new Error(`rooms:${r.status}`);
      const data = await r.json(); if(window.ErisDiscovery)return window.ErisDiscovery.load(); const rooms = Array.isArray(data) ? data : (data.rooms || data.items || data.data || []);
      targets.forEach(el => { window.LidyaI18n?.rawText?.(el,'');
    el.replaceChildren(); const shown=el.id==='rooms'?rooms.filter(room=>Number(room.member_count||0)>1):rooms; if (!shown.length) { el.innerHTML="<div class=\"card\" style=\"padding:16px;color:var(--ui-ink)\" data-l10n=\"Şu anda aktif oda yok.\">Şu anda aktif oda yok.</div>"; return; }
        shown.forEach(room => el.append(roomCard(room,false)));
      });
    } catch(e) { console.warn('[LidyaChat] room list unavailable',e); targets.forEach(el=>{roomListText(el,e.message||'Odalar yüklenemedi.')}); }
    await loadFollowedRooms();
  }
  window.ErisChatRoomList={load:loadRooms,loadFollowing:loadFollowedRooms};



  function ensureRoomSurface(){
    if(document.getElementById('erisRoomSurface')) return document.getElementById('erisRoomSurface');
    const style=document.createElement('style'); style.id='erisRoomSurfaceStyle';
    style.textContent=`
      #erisRoomSurface{position:fixed;inset:0;z-index:900;background:var(--ui-panel);color:var(--ui-ink);display:none;overflow:hidden;font-family:Inter,system-ui,sans-serif}
      #erisRoomSurface.show{display:block}
      .eris-room-wall{position:absolute;inset:0;background:radial-gradient(circle at 50% 38%,color-mix(in srgb, var(--ui-danger-bg) 16%, transparent),transparent 30%),linear-gradient(145deg,var(--ui-panel),var(--ui-panel) 48%,var(--ui-panel));background-position:center;background-size:cover;overflow:hidden}
      .eris-room-wall.has-wallpaper{background-image:var(--eris-room-wallpaper),linear-gradient(180deg,color-mix(in srgb, var(--ui-panel) 18%, transparent),color-mix(in srgb, var(--ui-panel) 58%, transparent))}
      .eris-room-wall:before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,color-mix(in srgb, var(--ui-panel) 12%, transparent),color-mix(in srgb, var(--ui-panel) 18%, transparent) 45%,color-mix(in srgb, var(--ui-panel) 72%, transparent) 100%);pointer-events:none}
      .eris-room-top{position:absolute;left:0;right:0;top:0;min-height:72px;display:flex;align-items:center;gap:10px;padding:12px 14px;background:linear-gradient(180deg,color-mix(in srgb, var(--ui-panel) 48%, transparent),rgba(4,3,10,0));backdrop-filter:blur(10px);z-index:4}
      .eris-room-top:after{content:"";position:absolute;left:14px;right:14px;bottom:0;height:1px;background:linear-gradient(90deg,transparent,color-mix(in srgb, var(--ui-panel) 9%, transparent),transparent)}
      .eris-room-top .room-action{position:relative;z-index:1}
      .eris-room-top .room-action.back{font-size:25px;line-height:1}
      .eris-room-top button{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 55%, transparent);color:var(--ui-ink);border-radius:14px;width:42px;height:42px;box-shadow:0 8px 22px var(--ui-shadow)}.eris-room-top button:active{transform:scale(.96)}
      .eris-room-title{flex:1;min-width:0}.eris-room-title b{display:block;font-size:15px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.eris-room-title small{display:block;color:var(--ui-muted);font-size:9px;margin-top:4px}.eris-room-title .room-id{color:var(--ui-ink)}.eris-room-follow-inline{display:block;margin-top:2px;padding:0;border:0;background:transparent;color:var(--ui-gold);font-size:8px;line-height:1.2;text-align:left}.eris-room-follow-inline[hidden]{display:none}
      .eris-room-stage{position:absolute;inset:72px 0 205px;min-height:330px;overflow:hidden}.eris-room-stage:before{content:"";position:absolute;left:50%;top:48%;width:min(310px,58vw);aspect-ratio:1;border-radius:50%;transform:translate(-50%,-50%);background:radial-gradient(circle,color-mix(in srgb, var(--ui-danger-bg) 10%, transparent),color-mix(in srgb, var(--ui-button) 6%, transparent) 42%,transparent 70%);filter:blur(2px);pointer-events:none}.eris-room-core{position:absolute;left:50%;top:48%;transform:translate(-50%,-50%);width:96px;height:96px;border-radius:50%;display:grid;place-items:center;text-align:center;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 18%, transparent);box-shadow:0 0 60px var(--ui-shadow),inset 0 0 30px var(--ui-shadow);backdrop-filter:blur(5px);z-index:1}.eris-room-core b{font-size:10px}.eris-room-core small{display:block;color:var(--ui-muted);font-size:7px;margin-top:3px}
      .eris-seat{position:absolute;transform:translate(-50%,-50%);width:82px;height:82px;border-radius:50%;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 30%, transparent);box-shadow:0 12px 32px var(--ui-shadow),inset 0 0 20px var(--ui-shadow);color:var(--ui-ink);display:grid;place-items:center;text-align:center;padding:5px;z-index:3;backdrop-filter:blur(7px);transition:transform .18s,border-color .18s,box-shadow .18s}.eris-seat:hover{transform:translate(-50%,-50%) scale(1.05);border-color:var(--ui-line)}.eris-seat.occupied{background:color-mix(in srgb, var(--ui-panel) 34%, transparent)}
      .eris-seat.empty{border-style:dashed;background:radial-gradient(circle,color-mix(in srgb, var(--ui-button) 13%, transparent),var(--ui-panel) 70%);color:var(--ui-ink)}.eris-seat.me{border-color:var(--ui-line);box-shadow:0 0 0 4px var(--ui-shadow),0 12px 35px var(--ui-shadow)}.eris-seat.locked{opacity:.42;cursor:not-allowed}
      [data-seat-count="12"] .eris-seat,[data-seat-count="16"] .eris-seat{width:72px;height:72px}
      [data-seat-count="16"] .eris-seat{width:58px;height:58px}
      [data-seat-count="12"] .eris-seat .seat-ava{width:30px;height:30px;font-size:14px}
      [data-seat-count="16"] .eris-seat .seat-ava{width:24px;height:24px;font-size:11px}
      .eris-seat .seat-ava{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,var(--ui-button),var(--ui-danger-bg));font-size:18px;margin:auto;overflow:hidden;border:1px solid var(--ui-line)}.eris-seat .seat-ava.avatar{background-size:cover;background-position:center}.eris-seat.empty .seat-ava{background:color-mix(in srgb, var(--ui-panel) 6%, transparent);color:var(--ui-ink)}
      .eris-seat .seat-pod{width:100%;height:100%;display:grid;place-items:center;position:relative}
      .eris-seat.permission-waiting .seat-ava{color:transparent!important;font-size:0!important}
      .eris-seat.permission-waiting .seat-pod::after{
        content:'✋';
        position:absolute;
        left:50%;
        top:50%;
        transform:translate(-50%,-50%);
        z-index:12;
        display:grid;
        place-items:center;
        width:auto;
        height:auto;
        background:transparent;
        border:0;
        box-shadow:none;
        font-size:28px;
        line-height:1;
        pointer-events:none;
      }
      .eris-seat .seat-mic{display:none!important}
      .eris-seat .seat-ava{width:100%;height:100%;border:0;box-sizing:border-box}
      .eris-seat.empty .seat-ava{background:transparent;border:0;font-size:28px}
      .eris-seat .seat-frame{position:absolute;inset:-8%;z-index:2;background:center/contain no-repeat;pointer-events:none}
      #erisRoomSurface .eris-seat.occupied .seat-ava{width:72%!important;height:72%!important;border-radius:50%!important}
      #erisRoomSurface .eris-seat .seat-mic{display:none!important}
      #erisRoomSurface .eris-room-core{display:none!important}

.eris-seat b,.eris-seat small{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
      .eris-seat{touch-action:manipulation;user-select:none;-webkit-user-select:none}.eris-seat:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px}
      .eris-room-chat{position:absolute;left:0;right:0;bottom:0;height:224px;background:linear-gradient(180deg,rgba(5,4,10,0) 0%,color-mix(in srgb, var(--ui-panel) 52%, transparent) 18%,color-mix(in srgb, var(--ui-panel) 86%, transparent) 100%);backdrop-filter:blur(9px);z-index:5;display:flex;flex-direction:column}.eris-room-chat:before{content:"";position:absolute;left:14px;right:14px;top:0;height:1px;background:linear-gradient(90deg,transparent,color-mix(in srgb, var(--ui-panel) 9%, transparent),transparent)}
      .eris-chat-list{flex:1;overflow:auto;padding:30px 14px 7px;display:flex;flex-direction:column;gap:6px}
      .eris-chat-msg{max-width:82%;padding:8px 11px;border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 62%, transparent);border:1px solid var(--ui-line);font-size:10px;backdrop-filter:blur(6px)}.eris-chat-msg.me{align-self:flex-end;background:linear-gradient(135deg,color-mix(in srgb, var(--ui-button) 80%, transparent),color-mix(in srgb, var(--ui-danger-bg) 80%, transparent))}.eris-chat-msg b{font-size:8px;color:var(--ui-ink)}.eris-chat-msg span{display:block;margin-top:2px}
      .eris-room-compose{display:flex;gap:7px;padding:9px 12px 13px}.eris-room-compose input{flex:1;min-width:0;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 68%, transparent);color:var(--ui-ink);border-radius:15px;padding:12px 13px;outline:none;backdrop-filter:blur(8px)}.eris-room-compose input::placeholder{color:var(--ui-muted)}.eris-room-compose button{border:0;border-radius:15px;padding:0 16px;background:linear-gradient(135deg,var(--ui-button),var(--ui-danger-bg));color:var(--ui-ink);font-weight:900;box-shadow:0 8px 24px var(--ui-shadow)}
      .eris-room-tools{position:absolute;right:12px;bottom:242px;z-index:8;display:flex;gap:7px}.eris-room-tools button{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 46%, transparent);color:var(--ui-ink);border-radius:50%;width:44px;height:44px;font-size:15px;backdrop-filter:blur(8px);box-shadow:0 8px 22px var(--ui-shadow)}.eris-room-tools #erisRoomMic{font-size:0}.eris-room-tools #erisRoomMic:after{content:"🎙️";font-size:17px}
      @media(max-width:520px){.eris-seat{width:70px;height:70px}.eris-room-core{width:82px;height:82px}.eris-room-stage{inset:72px 0 224px}.eris-room-tools{bottom:240px}.eris-room-chat{height:224px}}
      @media(min-width:760px){.eris-room-stage{left:50%;right:auto;width:min(900px,100%);transform:translateX(-50%)}.eris-room-chat{left:50%;right:auto;width:min(900px,100%);transform:translateX(-50%)}.eris-room-tools{right:max(12px,calc((100% - 900px)/2 + 12px))}}
    `;
    document.head.appendChild(style);
    const s=document.createElement('section');s.id='erisRoomSurface';
    s.classList.add('room-layout-v6');
    s.innerHTML="<div class=\"eris-room-wall\"></div><div class=\"eris-room-top\"><button class=\"room-action back\" id=\"erisRoomBack\" aria-label=\"Geri\">‹</button><div class=\"eris-room-emblem\" aria-hidden=\"true\">⌂</div><div class=\"eris-room-title\"><b id=\"erisLiveTitle\">Oda</b><small id=\"erisLiveMeta\">Bağlanıyor…</small></div></div><div class=\"eris-room-quick-actions\"><button class=\"room-action\" id=\"erisRoomGift\" aria-label=\"Hediyeler\">◇ <span>Hediyeler</span></button><button class=\"room-action\" id=\"erisRoomMusic\" aria-label=\"Müzik\">♫ <span>Müzik</span></button><button class=\"room-action\" id=\"erisRoomWallpaper\" aria-label=\"Oda duvar kâğıdı\" title=\"Oda duvar kâğıdı\" style=\"display:none\">▧ <span>Duvar kâğıdı</span></button></div><div class=\"eris-room-stage\" id=\"erisLiveSeats\"><div style=\"padding:30px;text-align:center;color:var(--ui-ink)\" data-l10n=\"Koltuklar hazırlanıyor…\">Koltuklar hazırlanıyor…</div></div><div class=\"eris-room-tools\"><button id=\"erisRoomMic\">🎙️ Mikrofon</button><button id=\"erisRoomMore\">•••</button></div><div class=\"eris-room-chat\"><div class=\"eris-room-activity\"><span class=\"activity-dot\"></span><span id=\"erisRoomActivity\" data-l10n=\"Oda sohbeti\">Oda sohbeti</span></div><div class=\"eris-chat-list\" id=\"erisLiveChat\"><div style=\"color:var(--ui-ink);font-size:9px\" data-l10n=\"Oda sohbetine bağlanılıyor…\">Oda sohbetine bağlanılıyor…</div></div><div class=\"eris-room-compose\"><input id=\"erisLiveInput\" maxlength=\"500\" placeholder=\"Odaya mesaj yaz…\" data-l10n-placeholder=\"Odaya mesaj yaz…\"><button id=\"erisLiveSend\" data-l10n=\"Gönder\">Gönder</button></div></div>";
    document.body.appendChild(s);
    window.LidyaI18n?.apply(s);
    s.querySelector('#erisRoomBack').onclick=()=>window.closeRealRoom?.();
    s.querySelector('#erisRoomMusic').onclick=()=>window.ErisChatMusic?.open?.();
    s.querySelector('#erisRoomGift').onclick=()=>window.openRoomGift?.(window.ErisCurrentRoomId||window.currentRoomId);
    s.querySelector('#erisRoomMore').onclick=()=>{const p=window.__erisRoomPermissions||{};if(p.is_owner||p.is_moderator||p.can_manage) window.ErisRoomCenterMenu?.();};
    s.querySelector('#erisRoomMic').onclick=()=>window.toast?.(window.LidyaI18n?.t('Mikrofon: gerçek oda RTC bağlantısı için koltuğa oturun.')??'Mikrofon: gerçek oda RTC bağlantısı için koltuğa oturun.');
    return s;
  }

  function roomPasswordModal(message=''){
    return new Promise(resolve=>{
      document.getElementById('eris-room-password-modal')?.remove();
      const wrap=document.createElement('div');wrap.id='eris-room-password-modal';wrap.style.setProperty('z-index','63000','important');
      const errText=message?'Şifre yanlış. Tekrar dene.':'';
      wrap.innerHTML='<div class="erp-backdrop"></div><div class="erp-box"><button class="erp-x" aria-label="Kapat" data-l10n-aria-label="Kapat">×</button><div class="erp-title" data-l10n="🔒 Oda şifresi">🔒 Oda şifresi</div><div class="erp-sub" data-l10n="4 haneli şifreyi gir">4 haneli şifreyi gir</div><div class="erp-cells"><input maxlength="1" inputmode="numeric" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"></div><div class="erp-error">'+errText+'</div><button class="erp-ok" data-l10n="Tamam">Tamam</button></div>';
      const st=document.createElement('style');st.textContent="#eris-room-password-modal{position:fixed;inset:0;z-index:63000!important;display:grid;place-items:center;padding:16px;box-sizing:border-box}.erp-backdrop{position:absolute;inset:0;background:color-mix(in srgb, var(--ui-panel) 58%, transparent);backdrop-filter:blur(8px)}.erp-box{position:relative;width:min(330px,calc(100% - 40px));padding:20px;border-radius:18px;background:color-mix(in srgb, var(--ui-panel) 95%, transparent);border:1px solid var(--ui-line);box-shadow:0 24px 80px var(--ui-shadow);text-align:center}.erp-x{position:absolute;right:9px;top:8px;width:30px;height:30px;border:0;border-radius:9px;background:color-mix(in srgb, var(--ui-panel) 8%, transparent);color:var(--ui-ink);font-size:20px}.erp-title{font-size:14px;font-weight:900}.erp-sub{margin-top:6px;font-size:9px;color:var(--ui-ink)}.erp-cells{display:flex;justify-content:center;gap:8px;margin:18px 0}.erp-cell{width:48px;height:52px;border-radius:9px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 8%, transparent);color:var(--ui-ink);text-align:center;font-size:24px;outline:none}.erp-cell:focus{border-color:var(--ui-line)}.erp-error{min-height:18px;color:var(--ui-danger);font-size:9px}.erp-ok{width:100%;height:42px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--ui-button),var(--ui-danger-bg));color:var(--ui-ink);font-weight:900}";wrap.appendChild(st);
      const roomSurface=document.getElementById('erisRoomSurface');
      const modalHost=roomSurface?.classList.contains('show')?roomSurface:document.body;
      modalHost.appendChild(wrap);

      if(errText){
        wrap.querySelector('.erp-error')
          .setAttribute('data-l10n',errText);
      }

      const passwordHeading=wrap.querySelector('.erp-title');
      passwordHeading.id='eris-room-password-heading';
      wrap.setAttribute('role','dialog');
      wrap.setAttribute('aria-modal','true');
      wrap.setAttribute('aria-labelledby',passwordHeading.id);
      wrap.querySelector('.erp-x').setAttribute('data-l10n-title','Kapat');
      window.LidyaI18n?.apply(wrap);
      const cells=[...wrap.querySelectorAll('.erp-cell')],err=wrap.querySelector('.erp-error');let done=false;

      cells.forEach((cell,index)=>{
        if(window.LidyaI18n?.bindText){
          window.LidyaI18n.bindText(
            cell,'Şifrenin {0}. rakamı',
            [index+1],'aria-label'
          );
        }else{
          cell.setAttribute(
            'aria-label',
            'Şifrenin '+(index+1)+'. rakamı'
          );
        }
      });
const finish=v=>{if(done)return;done=true;wrap.remove();resolve(v)};
      wrap.querySelector('.erp-x').onclick=()=>finish(null);wrap.querySelector('.erp-backdrop').onclick=()=>finish(null);
      cells.forEach((c,i)=>{c.oninput=()=>{c.value=c.value.replace(/\D/g,'').slice(0,1);if(c.value&&cells[i+1])cells[i+1].focus()};c.onkeydown=e=>{if(e.key==='Backspace'&&!c.value&&cells[i-1])cells[i-1].focus();if(e.key==='Enter')wrap.querySelector('.erp-ok').click()}});
      wrap.querySelector('.erp-ok').onclick=()=>{const v=cells.map(x=>x.value).join('');if(!/^\d{4}$/.test(v)){err.setAttribute('data-l10n','Tam 4 hane gir.');
        err.textContent=window.LidyaI18n?.t('Tam 4 hane gir.')??'Tam 4 hane gir.';return}finish(v)};cells[0].focus();
    });
  }
  window.ErisRoomPasswordModal=roomPasswordModal;
  function seatCountForRoom(room,list){
    const explicit=Number(room?.seat_count);
    if([12,16].includes(explicit))return explicit;
    const fromList=Array.isArray(list)?list.length:0;
    if([12,16].includes(fromList))return fromList;
    const level=Number(room?.level||1);
    return level>=5?16:12;
  }
  function applyRoomWallpaper(){
    const wall=document.querySelector('#erisRoomSurface .eris-room-wall');if(!wall)return;
    const key=window.__erisActiveRoomWallpaper || `vip-designs/wallpaper-${window.ErisChatCosmetics?.state?.user?.gender==='male'?'male':'female'}-standard.png`;
    const raw=typeof key==='string'?key:(key?.url||key?.src||key?.asset_url||key?.path||key?.asset_key||'');
    const nobilityBackground=
      window.LidyaNobilityAppearance?.resolve(
        window.__lidyaRoomOwnerNobility,
        'region_background'
      );


    wall.closest('#erisRoomSurface')?.classList.toggle(
      'lidya-king-room-theme',
      Boolean(
        nobilityBackground &&
        window.__lidyaRoomOwnerNobility?.rank === 4
      )
    );

    const url=nobilityBackground||
      (raw&&window.ErisChatCosmetics?.assetUrl
        ?window.ErisChatCosmetics.assetUrl(raw):raw);
    if(url){wall.style.setProperty('--eris-room-wallpaper','url("'+url.replace(/"/g,'%22')+'")');wall.classList.add('has-wallpaper');}
    else{wall.style.removeProperty('--eris-room-wallpaper');wall.classList.remove('has-wallpaper');}
  }
  window.addEventListener('erischat:cosmetics-updated',()=>{
    if(document.getElementById('erisRoomSurface')?.classList.contains('show')) applyRoomWallpaper();
  });
  function renderSeatNobilityBadge(button,seat,staff){
    if(!seat?.user_id)return;

    const api=window.LidyaNobilityAppearance;

    if(!api)return;

    const knight=[1,2,3,4].includes(seat.nobility?.rank) &&
      !staff &&
      Boolean(api.resolve(seat.nobility,'badge'));

    button.classList.toggle(
      'lidya-knight-seat',knight
    );

    const target=button.querySelector(
      knight ? '.seat-pod' : 'b'
    );

    api.badge(target,seat.nobility);
  }

  const roomSeatTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomSeatText(node,key,args=[],attr='textContent'){
    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,args,attr);
      return;
    }

    const value=roomSeatTr(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>{
        const v=args[Number(i)];
        return String(
          (typeof v==='function'?v():v)??''
        );
      }
    );

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  // ROOM TURBO V1.5 - Preserve unchanged seat nodes.
  let roomSeatRenderKeys=new WeakMap();
  let roomSeatRenderAuth=null;

  function roomSeatRenderKey(seat,context){
    return JSON.stringify([context,seat]);
  }

  function reusableRoomSeat(node,key){
    return node&&roomSeatRenderKeys.get(node)===key
      ?node:null;
  }

  function reconcileRoomSeatNodes(box,nodes){
    const keep=new Set(nodes);

    for(const child of Array.from(box.childNodes)){
      if(!keep.has(child))child.remove();
    }

    let cursor=box.firstChild;

    for(const node of nodes){
      if(node===cursor){
        cursor=cursor.nextSibling;
      }else{
        box.insertBefore(node,cursor);
      }
    }
  }

  function renderRoomSeats(roomId,name,list,forcedCount){
    const box=document.getElementById('erisLiveSeats');if(!box)return;
    const count=([12,16].includes(Number(forcedCount))?Number(forcedCount):seatCountForRoom(null,list));
    const byNumber=new Map((Array.isArray(list)?list:[]).map(seat=>[Number(seat.seat_number),seat]));
    const seats=Array.from({length:count},(_,i)=>byNumber.get(i+1)||{seat_number:i+1,user_id:null,locked:false});
    const ludoBoard=box.querySelector('.ludo-room');
    const auth=token();

    if(roomSeatRenderAuth!==auth){
      roomSeatRenderKeys=new WeakMap();
      roomSeatRenderAuth=auth;
    }

    const previous=new Map(
      Array.from(box.children)
        .filter(node=>node.classList.contains('eris-seat'))
        .map(node=>[node.dataset.seatNumber,node])
    );

    const currentId=window.ErisCurrentUserId||
      localStorage.getItem('eris_user_id')||
      String(window.__erisCurrentRoomUserId||'');

    const context=[
      roomOpenRequest,
      String(roomId),
      String(currentId),
      Boolean(window.__erisRoomPermissions?.seat_permission),
      window.LidyaI18n?.language?.()||''
    ];

    const nextNodes=[];

    if(box.dataset.seatCount!==String(count))
      box.dataset.seatCount=String(count);

    seats.forEach((seat,i)=>{
      const num=seat.seat_number??i+1;
      const occupied=!!seat.user_id;
      const locked=!!seat.locked;
      const isMe=occupied&&String(seat.user_id)===String(currentId);
      const user=seat.user||seat.profile||{};
      const avatarRaw=seat.avatar_url||seat.avatar_asset||seat.avatar||seat.profile_image||seat.photo_url||seat.user_avatar||user.avatar_url||user.avatar_asset||user.avatar||user.profile_image||(isMe?window.ErisChatCosmetics?.state?.user?.avatar_asset:'')||'';
      const frameRaw=seat.frame_url||seat.frame_asset||seat.frame||seat.profile_frame||seat.user_frame||user.frame_url||user.frame_asset||user.frame||(isMe&&!String(window.ErisChatCosmetics?.state?.user?.frame_asset||'').startsWith('welcome_')?window.ErisChatCosmetics?.state?.user?.frame_asset:'')||'';
      const superAvatar=occupied &&
        !/\/v1\/custom-avatar\/image\/[0-9a-f-]{36}$/.test(
          String(avatarRaw || '')
        ) &&
        !window.ErisStaffIdentity?.isStaff(user) &&
        !String(avatarRaw||'').includes(
          '/role-icons/management-v1/'
        )
        ? window.LidyaNobilityAppearance?.superAvatar(
            seat.nobility
          )
        : null;

      const avatarUrl=superAvatar||
        (avatarRaw&&window.ErisChatCosmetics?.assetUrl
          ?window.ErisChatCosmetics.assetUrl(avatarRaw)
          :avatarRaw);
      const nobilityFrame=occupied &&
        !window.ErisStaffIdentity?.isStaff(user) &&
        !frameRaw?.includes?.('/role-icons/management-v1/')
        ? window.LidyaNobilityAppearance?.resolve(
            seat.nobility,'frame'
          )
        : null;

      const frameUrl=window.LidyaNobilityAppearance
         ?.hasEmbeddedFrame?.(seat.nobility,superAvatar)
         ? ''
         : nobilityFrame||
        (frameRaw&&window.ErisChatCosmetics?.assetUrl
          ?window.ErisChatCosmetics.assetUrl(frameRaw)
          :frameRaw);
      const staff=Boolean(
        window.ErisStaffIdentity?.isStaff(user)||
        String(frameRaw||'').includes('/role-icons/management-v1/')||
        String(avatarRaw||'').includes('/role-icons/management-v1/')
      );

      const badgeAsset=occupied
        ?window.LidyaNobilityAppearance?.resolve(
          seat.nobility,'badge'
        )
        :null;

      const key=roomSeatRenderKey(seat,[
        ...context,
        num,
        avatarRaw,
        frameRaw,
        avatarUrl,
        frameUrl,
        staff,
        badgeAsset
      ]);

      const existing=reusableRoomSeat(
        previous.get(String(num)),key
      );

      if(existing){
        nextNodes.push(existing);
        return;
      }

      const b=document.createElement('button');b.type='button';
      b.dataset.seatNumber=String(num);b.dataset.userId=String(seat.user_id||'');
      b.dataset.seatNickname=occupied?String(seat.nickname||seat.user_name||''):'';
      b.dataset.muted=String(!!seat.muted);
      b.className='eris-seat'+(occupied?' occupied':' empty')+(locked?' locked':'')+(isMe?' me':'')+(!occupied&&!locked&&window.__erisRoomPermissions?.seat_permission?' permission-waiting':'');
      const seatLabel=occupied
        ?'Koltuk {0} • {1}'
        :locked?'Kilitli koltuk {0}':'Boş koltuk {0}';

      const seatLabelArgs=occupied?[
        num,()=>isMe?roomSeatTr('Sen'):
          seat.nickname||seat.user_name||roomSeatTr('Konuşmacı')
      ]:[num];

      roomSeatText(
        b,seatLabel,seatLabelArgs,'aria-label'
      );
      b.innerHTML='<div class="seat-pod"><div class="seat-ava">'+(occupied?'👤':locked?'🔒':window.__erisRoomPermissions?.seat_permission?'✋':'＋')+'</div><div class="seat-frame"></div><span class="seat-mic">🎙</span></div><b class="seat-name"></b><small></small>';
      if(avatarUrl){
        const ava=b.querySelector('.seat-ava');
        ava.textContent='';
        ava.classList.add('avatar');
        ava.style.backgroundImage='url("'+String(avatarUrl).replace(/"/g,'%22')+'")';
      }
      if(frameUrl){
        const frame=b.querySelector('.seat-frame');
        frame.style.backgroundImage='url("'+String(frameUrl).replace(/"/g,'%22')+'")';
        frame.classList.add('has-frame');
      }
      const seatName=b.querySelector('b');

      if(occupied){
        const nickname=seat.nickname||seat.user_name;

        if(nickname){
          seatName.textContent=nickname;
        }else{
          const label=document.createElement('span');
          roomSeatText(
            label,isMe?'Sen':'Kullanıcı'
          );
          seatName.append(label);
        }

        window.ErisRoleBadges?.bind(
          seatName,seat.user_id
        );
      }
      if(occupied){
        renderSeatNobilityBadge(b,seat,staff);
      }

      if(occupied){
        window.LidyaNobilityAppearance
          ?.watchKingExpiryFor?.(b,seat.nobility,seat.user_id,()=>{
            const ava=b.querySelector('.seat-ava');
            const frame=b.querySelector('.seat-frame');

            const asset=value=>value&&(
              window.ErisChatCosmetics?.assetUrl?.(value)
              ||value
            );

            const normalAvatar=asset(avatarRaw);
            const normalFrame=asset(frameRaw);

            if(ava){
              ava.classList.toggle(
                'avatar',Boolean(normalAvatar)
              );

              ava.style.backgroundImage=normalAvatar
                ? 'url("'+String(normalAvatar).replace(/"/g,'%22')+'")'
                : '';

              for(const child of [...ava.childNodes]){
                if(child.nodeType===3)child.remove();
              }

              if(!normalAvatar){
                ava.insertBefore(
                  document.createTextNode(
                    seat.avatar||'👤'
                  ),
                  ava.firstChild
                );
              }
            }

            if(frame){
              frame.classList.toggle(
                'has-frame',Boolean(normalFrame)
              );

              frame.style.backgroundImage=normalFrame
                ? 'url("'+String(normalFrame).replace(/"/g,'%22')+'")'
                : '';
            }

            b.querySelectorAll('[data-nobility-badge]')
              .forEach(node=>node.remove());
          });
      }

      if(occupied){
        const nickname=seat.nickname||seat.user_name;

        if(nickname)b.title=nickname;
        else roomSeatText(
          b,isMe?'Sen':'Kullanıcı',[],'title'
        );
      }else{
        roomSeatText(
          b,seatLabel,seatLabelArgs,'title'
        );
      }

      roomSeatText(
        b.querySelector('small'),
        locked?'Kilitli':
          occupied?(isMe?'Sen':'Konuşmacı'):
          'Boş • otur'
      );
      /* Koltuk davranışının tek kaynağı room-reference-ui.js / seatMenu(). */
      roomSeatRenderKeys.set(b,key);
      nextNodes.push(b);
    });

    if(ludoBoard)nextNodes.push(ludoBoard);

    reconcileRoomSeatNodes(box,nextNodes);
  }
  function attachRoomChat(roomId){
    const chatTr=key=>
      window.LidyaI18n?.t(key)??key;

    function chatText(
      node,key,args=[],attr='textContent'
    ){
      if(!node)return;

      if(window.LidyaI18n?.bindText){
        window.LidyaI18n.bindText(
          node,key,args,attr
        );
        return;
      }

      const value=chatTr(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>{
          const arg=args[Number(i)];
          return String(
            (typeof arg==='function'
              ?arg():arg)??''
          );
        }
      );

      node[attr]=value;
    }

    const chatNumber=value=>()=>
      Number(value).toLocaleString(
        window.LidyaI18n?.language()==='az'
          ?'az-AZ':'tr-TR'
      );

    // Only locally generated gift events receive
    // structured presentation bindings.
    const giftPresentation=new WeakMap();

    const list=document.getElementById('erisLiveChat'),state=document.getElementById('erisLiveMeta'),input=document.getElementById('erisLiveInput'),send=document.getElementById('erisLiveSend');
    if(!list||!window.ErisPlatform?.getRealtimeUrl)return;
    const token=window.ErisPlatform.getAccessToken?.(); if(!token){list.innerHTML="<div style=\"color:var(--ui-danger);font-size:9px\" data-l10n=\"Giriş yapınca canlı oda sohbeti burada çalışır.\">Giriş yapınca canlı oda sohbeti burada çalışır.</div>";return;}
    stopRoomHeartbeat();
    const oldSocket=window.__erisRoomSocket;window.__erisRoomSocket=null;oldSocket?.close?.();
    window.ErisRoomRTC?.prepareVoice?.(roomId);

    const voiceProtocol=(
      window.ErisRoomRTC?.prepareVoice&&
      window.LivekitClient?.Room&&
      window.LidyaSFUClient?.createClient&&
      window.LidyaSFUMicrophone?.createMicrophone
    )?'?voice=sfu-v1':'';

    const socket=new WebSocket(window.ErisPlatform.getRealtimeUrl('/ws/rooms/'+encodeURIComponent(roomId)+voiceProtocol),['erischat','token.'+token]);window.__erisRoomSocket=socket;socket.__erisRoomId=String(roomId);window.connectRoomGiftSocket?.(roomId);
    if(list.dataset.roomId!==String(roomId)){list.replaceChildren();list.dataset.roomId=String(roomId)}
    // Reading history must not be interrupted by another person's message.
    let following=list.scrollHeight-list.clientHeight-list.scrollTop<24,unread=0;
    const activity=list.parentElement.querySelector('.eris-room-activity');
    activity?.querySelectorAll('[data-chat-latest]').forEach(n=>n.remove());
    const latest=document.createElement('button');latest.type='button';latest.dataset.chatLatest='';latest.hidden=true;
    const bottom=()=>{following=true;unread=0;latest.hidden=true;list.scrollTop=list.scrollHeight;};
    latest.onclick=bottom;activity?.append(latest);
    list.onscroll=()=>{following=list.scrollHeight-list.clientHeight-list.scrollTop<24;if(following){unread=0;latest.hidden=true;}};
    const chatResize=new ResizeObserver(()=>{if(following&&window.__erisRoomSocket===socket)list.scrollTop=list.scrollHeight;});
    chatResize.observe(list);[...list.children].forEach(n=>chatResize.observe(n));
    const add=(d,prepend=false)=>{
      if(d.id!=null&&[...list.children].some(n=>n.dataset.messageId===String(d.id)))return;
      const e=document.createElement('div');
      e.className='eris-chat-msg';if(d.id!=null)e.dataset.messageId=String(d.id);
      e.dataset.roomSenderId=String(d.user_id||'');e.hidden=!d.system&&blockedUsers.has(e.dataset.roomSenderId);if(d.system)e.classList.add('system');
      const identity=document.createElement('div');identity.className='eris-chat-identity';
      const portrait=document.createElement('span');portrait.className='eris-chat-portrait';if(d.system){portrait.textContent='📢';portrait.style.cssText='width:20px;height:20px;min-width:20px;font-size:13px;background:none';}
      const cosmetics=window.ErisChatCosmetics;
      const paintPortrait=()=>{
        if(d.system)return;

        portrait.replaceChildren();

      const royal=d.system?null:
        window.LidyaNobilityAppearance?.royalPortrait?.(d);

      const avatarSource=royal?.avatar||d.avatar_asset;

      const asset=avatarSource&&(
        cosmetics?.assetUrl?.(avatarSource)||avatarSource
      );
      if(asset&&!d.system){const img=document.createElement('img');img.className='eris-chat-avatar';img.src=asset;img.alt='';portrait.appendChild(img)}
      else if(!d.system)portrait.textContent=d.avatar||'◈';
      const frameSource=royal?.embedded?'':(
        royal?.frame||d.frame_asset
      );

      const frame=frameSource&&(
        cosmetics?.assetUrl?.(frameSource)||frameSource
      );
      if(frame&&!d.system){const img=document.createElement('img');img.className='eris-chat-frame';img.src=frame;img.alt='';portrait.appendChild(img)}
      };

      paintPortrait();

      if(!d.system){
        window.LidyaNobilityAppearance
          ?.watchKingExpiryFor?.(portrait,d.nobility,d.user_id,paintPortrait
          );
      }

      const author=document.createElement('b');author.textContent=d.system?'LidyaChat':d.nickname||d.user_id||'Kullanıcı';if(!d.system)window.ErisRoleBadges?.bind(author,d);
      if(d.vip_benefits?.name_gold)author.classList.add('vp-gold-name');if(d.vip_benefits?.crown_name)author.classList.add('vp-crown-name');
      const fanLevel=Math.max(0,Math.min(40,Number(d.fan_level)||0));
      const badge=document.createElement('img');badge.className='eris-fan-badge';chatText(
      badge,'Hayran seviyesi {0}',
      [fanLevel],'alt'
    );if(fanLevel)badge.src='./fan-levels/LEVEL'+fanLevel+'.png';
      if(d.user_id){portrait.style.cursor='pointer';author.style.cursor='pointer';portrait.onclick=author.onclick=()=>window.ErisFloatingProfile?.open(d.user_id,{
        cameraRoomId:String(roomId)
      })}
      if(fanLevel)badge.onclick=()=>window.ErisPersonalFanRanking?.(d.user_id);else badge.hidden=true;
      const body=document.createElement('span');body.className='eris-chat-text';body.textContent=d.text||'';

      const presentation=giftPresentation.get(d);

      if(presentation)
        chatText(
          body,presentation.key,
          presentation.args
        );
      identity.append(portrait,author,badge);if(d.bubble_asset&&!d.system){const bubble=document.createElement('div');bubble.className='rel-chat-bubble';window.ErisVisualLayout?.bubble(bubble,d.bubble_asset);const line=document.createElement('div');line.className='rel-chat-line';line.append(body);bubble.append(line);e.append(identity,bubble)}else e.append(identity,body);if(d.system){const match=String(d.text||'').match(/^(.* çiftimize )(\d+) Lidya( hediye gönderdi\.)$/);if(match){const coin=document.createElement('img');coin.src='./lidya-coin.png';coin.alt='Lidya';coin.style.cssText='width:15px;height:15px;vertical-align:middle;margin-left:3px';body.replaceChildren(document.createTextNode(match[1]+Number(match[2]).toLocaleString('tr-TR')),coin,document.createTextNode(match[3]))}}if(prepend)list.prepend(e);else{list.appendChild(e);if(following)bottom();else if(!e.hidden){chatText(
      latest,'{0} yeni mesaj ↓',[++unread]
    );latest.hidden=false;}}chatResize.observe(e);
    };
    let lastReceived=Date.now(),heartbeat=null,retryTimer=null;
    const active=()=>window.__erisRoomSocket===socket&&String(window.ErisCurrentRoomId)===String(roomId);
    const reconnect=()=>{
      if(!active()||window.ErisPlatform.getAccessToken?.()!==token)return;
      attachRoomChat(roomId);
    };
    reconnectRoomTransport=()=>{if(!active())return;if(socket.readyState===WebSocket.OPEN){lastReceived=Date.now();try{socket.send(JSON.stringify({type:'ping',rtc_roster:true,mic_on:window.ErisRoomRTC?.microphoneOn?.()}))}catch{socket.close()}}else reconnect()};
    stopRoomHeartbeat=()=>{clearInterval(heartbeat);clearTimeout(retryTimer);heartbeat=null;retryTimer=null;chatResize.disconnect();list.onscroll=null;};
    socket.onopen=()=>{
      if(!active())return;
      window.LidyaCinemaRoom?.socketOpened(socket);
      state.dataset.connectionStatus='connected';lastReceived=Date.now();queueRoomPresenceRefresh();window.ErisRoomRTC?.recover?.();window.ErisRoomRTC?.syncSeatMicrophone?.();
      heartbeat=setInterval(()=>{
        if(!active()||socket.readyState!==WebSocket.OPEN)return;
        if(document.visibilityState!=='hidden'&&Date.now()-lastReceived>65000){socket.close(4000,'heartbeat timeout');return}
        try{socket.send(JSON.stringify({type:'ping',rtc_roster:true,mic_on:window.ErisRoomRTC?.microphoneOn?.()}))}catch{socket.close()}
      },20000);
    };
    socket.onclose=event=>{window.LidyaCinemaRoom?.socketClosed(socket);for(const nonce of pendingChat.keys())markPending(nonce,'Bağlantı kesildi; teslim durumu belirsiz');clearInterval(heartbeat);if(window.__erisRoomSocket!==socket)return;state.dataset.connectionStatus='disconnected';window.ErisRoomRTC?.transportClosed?.([1000,1008,4401,4403].includes(event.code));if([1000,1008,4401,4403].includes(event.code)){window.ErisRoomRTC?.stop?.();return;}const attempts=Math.min(5,(Number(state.dataset.retryAttempt)||0)+1);state.dataset.retryAttempt=String(attempts);retryTimer=setTimeout(reconnect,Math.min(30000,1000*2**attempts));};
    socket.onerror=()=>{state.dataset.connectionStatus='error';};
    let historyReady=false,loadingOlder=false;const livePending=[];list.parentElement.querySelector('[data-history-more]')?.remove();const older=document.createElement('button');older.type='button';older.dataset.historyMore='';older.hidden=true;chatText(older,'Geçmiş');
    chatText(
      older,'Önceki mesajları yükle',[],'title'
    );older.style.cssText="flex:none;align-self:center;color:var(--ui-gold);background:color-mix(in srgb, var(--ui-panel) 4%, transparent);border:1px solid var(--ui-line);border-radius:10px;padding:5px 10px;font-size:10px";activity?.append(older);older.onclick=async()=>{if(loadingOlder||window.__erisRoomSocket!==socket)return;const first=list.querySelector('[data-message-id]');if(!first)return;loadingOlder=true;older.disabled=true;const height=list.scrollHeight,top=list.scrollTop;try{const page=await window.ErisPlatform.api('/rooms/'+encodeURIComponent(roomId)+'/chat-history?before='+encodeURIComponent(first.dataset.messageId)+'&limit=100');if(window.__erisRoomSocket!==socket)return;[...(page.messages||[])].reverse().forEach(d=>add(d,true));list.scrollTop=top+list.scrollHeight-height;older.hidden=!page.has_more}catch(error){window.toast?.(chatTr(error.message||'Geçmiş yüklenemedi.'))}finally{loadingOlder=false;older.disabled=false}};
    socket.onmessage=ev=>{if(window.__erisRoomSocket!==socket)return;lastReceived=Date.now();try{const d=JSON.parse(ev.data||'{}');if(typeof d?.type==='string'&&d.type.startsWith('cinema_')){window.LidyaCinemaRoom?.receive(socket,d);return;}if(d.type==='room_versus_changed'){
      if(String(d.room_id)===String(roomId)){
        window.dispatchEvent(
          new CustomEvent('lidyachat:versus-changed')
        );
      }
      return;
    }
    if(d.type==='room_charisma_changed'){
      if(String(d.room_id)===String(roomId)){
        window.dispatchEvent(
          new CustomEvent('lidyachat:charisma-changed')
        );
      }
      return;
    }
    if(d.type==='room_chat_ack'){markPending(d.client_nonce,'Gönderildi');const pending=list.querySelectorAll('[data-pending-chat]');for(const el of pending)if(el.dataset.pendingChat===d.client_nonce){el.remove();break}return}if(d.type==='pong'){if(Array.isArray(d.mic_states))window.ErisRoomRTC?.message?.({type:'rtc_mic_snapshot',room_id:d.room_id,mic_states:d.mic_states});if(Array.isArray(d.peers))window.ErisRoomRTC?.message?.({type:'rtc_roster',peers:d.peers});return}if(d.type==='room_session_replaced'){window.LidyaCinemaRoom?.socketClosed(socket);window.LidyaCinemaRoom?.close();stopRoomHeartbeat();window.ErisRoomRTC?.leaveRoom?.();window.__erisRoomSocket=null;socket.close(1000);state.dataset.connectionStatus='replaced';window.toast?.(chatTr('Oda bağlantın başka bir sekmede açıldı.'));return}if(d.type==='room_history'){if(!list.querySelector('[data-message-id]')){list.replaceChildren();following=true;}d.messages?.forEach(d=>add(d));older.hidden=!(d.messages?.length);historyReady=true;state.dataset.retryAttempt='0';livePending.splice(0).forEach(d=>add(d))}else if(d.type==='room_reaction')window.ErisRoomEmojis?.receive?.(d);else if(d.type==='room_reaction_error')window.ErisRoomEmojis?.error?.(d);else if(d.type==='room_chat'){if(historyReady)add(d);else livePending.push(d)}else if(d.type==='room_gift'){
      window.dispatchEvent(new CustomEvent('lidyachat:pk-gift'));
      window.dispatchEvent(
        new CustomEvent('lidyachat:charisma-changed')
      );

      queueRoomPresenceRefresh();
      const amount=Number(d.total_price||0).toLocaleString('tr-TR'),earned=Number(d.recipient_amount||0).toLocaleString('tr-TR'),quantity=Number(d.quantity||1),sender=d.sender_nickname||'Kullanıcı',receiver=d.recipient_nickname||'Kullanıcı';const scope=d.target==='room'?'odadaki herkese':d.target==='mic'?'mikrofondaki herkese':null;const text=scope?sender+' '+scope+' '+(d.gift_key||'hediye')+' ('+amount+' 🪙 ×'+quantity+') gönderdi.':receiver+' isimli kullanıcıya '+sender+' '+(d.gift_key||'hediye')+' ('+amount+' 🪙 ×'+quantity+') gönderdi; '+earned+' 🪙 kazandı.';const line={type:'room_chat',id:'gift-'+d.id,system:true,text};

      const senderName=()=>
        d.sender_nickname||chatTr('Kullanıcı');

      const receiverName=()=>
        d.recipient_nickname||chatTr('Kullanıcı');

      const giftName=()=>
        d.gift_key||chatTr('hediye');

      giftPresentation.set(line,{
        key:scope
          ?'{0} {1} {2} ({3} 🪙 ×{4}) gönderdi.'
          :'{0} isimli kullanıcıya {1} {2} ({3} 🪙 ×{4}) gönderdi; {5} 🪙 kazandı.',
        args:scope?[
          senderName,
          ()=>chatTr(scope),
          giftName,
          chatNumber(d.total_price||0),
          quantity
        ]:[
          receiverName,
          senderName,
          giftName,
          chatNumber(d.total_price||0),
          quantity,
          chatNumber(d.recipient_amount||0)
        ]
      });if(historyReady)add(line);else livePending.push(line)}else if(d.type==='couple_room_closed'){window.toast?.(d.message);closeRealRoom().catch(()=>{});}else if(d.type==='room_entrance'){
      if(String(d.room_id)===String(roomId)&&
         String(joinedRoomId)===String(roomId))
        window.ErisRoomEntrance?.show?.(d);
    }else if(d.type==='room_chat_error'){if(d.code==='chat_dm_banned')window.ErisChatBanNotice?.show?.(d);else window.toast?.(chatTr(d.message||'Oda sohbeti kullanılamıyor.'));}else if(d.type==='room_super_kicked'){
      if(String(d.room_id)===String(roomId)){
        window.toast?.(chatTr(d.message||'Kral Asalet yetkisiyle odadan çıkarıldınız.'));
        closeRealRoom({banned:true,superKicked:true}).catch(()=>{});
      }
    }else if(d.type==='room_user_banned'){window.toast?.(chatTr(d.message||'Bu odadan yasaklandınız.'));closeRealRoom({banned:true}).catch(()=>{});}else if(d.type==='support_restricted'){window.ErisSupport?.restrict?.(d.remaining_seconds);closeRealRoom().catch(()=>{});}else if(d.type==='ghost_mode_changed'){window.ErisRoomRTC?.stop?.();setTimeout(()=>{if(window.ErisCurrentRoomId===roomId)openRoom(roomId,document.getElementById('erisLiveTitle')?.textContent||'Oda');},0);}else if(d.type==='room_seat_muted'||d.type.startsWith('rtc_')){if(d.type==='rtc_peer_joined'||d.type==='rtc_peer_left')queueRoomPresenceRefresh();window.ErisRoomRTC?.message?.(d);}}catch{}};
    // LIDYA_CHAT_ACK_V5: show an immediate pending row while the server persists the message.
    const pendingChat=new Map();let chatCounter=0;
    const markPending=(nonce,label)=>{const item=pendingChat.get(nonce);if(!item)return;chatText(item.status,label);if(label!=='Gönderiliyor…')pendingChat.delete(nonce)};
    const doSend=()=>{
      const t=input.value.trim();if(!t||t.length>500)return;
      if(socket.readyState!==WebSocket.OPEN){window.toast?.(chatTr('Oda bağlantısı kesildi; mesaj gönderilmedi.'));return}
      const nonce=String(Date.now())+'-'+String(++chatCounter)+'-'+Math.random().toString(36).slice(2,10);
      const item=document.createElement('div');item.className='eris-chat-msg';item.dataset.pendingChat=nonce;
      const body=document.createElement('span');body.className='eris-chat-text';body.textContent=t;
      const status=document.createElement('small');chatText(status,'Gönderiliyor…');status.style.cssText='margin-left:8px;opacity:.7';
      item.append(body,status);list.appendChild(item);bottom();pendingChat.set(nonce,{item,status});
      try{socket.send(JSON.stringify({type:'room_chat',text:t,client_nonce:nonce}));input.value=''}
      catch{markPending(nonce,'Gönderilemedi');window.toast?.(chatTr('Mesaj gönderilemedi. Tekrar deneyin.'))}
      setTimeout(()=>{if(pendingChat.has(nonce))markPending(nonce,'Onay bekleniyor; tekrar göndermeyin')},12000);
    };
    send.onclick=doSend;input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();doSend();}};
  }

  async function openRoom(roomId,name){
    if(joinedRoomId===String(roomId)&&document.getElementById('erisRoomSurface')?.classList.contains('show'))return refreshRoom();
    const id=String(roomId||'');if(!id)return;
    if(joinedRoomId&&joinedRoomId!==id)await closeRealRoom({switching:true});
    const request=++roomOpenRequest;
    let transportStarted=false;
    window.ErisRoomEntrance?.clear?.();
    localStorage.removeItem('eris_last_room');
    window.ErisCurrentRoomId=id;window.currentRoomId=id;
    /*
     * Odayı ekrana basmadan önce giriş yetkisini doğrula.
     * Kilitli odalarda kullanıcı artık "Koltuklar hazırlanıyor" ekranını
     * görmeden şifre kapısında kalır.
     */
    try{
      let joined=false,attemptMessage='',joinedSnapshot=null;
      for(let attempt=0;attempt<3&&!joined;attempt++){
        try{
          joinedSnapshot=await window.ErisRoom.join(id);
          joined=true;
        }catch(joinError){
          if(!/şifre|kilitli|password/i.test(String(joinError.message||''))) throw joinError;

          const pass=await window.ErisRoomPasswordModal?.(attemptMessage);
          if(request!==roomOpenRequest)return;
          if(pass===null){
            window.ErisCurrentRoomId=null;
            window.currentRoomId=null;
            return;
          }

          try{
            joinedSnapshot=await window.ErisRoom.join(id,String(pass).trim());
            joined=true;
          }catch(e){
            if(!/şifre|kilitli|password/i.test(String(e.message||''))) throw e;
            attemptMessage='wrong';
          }
        }
      }
      if(request!==roomOpenRequest)return;
      if(!joined) throw new Error('Oda şifresi 3 kez yanlış girildi.');

      const surface=ensureRoomSurface();
      surface.classList.add('show');
      surface.style.setProperty('position','fixed','important');
      surface.style.setProperty('inset','0','important');
      surface.style.setProperty('top','0','important');
      surface.style.setProperty('right','0','important');
      surface.style.setProperty('bottom','0','important');
      surface.style.setProperty('left','0','important');
      surface.style.setProperty('width','100vw','important');
      surface.style.setProperty('height','100dvh','important');
      surface.style.setProperty('margin','0','important');
      surface.style.setProperty('display','block','important');
      surface.style.setProperty('visibility','visible','important');
      surface.style.setProperty('opacity','1','important');
      surface.style.setProperty('z-index','30000','important');

      applyRoomWallpaper();
      document.getElementById('erisLiveTitle').textContent=name||'Oda';
      window.LidyaRoomUnicode?.mark(
        document.getElementById('erisLiveTitle')
      );
      roomSeatText(
        document.getElementById('erisLiveMeta'),
        'Gerçek oda • bağlanıyor…'
      );
      document.getElementById('erisLiveSeats').innerHTML="<div style=\"padding:30px;text-align:center;color:var(--ui-ink)\">Koltuklar hazırlanıyor…</div>";
      const room=await loadRoomSnapshot(id,true,joinedSnapshot);
      if(request!==roomOpenRequest)return;
      if(!room)throw new Error('Oda bilgisi alınamadı');
      document.getElementById('erisLiveTitle').textContent=room.name||name||'Oda';
      window.LidyaRoomUnicode?.mark(
        document.getElementById('erisLiveTitle')
      );
      const liveRoomId=String(room.id||id);
      window.__erisCurrentCoupleId=room.couple_id||null;window.__erisActiveRoomWallpaper=room.wallpaper_asset_path||null;
      window.__lidyaRoomOwnerNobility=
        room.owner_nobility||null;

      window.__erisCurrentRoomLocked=!!room.locked;window.ErisScreenProtection?.set?.('room',!!room.locked);
      const wallpaperButton=document.getElementById('erisRoomWallpaper');if(wallpaperButton){wallpaperButton.style.display=room.is_owner?'grid':'none';wallpaperButton.onclick=()=>window.ErisChatRoomWallpaper?.open?.(liveRoomId,room)}
      const seatCount=seatCountForRoom(room,room.seats);applyRoomWallpaper();
      if(room.current_user_id) { window.ErisCurrentUserId=String(room.current_user_id); window.__erisCurrentRoomUserId=String(room.current_user_id); } window.__erisRoomPermissions={is_owner:!!room.is_owner,is_moderator:!!room.is_moderator,can_manage:!!room.can_manage,current_user_seat:room.current_user_seat,seat_permission:!!room.seat_permission};
      // ROOM TURBO V2.4A
      // Authorization, block list and permissions
      // are ready. Begin transport before seat painting.
      surface.dataset.entranceRoomId=liveRoomId;
      transportStarted=true;
      attachRoomChat(liveRoomId);

      const publicRoomId=/^\d{12}$/.test(String(room.public_id||''))?String(room.public_id):'Oda ID yüklenemedi';
      roomSeatText(
        document.getElementById('erisLiveMeta'),
        'ID: {0}',[
          ()=>publicRoomId==='Oda ID yüklenemedi'
            ?(window.LidyaI18n?.t(publicRoomId)??publicRoomId)
            :publicRoomId
        ]
      );
      document.getElementById('erisLiveMeta').dataset.roomNameMeta='ID: '+publicRoomId;
      let followButton=document.getElementById('erisRoomFollow');
      if(!followButton){followButton=document.createElement('button');followButton.id='erisRoomFollow';followButton.type='button';followButton.className='eris-room-follow-inline';document.querySelector('#erisRoomSurface .eris-room-title')?.append(followButton)}
      followButton.hidden=!!room.is_owner;
      const paintFollow=()=>{roomSeatText(
        followButton,
        room.is_following
          ?'✓ Takip ediliyor':'＋ Odayı takip et'
      );followButton.setAttribute('aria-pressed',String(!!room.is_following))};paintFollow();
      followButton.onclick=async()=>{followButton.disabled=true;try{if(room.is_following){await window.ErisRoom.unfollowRoom(liveRoomId);room.is_following=false;window.toast?.(window.LidyaI18n?.t('Oda takibinden çıkarıldı.')??'Oda takibinden çıkarıldı.')}else{await window.ErisRoom.followRoom(liveRoomId);room.is_following=true;window.toast?.(window.LidyaI18n?.t('Oda takip listene eklendi.')??'Oda takip listene eklendi.')}paintFollow();window.ErisChatRoomList?.loadFollowing?.()}catch(error){window.toast?.(error.message||'Oda takibi güncellenemedi.')}finally{followButton.disabled=false}};
      const levelButton=document.getElementById('erisRoomLevel');
      if(levelButton){
        levelButton.innerHTML='<b></b><small></small>';

        roomSeatText(
          levelButton.querySelector('b'),
          'Seviye {0}',[Number(room.level||1)]
        );

        roomSeatText(
          levelButton.querySelector('small'),
          '{0} koltuk',[seatCount]
        );
      }
      renderRoomSeats(liveRoomId,room.name||name,room.seats,seatCount);
      const occupiedSeats=(room.seats||[]).filter(seat=>seat.user_id).length;
      roomSeatText(
        document.getElementById('erisRoomActivity'),
        '{0} / {1} koltuk dolu · {2} kişi odada',
        [occupiedSeats,seatCount,Number(room.member_count??0)]
      );
      window.connectRoomGiftSocket?.(liveRoomId); const giftButton=document.getElementById('erisRoomGift'); if(giftButton) giftButton.onclick=()=>window.openRoomGift?.(liveRoomId); const moreButton=document.getElementById('erisRoomMore'); if(moreButton) moreButton.onclick=()=>{const p=window.__erisRoomPermissions||{}; window.ErisRoomCenterMenu?.();};
      joinedRoomId=String(liveRoomId);
      startRoomPresenceRefresh();
      setTimeout(()=>{
        // Reject delayed events from a departed room.
        if(request!==roomOpenRequest||
           joinedRoomId!==liveRoomId||
           !surface.classList.contains('show'))
          return;

        try{
          window.dispatchEvent(new CustomEvent('erischat:room-opened',{detail:{room}}));
        }catch(error){
          console.error('[LidyaChat] room-opened listener error:',error);
        }
      },0);
    }catch(e){
      if(request!==roomOpenRequest)return;

      // Early transport must not survive failed rendering.
      if(transportStarted){
        console.error(
          '[LidyaChat] openRoom failed:',e
        );

        window.toast?.(
          window.LidyaI18n?.t(
            'Odaya bağlanılamadı.'
          )??'Odaya bağlanılamadı.'
        );

        await closeRealRoom({switching:true});
        return;
      }

      console.error('[LidyaChat] openRoom failed:',e);ensureRoomSurface().classList.add('show');window.ErisScreenProtection?.set?.('room',false);window.toast?.(
      window.LidyaI18n?.t(
        e.message||'Odaya bağlanılamadı.'
      )??(e.message||'Odaya bağlanılamadı.')
    );
      if(String(window.ErisCurrentRoomId)===String(id)){window.ErisCurrentRoomId=null;window.currentRoomId=null;window.__erisRoomPermissions={};window.__erisActiveRoomWallpaper=null;window.__lidyaRoomOwnerNobility=null;
    document.getElementById('erisRoomSurface')
      ?.classList.remove('lidya-king-room-theme');}
    }
  }

  async function closeRealRoom(options={}){
    window.LidyaCinemaMenu?.closeRoom();
    const closingRequest=++roomOpenRequest;stopRoomPresenceRefresh();stopRoomHeartbeat();reconnectRoomTransport=()=>{};
    window.ErisRoomRTC?.leaveRoom?.();
    joinedRoomId=null;window.__erisCurrentCoupleId=null;window.ErisRoomEntrance?.clear?.();
    window.ErisScreenProtection?.set?.('room',false);
    window.ErisRoomRTC?.stop?.();
    const id=window.ErisCurrentRoomId||window.currentRoomId;
    const name=document.getElementById('erisLiveTitle')?.textContent||'Oda';
    if(options.banned)localStorage.removeItem('eris_last_room');
    if(id&&!options.banned)localStorage.setItem('eris_last_room',JSON.stringify({id,name,user_id:window.__erisCurrentRoomUserId||window.ErisCurrentUserId||null}));
    const roomSurface=document.getElementById('erisRoomSurface');
    if(roomSurface){
      roomSurface.classList.remove('show');
      roomSurface.style.setProperty('display','none','important');
      roomSurface.style.setProperty('visibility','hidden','important');
      roomSurface.style.setProperty('opacity','0','important');
    }
    window.__erisRoomSocket?.close?.(); window.__erisRoomSocket=null;

    // ROOM TURBO V2.5A
    // Stop optional polling before network leave.
    window.dispatchEvent(
      new CustomEvent('erischat:room-closing')
    );

    if(id&&!options.superKicked){
      try{await window.ErisRoom?.leaveSeat?.(id)}catch{}
      try{await window.ErisRoom?.leave?.(id)}catch{}
    }
    if(closingRequest!==roomOpenRequest)return;
    window.dispatchEvent(new CustomEvent('erischat:room-closed'));
    window.disconnectRoomGiftSocket?.();
    window.ErisCurrentRoomId=null; window.currentRoomId=null; window.__erisActiveRoomWallpaper=null;window.__lidyaRoomOwnerNobility=null;
    document.getElementById('erisRoomSurface')
      ?.classList.remove('lidya-king-room-theme');
    if(id&&!options.banned&&!options.switching&&document.visibilityState==='visible')setTimeout(offerReturnToRoom,400);
  }
  window.openLiveRoomChat=()=>{
    const surface=document.getElementById('erisRoomSurface');
    const id=window.ErisCurrentRoomId||window.currentRoomId;
    if(!id||!surface?.classList.contains('show')){window.toast?.(window.LidyaI18n?.t('Önce bir oda aç.')??'Önce bir oda aç.');return}
    const chatTab=surface.querySelector('.erc-chat-tabs [data-chat="chat"]');
    chatTab?.click();
    surface.querySelector('.eris-room-chat')?.scrollIntoView?.({block:'nearest'});
  };
  window.addEventListener('erischat:seat-permission-changed',event=>{
  const enabled=!!event.detail?.enabled;
  if(!window.__erisRoomPermissions)window.__erisRoomPermissions={};
  window.__erisRoomPermissions.seat_permission=enabled;
  if(joinedRoomId)refreshRoom();
});
window.addEventListener('erischat:cosmetics-updated',applyRoomWallpaper);

  let roomRefreshFlight=null;
  let seatMutationRevision=0;

  async function refreshRoom(options={}){
    const id=joinedRoomId;
    const request=roomOpenRequest;

    if(!id)return;

    const previous=roomRefreshFlight;

    if(previous&&
       previous.id===id&&
       previous.request===request){

      if(!options.fresh)return previous.job;

      try{
        await previous.job;
      }catch{}

      if(joinedRoomId!==id||
         roomOpenRequest!==request)return;

      return refreshRoom(options);
    }

    const flight={
      id,request,
      job:refreshRoomSnapshot(id,request)
    };

    roomRefreshFlight=flight;

    try{
      return await flight.job;
    }finally{
      if(roomRefreshFlight===flight)
        roomRefreshFlight=null;
    }
  }

  async function refreshRoomSnapshot(id,refreshRequest){
      const authToken=token();
      const revision=seatMutationRevision;
      const room=await loadRoomSnapshot(id);

      if(revision!==seatMutationRevision||
         token()!==authToken)return;
      if(!room)return;
      if(joinedRoomId!==id||
         refreshRequest!==roomOpenRequest)return;

      window.__erisRoomPermissions={is_owner:!!room.is_owner,is_moderator:!!room.is_moderator,can_manage:!!room.can_manage,current_user_seat:room.current_user_seat,seat_permission:!!room.seat_permission};
      window.__erisCurrentRoomLocked=!!room.locked;window.ErisScreenProtection?.set?.('room',!!room.locked);
      document.getElementById('erisLiveTitle').textContent=room.name;
      window.LidyaRoomUnicode?.mark(
        document.getElementById('erisLiveTitle')
      );
      const levelButton=document.getElementById('erisRoomLevel');
      if(levelButton){
        levelButton.innerHTML='<b></b><small></small>';

        roomSeatText(
          levelButton.querySelector('b'),
          'Seviye {0}',[Number(room.level||1)]
        );

        roomSeatText(
          levelButton.querySelector('small'),
          '{0} koltuk',[Number(room.seat_count)]
        );
      }
      window.__lidyaRoomOwnerNobility=
        room.owner_nobility||null;

      window.__erisActiveRoomWallpaper=
        room.wallpaper_asset_path||null;

      applyRoomWallpaper();

      renderRoomSeats(room.id,room.name,room.seats,room.seat_count);
      const roomSurface=document.getElementById('erisRoomSurface');
      const liveStage=document.getElementById('erisLiveSeats');
      if(roomSurface && !roomSurface.classList.contains('ludo-mode')){
        liveStage?.classList.remove('ludo-active');
        liveStage?.style.removeProperty('visibility');
        liveStage?.style.removeProperty('pointer-events');
        liveStage?.querySelectorAll(':scope > .eris-seat').forEach(seat=>{
          seat.style.removeProperty('visibility');
          seat.style.removeProperty('pointer-events');
          seat.style.removeProperty('opacity');
        });
      }
      const activity=document.getElementById('erisRoomActivity');if(activity)roomSeatText(
        activity,
        '{0} / {1} koltuk dolu · {2} kişi odada',
        [
          (room.seats||[]).filter(s=>s.user_id).length,
          room.seat_count,
          Number(room.member_count??0)
        ]
      );
      window.dispatchEvent(new CustomEvent('erischat:room-state-updated',{detail:{room}}));
      return room;

  }
  window.addEventListener('online',()=>reconnectRoomTransport());
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){reconnectRoomTransport();queueRoomPresenceRefresh()}});
  // ROOM TURBO V1.2: authoritative seat fast path.
  async function joinSeatFast(id,number){
    id=String(id);
    number=Number(number);

    const request=roomOpenRequest;
    const active=joinedRoomId;
    const user=String(window.ErisCurrentUserId||'');
    const authToken=token();

    const result=await window.ErisRoom.joinSeat(id,number);

    // Never apply an old response to another room or account.
    if(!active||
       joinedRoomId!==active||
       roomOpenRequest!==request||
       token()!==authToken||
       String(window.ErisCurrentUserId||'')!==user||
       (id!==active&&
        id!==String(window.ErisCurrentRoomId||'')))
      return result;

    // Only an actual server-confirmed seat may start audio.
    // A pending seat permission request must never start it.
    if(result?.seated===true&&
       result.pending!==true&&
       user&&String(result.user_id)===user&&
       Number(result.seat_number)===number&&
       Number.isInteger(number)&&number>0&&
       window.__erisRoomPermissions){

      seatMutationRevision++;

      window.__erisRoomPermissions.current_user_seat=number;

      // Existing RTC and SFU authorization remains mandatory.
      window.ErisRoomRTC?.syncSeatMicrophone?.();
    }

    try{
      await refreshRoom({fresh:true});
    }catch(error){
      console.warn(
        '[LidyaChat] Koltuk yenileme hatasi',error
      );
    }

    return result;
  }

  window.ErisRoomUI={
    refresh:refreshRoom,
    joinSeatFast
  };
  window.openRoom=openRoom;
  window.closeRealRoom=closeRealRoom;

  async function offerReturnToRoom(){
    if(document.visibilityState!=='visible'||window.ErisCurrentRoomId||document.getElementById('eris-room-return'))return;
    let previous;try{previous=JSON.parse(localStorage.getItem('eris_last_room')||'null')}catch{return}
    if(!previous?.id||!window.ErisPlatform?.getAccessToken?.())return;
    try{const me=await window.ErisPlatform.getMe();if(previous.user_id&&String(me.id)!==String(previous.user_id))return}catch{return}
    let room;try{room=await window.ErisRoom?.get?.(previous.id)}catch{localStorage.removeItem('eris_last_room');return}
    if(!room||room.is_active===false){localStorage.removeItem('eris_last_room');return}
    const overlay=document.createElement('div');overlay.id='eris-room-return';overlay.style.cssText="position:fixed;inset:0;z-index:21050;display:grid;place-items:center;padding:18px;background:var(--ui-overlay);backdrop-filter:blur(8px)";
    const card=document.createElement('section');card.style.cssText="width:min(380px,100%);padding:22px;border:1px solid var(--ui-line);border-radius:22px;background:var(--ui-panel);color:var(--ui-ink);text-align:center;box-shadow:0 20px 60px var(--ui-shadow)";
    const heading=document.createElement('h3');roomSeatText(heading,'Odaya geri dön');const desc=document.createElement('p');roomSeatText(
      desc,
      'En son {0} odasındaydın. Geri dönmek ister misin?',
      [room.name||previous.name]
    );desc.style.cssText="font-size:13px;line-height:1.5;color:var(--ui-ink)";
    const actions=document.createElement('div');actions.style.cssText='display:flex;gap:10px';const accept=document.createElement('button'),reject=document.createElement('button');roomSeatText(accept,'Kabul et');
    roomSeatText(reject,'Reddet');for(const button of [accept,reject])button.style.cssText="flex:1;padding:12px;border:1px solid var(--ui-line);border-radius:13px;color:var(--ui-ink);background:var(--ui-button)";reject.style.background="var(--ui-raised)";actions.append(accept,reject);card.append(heading,desc,actions);overlay.append(card);document.body.append(overlay);
    reject.onclick=()=>{overlay.remove();localStorage.removeItem('eris_last_room')};
    accept.onclick=()=>{overlay.remove();localStorage.removeItem('eris_last_room');openRoom(previous.id,room.name||previous.name)};
  }

  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible'){
      setTimeout(offerReturnToRoom,350);
    }
  });

  window.addEventListener('erischat:auth',event=>{
    if(event.detail?.state==='ready'||event.detail?.state==='logged_out')loadRooms();
    if(event.detail?.state==='ready')setTimeout(offerReturnToRoom,550);
  });

  window.addEventListener('pagehide',()=>{
    const id=window.ErisCurrentRoomId||window.currentRoomId;
    if(id&&document.getElementById('erisRoomSurface')?.classList.contains('show')){
      localStorage.setItem('eris_last_room',JSON.stringify({id,name:document.getElementById('erisLiveTitle')?.textContent||'Oda',user_id:window.__erisCurrentRoomUserId||window.ErisCurrentUserId||null}));
      fetch(`${API}/rooms/${encodeURIComponent(id)}/leave`,{method:'POST',headers:{...headers(),'Content-Type':'application/json'},body:'{}',keepalive:true}).catch(()=>{});
    }
  });

  setTimeout(offerReturnToRoom,1200);

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',loadRooms,{once:true}); else loadRooms();
})();

