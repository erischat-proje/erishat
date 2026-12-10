(() => {
  'use strict';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
  const surface = () => document.getElementById('erisRoomSurface');
  const roomId = () => String(window.ErisCurrentRoomId || window.currentRoomId || '');
  const userId = () => String(window.ErisCurrentUserId || localStorage.getItem('eris_user_id') || '');
  const roomApi = () => window.ErisRoom || {};

  const LEVEL_REWARDS = {
    1:'Temel oda • 12 koltuk',
    2:'Yeni oda rozetleri ve görsel ayrıcalıklar',
    3:'Yeni oda görseli / emoji ayrıcalıkları',
    4:'Yeni oda görsel ayrıcalıkları',
    5:'16 koltuk kapasitesi açılır',
    6:'Yeni oda görsel ve sosyal ayrıcalıkları',
    7:'Oda kapasitesi ve moderatör sınırı artar',
    8:'Özel oda görseli ve sahip ayrıcalıkları'
  };

  function css(){
    if(document.getElementById('eris-room-clean-css')) return;
    const s=document.createElement('style');
    s.id='eris-room-clean-css';
    s.textContent=[
      '#erisRoomSurface{--room-accent:var(--pink,#ff4fa3);--room-secondary:var(--violet,#8a5cff);--room-gold:var(--gold,#e4b85d)}',
      '#erisRoomSurface .eris-room-wall{background-position:center!important;background-size:cover!important;filter:saturate(1.05) contrast(1.02)}',
      "#erisRoomSurface .eris-room-top{height:76px!important;min-height:76px!important;padding:9px 10px!important;background:linear-gradient(180deg,color-mix(in srgb, var(--ui-panel) 78%, transparent),color-mix(in srgb, var(--ui-panel) 8%, transparent))!important;border:0!important;z-index:80!important}",
      "#erisRoomSurface .eris-room-top .room-action.back{width:38px!important;height:38px!important;font-size:27px!important;background:color-mix(in srgb, var(--ui-panel) 8%, transparent)!important;flex:none!important}",
      '#erisRoomSurface .eris-room-title{flex:0 1 42%!important;min-width:0!important;padding:2px 3px!important;cursor:pointer!important}',
      '#erisRoomSurface .eris-room-title b{font-size:14px!important;line-height:17px!important;font-weight:900!important}',
      "#erisRoomSurface .eris-room-title small{font-size:8px!important;margin-top:2px!important;color:var(--ui-muted)!important}",
      "#erisRoomSurface .room-v3-top-btn{width:38px!important;height:38px!important;border-radius:12px!important;border:1px solid var(--ui-line)!important;background:color-mix(in srgb, var(--ui-panel) 9%, transparent)!important;color:var(--ui-ink)!important;box-shadow:none!important;flex:none!important}",
      "#erisRoomSurface #erisRoomLevel{position:absolute;left:50%;top:10px;transform:translateX(-50%);min-width:92px;height:38px;padding:0 11px;border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 76%, transparent);border:1px solid var(--ui-line);color:var(--ui-ink);display:grid;place-items:center;line-height:1.05;box-shadow:0 8px 24px var(--ui-shadow)}",
      "#erisRoomSurface #erisRoomLevel b{font-size:10px;display:block}#erisRoomSurface #erisRoomLevel small{font-size:7px;color:var(--ui-muted);display:block;margin-top:2px}",
      "#erisRoomSurface #erisRoomMoreTop{margin-left:auto}#erisRoomSurface #erisRoomLeaveTop{background:color-mix(in srgb, var(--ui-danger-bg) 13%, transparent)!important;border-color:var(--ui-line)!important}",
      '#erisRoomSurface .eris-room-rank,#erisRoomSurface .erc-side-rail{display:none!important}',
      '#erisRoomSurface .eris-room-stage{top:82px!important;bottom:196px!important}',
      '#erisRoomSurface .eris-room-chat{height:196px!important;z-index:55!important}',
      '#erisRoomSurface .eris-room-compose{display:flex!important;align-items:center!important;gap:6px!important;padding:7px 10px 11px!important;max-width:760px!important;margin:0 auto!important}',
      '#erisRoomSurface .eris-room-compose input{height:40px!important;padding:0 14px!important;border-radius:20px!important;font-size:10px!important}',
      "#erisRoomSurface .room-v3-gift{width:40px!important;height:40px!important;padding:0!important;flex:none!important;display:grid!important;place-items:center!important;border-radius:50%!important;border:1px solid var(--ui-line)!important;background:color-mix(in srgb, var(--ui-panel) 9%, transparent)!important;color:var(--ui-ink)!important;font-size:17px!important}",
      "#erisRoomSurface .eris-room-compose #erisLiveSend{min-width:66px!important;height:40px!important;padding:0 14px!important;border-radius:20px!important;font-size:10px!important;background:linear-gradient(135deg,var(--ui-primary),var(--ui-danger-bg))!important}",
      '#erisRoomSurface .eris-room-tools{right:10px!important;bottom:202px!important;z-index:70!important;display:flex!important;gap:6px!important}',
      "#erisRoomSurface .eris-room-tools button{width:40px!important;height:40px!important;border-radius:50%!important;background:color-mix(in srgb, var(--ui-raised) 66%, transparent)!important;border:1px solid var(--ui-line)!important}",
      '#erisRoomSurface .eris-room-tools #erisRoomMic{font-size:0!important}#erisRoomSurface .eris-room-tools #erisRoomMic:after{content:"🎙️";font-size:16px!important}',
      "#erisRoomSurface .room-v3-panel{position:absolute;inset:0;z-index:140;display:none;place-items:center;padding:max(14px,env(safe-area-inset-top)) 12px max(14px,env(safe-area-inset-bottom));box-sizing:border-box;background:color-mix(in srgb, var(--ui-panel) 68%, transparent);backdrop-filter:blur(7px)}",
      "#erisRoomSurface .room-v3-panel.show{display:grid}#erisRoomSurface .room-v3-dialog{width:min(560px,100%);height:min(760px,90dvh);max-height:calc(100dvh - 28px);display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--ui-line);border-radius:24px;background:linear-gradient(155deg,var(--ui-panel),var(--ui-panel));box-shadow:0 24px 80px var(--ui-shadow);color:var(--ui-ink)}",
      "#erisRoomSurface .room-v3-head{min-height:60px;display:flex;align-items:center;gap:12px;padding:0 18px;border-bottom:1px solid var(--ui-line)}#erisRoomSurface .room-v3-head strong{font-size:17px;letter-spacing:-.2px;flex:1}#erisRoomSurface .room-v3-close{width:40px;height:40px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 7%, transparent);color:var(--ui-ink);font-size:21px}",
      "#erisRoomSurface .room-v3-body{padding:16px;overflow:auto;flex:1;overscroll-behavior:contain}#erisRoomSurface .room-v3-tabs{display:flex;gap:7px;padding:11px 14px;border-bottom:1px solid var(--ui-line);overflow:auto;scrollbar-width:none}#erisRoomSurface .room-v3-tabs::-webkit-scrollbar{display:none}#erisRoomSurface .room-v3-tab{white-space:nowrap;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 5%, transparent);color:var(--ui-ink);border-radius:12px;padding:10px 14px;font-size:12px}.room-v3-tab.active{color:var(--ui-ink);background:color-mix(in srgb, var(--ui-button) 20%, transparent);border-color:var(--ui-line);box-shadow:inset 0 -2px var(--ui-shadow)}",
      "#erisRoomSurface .room-v3-card{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 4%, transparent);border-radius:15px;padding:14px;margin-bottom:9px}.room-v3-card b{font-size:14px}.room-v3-card small{display:block;color:var(--ui-muted);font-size:12px;margin-top:5px;line-height:1.5}",
      "#erisRoomSurface .room-v3-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.room-v3-btn{min-height:44px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 6%, transparent);color:var(--ui-ink);border-radius:12px;padding:9px 12px;font-size:12px;font-weight:600}.room-v3-btn.primary{background:var(--ui-primary);border-color:var(--ui-line)}",
      "#erisRoomSurface .room-v3-input{width:100%;box-sizing:border-box;min-height:46px;padding:0 13px;border-radius:12px;border:1px solid var(--ui-line);background:var(--ui-panel);color:var(--ui-ink);outline:none;font:inherit;font-size:14px}.room-v3-input:focus{border-color:var(--ui-line);box-shadow:0 0 0 3px var(--ui-shadow)}.room-v3-save{margin-top:10px;width:100%;min-height:46px;border:0;border-radius:12px;background:var(--ui-primary);color:var(--ui-primary-ink);font-weight:700;font-size:14px}",
      "#erisRoomSurface .room-v3-note{font-size:12px;color:var(--ui-muted);line-height:1.5;margin-top:9px}.room-v3-progress{height:8px;border-radius:99px;background:color-mix(in srgb, var(--ui-panel) 9%, transparent);overflow:hidden;margin-top:12px}.room-v3-progress i{display:block;height:100%;background:linear-gradient(90deg,var(--ui-button),var(--ui-button));border-radius:99px}",
      "#erisRoomSurface .room-v3-level{border:1px solid var(--ui-line);background:var(--ui-panel);border-radius:15px;padding:14px;margin-bottom:9px}.room-v3-level.current{border-color:var(--ui-line);background:linear-gradient(145deg,color-mix(in srgb, var(--ui-button) 12%, transparent),color-mix(in srgb, var(--ui-panel) 4%, transparent))}.room-v3-levelline{display:flex;align-items:center;gap:12px}.room-v3-levelnum{width:38px;height:38px;flex:none;border-radius:12px;display:grid;place-items:center;background:color-mix(in srgb, var(--ui-panel) 8%, transparent);font-weight:750;font-size:14px}.room-v3-levelmain{flex:1;min-width:0}.room-v3-levelmain b{display:block;font-size:14px}.room-v3-levelmain small{display:block;color:var(--ui-muted);font-size:11px;margin-top:4px}.room-v3-levelstate{font-size:14px;color:var(--ui-gold)}.room-v3-summary{padding:16px;border:1px solid var(--ui-line);border-radius:16px;background:var(--ui-raised);margin-bottom:12px}.room-v3-summary-top{display:flex;align-items:center;justify-content:space-between;gap:12px}.room-v3-summary-title{font-size:15px;font-weight:700}.room-v3-summary-meta{color:var(--ui-muted);font-size:12px;margin-top:5px}.room-v3-summary .room-v3-progress{margin-top:14px}",
      '@media(max-width:520px){#erisRoomSurface .eris-room-title{max-width:38%!important}#erisRoomSurface #erisRoomLevel{min-width:84px!important;padding:0 9px!important}#erisRoomSurface .room-v3-dialog{width:100%;height:min(780px,88dvh);max-height:calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 20px);border-radius:21px}#erisRoomSurface .room-v3-body{padding:13px}#erisRoomSurface .room-v3-head{min-height:58px;padding:0 14px}}'
    ].join('');
    document.head.appendChild(s);
  }

  function panel(s){
    let p=s.querySelector('.room-v3-panel');
    if(p) return p;
    p=document.createElement('aside');p.className='room-v3-panel';p.setAttribute('role','dialog');p.setAttribute('aria-modal','true');p.setAttribute('aria-label',window.LidyaI18n?.t("Oda bilgileri ve araçları")??"Oda bilgileri ve araçları");window.LidyaI18n?.bindText(p,"Oda bilgileri ve araçları",[],'aria-label');
    p.innerHTML='<div class="room-v3-dialog"><div class="room-v3-eyebrow">LİDYACHAT • ODA MERKEZİ</div><div class="room-v3-head"><button type="button" class="room-v3-back" aria-label="Oda merkezine dön" title="Oda merkezine dön" data-l10n-title="Oda merkezine dön">‹</button><strong id="roomV3Title">Oda</strong><button class="room-v3-close" aria-label="Kapat" title="Kapat" data-l10n-title="Kapat">×</button></div><div class="room-v3-tabs" role="tablist"><button class="room-v3-tab active" data-tab="info">Oda</button><button class="room-v3-tab" data-tab="users">Kullanıcılar</button><button class="room-v3-tab" data-tab="gifts">Hediyeler</button><button class="room-v3-tab" data-tab="music">Müzik</button><button class="room-v3-tab" data-tab="staff" data-staff-tab="1">Yetkililer</button><button class="room-v3-tab" data-tab="guests" data-staff-tab="1">Misafirler</button><button class="room-v3-tab" data-tab="bans" data-staff-tab="1">Atılanlar</button><button class="room-v3-tab" data-tab="mutes" data-staff-tab="1">Chatte susturulanlar</button><button class="room-v3-tab" data-tab="moderators" data-owner-tab="1">Moderatörler</button><button class="room-v3-tab" data-tab="promote" data-owner-tab="1">Moderatör yap</button><button class="room-v3-tab" data-tab="settings" data-management-tab="1">Ayarlar</button></div><div class="room-v3-body" id="roomV3Body"></div></div>';
    p.setAttribute(
      'data-l10n-aria-label',
      'Oda bilgileri ve araçları'
    );

    for(const node of p.querySelectorAll(
      '.room-v3-eyebrow,#roomV3Title,.room-v3-tab'
    )){
      node.setAttribute(
        'data-l10n',node.textContent
      );
    }

    for(const node of p.querySelectorAll(
      '[aria-label]'
    )){
      node.setAttribute(
        'data-l10n-aria-label',
        node.getAttribute('aria-label')
      );
    }

    window.LidyaI18n?.apply(p);
    s.appendChild(p);
    p.querySelector('.room-v3-close').onclick=()=>p.classList.remove('show');
    p.querySelector('.room-v3-back').onclick=()=>window.ErisRoomCenterMenu?.();
    p.addEventListener('click',event=>{if(event.target===p)p.classList.remove('show')});
    const settingsTab=p.querySelector('[data-management-tab]'); if(settingsTab){const r=window.__erisRoomPermissions||{}; settingsTab.style.display=(r.is_owner||r.is_moderator||r.can_manage)?'':'none';}
    p.querySelectorAll('.room-v3-tab').forEach(b=>b.onclick=()=>openMenu(b.dataset.tab));
    return p;
  }

  function top(s){
    const h=s.querySelector('.eris-room-top');if(!h)return;
    if(!h.querySelector('#erisRoomLevel')){const b=document.createElement('button');b.id='erisRoomLevel';b.type='button';b.innerHTML='<b>Seviye 1</b><small>ilerleme</small>';b.onclick=openLevels;h.appendChild(b)}
    if(!h.querySelector('#erisRoomMoreTop')){const r=window.__erisRoomPermissions||{};const can=!!(r.is_owner||r.is_moderator||r.can_manage);if(can){const b=document.createElement('button');b.id='erisRoomMoreTop';b.type='button';b.className='room-v3-top-btn';b.textContent='•••';b.title=window.LidyaI18n?.t("Oda menüsü")??"Oda menüsü";window.LidyaI18n?.bindText(b,"Oda menüsü",[],'title');b.onclick=()=>window.ErisRoomCenterMenu?.();h.appendChild(b)}}
    if(!h.querySelector('#erisRoomLeaveTop')){const b=document.createElement('button');b.id='erisRoomLeaveTop';b.type='button';b.className='room-v3-top-btn';b.textContent='↪';b.title=window.LidyaI18n?.t("Odadan çık")??"Odadan çık";window.LidyaI18n?.bindText(b,"Odadan çık",[],'title');b.onclick=()=>window.closeRealRoom?.();h.appendChild(b)}
    
  }

  window.addEventListener('erischat:room-opened',()=>setTimeout(syncManagementUI,0));

  function gift(s){
    const c=s.querySelector('.eris-room-compose');if(!c||c.querySelector('#erisRoomGiftInline'))return;
    const b=document.createElement('button');b.id='erisRoomGiftInline';b.type='button';b.className='room-v3-gift';b.textContent='🎁';b.title=window.LidyaI18n?.t("Hediye gönder")??"Hediye gönder";window.LidyaI18n?.bindText(b,"Hediye gönder",[],'title');b.onclick=()=>window.openRoomGift?.(roomId());c.insertBefore(b,c.querySelector('#erisLiveSend')||null);
  }

  function syncManagementUI(){
    const s=surface(); if(!s)return;
    const r=window.__erisRoomPermissions||{}; const can=!!(r.is_owner||r.is_moderator||r.can_manage);
    const p=s.querySelector('.room-v3-panel'); const tab=p?.querySelector('[data-management-tab]'); if(tab)tab.style.display=can?'':'none';
    const h=s.querySelector('.eris-room-top'); if(!h)return;
    let b=h.querySelector('#erisRoomMoreTop');
    if(can && !b){b=document.createElement('button');b.id='erisRoomMoreTop';b.type='button';b.className='room-v3-top-btn';b.textContent='•••';b.title=window.LidyaI18n?.t("Oda menüsü")??"Oda menüsü";window.LidyaI18n?.bindText(b,"Oda menüsü",[],'title');b.onclick=()=>window.ErisRoomCenterMenu?.();h.appendChild(b)}
    if(b){b.style.display='';b.setAttribute('aria-hidden','false');}
  }

  async function getRoom(){const id=roomId();if(!id)return{};try{return await roomApi().get?.(id)||{}}catch(e){return{}}}
  function isOwner(r){if(r?.is_owner===true)return true;const me=userId();return !!me&&[r?.owner_id,r?.owner?.id,r?.created_by,r?.creator_id].filter(Boolean).some(x=>String(x)===me)}

  const roomNameTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomNameText(node,key){
    if(!node)return;
    node.setAttribute('data-l10n',key);
    node.textContent=roomNameTr(key);
  }

  async function openName(){
    const revision=++roomMenuRevision;
    stopOnlineUsers(true);

    const id=roomId(),uid=userId();
    const token=window.ErisPlatform?.getAccessToken?.();

    const valid=()=>
      revision===roomMenuRevision&&
      id===roomId()&&uid===userId()&&
      token===window.ErisPlatform?.getAccessToken?.();

    if(!id)return;

    const r=await getRoom();

    if(!valid())return;

    if(!isOwner(r)){
      window.toast?.(roomNameTr(
        'Oda adını yalnızca oda sahibi değiştirebilir.'
      ));
      return;
    }

    const host=surface();

    if(!host||!host.classList.contains('show'))
      return;

    const name=r?.name||
      document.getElementById('erisLiveTitle')
        ?.textContent||'';

    const p=panel(host);
    p.classList.add('show');

    p.querySelector('.room-v3-tabs')
      .style.display='none';

    p.querySelectorAll('.room-v3-tab')
      .forEach(x=>x.classList.remove('active'));

    roomNameText(
      p.querySelector('#roomV3Title'),'Oda adı'
    );

    const body=p.querySelector('#roomV3Body');

    body.innerHTML=
      '<input id="roomV3Name" dir="auto" class="room-v3-input" placeholder="Oda adı" data-l10n-placeholder="Oda adı">'
      +'<button class="room-v3-save" id="roomV3NameSave" data-l10n="Kaydet">Kaydet</button>'
      +'<div class="room-v3-note" data-l10n="Oda adı sadece oda sahibi tarafından değiştirilebilir.">Oda adı sadece oda sahibi tarafından değiştirilebilir.</div>'
      +'<div data-room-name-status class="room-v3-note" role="status" aria-live="polite"></div>';

    const input=body.querySelector('#roomV3Name');
    const save=body.querySelector('#roomV3NameSave');
    const status=body.querySelector(
      '[data-room-name-status]'
    );

    input.value=name;

    window.LidyaI18n?.apply(p);

    let saving=false;

    const active=()=>valid()&&save.isConnected&&
      p.classList.contains('show')&&
      host.classList.contains('show');

    save.onclick=async()=>{
      if(saving||!active())return;

      const next=input.value.trim();

      if(!next||Array.from(next).length>256){
        roomNameText(
          status,'Oda adı 1–40 karakter olmalı.'
        );
        return;
      }

      saving=true;
      save.disabled=true;

      roomNameText(
        status,'Oda adı kaydediliyor…'
      );

      try{
        const result=await roomApi().rename(id,next);

        if(result?.error||result?.detail)
          throw Error(
            result.error||result.detail
          );

        if(!active())return;

        const title=document.getElementById(
          'erisLiveTitle'
        );

        if(title)
          title.textContent=
            typeof result?.name==='string'
              ?result.name:next;

        window.LidyaRoomUnicode?.mark(title);

        p.classList.remove('show');

        window.toast?.(roomNameTr(
          'Oda adı değiştirildi.'
        ));

        try{
          await window.ErisRoomUI?.refresh?.();
        }catch{}

      }catch(error){
        if(active())roomNameText(
          status,
          error?.message||'Oda adı değiştirilemedi.'
        );
      }finally{
        saving=false;
        save.disabled=false;
      }
    };
  }

  const roomLevelTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomLevelText(
    node,key,args=[],attr='textContent'
  ){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(
        node,key,args,attr
      );
      return;
    }

    const value=roomLevelTr(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>{
        const arg=args[Number(i)];
        return String(
          (typeof arg==='function'
            ?arg():arg)??''
        );
      }
    );

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  const roomLevelNumber=value=>()=>
    Number(value).toLocaleString(
      window.LidyaI18n?.language()==='az'
        ?'az-AZ':'tr-TR'
    );

  const seatsForLevel=level=>Number(level)>=5?16:12;
  function levelRows(r,level){const raw=Array.isArray(r?.level_rewards)?r.level_rewards:[];if(raw.length)return raw;return Array.from({length:8},(_,i)=>{const n=i+1;return{level:n,threshold:Number((r?.level_thresholds||[])[i]||0),reward:LEVEL_REWARDS[n]||('Oda ayrıcalıkları • '+seatsForLevel(n)+' koltuk')}})}
  async function openLevels(){
    roomMenuRevision++;
    stopOnlineUsers(true);
    const r=await getRoom(),level=Math.max(1,Number(r?.level||1)),cap=Number(r?.seat_count||seatsForLevel(level));
    const progress=Math.max(0,Number(r?.level_progress??r?.progress??0)),next=Math.max(0,Number(r?.next_level_threshold??r?.next_level_cost??0)),pct=next?Math.min(100,Math.max(0,progress/next*100)):0;
    const levelItems=levelRows(r,level);
    const rows=levelItems.map(item=>{
      const n=Math.max(1,Number(item.level||1)),cur=n===level,done=n<level,need=Number(item.threshold||item.required||0),reward=String(item.reward||item.rewards||'Oda ayrıcalıkları');
      const state=done?'Tamamlandı':cur?'Mevcut seviye':'Kilitli';
      return '<div class="room-v3-level '+(cur?'current':'')+'"><div class="room-v3-levelline"><div class="room-v3-levelnum">'+n+'</div><div class="room-v3-levelmain"><b>Seviye '+n+'</b><small>'+(need?need.toLocaleString('tr-TR')+' Lidya eşiği':state)+'</small></div><span class="room-v3-levelstate" aria-label="'+state+'">'+(done?'✓':cur?'●':'🔒')+'</span></div><div class="room-v3-note">'+esc(reward)+'</div></div>';
    }).join('');
    const progressBlock=next?'<div class="room-v3-progress"><i style="width:'+pct+'%"></i></div><div class="room-v3-summary-meta">'+progress.toLocaleString('tr-TR')+' / '+next.toLocaleString('tr-TR')+' Lidya • sonraki seviyeye '+Math.max(0,next-progress).toLocaleString('tr-TR')+' kaldı</div>':'<div class="room-v3-summary-meta">Seviye ilerleme bilgisi sunucuda henüz tanımlı değil.</div>';
    const p=panel(surface());p.classList.add('show');p.querySelector('.room-v3-tabs').style.display='none';p.querySelectorAll('.room-v3-tab').forEach(x=>x.classList.remove('active'));p.querySelector('#roomV3Title')
      .removeAttribute('data-l10n');
    roomNameText(
      p.querySelector('#roomV3Title'),
      'Oda gelişimi'
    );
    p.querySelector('#roomV3Body').innerHTML='<div class="room-v3-summary"><div class="room-v3-summary-top"><div><div class="room-v3-summary-title">Seviye '+level+'</div><div class="room-v3-summary-meta">'+cap+' koltuk • '+Number(r?.member_count||r?.members_count||0)+' katılımcı</div></div><span class="room-v3-levelnum">'+level+'</span></div>'+progressBlock+'</div><div class="room-v3-note" style="margin:0 0 10px">Seviye ödülleri ve açılacak oda özellikleri</div>'+rows+ ((r.is_owner||r.is_moderator)?'<div class="room-v3-card"><b>🪑 Koltuk düzeni</b><small>Oda seviyene göre açılan düzeni seç.</small><div class="room-v3-grid" style="margin-top:10px">'+[12,16].map(n=>'<button class="room-v3-btn" data-seat-count="'+n+'" '+(n>seatsForLevel(level)?'disabled title="Seviye '+5+' gerekli"':'')+'>'+(n>seatsForLevel(level)?'🔒 ':'')+n+' koltuk'+(cap===n?' ✓':'')+'</button>').join('')+'</div></div>':'');
    const levelBody=p.querySelector('#roomV3Body');

    roomLevelText(
      levelBody.querySelector('.room-v3-summary-title'),
      'Seviye {0}',[level]
    );

    const summary=levelBody.querySelectorAll(
      '.room-v3-summary-meta'
    );

    roomLevelText(
      summary[0],
      '{0} koltuk • {1} katılımcı',
      [
        cap,
        Number(r?.member_count||r?.members_count||0)
      ]
    );

    if(next){
      roomLevelText(
        summary[1],
        '{0} / {1} Lidya • sonraki seviyeye {2} kaldı',
        [
          roomLevelNumber(progress),
          roomLevelNumber(next),
          roomLevelNumber(Math.max(0,next-progress))
        ]
      );
    }else{
      roomLevelText(
        summary[1],
        'Seviye ilerleme bilgisi sunucuda henüz tanımlı değil.'
      );
    }

    levelBody.querySelectorAll('.room-v3-level')
      .forEach((row,index)=>{
        const item=levelItems[index];
        const n=Math.max(1,Number(item.level||1));

        const need=Number(
          item.threshold||item.required||0
        );

        const state=n<level?'Tamamlandı':
          n===level?'Mevcut seviye':'Kilitli';

        roomLevelText(
          row.querySelector('.room-v3-levelmain b'),
          'Seviye {0}',[n]
        );

        roomLevelText(
          row.querySelector('.room-v3-levelmain small'),
          need?'{0} Lidya eşiği':state,
          need?[roomLevelNumber(need)]:[]
        );

        roomLevelText(
          row.querySelector('.room-v3-levelstate'),
          state,[],'aria-label'
        );

        const reward=String(
          item.reward||item.rewards||'Oda ayrıcalıkları'
        );

        const fallback=reward.match(
          /^Oda ayrıcalıkları • ([0-9]+) koltuk$/
        );

        roomLevelText(
          row.querySelector('.room-v3-note'),
          fallback?'Oda ayrıcalıkları • {0} koltuk':reward,
          fallback?[fallback[1]]:[]
        );
      });

    for(const node of levelBody.querySelectorAll(
      ':scope > .room-v3-note,'
      +':scope > .room-v3-card b,'
      +':scope > .room-v3-card small'
    )){
      roomLevelText(node,node.textContent);
    }

    for(const button of p.querySelectorAll(
      '[data-seat-count]'
    )){
      const n=Number(button.dataset.seatCount);

      roomLevelText(
        button,
        '{0}{1} koltuk{2}',
        [
          n>seatsForLevel(level)?'🔒 ':'',
          n,
          cap===n?' ✓':''
        ]
      );

      if(n>seatsForLevel(level))
        roomLevelText(
          button,'Seviye {0} gerekli',[5],'title'
        );
    }

    p.querySelectorAll('[data-seat-count]').forEach(button=>button.onclick=async()=>{button.disabled=true;try{await roomApi().setCapacity(r.id,Number(button.dataset.seatCount));await window.openRoom?.(r.id,r.name||'Oda');await openLevels()}catch(e){button.disabled=false;window.toast?.(roomLevelTr(e.message||'Koltuk düzeni değiştirilemedi'))}});
    if(r.is_owner||r.is_moderator){
      const levelBody=p.querySelector('#roomV3Body');
      levelBody.insertAdjacentHTML('beforeend',
        '<div class="room-v3-card room-v3-control-card">'+
          '<div class="room-v3-control-head"><span class="room-v3-control-icon">✋</span><div><b>Koltuk İzni</b><small>Oturma taleplerini ve koltuk davetlerini yönet.</small></div></div>'+
          '<button type="button" class="room-v3-btn room-v3-action '+(r.seat_permission?'active':'')+'" data-level-seat-permission>'+
            (r.seat_permission?'✓ Koltuk İzni Aktif':'Koltuk İznini Yönet')+
          '</button>'+
        '</div>'+
        '<div class="room-v3-card room-v3-control-card">'+
          '<div class="room-v3-control-head"><span class="room-v3-control-icon">💬</span><div><b>Oda Chat’i</b><small>'+(r.chat_enabled===false?'Chat şu anda kapalı.':'Katılımcılar mesaj gönderebilir.')+'</small></div></div>'+
          '<button type="button" class="room-v3-btn room-v3-action '+(r.chat_enabled===false?'':'active')+'" data-level-chat>'+
            (r.chat_enabled===false?'Chat’i Aç':'Chat’i Kapat')+
          '</button>'+
        '</div>'+
        '<div class="room-v3-card room-v3-control-card">'+
          '<div class="room-v3-control-head"><span class="room-v3-control-icon">🔐</span><div><b>Oda Kilidi</b><small>'+(r.locked?'Oda 4 haneli şifreyle korunuyor.':'Odaya giriş şu anda açık.')+'</small></div></div>'+
          '<div class="room-v3-grid room-v3-control-grid">'+
            '<button type="button" class="room-v3-btn '+(r.locked?'active':'')+'" data-level-lock>'+(r.locked?'🔓 Kilidi Aç':'🔒 Şifreyle Kilitle')+'</button>'+
            '<button type="button" class="room-v3-btn" data-level-password '+(r.locked?'':'disabled')+'>🔑 Şifreyi Değiştir</button>'+
            (r.password_set?'<button type="button" class="room-v3-btn danger" data-level-clear>Şifreyi Kaldır</button>':'')+
          '</div>'+
        '</div>'
      );
      for(const node of levelBody.querySelectorAll(
        '.room-v3-control-card b,'
        +'.room-v3-control-card small,'
        +'.room-v3-control-card button'
      )){
        roomLevelText(node,node.textContent);
      }

      window.LidyaRoomFirePrice?.mount(levelBody,r);
      levelBody.querySelector('[data-level-seat-permission]').onclick=()=>window.ErisSeatPermissions?.openSettings?.();
      levelBody.querySelector('[data-level-chat]').onclick=async()=>{try{await roomApi().setChat(r.id,r.chat_enabled===false);await openLevels()}catch(e){window.toast?.(roomLevelTr(e.message||'Chat değiştirilemedi'))}};
      levelBody.querySelector('[data-level-lock]').onclick=async()=>{try{if(r.locked)await roomApi().clearPassword(r.id);else{const password=await window.ErisRoomPasswordModal?.('Yeni şifre');if(password===null||!/^\d{4}$/.test(password||''))return;await roomApi().setPassword(r.id,password)}await window.ErisRoomUI?.refresh?.();await openLevels()}catch(e){window.toast?.(roomLevelTr(e.message||'Oda kilidi değiştirilemedi'))}};
      levelBody.querySelector('[data-level-password]').onclick=async()=>{
        try{
          const result=await roomApi().getCurrentPassword(r.id);
          const current=String(result?.password||'');
          if(!/^\d{4}$/.test(current))return window.toast?.(roomLevelTr('Mevcut oda şifresi okunamadı.'));

          const password=await window.ErisRoomPasswordModal?.('Şifreyi Değiştir',current);
          if(password===null)return;
          if(!/^\d{4}$/.test(password))return window.toast?.(roomLevelTr('Oda şifresi 4 rakam olmalı.'));

          await roomApi().setPassword(r.id,password);
          window.toast?.(roomLevelTr('Oda şifresi değiştirildi ✓'));
          await window.ErisRoomUI?.refresh?.();
          await openLevels();
        }catch(e){
          window.toast?.(roomLevelTr(e.message||'Şifre değiştirilemedi.'));
        }
      };
      levelBody.querySelector('[data-level-clear]')?.addEventListener('click',async()=>{try{await roomApi().clearPassword(r.id);await openLevels()}catch(e){window.toast?.(roomLevelTr(e.message||'Şifre kaldırılamadı'))}});
    }

  }

  async function info(body,r){const level=Number(r?.level||1),cap=Number(r?.seat_count||seatsForLevel(level)),members=Number(r?.member_count||r?.members_count||0),publicId=/^\d{12}$/.test(String(r?.public_id||''))?String(r.public_id):'yüklenemedi';body.innerHTML='<div class="room-v3-card"><b>🏠 '+esc(r?.name||document.getElementById('erisLiveTitle')?.textContent||'Oda')+'</b><small>ID: '+publicId+'</small></div><div class="room-v3-card"><b>Seviye '+level+'</b><small>'+members+' kişi • '+cap+' koltuk • '+(r?.locked?'🔒 Kilitli':'🟢 Açık')+'</small></div><button type="button" class="room-v3-btn primary" data-call-followers style="width:100%;margin-top:12px">📣 Takipçilerini çağır</button><small>Takipçilerini 6 saatte bir odana davet edebilirsin.</small>';const cards=body.querySelectorAll('.room-v3-card');

    roomLevelText(
      cards[0].querySelector('small'),
      'ID: {0}',
      [
        ()=>publicId==='yüklenemedi'
          ?roomLevelTr('yüklenemedi')
          :publicId
      ]
    );

    roomLevelText(
      cards[1].querySelector('b'),
      'Seviye {0}',[level]
    );

    roomLevelText(
      cards[1].querySelector('small'),
      '{0} kişi • {1} koltuk • {2}',
      [
        members,cap,
        ()=>roomLevelTr(
          r?.locked?'🔒 Kilitli':'🟢 Açık'
        )
      ]
    );

    roomLevelText(
      body.querySelector('[data-call-followers]'),
      '📣 Takipçilerini çağır'
    );

    roomLevelText(
      body.querySelector(':scope > small'),
      'Takipçilerini 6 saatte bir odana davet edebilirsin.'
    );

    body.querySelector('[data-call-followers]').onclick=async event=>{
    const button=event.currentTarget;
    button.disabled=true;
    try{
      const result=await roomApi().callFollowers(r.id||roomId());
      const message=result.sent
        ?(window.LidyaI18n?.format(
          '{0} takipçine oda daveti gönderildi.',
          [result.sent]
        )??(result.sent+' takipçine oda daveti gönderildi.'))
        :roomLevelTr(
          'Davet gönderilebilecek takipçin bulunamadı.'
        );

      window.toast?.(message);
    }catch(error){
      window.toast?.(roomLevelTr(error.message||'Takipçiler çağrılamadı.'));
    }finally{button.disabled=false}
  }}
  async function reportRoom(body,r){
    body.innerHTML='<form class="room-v3-card" data-room-report>'
      +'<b data-l10n="⚑ Odayı şikâyet et">⚑ Odayı şikâyet et</b><small data-l10n="Şikâyetin destek ekibine iletilir. Kanıt isteğe bağlıdır.">Şikâyetin destek ekibine iletilir. Kanıt isteğe bağlıdır.</small>'
      +'<textarea class="room-v3-input" name="reason" required maxlength="200" placeholder="Şikâyet nedenini yazın (en fazla 200 karakter)" data-l10n-placeholder="Şikâyet nedenini yazın (en fazla 200 karakter)" style="min-height:110px;padding:12px;margin-top:12px;resize:vertical"></textarea>'
      +'<label class="room-v3-note" style="display:block;margin-top:12px"><span data-l10n="En fazla 3 fotoğraf veya 1 video">En fazla 3 fotoğraf veya 1 video</span>'
      +'<input name="evidence" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple style="display:block;width:100%;margin-top:8px"></label>'
      +'<div data-preview style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;margin:12px 0"></div>'
      +'<button class="room-v3-save" type="submit" data-l10n="Desteğe gönder">Desteğe gönder</button>'
      +'<div class="room-v3-note" data-error role="alert"></div></form>';
    const form=body.querySelector('[data-room-report]');
    const fileInput=form.querySelector('[name=evidence]');
    const error=form.querySelector('[data-error]');
    const preview=form.querySelector('[data-preview]');
    window.LidyaI18n?.apply(body);
    let evidence=[];
    const thumbnails=[];
    function drawEvidence(){
      thumbnails.forEach(url=>URL.revokeObjectURL(url));
      thumbnails.length=0;
      preview.replaceChildren();
      if(!evidence.length){
        const empty=document.createElement('small');
        roomLevelText(empty,'Kanıt seçilmedi.');
        preview.append(empty);
      }
      evidence.forEach((file,index)=>{
        const item=document.createElement('div');
        item.style.cssText="position:relative;overflow:hidden;border-radius:14px;border:1px solid var(--ui-line);background:var(--ui-panel);min-height:100px";
        const url=URL.createObjectURL(file);
        thumbnails.push(url);
        const media=document.createElement(file.type.startsWith('video/')?'video':'img');
        media.src=url;
        media.style.cssText='width:100%;height:100px;object-fit:cover;display:block';
        if(media.tagName==='VIDEO'){
          media.muted=true;media.playsInline=true;media.preload='metadata';
          roomLevelText(media,'Video kanıtı',[],'aria-label');
        }else roomLevelText(media,'Fotoğraf kanıtı',[],'alt');
        const remove=document.createElement('button');
        remove.type='button';
        remove.textContent='×';
        roomLevelText(
          remove,
          '{0} kanıtını kaldır',
          [file.name],
          'aria-label'
        );
        remove.style.cssText="position:absolute;right:5px;top:5px;width:30px;height:30px;border:1px solid var(--ui-line);border-radius:50%;background:color-mix(in srgb, var(--ui-panel) 93%, transparent);color:var(--ui-ink);font-size:21px;line-height:1";
        remove.onclick=()=>{evidence.splice(index,1);drawEvidence()};
        const name=document.createElement('small');
        name.textContent=file.name;
        name.style.cssText="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:5px;color:var(--ui-ink)";
        item.append(media,remove,name);
        preview.append(item);
      });
    }
    fileInput.onchange=()=>{
      const next=[...fileInput.files];
      fileInput.value='';
      const combined=[...evidence,...next];
      const videos=combined.filter(file=>file.type.startsWith('video/'));
      if(combined.length>3||(videos.length&&(combined.length!==1||videos.length!==1))){
        roomLevelText(error,'En fazla 3 fotoğraf veya yalnızca 1 video seç.');
        return;
      }
      evidence=combined;
      roomLevelText(error,'');
      drawEvidence();
    };
    drawEvidence();
    form.onsubmit=async event=>{
      event.preventDefault();
      roomLevelText(error,'');
      const files=[...evidence];
      const videos=files.filter(file=>file.type.startsWith('video/'));
      if(files.length>3 || (videos.length && (files.length!==1 || videos.length!==1))){
        roomLevelText(error,'En fazla 3 fotoğraf veya yalnızca 1 video seç.');
        return;
      }
      for(const file of files){
        const video=file.type.startsWith('video/');
        if(video && file.size>8*1024*1024){
          roomLevelText(error,'Video en fazla 8 MB olabilir.');return;
        }
        if(!video && file.size>1_500_000){
          roomLevelText(error,'Her fotoğraf en fazla 1,5 MB olabilir.');return;
        }
      }
      const submit=form.querySelector('[type=submit]');
      submit.disabled=true;
      try{
        const attachments=await Promise.all(files.map(file=>new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result));
          reader.onerror=()=>reject(new Error('Kanıt okunamadı.'));
          reader.readAsDataURL(file);
        })));
        const result=await window.ErisPlatform.api(
          '/rooms/'+encodeURIComponent(r.id||roomId())+'/reports',
          {method:'POST',body:JSON.stringify({reason:form.querySelector('[name=reason]').value.trim(),attachments})}
        );
        window.toast?.(
          window.LidyaI18n?.format(
            'Şikâyet desteğe iletildi. Kayıt #{0}',
            [result.id]
          )??('Şikâyet desteğe iletildi. Kayıt #'+result.id)
        );
        await openMenu('info');
      }catch(err){
        roomLevelText(
          error,
          err.message||'Şikâyet gönderilemedi.'
        );
        submit.disabled=false;
      }
    };
  }

  const roomMemberTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomMemberFormat(key,args=[]){
    return window.LidyaI18n?.format(key,args)
      ??roomMemberTr(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>{
          const arg=args[Number(i)];
          return String(
            (typeof arg==='function'
              ?arg():arg)??''
          );
        }
      );
  }

  function roomMemberText(node,key,args=[]){
    if(!node)return;

    if(window.LidyaI18n?.bindText)
      window.LidyaI18n.bindText(node,key,args);
    else
      node.textContent=roomMemberFormat(key,args);
  }

  // V1413A3: only the fallback is system copy. Never bind a nickname or ID as a key.
  function roomMemberIdentity(node,label){
    if(label!==null&&label!==undefined&&String(label)!==''){
      node.textContent=String(label);
      return;
    }
    const fallback=document.createElement('span');
    roomMemberText(fallback,'Kullanıcı');
    node.append(fallback);
  }

  function roomMemberEmpty(body,key){
    const note=document.createElement('div');
    roomMemberText(note,key);
    body.replaceChildren(note);
  }

  let onlineUsersState=null;
  let roomMenuRevision=0;

  function stopOnlineUsers(clear=false){
    const state=onlineUsersState;
    onlineUsersState=null;
    if(!state)return;
    clearTimeout(state.timer);
    if(clear)state.body.replaceChildren();
  }

  function onlineUsersCurrent(state){
    return onlineUsersState===state &&
      state.room===roomId() &&
      state.user===userId() &&
      state.body.isConnected &&
      surface()?.classList.contains('show') &&
      state.panel?.classList.contains('show') &&
      state.panel.querySelector('[data-tab="users"]')
        ?.classList.contains('active');
  }

  async function users(body,r){
    stopOnlineUsers();

    const state={
      body,
      panel:body.closest('.room-v3-panel'),
      room:String(r.id||roomId()),
      user:userId(),
      timer:null,
      running:false,
      busy:0,
      signature:null,
      pendingSuperKicks:new Map(),
      refresh:null
    };

    onlineUsersState=state;

    const schedule=()=>{
      if(onlineUsersCurrent(state)){
        clearTimeout(state.timer);
        state.timer=setTimeout(refresh,15000);
      }
    };

    async function refresh(){
      if(!onlineUsersCurrent(state))return;
      if(state.running)return;

      clearTimeout(state.timer);

      if(document.hidden||state.busy){
        schedule();
        return;
      }

      state.running=true;

      try{
        const rows=await roomApi().onlineMembers(state.room);

        if(!onlineUsersCurrent(state)||document.hidden||state.busy)return;

        if(!Array.isArray(rows)){
          throw new Error('Gecersiz kullanici listesi');
        }

        let superKickStatus=null;

        try{
          superKickStatus=await roomApi()
            .superKickStatus(state.room);
        }catch{}

        if(!onlineUsersCurrent(state)||document.hidden||state.busy)return;

        const signature=JSON.stringify([rows,superKickStatus]);

        if(signature!==state.signature){
          const top=body.scrollTop;

          renderOnlineUsers(body,r,rows,superKickStatus,state);

          body.scrollTop=top;
          state.signature=signature;
        }

      }catch(error){
        if(onlineUsersCurrent(state)&&!document.hidden&&!state.busy){
          state.signature=null;
          roomMemberEmpty(
            body,
            'Liste alınamadı. Otomatik olarak yeniden denenecek.'
          );
        }

      }finally{
        state.running=false;
        schedule();
      }
    }

    state.refresh=refresh;
    await refresh();
  }

  document.addEventListener('visibilitychange',()=>{
    const state=onlineUsersState;
    if(!document.hidden&&state){
      state.refresh();
    }
  });

  window.addEventListener('erischat:auth',()=>{
    roomMenuRevision++;
    stopOnlineUsers(true);
  });

  window.addEventListener('erischat:room-opened',()=>{
    roomMenuRevision++;
    stopOnlineUsers(true);
  });

  function renderOnlineUsers(body,r,rows,superKickStatus,state){
    const id=state.room;
    const staff=!!(r.is_owner||r.is_moderator);
    const pendingSuperKicks=state.pendingSuperKicks;

    body.replaceChildren();
    const note=document.createElement('p');note.className='room-v3-note';
    roomMemberText(
      note,'{0} çevrimiçi kullanıcı',[rows.length]
    );body.append(note);
    if(!rows.length){const empty=document.createElement('div');empty.className='room-v3-card';roomMemberText(empty,'Odada kullanıcı yok.');body.append(empty);return}
    for(const member of rows){
      const card=document.createElement('div');card.className='room-v3-card';
      const name=document.createElement('b');

      if(member.nickname){
        name.textContent=member.nickname;
      }else{
        const fallback=document.createElement('span');
        roomMemberText(fallback,'Kullanıcı');
        name.append(fallback);
      }

      window.ErisRoleBadges?.bind(name,member);
      window.LidyaNobilityAppearance?.badge(
        name, member.nobility
      );
      const meta=document.createElement('small');
      const roleKey=member.role==='owner'
        ?'👑 Oda sahibi':
        member.role==='moderator'
          ?'🛡️ Moderatör':'Kullanıcı';

      roomMemberText(meta,'{0} · {1}',[
        ()=>roomMemberTr(roleKey),
        ()=>member.seat_number
          ?roomMemberFormat(
            '{0}. koltuk',[member.seat_number]
          )
          :roomMemberTr('koltukta değil')
      ]);
      const buttons=document.createElement('div');buttons.className='room-v3-grid';buttons.style.marginTop='10px';
      const action=(label,run)=>{
        const button=document.createElement('button');
        button.type='button';button.className='room-v3-btn';roomMemberText(button,label);
        button.onclick=async()=>{
          if(!onlineUsersCurrent(state)||button.disabled)return;
          state.busy++;
          button.disabled=true;

          try{
            await run();
          }catch(error){
            if(onlineUsersCurrent(state)){
              window.toast?.(roomMemberTr(error.message||'İşlem yapılamadı.'));
            }
          }finally{
            state.busy--;
            button.disabled=false;
          }
        };
        buttons.append(button);
      };
      if(String(member.user_id)!==String(r.current_user_id)){
        action('👤 Profil',async()=>window.openUserProfile?.(member.user_id));
        action('＋ Takip et',async()=>{
          await window.ErisPlatform.api('/users/'+encodeURIComponent(member.user_id)+'/follow',{method:'POST'});
          window.toast?.(roomMemberTr('Kullanıcı takip edildi.'));
        });
        action('💬 Mesaj gönder',async()=>{
          const conversation=await window.ErisPlatform.createConversation(member.user_id);
          window.__erisActiveDmUserId=member.user_id;
          window.ErisChatDM?.load?.();
          window.ErisChatDM?.open?.(
            conversation?.id||conversation?.conversation_id||conversation?.conversation?.id,
            member.nickname||'Kullanıcı',member.avatar_asset||member.avatar||'',member.user_id
          );
          surface()?.querySelector('.room-v3-panel')?.classList.remove('show');
        });
        if(
          superKickStatus?.allowed===true &&
          member.role==='user' &&
          Number.isInteger(superKickStatus.remaining) &&
          superKickStatus.remaining>0
        ){
          action(
            '👑 Süper At · '+superKickStatus.remaining+'/5',
            async()=>{
              if(String(roomId())!==String(id))return;

              const status=await roomApi().superKickStatus(id);

              if(status?.allowed!==true || status.remaining<=0){
                window.toast?.(roomMemberTr('Süper atma hakkınız bulunmuyor.'));
                if(onlineUsersCurrent(state)) await openMenu('users');
                return;
              }

              if(!window.confirm(
                roomMemberFormat(
                  '{0} süper atma yetkisiyle odadan çıkarılsın mı?',
                  [member.nickname||roomMemberTr('Kullanıcı')]
                )+'\n'+roomMemberFormat(
                  'Kalan hakkınız: {0}/5',
                  [status.remaining]
                )
              ))return;

              if(String(roomId())!==String(id))return;

              if(typeof crypto?.randomUUID!=='function'){
                throw new Error(roomMemberTr('Güvenli işlem kimliği oluşturulamadı.'));
              }

              const target=String(member.user_id);

              let requestId=pendingSuperKicks.get(target);

              if(!requestId){
                requestId=crypto.randomUUID();
                pendingSuperKicks.set(target,requestId);
              }

              const result=await roomApi().superKick(
                id,target,requestId
              );

              if(result?.ok!==true){
                throw new Error(roomMemberTr('İşlem doğrulanamadı.'));
              }

              pendingSuperKicks.delete(target);

              window.toast?.(roomMemberTr('Süper atma işlemi tamamlandı.'));

              if(onlineUsersCurrent(state)) await openMenu('users');
            }
          );

          const premiumButton=buttons.lastElementChild;

          if(premiumButton){
            premiumButton.classList.add('lidya-super-kick-btn');

            roomMemberText(
              premiumButton,
              '👑 Süper At · {0}/5',
              [superKickStatus.remaining]
            );
          }
        }

        if(staff&&(r.is_owner||member.role==='user')){
          action('Odadan at',async()=>{
            if(!window.confirm(roomMemberFormat(
              '{0} odadan atılsın mı?',
              [member.nickname||roomMemberTr('Kullanıcı')]
            )))return;
            await roomApi().ban(id,member.user_id);
            if(onlineUsersCurrent(state)) await openMenu('users');
          });
          action('Chatte sustur',async()=>{
            await roomApi().muteChat(id,member.user_id);
            window.toast?.(roomMemberTr('Kullanıcı chatte susturuldu.'));
          });
        }
      }
      card.append(name,meta,buttons);
      body.append(card);
    }
  }

  async function gifts(body,r){
    const id=r?.id||roomId();
    body.innerHTML='<div class="room-v3-card"><b data-l10n="🎁 Hediye gönder">🎁 Hediye gönder</b><small data-l10n="Alıcı, kategori ve adet seçimi">Alıcı, kategori ve adet seçimi</small><button type="button" class="room-v3-input" id="roomOpenUnifiedGifts" data-l10n="Hediye seçicisini aç">Hediye seçicisini aç</button></div>';
    window.LidyaI18n?.apply(body);
    body.querySelector('#roomOpenUnifiedGifts').onclick=()=>{document.querySelector('.room-v3-panel.show')?.classList.remove('show');window.openRoomGift?.(id)};
    body.querySelector('#roomOpenUnifiedGifts').click();
  }

  async function music(body,r){
    roomMemberEmpty(body,'Müzik paneli açılıyor…');
    surface()?.querySelector('.room-v3-panel')?.classList.remove('show');
    window.ErisChatMusic?.open?.();
  }

  function managementRow(body,label,subtitle,buttonLabel,action,identity){
    const card=document.createElement('div');card.className='room-v3-card';
    const title=document.createElement('b');roomMemberIdentity(title,label);if(identity)window.ErisRoleBadges?.bind(title,identity);
    const detail=document.createElement('small');roomMemberText(detail,subtitle);
    card.append(title,detail);
    if(buttonLabel){
      const button=document.createElement('button');
      button.type='button';button.className='room-v3-btn';
      button.style.marginTop='10px';roomMemberText(button,buttonLabel);
      button.onclick=async()=>{
        button.disabled=true;
        try{await action()}
        catch(error){button.disabled=false;window.toast?.(roomMemberTr(error.message||'İşlem yapılamadı.'))}
      };
      card.append(button);
    }
    body.append(card);
  }
  async function staff(body,r){
    const rows=await roomApi().moderators(r.id);
    body.replaceChildren();
    rows.forEach(row=>managementRow(body,row.nickname,row.role==='owner'?'👑 Oda sahibi':'🛡️ Moderatör',null,null,row));
  }
  async function guests(body,r){
    const rows=(await roomApi().members(r.id)).filter(row=>row.role==='user');
    body.replaceChildren();
    if(!rows.length){roomMemberEmpty(body,'Odada yönetilecek misafir yok.');return}
    for(const row of rows){
      const card=document.createElement('div');card.className='room-v3-card';
      const title=document.createElement('b');roomMemberIdentity(title,row.nickname);window.ErisRoleBadges?.bind(title,row);
      const meta=document.createElement('small');
      roomMemberText(
        meta,
        row.seat_number
          ?'{0}. koltuk':'Koltukta değil',
        row.seat_number?[row.seat_number]:[]
      );
      const actions=document.createElement('div');actions.className='room-v3-grid';actions.style.marginTop='10px';
      for(const [label,run] of [
        ['👤 Profil',()=>window.openUserProfile?.(row.user_id)],
        ['💬 Mesaj',async()=>{
          const conversation=await window.ErisPlatform.createConversation(row.user_id);
          window.__erisActiveDmUserId=row.user_id;
          window.ErisChatDM?.load?.();
          window.ErisChatDM?.open?.(
            conversation?.id||conversation?.conversation_id||conversation?.conversation?.id,
            row.nickname||'Kullanıcı',row.avatar_asset||row.avatar||'',row.user_id
          );
          surface()?.querySelector('.room-v3-panel')?.classList.remove('show');
        }],
        ['Odadan at',()=>roomApi().ban(r.id,row.user_id)],
        ['Chatte sustur',()=>roomApi().muteChat(r.id,row.user_id)]
      ]){
        const button=document.createElement('button');
        button.type='button';button.className='room-v3-btn';roomMemberText(button,label);
        button.onclick=async()=>{
          button.disabled=true;
          try{await run();await openMenu('guests')}
          catch(error){button.disabled=false;window.toast?.(roomMemberTr(error.message||'İşlem yapılamadı.'))}
        };
        actions.append(button);
      }
      card.append(title,meta,actions);body.append(card);
    }
  }
  async function bans(body,r){
    const rows=await roomApi().bans(r.id);body.replaceChildren();
    if(!rows.length){roomMemberEmpty(body,'Odadan atılmış kullanıcı yok.');return}
    rows.forEach(row=>managementRow(body,row.display_name||row.user_id,'Odadan atıldı','× Listeden çıkar',async()=>{
      await roomApi().unban(r.id,row.user_id);await openMenu('bans');
    },row));
  }
  async function mutes(body,r){
    const rows=await roomApi().chatMutes(r.id);body.replaceChildren();
    if(!rows.length){roomMemberEmpty(body,'Chatte susturulan kullanıcı yok.');return}
    rows.forEach(row=>managementRow(body,row.nickname||row.user_id,'Chatte susturuldu','× Susturmayı kaldır',async()=>{
      await roomApi().unmuteChat(r.id,row.user_id);await openMenu('mutes');
    },row));
  }
  async function moderators(body,r){
    const revision=roomMenuRevision;
    const requestedRoom=roomId();
    const access=window.ErisPlatform?.getAccessToken?.();

    const stillOpen=()=>Boolean(
      revision===roomMenuRevision
      &&requestedRoom===roomId()
      &&access===window.ErisPlatform?.getAccessToken?.()
      &&body.isConnected
      &&body.closest('.room-v3-panel.show')
    );

    const rows=(await roomApi().moderators(r.id))
      .filter(row=>row.role==='moderator');

    if(!stillOpen())return;

    body.replaceChildren();

    if(!rows.length){
      roomMemberEmpty(body,'Henüz moderatör yok.');
      return;
    }

    const entries=[];

    for(const row of rows){
      managementRow(
        body,
        row.nickname,
        '🛡️ Moderatör',
        '× Yetkiyi kaldır',
        async()=>{
          if(!stillOpen())return;

          await roomApi().removeModerator(
            r.id,row.user_id
          );

          if(stillOpen()){
            await openMenu('moderators');
          }
        },
        row
      );

      entries.push([
        String(row.user_id),
        body.lastElementChild
      ]);
    }

    if(r.is_owner&&stillOpen()){
      await window.LidyaRoomCharismaMenu
        ?.attachPermissions?.(
          r.id,entries,stillOpen
        );

      if(stillOpen()){
        await window.LidyaRoomVersusPermissions
          ?.attachPermissions?.(
            r.id,entries,stillOpen
          );
      }
    }
  }

  async function promote(body,r){
    const rows=(await roomApi().members(r.id)).filter(row=>row.role==='user');
    body.replaceChildren();
    if(!rows.length){roomMemberEmpty(body,'Moderatör yapılabilecek kullanıcı yok.');return}
    rows.forEach(row=>managementRow(body,row.nickname,'Oda kullanıcısı','＋ Moderatör yap',async()=>{
      await roomApi().addModerator(r.id,row.user_id);await openMenu('promote');
    },row));
  }

  async function settings(body,r){
    const owner=isOwner(r),staff=!!(owner||r?.is_moderator);
    if(!staff){const note=document.createElement('div');

      roomNameText(
        note,
        'Bu bölüme yalnızca oda yetkilileri erişebilir.'
      );

      body.replaceChildren(note);return}
    body.innerHTML='<div class="room-v3-card"><b>⚙️ Oda yönetimi</b><small>Chat, kilit ve koltuk düzeni için oda seviyesine dokun.</small></div>'+(owner?'<div class="room-v3-card"><b>👑 Oda sahibi</b><button class="room-v3-btn" data-rename style="margin-top:10px;width:100%">Oda adını değiştir</button></div>':'');
    for(const node of body.querySelectorAll(
      '.room-v3-card b,'
      +'.room-v3-card small,'
      +'[data-rename]'
    )){
      roomNameText(node,node.textContent);
    }

    body.querySelector('[data-rename]')?.addEventListener('click',openName);
  }

  async function openMenu(tab){
    const revision=++roomMenuRevision;
    stopOnlineUsers(true);
    const requestedRoom=roomId();
    const s=surface();if(!s)return;css();top(s);gift(s);const p=panel(s);p.classList.add('show');
    const r=await getRoom();

    if(revision!==roomMenuRevision||
       requestedRoom!==roomId()||
       !p.classList.contains('show'))return;

    const canManage=!!(r.is_owner||r.is_moderator||r.can_manage);
    const settingsTab=p.querySelector('.room-v3-tab[data-tab="settings"]');
    if(settingsTab) settingsTab.style.display=canManage?'':'none';
    p.querySelectorAll('[data-staff-tab]').forEach(button=>button.style.display=canManage?'':'none');
    p.querySelectorAll('[data-owner-tab]').forEach(button=>button.style.display=r.is_owner?'':'none');
    if(['settings','staff','guests','bans','mutes'].includes(tab)&&!canManage)tab='info';
    if(['moderators','promote'].includes(tab)&&!r.is_owner)tab='info';
    p.querySelector('.room-v3-tabs').style.display='none';
    p.querySelectorAll('.room-v3-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
    p.querySelector('#roomV3Title')
      .removeAttribute('data-l10n');
    roomNameText(
      p.querySelector('#roomV3Title'),
      {info:'Oda bilgisi',users:'Kullanıcılar',gifts:'Hediyeler',music:'Müzik',report:'Şikâyet',staff:'Yetkililer',guests:'Misafirler',bans:'Odadan atılanlar',mutes:'Chatte susturulanlar',moderators:'Moderatörler',promote:'Moderatör yap',settings:'Oda ayarları'}[tab]||'Oda');
    const body=p.querySelector('#roomV3Body');body.innerHTML='<div class="room-v3-note" data-l10n="Yükleniyor…">Yükleniyor…</div>';
    if(tab==='info')await info(body,r);else if(tab==='report')await reportRoom(body,r);else if(tab==='users')await users(body,r);else if(tab==='gifts')await gifts(body,r);else if(tab==='music')await music(body,r);else if(tab==='staff')await staff(body,r);else if(tab==='guests')await guests(body,r);else if(tab==='bans')await bans(body,r);else if(tab==='mutes')await mutes(body,r);else if(tab==='moderators')await moderators(body,r);else if(tab==='promote')await promote(body,r);else await settings(body,r)
  }

  function bind(){
    const s=surface();if(!s)return;css();top(s);gift(s);panel(s);
    const title=s.querySelector('.eris-room-title');if(title&&title.dataset.roomV3!=='1'){title.dataset.roomV3='1';title.onclick=openName}
  }
  const boot=()=>bind();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
  window.addEventListener('erischat:room-opened',()=>setTimeout(bind,0));
  window.ErisRoomCompleteV3={openMenu,openName,openLevels};
})();
/* Room UI v5 — single in-room controls, working demo capacity/theme controls. */
(() => {
  const root=()=>document.getElementById('erisRoomSurface');
  const q=s=>document.getElementById(s);
  const rid=()=>String(window.ErisCurrentRoomId||window.currentRoomId||'');
  const userId=()=>String(window.ErisCurrentUserId||localStorage.getItem('eris_user_id')||'');
  const roomApi=()=>window.ErisRoom||{};
  const roomId=()=>rid();
  const surface=()=>root();
  const esc=value=>String(value??'').replace(/[&<>"']/g,
    char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const isOwner=r=>{
    if(r?.is_owner===true)return true;
    const me=userId();
    return !!me&&[r?.owner_id,r?.owner?.id,r?.created_by,r?.creator_id]
      .filter(Boolean).some(id=>String(id)===me);
  };

  function css(){
    if(q('eris-room-v5-css')) return;
    const x=document.createElement('style'); x.id='eris-room-v5-css';
    x.textContent=[
      '#erisRoomSurface .eris-room-top{height:64px!important;min-height:64px!important;padding:7px 8px!important;gap:5px!important;box-sizing:border-box!important;overflow:hidden!important}',
      '#erisRoomSurface .eris-room-title{flex:1 1 auto!important;max-width:calc(100% - 164px)!important;min-width:0!important;overflow:hidden!important}',
      '#erisRoomSurface .eris-room-title b,#erisRoomSurface .eris-room-title small{white-space:nowrap!important;overflow:hidden!important;text-overflow:ellipsis!important}',
      '#erisRoomSurface .eris-room-title b{font-size:13px!important}',
      '#erisRoomSurface .eris-room-title small{font-size:7px!important}',
      '#erisRoomSurface #erisRoomLevel{position:static!important;transform:none!important;flex:0 0 76px!important;width:76px!important;min-width:76px!important;height:40px!important;padding:2px 4px!important;box-sizing:border-box!important}',
      '#erisRoomSurface .room-v5-topbtn{width:34px!important;height:34px!important;min-width:34px!important;flex:0 0 34px!important;border-radius:10px!important;font-size:13px!important;padding:0!important}',
      '#erisRoomSurface #erisRoomMoreTop{margin-left:auto!important;width:38px!important;height:38px!important;min-width:38px!important;flex:0 0 38px!important;padding:0!important;display:grid!important;place-items:center!important;font-size:25px!important;line-height:1!important;overflow:hidden!important}',
      '#erisRoomSurface .eris-room-tools{display:none!important}',
      '#erisRoomSurface .eris-room-compose{align-items:center!important;gap:6px!important}',
      "#erisRoomSurface #erisRoomMicInline{display:grid!important;place-items:center!important;width:42px!important;height:42px!important;min-width:42px!important;border:1px solid var(--ui-line)!important;border-radius:13px!important;background:color-mix(in srgb, var(--ui-panel) 7%, transparent)!important;color:var(--ui-ink)!important;padding:0!important}",
      "#erisRoomSurface #erisRoomMicInline.on{background:linear-gradient(135deg,var(--ui-button),var(--ui-danger-bg))!important}",
      "#erisRoomSurface #erisRoomAudioOutput{display:grid!important;place-items:center!important;width:42px!important;height:42px!important;min-width:42px!important;border:1px solid var(--ui-line)!important;border-radius:13px!important;background:color-mix(in srgb, var(--ui-panel) 7%, transparent)!important;color:var(--ui-ink)!important;padding:0!important;font-size:16px!important}",
      "#erisRoomSurface #erisRoomAudioOutput.on{background:linear-gradient(135deg,var(--ui-panel),#28766c)!important;border-color:var(--ui-ok)!important}",
      '#erisRoomSurface #erisRoomGiftInline{width:42px!important;height:42px!important;min-width:42px!important;padding:0!important}',
      '#erisRoomSurface .room-v3-panel{top:70px!important;bottom:204px!important}',
      "#erisRoomSurface .room-v5-panel{display:none;position:absolute;inset:0;z-index:190;place-items:center;padding:max(14px,env(safe-area-inset-top)) 12px max(14px,env(safe-area-inset-bottom));box-sizing:border-box;background:color-mix(in srgb, var(--ui-panel) 68%, transparent);backdrop-filter:blur(7px)}",
      "#erisRoomSurface .room-v5-panel.show{display:grid}#erisRoomSurface .room-v5-dialog{width:min(540px,100%);max-height:min(760px,88dvh);overflow:auto;border:1px solid var(--ui-line);border-radius:24px;background:linear-gradient(155deg,var(--ui-panel),var(--ui-panel));padding:18px;box-sizing:border-box;box-shadow:0 24px 80px var(--ui-shadow)}",
      "#erisRoomSurface .v5-title{font-size:18px;font-weight:750;letter-spacing:-.2px;margin:0 0 5px;display:flex;justify-content:space-between;align-items:center}#erisRoomSurface .v5-subtitle{font-size:12px;color:var(--ui-muted);margin-bottom:16px;line-height:1.45}",
      "#erisRoomSurface .v5-card{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 4%, transparent);border-radius:15px;padding:14px;margin-bottom:9px}",
      '#erisRoomSurface .v5-row{display:flex;align-items:center;gap:10px;justify-content:space-between}',
      "#erisRoomSurface .v5-row b{font-size:14px}.v5-row small{font-size:12px;color:var(--ui-muted)}",
      "#erisRoomSurface .v5-btn{min-height:44px;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-panel) 6%, transparent);color:var(--ui-ink);font-size:13px;font-weight:600;padding:0 14px}",
      "#erisRoomSurface .v5-btn.primary{background:var(--ui-primary);border-color:var(--ui-line)}",
      '#erisRoomSurface .v5-grid{display:grid;grid-template-columns:1fr 1fr;gap:9px}',
      "#erisRoomSurface .v5-item{min-height:86px;width:100%;display:flex;align-items:center;gap:11px;text-align:left;border:1px solid var(--ui-line);border-radius:15px;background:color-mix(in srgb, var(--ui-raised) 4%, transparent);color:var(--ui-ink);padding:12px;transition:background .15s,border-color .15s}.v5-item:hover{background:color-mix(in srgb, var(--ui-raised) 8%, transparent);border-color:var(--ui-line)}.v5-icon{width:38px;height:38px;flex:none;display:grid;place-items:center;border-radius:12px;background:color-mix(in srgb, var(--ui-button) 15%, transparent);font-size:17px}.v5-item-copy{flex:1;min-width:0}.v5-item-copy b{display:block;font-size:13px}.v5-item-copy small{display:block;color:var(--ui-muted);font-size:11px;line-height:1.35;margin-top:4px}.v5-chevron{color:var(--ui-ink);font-size:20px}",
      "#erisRoomSurface .v5-note{font-size:12px;color:var(--ui-muted);line-height:1.5}",
      '@media(max-width:520px){#erisRoomSurface .eris-room-top{padding:6px!important}#erisRoomSurface .eris-room-title{max-width:calc(100% - 142px)!important}#erisRoomSurface #erisRoomLevel{flex-basis:70px!important;width:70px!important;min-width:70px!important}.room-v5-topbtn{width:32px!important;min-width:32px!important;flex-basis:32px!important}}'
    ].join('');
    document.head.appendChild(x);
    x.textContent += `
      #erisRoomSurface .room-v5-panel{background:color-mix(in srgb, var(--ui-panel) 75%, transparent)!important;backdrop-filter:blur(9px)}
      #erisRoomSurface .room-v5-dialog{width:min(650px,calc(100% - 24px))!important;max-height:min(88dvh,900px)!important;overflow:auto!important;box-sizing:border-box!important;padding:26px!important;border:1px solid var(--ui-line)!important;border-radius:28px!important;background:radial-gradient(circle at 87% 0%,var(--ui-panel) 0%,transparent 39%),linear-gradient(150deg,var(--ui-panel),var(--ui-panel) 68%)!important;box-shadow:0 32px 90px var(--ui-shadow)!important}
      #erisRoomSurface .room-center-eyebrow{color:var(--ui-gold);font-size:11px;font-weight:800;letter-spacing:2.5px}
      #erisRoomSurface .room-center-heading{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;margin:8px 0 22px}
      #erisRoomSurface .room-center-heading h2{margin:0;color:var(--ui-ink);font-size:28px;letter-spacing:-.7px}
      #erisRoomSurface .room-center-heading p{margin:6px 0 0;color:var(--ui-ink);font-size:13px;line-height:1.4}
      #erisRoomSurface .room-center-close{flex:none;width:48px;height:48px;border:1px solid var(--ui-line);border-radius:15px;background:color-mix(in srgb, var(--ui-panel) 4%, transparent);color:var(--ui-ink);font-size:25px}
      #erisRoomSurface .room-center-identity{display:flex;align-items:center;gap:13px;padding:17px;margin-bottom:26px;border:1px solid var(--ui-line);border-radius:20px;background:color-mix(in srgb, var(--ui-panel) 2%, transparent)}
      #erisRoomSurface .room-center-symbol{width:52px;height:52px;flex:none;display:grid;place-items:center;border-radius:15px;background:linear-gradient(135deg,var(--ui-button),var(--ui-button));font-size:24px}
      #erisRoomSurface .room-center-identity-text{flex:1;min-width:0}
      #erisRoomSurface .room-center-identity-text strong{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:18px}
      #erisRoomSurface .room-center-identity-text small{display:block;color:var(--ui-muted);font-size:12px;margin-top:4px}
      #erisRoomSurface .room-center-role{border-radius:30px;padding:7px 11px;background:color-mix(in srgb, var(--ui-button) 18%, transparent);color:var(--ui-gold);font-size:10px;font-weight:800;white-space:nowrap}
      #erisRoomSurface .room-center-section{margin:20px 0}
      #erisRoomSurface .room-center-section h3{margin:0 0 10px;color:var(--ui-ink);font-size:11px;letter-spacing:1.7px}
      #erisRoomSurface .room-center-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      #erisRoomSurface .room-center-item{min-height:77px;display:flex;align-items:center;gap:12px;padding:14px;text-align:left;border:1px solid var(--ui-line);border-radius:17px;background:linear-gradient(140deg,color-mix(in srgb, var(--ui-raised) 3%, transparent),color-mix(in srgb, var(--ui-raised) 1%, transparent));color:var(--ui-ink);cursor:pointer}
      #erisRoomSurface .room-center-item span{font-size:21px;color:var(--ui-gold)}
      #erisRoomSurface .room-center-item b{font-size:13px;line-height:1.35}
      #erisRoomSurface .room-center-item:active{transform:scale(.98);border-color:var(--ui-line)}
      @media(max-width:370px){#erisRoomSurface .room-v5-dialog{padding:18px!important}#erisRoomSurface .room-center-item{min-height:67px;padding:10px}#erisRoomSurface .room-center-item b{font-size:11px}}

      #erisRoomSurface .room-v3-panel{inset:0!important;top:0!important;bottom:0!important;z-index:600!important;padding:16px!important;background:color-mix(in srgb, var(--ui-panel) 78%, transparent)!important;backdrop-filter:blur(9px)}
      #erisRoomSurface .room-v3-panel.show{display:grid!important;place-items:center!important}
      #erisRoomSurface .room-v3-dialog{width:min(650px,100%)!important;height:auto!important;min-height:0!important;max-height:88dvh!important;box-sizing:border-box!important;padding:24px!important;overflow:hidden!important;border:1px solid var(--ui-line)!important;border-radius:28px!important;background:radial-gradient(circle at 87% 0%,var(--ui-panel) 0%,transparent 39%),linear-gradient(150deg,var(--ui-panel),var(--ui-panel) 68%)!important;box-shadow:0 32px 90px var(--ui-shadow)!important}
      #erisRoomSurface .room-v3-eyebrow{color:var(--ui-gold);font-size:11px;font-weight:800;letter-spacing:2px;margin-bottom:9px}
      #erisRoomSurface .room-v3-head{padding:0 0 18px!important;min-height:48px!important;border:0!important;gap:12px!important}
      #erisRoomSurface .room-v3-head strong{font-size:26px!important;line-height:1.2}
      #erisRoomSurface .room-v3-back,#erisRoomSurface .room-v3-close{width:44px!important;height:44px!important;flex:none;border:1px solid var(--ui-line)!important;border-radius:14px!important;background:color-mix(in srgb, var(--ui-panel) 4%, transparent)!important;color:var(--ui-ink)!important;font-size:24px!important}
      #erisRoomSurface .room-v3-tabs{display:none!important}
      #erisRoomSurface .room-v3-body{padding:0!important;min-height:0!important;max-height:calc(88dvh - 116px)!important;overflow-y:auto!important;overscroll-behavior:contain}
      #erisRoomSurface .room-v3-card{padding:18px!important;border-radius:19px!important;background:linear-gradient(140deg,color-mix(in srgb, var(--ui-raised) 3%, transparent),color-mix(in srgb, var(--ui-raised) 1%, transparent))!important}
      #erisRoomSurface .room-v3-grid{gap:10px!important}
      #erisRoomSurface .room-v3-card{box-sizing:border-box;overflow:hidden}
      #erisRoomSurface .room-v3-control-card{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:16px;padding:17px 18px!important;border:1px solid var(--ui-line)!important;border-radius:21px!important;background:linear-gradient(145deg,color-mix(in srgb, var(--ui-raised) 6%, transparent),color-mix(in srgb, var(--ui-raised) 2%, transparent))!important;box-shadow:inset 0 1px var(--ui-shadow)}
      #erisRoomSurface .room-v3-control-head{display:flex;align-items:center;gap:12px;min-width:0}
      #erisRoomSurface .room-v3-control-head>div{display:grid;gap:4px;min-width:0}
      #erisRoomSurface .room-v3-control-head b{font-size:14px;line-height:1.2}
      #erisRoomSurface .room-v3-control-head small{display:block!important;margin:0!important;color:var(--ui-muted)!important;font-size:11px!important;line-height:1.4}
      #erisRoomSurface .room-v3-control-icon{display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;border:1px solid var(--ui-line);border-radius:14px;background:color-mix(in srgb, var(--ui-panel) 6%, transparent);font-size:19px}
      #erisRoomSurface .room-v3-action{width:auto!important;min-width:128px}
      #erisRoomSurface .room-v3-btn.active{border-color:var(--ui-line)!important;background:linear-gradient(140deg,color-mix(in srgb, var(--ui-button) 30%, transparent),color-mix(in srgb, var(--ui-button) 12%, transparent))!important;box-shadow:inset 0 0 0 1px var(--ui-shadow)}
      #erisRoomSurface .room-v3-btn.danger{border-color:var(--ui-danger)!important}
      #erisRoomSurface .room-v3-btn:disabled{opacity:.38!important;cursor:not-allowed}
      #erisRoomSurface .room-v3-control-grid{grid-column:1/-1;margin-top:2px}
      #erisRoomSurface .room-v3-btn{min-height:52px!important;border-radius:15px!important;background:linear-gradient(140deg,color-mix(in srgb, var(--ui-panel) 3%, transparent),color-mix(in srgb, var(--ui-panel) 1%, transparent))!important}
      @media(max-width:520px){
        #erisRoomSurface .room-v3-control-card{grid-template-columns:1fr;gap:13px}
        #erisRoomSurface .room-v3-action{width:100%!important}
        #erisRoomSurface .room-v3-control-grid{grid-template-columns:1fr 1fr!important}
      }
      @media(max-width:370px){
        #erisRoomSurface .room-v3-control-grid{grid-template-columns:1fr!important}
      }
      @media(max-width:370px){#erisRoomSurface .room-v3-dialog{padding:16px!important}#erisRoomSurface .room-v3-btn{font-size:11px!important}}
    `;
  }

  function panel(){
    const s=root(); if(!s) return null;
    let overlay=s.querySelector('.room-v5-panel[data-room-center="1"]');
    if(!overlay){overlay=document.createElement('div');overlay.className='room-v5-panel';overlay.dataset.roomCenter='1';overlay.innerHTML='<section class="room-v5-dialog" role="dialog" aria-modal="true" aria-label="Oda menüsü"></section>';overlay.addEventListener('click',event=>{if(event.target===overlay)closePanels()});s.appendChild(overlay);}
    return overlay.querySelector('.room-v5-dialog');
  }

  let centerMenuRevision=0;

  function closePanels(){
    centerMenuRevision++;
    window.LidyaRoomToolbar?.unmount();
    window.LidyaCinemaMenu?.cancelMenu();
    root()?.querySelectorAll('.room-v5-panel,.room-v3-panel').forEach(p=>p.classList.remove('show'));
  }

  function top(){
    const s=root(),h=s?.querySelector('.eris-room-top'); if(!h)return;
    let lv=h.querySelector('#erisRoomLevel');
    if(!lv){lv=document.createElement('button');lv.id='erisRoomLevel';lv.className='room-v5-topbtn';lv.innerHTML='<b>Seviye</b><small>Oda bilgisi</small>';lv.title='Oda seviyesi';
      window.LidyaI18n?.bindText(lv,'Oda seviyesi',[],'title');h.appendChild(lv);}
    lv.onclick=()=>window.ErisRoomCompleteV3?.openLevels?.();
    let more=h.querySelector('#erisRoomMoreTop');
    if(!more){more=document.createElement('button');more.id='erisRoomMoreTop';more.className='room-v5-topbtn';more.textContent='⋯';more.title=window.LidyaI18n?.t("Oda menüsü")??"Oda menüsü";window.LidyaI18n?.bindText(more,"Oda menüsü",[],'title');h.appendChild(more);}
    more.textContent='⋯';
    more.classList.add('room-v5-topbtn');
    if(window.LidyaI18n?.bindText)
      window.LidyaI18n.bindText(more,'Oda merkezi',[],'aria-label');
    else more.setAttribute('aria-label','Oda merkezi');
    more.onclick=menu;
    let leave=h.querySelector('#erisRoomLeaveTop');
    if(!leave){leave=document.createElement('button');leave.id='erisRoomLeaveTop';leave.className='room-v5-topbtn';leave.textContent='↪';leave.title=window.LidyaI18n?.t("Odadan çık")??"Odadan çık";window.LidyaI18n?.bindText(leave,"Odadan çık",[],'title');h.appendChild(leave);}
    leave.onclick=()=>window.closeRealRoom?.();
    syncHeader();
  }

  function syncManagementHeader(r){
    const can=!!(r?.is_owner||r?.is_moderator||r?.can_manage);
    const b=document.getElementById('erisRoomMoreTop');
    if(b){b.style.display='';b.setAttribute('aria-hidden','false');}
    const tab=root()?.querySelector('.room-v3-tab[data-management-tab]');
    if(tab)tab.style.display=can?'':'none';
  }

  async function syncHeader(){
    const lv=q('erisRoomLevel'); try{const r=await roomApi().get?.(rid())||{}; lv.innerHTML='<b>Seviye '+Number(r.level||1)+'</b><small>'+Number(r.seat_count||seatsForLevel(r.level))+' koltuk</small>';
      window.LidyaI18n?.bindText(
        lv.querySelector('b'),
        'Seviye {0}',[Number(r.level||1)]
      );
      window.LidyaI18n?.bindText(
        lv.querySelector('small'),
        '{0} koltuk',
        [Number(r.seat_count||seatsForLevel(r.level))]
      ); lv.onclick=()=>window.ErisRoomCompleteV3?.openLevels?.();paintTheme(r.theme||'normal');syncManagementHeader(r);}catch{syncManagementHeader(window.__erisRoomPermissions||{});};
  }

  const roomCenterTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomCenterText(
    node,key,args=[],attr='textContent'
  ){
    if(!node)return;

    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(
        node,key,args,attr
      );
      return;
    }

    const value=roomCenterTr(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>{
        const arg=args[Number(i)];

        return String(
          (typeof arg==='function'
            ?arg():arg)??''
        );
      }
    );

    if(attr==='textContent')
      node.textContent=value;
    else
      node.setAttribute(attr,value);
  }

  async function menu(){
    return openCenter('center');
  }

  async function openCenter(kind){
    closePanels();

    const toolsOnly=kind==='tools';
    const revision=centerMenuRevision;
    const roomId=String(rid());

    const validMenu=()=>(
      revision===centerMenuRevision &&
      String(rid())===roomId &&
      root()?.classList.contains('show')
    );
    const p=panel();if(!p)return;
    const cinemaMenu=window.LidyaCinemaMenu;
    const cinemaContext=cinemaMenu?.begin();
    const r=await roomApi().get?.(rid()).catch(()=>({}))||{};
    const owner=isOwner(r),staff=!!(owner||r.is_moderator||r.can_manage);
    const role=owner?'ODA SAHİBİ':staff?'MODERATÖR':'KULLANICI';
    const platformAdmin=await window.ErisPlatform?.api?.('/admin/me').catch(()=>null);
    const canRoomBan=['UA','DA'].includes(platformAdmin?.role);
    let groups=[
      ['ODA',[
        ['info','⌂','Oda bilgileri'],
        ['ludo','🎮','Ludo'+(Number(r.level||1)<4?' 🔒':'')],
        ['okey101','▦','101 Okey'+(Number(r.level||1)<4?' 🔒':'')],
        ['uno','🃏','UNO'],
        ['report','⚑','Şikâyet'],
        ['users','♙','Kullanıcılar'],
        ['music','♫','Müzik'],
        ['gifts','◇','Hediyeler']
      ]]
    ];
    if(canRoomBan)groups.push(['PLATFORM YÖNETİMİ',[['adminroomban','⊘','Oda Ban']]]);
    if(staff)groups.push(['ODA YÖNETİMİ',[
      ['staff','♛','Yetkililer'],
      ['guests','♙','Misafirler'],
      ['bans','⊘','Odadan atılanlar'],
      ['mutes','♧','Chatte susturulanlar'],
      ['settings','⚙','Oda kilidi ve chat']
    ]]);
    if(staff&&window.LidyaRoomCharismaMenu?.allowed()){
      groups.find(g=>g[0]==='ODA YÖNETİMİ')?.[1].push([
        'charisma','◆','Karizma Yönetimi'
      ]);
    }
    if(window.LidyaRoomVersus?.allowed()){
      const management=groups.find(
        g=>g[0]==='ODA YÖNETİMİ'
      );

      const group=staff&&management
        ?management:groups[0];

      group[1].push([
        'versus','⚔','Odalar Arası PK'
      ]);
    }

    if(owner)groups.push(['ODA SAHİBİ',[
      ['moderators','♛','Moderatörler'],
      ['promote','＋','Moderatör yap'],
      ['theme','◈','Oda görünümü']
    ]]);
    if(!validMenu())return;

    const toolKeys=new Set([
      'music','ludo','okey101','uno','versus'
    ]);

    groups=groups.map(([heading,items])=>[
      heading,
      items.filter(item=>
        toolKeys.has(item[0])===toolsOnly
      )
    ]).filter(group=>group[1].length);

    if(toolsOnly)
      groups=[['ODA',groups.flatMap(g=>g[1])]];

    p.dataset.lrtMenu=kind;

    p.innerHTML='<div class="room-center-eyebrow">LİDYACHAT • ODA</div>'
      +'<div class="room-center-heading"><div><h2>Oda Merkezi</h2>'
      +'<p>Oda araçları ve yetkine uygun işlemler.</p></div>'
      +'<button type="button" class="room-center-close" data-close aria-label="Menüyü kapat">×</button></div>'
      +'<div class="room-center-identity"><div class="room-center-symbol">⌂</div>'
      +'<div class="room-center-identity-text"><strong></strong><small></small></div>'
      +'<span class="room-center-role"></span></div>'
      +groups.map(([heading,items])=>'<section class="room-center-section">'
        +'<h3>'+heading+'</h3><div class="room-center-grid">'
        +items.map(([key,icon,title])=>'<button type="button" class="room-center-item" data-v5="'+key+'">'
          +'<span aria-hidden="true">'+icon+'</span><b>'+title+'</b></button>').join('')
        +'</div></section>').join('');
    const identity=p.querySelector(
      '.room-center-identity-text strong'
    );

    if(r.name){
      identity.textContent=r.name;
      window.LidyaRoomUnicode?.mark(identity);
    }else
      roomCenterText(identity,'Oda');
    roomCenterText(
      p.querySelector('.room-center-identity-text small'),
      'ID: {0}',
      [()=>r.public_id||roomCenterTr('yükleniyor')]
    );
    roomCenterText(
      p.querySelector('.room-center-role'),role
    );

    for(const node of p.querySelectorAll(
      '.room-center-eyebrow,'
      +'.room-center-heading h2,'
      +'.room-center-heading p,'
      +'.room-center-section h3,'
      +'[data-v5] b'
    )){
      if(node.closest('[data-v5="versus"]')){
        node.dataset.lidyaDynamic='1';
        node.textContent=window.LidyaI18n?.language?.()==='az'
          ?'Otaqlar Arası PK':'Odalar Arası PK';
      }else if(node.closest('[data-v5="charisma"]')){
        node.dataset.lidyaDynamic='1';
        node.textContent=window.LidyaI18n?.language?.()==='az'
          ?'Karizma idarəetməsi':'Karizma Yönetimi';
      }else roomCenterText(node,node.textContent);

    }

    roomCenterText(
      p.querySelector('[data-close]'),
      'Menüyü kapat',[],'aria-label'
    );
    roomCenterText(
      p.querySelector('[data-close]'),
      'Menüyü kapat',[],'title'
    );

    roomCenterText(
      p,'Oda menüsü',[],'aria-label'
    );
    p.closest('.room-v5-panel').classList.add('show');
    p.querySelector('[data-close]').onclick=closePanels;
    p.querySelector('[data-v5="ludo"]')?.setAttribute('aria-disabled',String(Number(r.level||1)<4));
    if(Number(r.level||1)<4){const ludo=p.querySelector('[data-v5="ludo"]');if(ludo)ludo.style.opacity='.4';}
    p.querySelectorAll('[data-v5]').forEach(button=>button.onclick=()=>{
      const tab=button.dataset.v5;
      if(tab==='versus'){
        if(window.LidyaRoomVersus?.allowed()){
          closePanels();
          window.LidyaRoomVersusUI?.open();
        }
        return;
      }

      if(tab==='charisma'){
        if(window.LidyaRoomCharismaMenu?.allowed()){
          closePanels();
          window.LidyaRoomCharismaMenu.open();
        }
        return;
      }

      if(['staff','guests','bans','mutes','settings'].includes(tab)&&!staff)return;
      if(['moderators','promote','theme'].includes(tab)&&!owner)return;
      closePanels();
      if(tab==='uno'){window.ErisUno?.open?.();return;}
      if(tab==='okey101'){if(Number(r.level||1)<4){window.toast?.(roomCenterTr('101 Okey 4. oda seviyesinde açılır.'));return;}return window.ErisOkey101?.open?.();}
      if(tab==='ludo'){if(Number(r.level||1)<4){window.toast?.(roomCenterTr('Ludo 4. oda seviyesinde açılır.'));return;}window.ErisLudo?.open?.();}
      else if(tab==='adminroomban'&&canRoomBan)window.ErisBan?.openRoom?.(r.public_id||r.id);
      else if(tab==='theme')theme();
      else if(tab==='music')window.ErisChatMusic?.open?.();
      else window.ErisRoomCompleteV3?.openMenu?.(tab);
    });

    if(toolsOnly){
      p.querySelector('.room-center-heading h2')
        .textContent=window.LidyaI18n?.language?.()==='az'
          ?'Alətlər':'Araçlar';

      window.LidyaRoomToolbar?.mount(
        p,closePanels
      );

      cinemaMenu?.mount(
        p,cinemaContext,closePanels
      );

      window.LidyaStageMenu?.mount(
        p,validMenu,closePanels
      );

      window.LidyaRadioMenu?.mount(
        p,validMenu,closePanels
      );
    }
  }

  async function theme(){
    const p=panel();if(!p)return;
    const r=await getRoom(),active=r.theme==='vip'?'vip':'normal';
    const options=[['normal','Standart','LidyaChat gece arayüzünü kullan'],['vip','VIP altın','Odaya altın vurgu rengi uygula']];
    p.innerHTML='<div class="v5-title"><span data-l10n="Oda görünümü">Oda görünümü</span> <button type="button" class="v5-btn" data-close>Geri</button></div><div class="v5-subtitle">Oda temasını kaydet. Değişiklik odayı yeniden açan üyelerde de görünür.</div>'+options.map(([key,title,description])=>'<div class="v5-card"><div class="v5-row"><div><b>'+title+(active===key?' • Etkin':'')+'</b><div class="v5-note" style="margin-top:5px">'+description+'</div></div><button type="button" class="v5-btn '+(active===key?'primary':'')+'" data-theme="'+key+'">'+(active===key?'Etkin':'Uygula')+'</button></div></div>').join('');
    roomCenterText(p.querySelector('.v5-subtitle'),'Oda temasını kaydet. Değişiklik odayı yeniden açan üyelerde de görünür.');
    roomCenterText(p.querySelector('[data-close]'),'Geri');
    p.querySelectorAll('.v5-card').forEach((card,index)=>{const [key,title,description]=options[index],selected=active===key;
      roomCenterText(card.querySelector('b'),selected?'{0} • Etkin':title,selected?[()=>roomCenterTr(title)]:[]);
      roomCenterText(card.querySelector('.v5-note'),description);
      roomCenterText(card.querySelector('[data-theme]'),selected?'Etkin':'Uygula');
    });window.LidyaI18n?.apply(p);
    p.closest('.room-v5-panel').classList.add('show');
    p.querySelector('[data-close]').onclick=menu;
    p.querySelectorAll('[data-theme]').forEach(b=>b.onclick=async()=>{b.disabled=true;await applyTheme(b.dataset.theme);await theme()});
  }

  function paintTheme(theme){
    const s=root();if(!s)return;
    const wall=s.querySelector('.eris-room-wall');
    const themes={normal:{a:'#8a5cff',b:'#4f46e5',g:'#c4b5fd'},vip:{a:'#ffd166',b:'#b7791f',g:'#ffe7a3'}};
    const t=themes[theme]||themes.normal;
    s.style.setProperty('--room-accent',t.a);s.style.setProperty('--room-secondary',t.b);s.style.setProperty('--room-gold',t.g);
    if(wall)wall.style.filter=theme==='vip'?'saturate(1.12) sepia(.16)':'none';
    try{localStorage.setItem('eris_room_theme_'+rid(),theme)}catch{}
  }
  async function applyTheme(theme){
    if(!['normal','vip'].includes(theme))return;
    try{await roomApi().setTheme?.(rid(),theme);paintTheme(theme);window.toast?.(roomCenterTr('Oda görünümü kaydedildi ✓'))}
    catch(error){window.toast?.(roomCenterTr(error.message||'Oda görünümü kaydedilemedi'))}
  }
  async function setCapacity(value){
    const n=Number(value);
    if(![12,16].includes(n)){
      window.toast?.(roomCenterTr('Koltuk sayısı 12 veya 16 olabilir.'));
      return;
    }
    try{
      await roomApi().setCapacity?.(rid(),n);
      window.toast?.(window.LidyaI18n?.format(
        '{0} koltuk kapasitesi kaydedildi ✓',[n]
      )??(n+' koltuk kapasitesi kaydedildi ✓'));
      window.openRoom?.(rid(),q('erisLiveTitle')?.textContent||'Oda');
    }catch(e){
      window.toast?.(roomCenterTr(e.message||'Kapasite değiştirilemedi'));
    }
  }
  function mic(){
    const s=root(),c=s?.querySelector('.eris-room-compose');if(!s||!c)return;
    let b=c.querySelector('#erisRoomMicInline');
    if(!b){const old=q('erisRoomMic');old?.remove();b=document.createElement('button');b.id='erisRoomMicInline';b.type='button';b.textContent='🎙️';b.title=window.LidyaI18n?.t("Mikrofonu aç/kapat")??"Mikrofonu aç/kapat";window.LidyaI18n?.bindText(b,"Mikrofonu aç/kapat",[],'title');b.setAttribute('aria-label',window.LidyaI18n?.t("Mikrofonu aç/kapat")??"Mikrofonu aç/kapat");window.LidyaI18n?.bindText(b,"Mikrofonu aç/kapat",[],'aria-label');const send=q('erisLiveSend');c.insertBefore(b,send||null)}
    b.onclick=()=>window.ErisRoomRTC?.toggle?.();
    let output=c.querySelector('#erisRoomAudioOutput');
    if(!output){output=document.createElement('button');output.id='erisRoomAudioOutput';output.type='button';output.textContent='🔊';output.title=window.LidyaI18n?.t("Oda sesini kapat")??"Oda sesini kapat";window.LidyaI18n?.bindText(output,"Oda sesini kapat",[],'title');output.setAttribute('aria-label',window.LidyaI18n?.t("Oda sesini kapat")??"Oda sesini kapat");window.LidyaI18n?.bindText(output,"Oda sesini kapat",[],'aria-label')}
    output.onclick=()=>window.ErisRoomRTC?.toggleOutput?.();b.after(output);window.ErisRoomRTC?.showOutput?.();
  }

  const seatMenuTr=key=>
    window.LidyaI18n?.t(key)??key;

  function seatMenuLabel(node,key,args=[],attr='aria-label'){
    if(args.length&&window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,args,attr);
      return;
    }

    node.setAttribute('data-l10n-'+attr,key);
    node.setAttribute(
      attr,
      seatMenuTr(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>String(args[Number(i)]??'')
      )
    );
  }

  function seatMenu(seat,anchor=seat){
    document.getElementById('eris-seat-actions')?.remove();
    const id=roomId(),number=Number(seat.dataset.seatNumber);
    const target=String(seat.dataset.userId||'');
    const occupied=seat.classList.contains('occupied');
    const mine=occupied&&target===userId();
    const permissions=window.__erisRoomPermissions||{};
    const staff=!!(permissions.is_owner||permissions.is_moderator||permissions.can_manage);
    if(!occupied && window.__erisRoomPermissions?.seat_permission && staff){window.ErisSeatPermissions?.openSeat?.(number);return}
    const wrap=document.createElement('div');
    wrap.id='eris-seat-actions';
    wrap.innerHTML="<style>#eris-seat-actions{position:fixed;inset:0;z-index:40000}#eris-seat-actions .esa-shade{position:absolute;inset:0;background:transparent}#eris-seat-actions .esa-toolbar{position:fixed;display:flex;gap:5px;align-items:center;justify-content:center;padding:7px;border-radius:17px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 93%, transparent);box-shadow:0 12px 38px var(--ui-shadow);backdrop-filter:blur(12px);max-width:calc(100vw - 20px)}#eris-seat-actions button{width:43px;height:43px;flex:none;display:grid;place-items:center;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-raised) 7%, transparent);color:var(--ui-ink);font-size:21px}#eris-seat-actions button:active{background:var(--ui-button)}#eris-seat-actions button.danger{color:var(--ui-danger)}</style><div class=\"esa-shade\"></div><div class=\"esa-toolbar\" role=\"toolbar\" aria-label=\"Koltuk "+number+' işlemleri"></div>';
    const roomSurface=surface();
    if(!roomSurface||!roomSurface.classList.contains('show'))return;
    roomSurface.append(wrap);
    const toolbar=wrap.querySelector('.esa-toolbar');
    seatMenuLabel(
      toolbar,'Koltuk {0} işlemleri',[number]
    );
    const add=(icon,label,run,danger=false)=>{
      const button=document.createElement('button');
      button.type='button';button.textContent=icon;
      seatMenuLabel(button,label,[],'title');
      seatMenuLabel(button,label);
      if(danger)button.className='danger';
      button.onclick=async()=>{
        button.disabled=true;
        try{await run();wrap.remove()}
        catch(error){button.disabled=false;window.toast?.(seatMenuTr(error.message||'İşlem yapılamadı.'))}
      };
      // Semantic action icon is independent of the displayed language.
      button.dataset.roomActionIcon=({
        'Koltuğa otur':'plus',
        'Davet et':'plus',
        'Koltuğun kilidini aç':'lock',
        'Koltuğu kilitle':'lock',
        'Mikrofonu aç veya kapat':'mic',
        'Koltuktan kalk':'exit',
        'Profili görüntüle':'users',
        'Mesaj gönder':'users',
        'Koltuk mikrofonunu aç':'audio',
        'Koltuk mikrofonunu sustur':'mute',
        'Kullanıcıyı odadan at':'ban'
      })[label]||'more';
      toolbar.append(button);
    };
    const refresh=()=>window.ErisRoomUI?.refresh?.({fresh:true});
    if(!occupied){
      if(!seat.classList.contains('locked'))
        add('＋','Koltuğa otur',async()=>{
          window.ErisRoomRTC?.unlockAudio?.();
          if(window.ErisRoomUI?.joinSeatFast){
            await window.ErisRoomUI.joinSeatFast(id,number);
          }else{
            await roomApi().joinSeat(id,number);
            await refresh();
          }
        });
      if(window.__erisRoomPermissions?.seat_permission && staff){
        add('✉','Davet et',()=>window.ErisSeatPermissions?.invite?.(number));
      }
      add(seat.classList.contains('locked')?'🔓':'🔒',
          seat.classList.contains('locked')?'Koltuğun kilidini aç':'Koltuğu kilitle',
          async()=>{if(seat.classList.contains('locked'))await roomApi().unlockSeat(id,number);
                  else await roomApi().lockSeat(id,number);await refresh()});
    }else if(mine){
      add('🎙️','Mikrofonu aç veya kapat',()=>window.ErisRoomRTC?.toggle?.());
      add('↗','Koltuktan kalk',async()=>{await roomApi().leaveSeat(id);await refresh()});
    }else{
      add('👤','Profili görüntüle',()=>window.openUserProfile?.(target));
      add('💬','Mesaj gönder',async()=>{
        const conversation=await window.ErisPlatform.createConversation(target);
        window.__erisActiveDmUserId=target;
        window.ErisChatDM?.load?.();
        window.ErisChatDM?.open?.(
          conversation?.id||conversation?.conversation_id||conversation?.conversation?.id,
          seat.dataset.seatNickname||seat.getAttribute('aria-label')||'Kullanıcı','',target
        );
      });
      if(staff){
        add(seat.dataset.muted==='true'?'🔊':'🔇',
            seat.dataset.muted==='true'?'Koltuk mikrofonunu aç':'Koltuk mikrofonunu sustur',
            async()=>{if(seat.dataset.muted==='true')await roomApi().unmuteSeat(id,number);
                    else await roomApi().muteSeat(id,number);await refresh()});
        add('🚫','Kullanıcıyı odadan at',async()=>{
          if(!window.confirm(seatMenuTr('Bu kullanıcı odadan çıkarılsın mı?')))return;
          await roomApi().ban(id,target);await refresh();
        },true);
      }
    }
    wrap.querySelector('.esa-shade').onclick=()=>wrap.remove();
    const rect=(anchor||seat).getBoundingClientRect();
    const width=Math.min(toolbar.children.length*48+16,innerWidth-20);
    const left=Math.max(10,Math.min(innerWidth-width-10,rect.left+rect.width/2-width/2));
    toolbar.style.left=left+'px';
    toolbar.style.top=(rect.top>70?Math.max(8,rect.top-62):Math.min(innerHeight-60,rect.bottom+8))+'px';
    toolbar.querySelector('button')?.focus();
  }

  window.ErisRoomSeatMenu=seatMenu;

  function seatActions(){
    const s=surface();if(!s)return;
    const stage=s.querySelector('#erisLiveSeats');
    if(!stage||stage.dataset.seatActions==='1')return;
    stage.dataset.seatActions='1';
    let timer=0,pressed=false,startX=0,startY=0,joiningSeat=false;
    const clear=()=>{window.clearTimeout(timer);timer=0};
    const available=seat=>{
      if(!seat)return false;
      const p=window.__erisRoomPermissions||{};
      const staff=!!(p.is_owner||p.is_moderator||p.can_manage);
      return seat.classList.contains('occupied')||
        !seat.classList.contains('locked')||staff;
    };
    const begin=(seat,x,y)=>{
      clear();pressed=false;
      if(!available(seat))return;
      startX=x;startY=y;
      timer=window.setTimeout(()=>{
        timer=0;pressed=true;seatMenu(seat);
      },450);
    };
    const moved=(x,y)=>{
      if(Math.abs(x-startX)>20||Math.abs(y-startY)>20)clear();
    };
    stage.addEventListener('pointerdown',event=>{
      if(event.pointerType==='touch')return;
      if(event.button!==0)return;
      begin(event.target.closest('.eris-seat'),event.clientX,event.clientY);
    });
    stage.addEventListener('pointermove',event=>{
      if(event.pointerType!=='touch')moved(event.clientX,event.clientY);
    });
    stage.addEventListener('pointerup',event=>{
      if(event.pointerType!=='touch')clear();
    });
    stage.addEventListener('pointercancel',event=>{
      if(event.pointerType!=='touch')clear();
    });
    stage.addEventListener('touchstart',event=>{
      const touch=event.touches[0];
      if(touch)begin(event.target.closest('.eris-seat'),touch.clientX,touch.clientY);
    },{passive:true});
    stage.addEventListener('touchmove',event=>{
      const touch=event.touches[0];
      if(touch)moved(touch.clientX,touch.clientY);
    },{passive:true});
    stage.addEventListener('touchend',clear,{passive:true});
    stage.addEventListener('touchcancel',clear,{passive:true});
    stage.addEventListener('contextmenu',event=>{
      const seat=event.target.closest('.eris-seat');
      if(!available(seat))return;
      event.preventDefault();clear();
      if(!pressed){pressed=true;seatMenu(seat)}
    });
    stage.addEventListener('click',event=>{
      const seat=event.target.closest('.eris-seat');
      if(!available(seat))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if(pressed){pressed=false;return}

      // Tek dokunus: sadece bos ve kilitsiz koltuga otur.
      if(!seat.classList.contains('occupied') &&
         !seat.classList.contains('locked')){
        if(joiningSeat)return;

        const id=roomId();
        const number=Number(seat.dataset.seatNumber);
        if(!id||!Number.isInteger(number)||number<1)return;

        joiningSeat=true;
        window.ErisRoomRTC?.unlockAudio?.();

        (async()=>{
          try{
            if(window.ErisRoomUI?.joinSeatFast){
              await window.ErisRoomUI.joinSeatFast(id,number);
            }else{
              await roomApi().joinSeat(id,number);
              if(roomId()===id){
                await window.ErisRoomUI?.refresh?.({fresh:true});
              }
            }
          }catch(error){
            window.toast?.(
              (window.LidyaI18n?.t(error.message||'Koltuga oturulamadi.')??(error.message||'Koltuga oturulamadi.'))
            );
          }finally{
            joiningSeat=false;
          }
        })();
        return;
      }

      // Dolu ve kilitli koltuklar:
      // Islem menusu uzun basmada acilir.
    },true);
  }

  function passwordModal(title='Odaya giriş şifresi',initialValue=''){
    return new Promise(resolve=>{
      document.getElementById('eris-room-password-modal')?.remove();
      const wrap=document.createElement('div');wrap.id='eris-room-password-modal';

      const retry=title==='wrong';
      const heading=(!title||retry)
        ?'Odaya giriş şifresi':title;
      wrap.innerHTML='<div class="erp-backdrop"></div><div class="erp-box"><button class="erp-x" aria-label="Kapat" data-l10n-aria-label="Kapat">×</button><div class="erp-title">🔒 '+esc(heading)+'</div><div class="erp-sub" data-l10n="4 haneli oda şifresini gir">4 haneli oda şifresini gir</div><div class="erp-cells"><input maxlength="1" inputmode="numeric" autocomplete="one-time-code" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"><input maxlength="1" inputmode="numeric" class="erp-cell"></div><div class="erp-error"></div><button class="erp-ok" data-l10n="Tamam">Tamam</button></div>';
      const st=document.createElement('style');st.textContent="#eris-room-password-modal{position:fixed;inset:0;z-index:65000!important;display:grid;place-items:center}.erp-backdrop{position:absolute;inset:0;background:color-mix(in srgb, var(--ui-panel) 58%, transparent);backdrop-filter:blur(8px)}.erp-box{position:relative;width:min(330px,calc(100% - 40px));box-sizing:border-box;padding:20px;border-radius:18px;background:color-mix(in srgb, var(--ui-panel) 94%, transparent);border:1px solid var(--ui-line);box-shadow:0 24px 80px var(--ui-shadow);text-align:center}.erp-x{position:absolute;right:9px;top:8px;width:30px;height:30px;border:0;border-radius:9px;background:color-mix(in srgb, var(--ui-panel) 8%, transparent);color:var(--ui-ink);font-size:20px}.erp-title{font-size:14px;font-weight:900;color:var(--ui-ink)}.erp-sub{margin-top:6px;font-size:9px;color:var(--ui-ink)}.erp-cells{display:flex;justify-content:center;gap:8px;margin:18px 0}.erp-cell{width:48px;height:52px;border-radius:9px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 8%, transparent);color:var(--ui-ink);text-align:center;font-size:24px;outline:none}.erp-cell:focus{border-color:var(--ui-line)}.erp-error{min-height:18px;color:var(--ui-danger);font-size:9px}.erp-ok{width:100%;height:42px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--ui-button),var(--ui-danger-bg));color:var(--ui-ink);font-weight:900}.erp-backdrop{cursor:pointer}";wrap.appendChild(st);
    wrap.style.setProperty('z-index','65000','important');
    const activeRoom=document.getElementById('erisRoomSurface');
    (activeRoom?.classList.contains('show')?activeRoom:document.body).appendChild(wrap);

      wrap.querySelector('.erp-title')
        .setAttribute('data-l10n','🔒 '+heading);

      if(retry){
        const error=wrap.querySelector('.erp-error');

        error.setAttribute(
          'data-l10n',
          'Şifre yanlış. Tekrar dene.'
        );

        error.textContent=
          'Şifre yanlış. Tekrar dene.';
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

      const initial=/^\d{4}$/.test(String(initialValue||''))?String(initialValue):'';
      if(initial)cells.forEach((cell,index)=>{cell.value=initial[index]||''});
      const finish=v=>{if(done)return;done=true;wrap.remove();resolve(v)};
      wrap.querySelector('.erp-x').onclick=()=>finish(null);wrap.querySelector('.erp-backdrop').onclick=()=>finish(null);
      cells.forEach((c,i)=>{c.oninput=()=>{c.value=c.value.replace(/\D/g,'').slice(0,1);if(c.value&&cells[i+1])cells[i+1].focus();};c.onkeydown=e=>{if(e.key==='Backspace'&&!c.value&&cells[i-1])cells[i-1].focus();if(e.key==='Enter')wrap.querySelector('.erp-ok').click()}});
      wrap.querySelector('.erp-ok').onclick=()=>{const v=cells.map(x=>x.value).join('');if(!/^\d{4}$/.test(v)){err.setAttribute('data-l10n','4 haneli şifreyi tamamla.');
        err.textContent=window.LidyaI18n?.t('4 haneli şifreyi tamamla.')??'4 haneli şifreyi tamamla.';return}finish(v)};
      cells[0].focus();
      if(initial)cells[0].select();
    });
  }
  window.ErisRoomCenterMenu=menu;
  window.ErisRoomToolsMenu=()=>openCenter('tools');
  window.ErisRoomPasswordModal=passwordModal;

  function bind(){
    if(!root())return;
    css();top();mic();seatActions();syncHeader();
    const saved=localStorage.getItem('eris_room_theme_'+rid());
    if(saved)paintTheme(saved);
  }
  const boot=()=>bind();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
  window.addEventListener('erischat:room-opened',()=>setTimeout(bind,0));
})();

/* Followed-user room invitations. */
(() => {
  let busy=false;
  const dismissed=new Set();
  const css=()=>{
    if(document.getElementById('eris-room-invitation-style'))return;
    const style=document.createElement('style');
    style.id='eris-room-invitation-style';
    style.textContent=`
      #eris-room-invitation-modal{position:fixed;inset:0;z-index:12000;display:grid;place-items:center;padding:20px;background:var(--ui-overlay);backdrop-filter:blur(12px);box-sizing:border-box}
      #eris-room-invitation-modal .invite-card{width:min(420px,100%);padding:25px;border:1px solid var(--ui-line);border-radius:26px;background:radial-gradient(circle at 85% 0%,var(--ui-button),transparent 54%),linear-gradient(150deg,var(--ui-raised),var(--ui-raised));box-shadow:0 30px 90px var(--ui-shadow);color:var(--ui-ink);font:14px system-ui;box-sizing:border-box}
      #eris-room-invitation-modal .invite-icon{display:grid;place-items:center;width:58px;height:58px;border-radius:18px;background:linear-gradient(135deg,var(--ui-button),var(--ui-danger-bg));font-size:29px}
      #eris-room-invitation-modal h2{font-size:23px;margin:19px 0 8px}
      #eris-room-invitation-modal p{color:var(--ui-ink);line-height:1.6;margin:0}
      #eris-room-invitation-modal .invite-room{margin:18px 0;padding:15px;border:1px solid var(--ui-line);border-radius:16px;background:color-mix(in srgb, var(--ui-panel) 4%, transparent);font-weight:700}
      #eris-room-invitation-modal .invite-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
      #eris-room-invitation-modal button{min-height:48px;border-radius:14px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 5%, transparent);color:var(--ui-ink);font:700 14px system-ui}
      #eris-room-invitation-modal button.accept{background:linear-gradient(115deg,var(--ui-button),var(--ui-danger-bg));border:0}
      #eris-room-invitation-modal button:disabled{opacity:.5}
    `;
    document.head.append(style);
  };
  function show(invite){
    css();
    const modal=document.createElement('div');
    modal.id='eris-room-invitation-modal';
    modal.innerHTML='<section class="invite-card" role="dialog" aria-modal="true" aria-label="Oda daveti" data-l10n-aria-label="Oda daveti"><div class="invite-icon">✦</div><h2 data-l10n="Oda daveti">Oda daveti</h2><p data-message></p><div class="invite-room" data-room></div><div class="invite-actions"><button type="button" data-reject data-l10n="Reddet">Reddet</button><button type="button" class="accept" data-accept data-l10n="Kabul et">Kabul et</button></div></section>';
    const message=modal.querySelector('[data-message]');
    if(invite.fire_kind){
      const az=window.LidyaI18n?.language?.()==='az';
      const name=String(invite.sender_name||'');

      message.dataset.lidyaDynamic='1';

      if(invite.fire_audience==='member'){
        message.textContent=az
          ? 'Üzvü olduğunuz otaq ('+name+') sizi otağa dəvət edir.'
          : 'Üyesi olduğunuz oda ('+name+') sizi odaya davet ediyor.';
      }else if(invite.fire_audience==='follower'){
        message.textContent=az
          ? 'İzlədiyiniz otaq ('+name+') sizi otağa dəvət edir.'
          : 'Takip ettiğiniz oda ('+name+') sizi odaya davet ediyor.';
      }else{
        message.textContent=az
          ? name+' sizi otağına dəvət edir. Qoşulmaq istəyirsiniz?'
          : name+' sizi odasına davet ediyor. Katılmak ister misiniz?';
      }
    }else{
    const messageKey='{0} isimli, takipçisi olduğunuz kullanıcı sizi odasına çağırıyor.';
    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(message,messageKey,[invite.sender_name]);
    }else{
      message.textContent=invite.sender_name+' isimli, takipçisi olduğunuz kullanıcı sizi odasına çağırıyor.';
    }
    }
    modal.querySelector('[data-room]').textContent=invite.room_name;
    window.LidyaRoomUnicode?.mark(
      modal.querySelector('[data-room]')
    );
    document.body.append(modal);

    if(invite.fire_kind){
      const expiry=Date.parse(invite.expires_at);

      if(Number.isFinite(expiry)){
        window.setTimeout(()=>{
          if(modal.isConnected)modal.remove();
        },Math.max(0,expiry-Date.now()));
      }
    }

    window.LidyaI18n?.apply(modal);
    const buttons=[...modal.querySelectorAll('button')];
    const respond=async accept=>{
      buttons.forEach(button=>button.disabled=true);
      try{
        if(accept){
          const result=await window.ErisRoom.acceptInvite(invite.id);
          modal.remove();
          await window.openRoom?.(result.room_id,invite.room_name);
        }else{
          await window.ErisRoom.rejectInvite(invite.id);
          modal.remove();
        }
      }catch(error){
        buttons.forEach(button=>button.disabled=false);
        window.toast?.(window.LidyaI18n?.t(error.message||'Davet yanıtlanamadı.')??(error.message||'Davet yanıtlanamadı.'));
      }
    };
    modal.querySelector('[data-accept]').onclick=()=>respond(true);
    modal.querySelector('[data-reject]').onclick=()=>respond(false);
  }
  async function poll(){
    if(busy||document.hidden||document.getElementById('eris-room-invitation-modal')||
       !window.ErisRoom?.pendingInvites||!window.ErisAuth?.user)return;
    busy=true;
    try{
      const invitations=await window.ErisRoom.pendingInvites();
      const next=Array.isArray(invitations)&&invitations.find(invite=>!dismissed.has(invite.id));
      if(next){dismissed.add(next.id);show(next)}
    }catch(_){}
    finally{busy=false}
  }
  window.setInterval(poll,12000);
  window.setTimeout(poll,2500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll()});
  window.addEventListener('erischat:auth',()=>window.setTimeout(poll,500));
})();

(() => {
  const style=document.createElement('style');
  style.textContent="#erisRoomMicInline,#erisRoomAudioOutput{transition:background .2s,box-shadow .2s,opacity .2s!important}#erisRoomMicInline:not(.on),#erisRoomAudioOutput:not(.on){opacity:.63!important;background:var(--ui-panel)!important}#erisRoomMicInline.on{background:linear-gradient(125deg,var(--ui-button),var(--ui-danger-bg))!important;box-shadow:0 0 0 2px var(--ui-shadow),0 0 22px var(--ui-shadow)!important;opacity:1!important}#erisRoomAudioOutput.on{background:linear-gradient(125deg,#236b65,var(--ui-ok-bg))!important;box-shadow:0 0 0 2px var(--ui-shadow),0 0 22px var(--ui-shadow)!important;opacity:1!important}";
  document.head.append(style);
})();

