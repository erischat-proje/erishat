/* ErisChat live feature hub: expose the implemented platform systems in one real UI. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>\"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',"'":'&#39;'}[ch]));
  const api = (path, options = {}) => window.ErisPlatform?.api(path, options) ?? Promise.reject(new Error('Platform hazır değil'));
  async function loadFamilyAvatar(el,id){try{const token=window.ErisPlatform?.getAccessToken?.()||'';const url=window.ErisPlatform.messageMediaUrl('/families/'+encodeURIComponent(id)+'/avatar');const res=await fetch(url,{headers:token?{Authorization:'Bearer '+token}:{},cache:'no-store'});if(!res.ok)return;const blob=await res.blob();const old=el.dataset.objectUrl;if(old)URL.revokeObjectURL(old);const objectUrl=URL.createObjectURL(blob);el.dataset.objectUrl=objectUrl;el.style.backgroundImage='url("'+objectUrl+'")';el.textContent=''}catch{}}
  const css = `
    /* legacy floating hub trigger removed */ #erisHubBtn{display:none!important;position:fixed;right:14px;bottom:88px;z-index:80;border:1px solid var(--ui-line);background:var(--ui-panel);color:var(--ui-ink);border-radius:14px;width:44px;height:44px;box-shadow:0 12px 30px var(--ui-shadow)}
    #erisHub{display:none;position:fixed;inset:0;z-index:200;background:color-mix(in srgb, var(--ui-panel) 93%, transparent);align-items:center;justify-content:center;padding:12px;box-sizing:border-box;backdrop-filter:blur(8px)}
    #erisHub.show{display:flex}.eh-sheet{width:min(640px,100%);max-height:min(90dvh,860px);overflow:auto;background:var(--ui-panel);border:1px solid var(--ui-line);border-radius:24px;padding:20px;color:var(--ui-ink);box-shadow:0 28px 90px var(--ui-shadow);overscroll-behavior:contain}
    .eh-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.eh-head h2{margin:0;font-size:21px;letter-spacing:-.35px}.eh-close{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 3%, transparent);color:var(--ui-ink);width:40px;height:40px;border-radius:13px;font-size:22px}
    .eh-tabs{display:flex;gap:7px;margin:16px 0 18px;overflow-x:auto;overflow-y:hidden;padding:2px 1px 9px;scrollbar-width:none;overscroll-behavior-inline:contain;-webkit-overflow-scrolling:touch}.eh-tabs::-webkit-scrollbar{display:none}.eh-tab{flex:0 0 auto;min-height:40px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 2%, transparent);color:var(--ui-ink);border-radius:12px;padding:0 15px;font-size:12px;white-space:nowrap}.eh-tab.active{color:var(--ui-ink);background:color-mix(in srgb, var(--ui-button) 13%, transparent);border-color:var(--ui-line);box-shadow:inset 0 -2px var(--ui-shadow)}
    .eh-panel{display:none}.eh-panel.active{display:block}.eh-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}.eh-card{border:1px solid var(--ui-line);background:var(--ui-raised);border-radius:15px;padding:12px}.eh-card b{font-size:12px}.eh-card small{display:block;color:var(--ui-muted);font-size:11px;margin-top:5px}.eh-btn{min-height:40px;border:1px solid var(--ui-line);background:var(--ui-button);color:var(--ui-ink);border-radius:12px;padding:0 14px;font-size:12px;font-weight:700}.eh-btn.alt{background:color-mix(in srgb, var(--ui-panel) 3%, transparent);border:1px solid var(--ui-line)}.eh-btn:disabled{opacity:.55}.eh-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px;border:1px solid var(--ui-line);background:var(--ui-raised);border-radius:14px;margin-bottom:8px}.eh-input{width:100%;box-sizing:border-box;background:var(--ui-panel);border:1px solid var(--ui-line);color:var(--ui-ink);border-radius:12px;padding:12px;margin:6px 0;font:inherit;font-size:14px;outline:none}.eh-input:focus{border-color:var(--ui-line);box-shadow:0 0 0 3px var(--ui-shadow)}.eh-preview{height:92px;border-radius:12px;background:var(--ui-raised);display:grid;place-items:center;position:relative;overflow:hidden}.eh-avatar{width:58px;height:58px;border-radius:50%;background:linear-gradient(145deg,var(--ui-danger-bg),var(--ui-button));background-size:cover;background-position:center}.eh-frame{position:absolute;width:84px;height:84px;background-size:contain;background-position:center;background-repeat:no-repeat}.eh-note{padding:12px 14px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 2%, transparent);color:var(--ui-muted);font-size:12px;line-height:1.55;margin-bottom:10px}.eh-seats{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.eh-seat{border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 2%, transparent);color:var(--ui-ink);border-radius:10px;padding:8px 2px;font-size:8px}.eh-seat.occupied{border-color:var(--ui-line)}.eh-ok{color:var(--ui-ok)}.eh-err{color:var(--ui-danger)}.eh-kicker{color:var(--ui-ink);font-size:10px;text-transform:uppercase;letter-spacing:1.1px;margin:4px 0 8px}
    @media(max-width:560px){#erisHub{padding:0;align-items:flex-end}#erisHub .eh-sheet{width:100%;max-height:92dvh;border-radius:24px 24px 0 0;padding:20px 16px calc(18px + env(safe-area-inset-bottom));border-bottom:0}.eh-grid{gap:7px}}
  `;
  const add = html => document.head.insertAdjacentHTML('beforeend', `<style>${html}</style>`);
  function init(){
    if(document.getElementById('erisHub')) return;
    add(css);
    document.body.insertAdjacentHTML('beforeend', `

      <div id="erisHub"><div class="eh-sheet">
        <div class="eh-head"><div><div class="eh-kicker" id="ehKicker">LİDYACHAT</div><h2 id="ehTitle">Odalar</h2></div><button class="eh-close" id="ehClose" aria-label="Kapat">×</button></div>
        <div class="eh-tabs">
          <button class="eh-tab active" data-tab="rooms">Odalar</button><button class="eh-tab" data-tab="shop" data-l10n="Mağaza">Mağaza</button><button class="eh-tab" data-tab="vip">VIP</button><button class="eh-tab" data-tab="family" data-l10n="Aile">Aile</button>
          <button class="eh-tab" data-tab="discover" data-l10n="Keşif">Keşif</button><button class="eh-tab" data-tab="profile">Profil</button><button class="eh-tab" data-tab="privacy">Gizlilik</button><button class="eh-tab" data-tab="report">Şikayet</button><button class="eh-tab" data-tab="support">Destek</button>
        </div>
        <div id="eh-rooms" class="eh-panel active"></div><div id="eh-shop" class="eh-panel"></div><div id="eh-vip" class="eh-panel"></div><div id="eh-family" class="eh-panel"></div>
        <div id="eh-discover" class="eh-panel"></div><div id="eh-profile" class="eh-panel"></div><div id="eh-privacy" class="eh-panel"></div><div id="eh-report" class="eh-panel"></div><div id="eh-support" class="eh-panel"></div>
      </div></div>`);
    const hub=document.getElementById('erisHub');
    const openTab=tab=>{hub.classList.add('show');return loadTab(tab);};
    window.openErisHub=()=>openTab('rooms');
    window.ErisChatHub={openTab};
    document.querySelectorAll('[data-hub-tab]').forEach(button=>button.addEventListener('click',()=>openTab(button.dataset.hubTab)));
    const closeHub=()=>{
      hub.querySelectorAll('#eh-family [data-family-feed]')
        .forEach(feed=>{
          feed._familyDispose?.();
          feed._familyPaginationObserver?.disconnect();
          feed._familyHeaderObserver?.disconnect();
          window.ErisSocialFeed?.release?.(feed);
        });
      const familyPanel=hub.querySelector('#eh-family');
      if(familyPanel)familyPanel.replaceChildren();
      hub.classList.remove('show');
    };
    document.getElementById('ehClose').onclick=closeHub;
    hub.addEventListener('click',e=>{if(e.target===hub) closeHub();});
    hub.querySelectorAll('.eh-tab').forEach(btn=>btn.onclick=()=>loadTab(btn.dataset.tab));
  }
  async function loadTab(tab){
    const familyHub=document.getElementById('erisHub');
    familyHub?.classList.toggle('ef4-fullscreen',tab==='family');
    if(tab!=='family'){
      document.querySelectorAll('#eh-family [data-family-feed]')
        .forEach(feed=>{
          feed._familyDispose?.();
          feed._familyPaginationObserver?.disconnect();
          feed._familyHeaderObserver?.disconnect();
          window.ErisSocialFeed?.release?.(feed);
        });
      const familyPanel=document.getElementById('eh-family');
      if(familyPanel)familyPanel.replaceChildren();
    }

    const titles={rooms:'Odalar',shop:'Mağaza',vip:'VIP merkezi',family:'Aile',discover:'Keşfet',profile:'Profil',privacy:'Gizlilik',report:'Güvenlik ve şikayet',support:'Destek'};
    const title=document.getElementById('ehTitle'),kicker=document.getElementById('ehKicker');if(title){if(tab==='shop')roomHubText(title,'Mağaza');else if(tab==='family')roomHubText(title,'Aile');else if(tab==='discover')roomHubText(title,'Keşfet');else if(tab==='vip')roomHubText(title,'VIP merkezi');else if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(title,titles[tab]||'LidyaChat');else title.textContent=titles[tab]||'LidyaChat';}if(kicker)kicker.textContent=tab==='report'?'GÜVENLİK':tab==='support'?'YARDIM MERKEZİ':'LİDYACHAT';
    document.querySelectorAll('.eh-tab').forEach(x=>{x.classList.toggle('active',x.dataset.tab===tab);if(x.dataset.tab===tab)x.scrollIntoView?.({block:'nearest',inline:'nearest',behavior:'smooth'})});
    document.querySelectorAll('.eh-panel').forEach(x=>x.classList.toggle('active',x.id===`eh-${tab}`));
    const panel=document.getElementById(`eh-${tab}`); if(!panel) return;
    if(tab==='rooms') return rooms(panel); if(tab==='shop') return shop(panel); if(tab==='vip') return vip(panel); if(tab==='family') return family(panel);
    if(tab==='discover') return discover(panel); if(tab==='profile') return profile(panel); if(tab==='privacy') return privacy(panel); if(tab==='report') return report(panel); if(tab==='support') return support(panel);
  }
  const btn=(label,fn,alt=false)=>{const b=document.createElement('button');b.className=`eh-btn${alt?' alt':''}`;b.textContent=label;b.onclick=fn;return b;};
  const roomHubTr=key=>
    window.LidyaI18n?.t(key)??key;

  function roomHubFormat(key,args=[]){
    return window.LidyaI18n?.format(key,args)
      ??roomHubTr(key).replace(
        /[{]([0-9]+)[}]/g,
        (_,i)=>{const value=args[Number(i)];return String((typeof value==='function'?value():value)??'');}
      );
  }

  function roomHubText(node,key,args=[]){
    if(window.LidyaI18n?.bindText)
      window.LidyaI18n.bindText(node,key,args);
    else
      node.textContent=roomHubFormat(key,args);
    return node;
  }

  async function rooms(panel){
    panel.innerHTML='<div class="eh-note" data-l10n="Buradan kendi odanı açabilir, odalara katılabilir, koltukları deneyebilir ve oda seviyesini/gelişimini canlı görebilirsin.">Buradan kendi odanı açabilir, odalara katılabilir, koltukları deneyebilir ve oda seviyesini/gelişimini canlı görebilirsin.</div><input id="ehRoomName" dir="auto" class="eh-input" placeholder="Yeni oda adı" data-l10n-placeholder="Yeni oda adı"><div id="ehRoomActions"></div><div class="eh-kicker" data-l10n="Canlı odalar">Canlı odalar</div><div id="ehRoomList" data-l10n="Yükleniyor…">Yükleniyor…</div>';
    window.LidyaI18n?.apply(panel);
    const act=panel.querySelector('#ehRoomActions'); act.append(roomHubText(btn('＋ Oda aç',async()=>{try{const name=panel.querySelector('#ehRoomName').value.trim();if(!name)return (window.toast?.(roomHubTr('Oda adı yaz.')), null);const r=await api('/rooms',{method:'POST',body:JSON.stringify({name})});window.toast?.(roomHubFormat('Oda açıldı: {0}',[r.name]));await rooms(panel);}catch(e){window.toast?.(roomHubTr(e.message))}}),'＋ Oda aç'));
    try{const raw=await api('/rooms');const list=Array.isArray(raw)?raw:(raw?.rooms||raw?.items||raw?.data||[]);const wrap=panel.querySelector('#ehRoomList');wrap.innerHTML=''; if(!list.length){wrap.innerHTML='<div class="eh-note" data-l10n="Henüz oda yok. İlk odayı sen açabilirsin.">Henüz oda yok. İlk odayı sen açabilirsin.</div>';return;} list.forEach(r=>{const row=document.createElement('div');row.className='eh-row';row.innerHTML=`<div><b dir="auto" class="lidya-room-unicode-name">${esc(r.name)}</b><small>Lv.${r.level} • ${r.member_count}/${r.capacity} kişi • ${r.spent_lidya} Lidya</small></div>`;roomHubText(
      row.querySelector('small'),
      'Lv.{0} • {1}/{2} kişi • {3} Lidya',
      [r.level,r.member_count,r.capacity,r.spent_lidya]
    );
    const controls=document.createElement('div');
    controls.append(roomHubText(btn('Katıl',async()=>{try{await api(`/rooms/${encodeURIComponent(r.id)}/join`,{method:'POST'});await roomDetail(r.id);}catch(e){window.toast?.(roomHubTr(e.message))}}),'Katıl'));row.append(controls);wrap.append(row);});}catch(e){const error=document.createElement('div');
    error.className='eh-err';
    roomHubText(
      error,'Odalar yüklenemedi: {0}',
      [e.message||'']
    );
    panel.append(error);}
  }
  async function roomDetail(id){
    const panel=document.getElementById('eh-rooms'); try{const r=await api(`/rooms/${encodeURIComponent(id)}`);panel.innerHTML=`<div class="eh-row"><div><b dir="auto" class="lidya-room-unicode-name">${esc(r.name)}</b><small>Seviye ${r.level} • ${r.member_count}/${r.capacity} • ${r.chat_enabled?'chat açık':'chat kapalı'}</small></div></div><div class="eh-grid"><div class="eh-card"><b>Oda sahibi</b><small>${esc(r.owner_id)}</small></div><div class="eh-card"><b>Seviye ilerlemesi</b><small>${r.spent_lidya} Lidya harcandı</small></div></div><div class="eh-kicker">Koltuklar</div><div class="eh-seats" id="ehSeats"></div><div style="display:flex;gap:7px;margin-top:9px" id="ehRoomCtl"></div><div class="eh-note" style="margin-top:9px">Oda işlemleri artık gerçek backend sistemine bağlı. Yönetici kontrolleri yalnızca yetkili kullanıcıda çalışır.</div>`;const seats=panel.querySelector('#ehSeats');const seatList=Array.isArray(r?.seats)?r.seats:(Array.isArray(r?.data?.seats)?r.data.seats:[]);seatList.forEach(s=>{const b=btn(`${s.seat_number} ${s.user_id?'●':'○'}`,async()=>{try{await api(`/rooms/${encodeURIComponent(r.id)}/seats/${s.seat_number}/join`,{method:'POST'});await roomDetail(r.id);}catch(e){window.toast?.(e.message)}});b.classList.toggle('occupied',!!s.user_id);b.disabled=!!s.locked;seats.append(b);});const ctl=panel.querySelector('#ehRoomCtl');ctl.append(btn('Koltuğu bırak',async()=>{try{await api(`/rooms/${encodeURIComponent(r.id)}/seats/leave`,{method:'DELETE'});await roomDetail(r.id);}catch(e){window.toast?.(e.message)}} ,true));ctl.append(btn('Odadan ayrıl',async()=>{try{await api(`/rooms/${encodeURIComponent(r.id)}/leave`,{method:'POST'});await rooms(panel);}catch(e){window.toast?.(e.message)}} ,true));}catch(e){panel.innerHTML=`<div class="eh-err">${esc(e.message)}</div>`;}
  }
  async function shop(panel){
    if(document.getElementById('shop')?.classList.contains('view')
       &&window.ErisChatLiveShop?.render
       &&typeof window.showView==='function'){
      document.getElementById('ehClose')?.click();
      window.showView('shop');
      return window.ErisChatLiveShop.render();
    }
    panel.innerHTML='<div class="eh-note" data-l10n="Görünümler canlı katalogdan geliyor. Standart avatar/çerçeveler satın alınabilir; VIP görünümler VIP seviyesine göre açılır.">Görünümler canlı katalogdan geliyor. Standart avatar/çerçeveler satın alınabilir; VIP görünümler VIP seviyesine göre açılır.</div><div class="eh-grid" id="ehShopGrid" data-l10n="Yükleniyor…">Yükleniyor…</div>';
    try{const data=await api('/cosmetics');const items=Array.isArray(data)?data:(data?.items||data?.cosmetics||data?.data||[]);const owned=await api('/me/cosmetics');const ownedItems=Array.isArray(owned)?owned:(owned?.items||owned?.cosmetics||owned?.data||[]);const ownedSet=new Set(ownedItems.map(x=>`${x.cosmetic_type}:${x.asset_key}`));const vip=await api('/me/vip');const grid=panel.querySelector('#ehShopGrid');grid.removeAttribute('data-l10n');grid.innerHTML='';items.forEach((item,i)=>{const card=document.createElement('div');card.className='eh-card';const src=window.ErisChatCosmetics?.assetUrl(item.asset_key)||item.asset_key;const vipReq=item.vip_level||0;const unlocked=!item.vip||vip.level>=vipReq;card.innerHTML=`<div class="eh-preview"><div class="eh-avatar" style="background-image:url('${src}')"></div>${item.type==='frame'?`<div class="eh-frame" style="background-image:url('${src}')"></div>`:''}</div><b>${item.type==='avatar'?'Avatar':'Çerçeve'} #${i+1}${item.vip?' • VIP':''}</b><small>${item.vip?(unlocked?`VIP ${vipReq} açıldı`:`VIP ${vipReq} gerekli`):`${item.gender||'standart'} • ${item.price} Lidya`}</small>`;roomHubText(card.querySelector('b'),item.vip?'{0} #{1} • VIP':'{0} #{1}',[()=>roomHubTr(item.type==='avatar'?'Avatar':'Çerçeve'),i+1]);if(item.vip)roomHubText(card.querySelector('small'),unlocked?'VIP {0} açıldı':'VIP {0} gerekli',[vipReq]);else roomHubText(card.querySelector('small'),'{0} • {1} Lidya',[()=>roomHubTr(item.gender==='male'?'Erkek':item.gender==='female'?'Kadın':item.gender||'standart'),item.price]);const key=`${item.type}:${item.asset_key}`;if(item.vip){if(unlocked)card.append(btn('Uygula',async()=>{try{await api('/me/cosmetics/apply',{method:'POST',body:JSON.stringify({cosmetic_type:item.type,asset_key:item.asset_key})});window.toast?.(roomHubTr('VIP görünüm uygulandı ✓'));}catch(e){window.toast?.(e.message)}}));else card.append(btn('🔒 Kilitli',()=>{},true));}else if(ownedSet.has(key))card.append(btn('Uygula',async()=>{try{await api('/me/cosmetics/apply',{method:'POST',body:JSON.stringify({cosmetic_type:item.type,asset_key:item.asset_key})});window.toast?.(roomHubTr('Görünüm uygulandı ✓'));}catch(e){window.toast?.(e.message)}}));else card.append(btn(`Satın al • ${item.price}`,async()=>{try{await api('/me/cosmetics/purchase',{method:'POST',body:JSON.stringify({cosmetic_type:item.type,asset_key:item.asset_key})});await shop(panel);}catch(e){window.toast?.(e.message)}}));const action=card.querySelector('button');if(action){if(item.vip&&!unlocked)roomHubText(action,'🔒 Kilitli');else if(item.vip||ownedSet.has(key))roomHubText(action,'Uygula');else roomHubText(action,'Satın al • {0}',[item.price]);}grid.append(card);});}catch(e){const grid=panel.querySelector('#ehShopGrid');if(grid){grid.removeAttribute('data-l10n');grid.replaceChildren();}const error=document.createElement('div');error.className='eh-err';roomHubText(error,'Mağaza yüklenemedi: {0}',[e.message]);panel.append(error);}
  }
  async function vip(panel){ await window.ErisChatVIP?.load?.(panel); }
  // FAMILY_PREMIUM_ASSET_LOADER
  if(!document.getElementById('erisFamilyPremiumCss')){
    const link=document.createElement('link');
    link.id='erisFamilyPremiumCss';link.rel='stylesheet';
    const script=document.querySelector('script[src*=\"feature-hub-live.js\"]');
    link.href=new URL('family-premium.css?v=family-close-20261020',script?.src||location.href).href;
    document.head.appendChild(link);
  }
  if(!document.getElementById('erisFamilyV2Css')){
    const link=document.createElement('link');link.id='erisFamilyV2Css';link.rel='stylesheet';
    const source=document.querySelector('script[src*="feature-hub-live.js"]');
    link.href=new URL('family-v2.css?v=family-operations-v4-20261125',source?.src||location.href).href;
    document.head.appendChild(link);
  }
  function localizeFamilyHome(shell,f,level,next,left,authorities){
    const number=n=>Number(n||0).toLocaleString(window.LidyaI18n?.language?.()==='az'?'az-AZ':'tr-TR');
    roomHubText(shell.querySelector('[data-family-id-label]'),'AİLE ID · {0}',[f.id]);
    roomHubText(shell.querySelector('[data-family-rank-label]'),'🏆 Sıralama #{0}',[Number(f.rank||1)]);
    roomHubText(shell.querySelector('[data-family-level-label]'),'Seviye {0} · {1} / {2} üye',[level,Number(f.member_count||0),Number(f.capacity||0)]);
    const progress=shell.querySelectorAll('.eh-family-progress-label span');
    roomHubText(progress[0],'{0} aile deneyimi',[()=>number(f.balance)]);
    roomHubText(progress[1],next?'{0} sonraki seviyeye':'MAX SEVİYE',next?[()=>number(left)]:[]);
    roomHubText(shell.querySelector('.eh-family-section-title span:last-child'),'{0} yetkili',[authorities.length]);
    window.LidyaI18n?.apply(shell);
  }
  const familyDiscoverToken=()=>window.ErisPlatform?.getAccessToken?.()||'';
  function familyDiscoverValid(shell,session){
    return !!session&&shell.isConnected&&familyDiscoverToken()===session;
  }
  function renderFamilyCreate(shell,refresh){
    const session=familyDiscoverToken();
    shell.innerHTML='<div class="eh-family-hero"><div class="eh-family-head"><div class="eh-family-crest" data-family-crest>♛</div><div><b data-l10n="Aile kur, birlikte büyü">Aile kur, birlikte büyü</b><div class="eh-family-meta" data-l10n="Üyeler, aile seviyesi ve sohbet tek bir yerde.">Üyeler, aile seviyesi ve sohbet tek bir yerde.</div></div></div></div><div class="eh-family-empty" style="margin-top:12px" data-l10n="Henüz bir ailede değilsin. Bir aile oluşturup üyelerini davet edebilirsin.">Henüz bir ailede değilsin. Bir aile oluşturup üyelerini davet edebilirsin.</div><form id="ehFamilyCreate" class="eh-family-inline"><input name="name" required maxlength="64" placeholder="Aile adı" data-l10n-placeholder="Aile adı" aria-label="Aile adı" data-l10n-aria-label="Aile adı"><button class="eh-btn" type="submit" data-l10n="＋ Oluştur">＋ Oluştur</button></form><div id="ehFamilyError" class="eh-note" role="status"></div>';
    window.LidyaI18n?.apply(shell);
    const form=shell.querySelector('form'),input=form.querySelector('[name=name]'),button=form.querySelector('button'),status=shell.querySelector('#ehFamilyError');
    form.onsubmit=async e=>{
      e.preventDefault();
      if(button.disabled||!familyDiscoverValid(shell,session))return;
      const name=input.value.trim();
      if(!name){roomHubText(status,'Aile adı yaz.');return;}
      button.disabled=true;roomHubText(status,'Aile oluşturuluyor…');
      try{
        const f=await api('/families',{method:'POST',body:JSON.stringify({name})});
        if(!familyDiscoverValid(shell,session))return;
        localStorage.setItem('eris_family_id',f.id);
        await refresh();
      }catch(err){if(familyDiscoverValid(shell,session))roomHubText(status,err.message||'Aile oluşturulamadı.');}
      finally{if(familyDiscoverValid(shell,session))button.disabled=false;}
    };
  }
  async function family(panel){
    panel.querySelectorAll('[data-family-feed]').forEach(feed=>{
      feed._familyDispose?.();
    });

    if(!document.getElementById('ehFamilyProStyle')){const style=document.createElement('style');style.id='ehFamilyProStyle';style.textContent=".eh-family-shell{color:var(--ui-ink)}.eh-family-hero{padding:18px;border:1px solid var(--ui-line);border-radius:22px;background:radial-gradient(circle at 85% 12%,color-mix(in srgb, var(--ui-danger-bg) 16%, transparent),transparent 34%),linear-gradient(145deg,var(--ui-panel),var(--ui-panel));position:relative;overflow:hidden}.eh-family-head{display:flex;gap:13px;align-items:center}.eh-family-crest{width:68px;height:68px;flex:none;border-radius:22px;display:grid;place-items:center;background:linear-gradient(145deg,var(--ui-button),var(--ui-button));font-size:30px;box-shadow:0 8px 24px var(--ui-shadow);background-size:cover;background-position:center}.eh-family-meta{font-size:10px;color:var(--ui-muted);margin-top:5px}.eh-family-level{margin-left:auto;font-size:26px;font-weight:950;color:var(--ui-gold)}.eh-family-progress{height:8px;background:color-mix(in srgb, var(--ui-panel) 8%, transparent);border-radius:99px;margin:15px 0 6px;overflow:hidden}.eh-family-progress i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,var(--ui-button),var(--ui-button))}.eh-family-progress-label{display:flex;justify-content:space-between;color:var(--ui-muted);font-size:9px}.eh-family-actions{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin:12px 0}.eh-family-actions button{min-height:42px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-raised) 3%, transparent);color:var(--ui-ink);font-size:10px;font-weight:800}.eh-family-member-strip{display:flex;gap:13px;overflow:auto;padding:5px 0 10px}.eh-family-person{min-width:72px;text-align:center;color:var(--ui-ink)}.eh-family-avatar{width:56px;height:56px;margin:0 auto 5px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,var(--ui-button),var(--ui-raised));border:2px solid var(--ui-line);font-size:24px;background-position:center;background-size:cover;position:relative}.eh-family-vip{position:absolute;right:-6px;bottom:-4px;border-radius:99px;padding:2px 5px;background:var(--ui-button);font-size:8px}.eh-family-person b{display:block;max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:9px}.eh-family-role{display:inline-block;margin-top:3px;padding:3px 7px;border-radius:99px;background:color-mix(in srgb, var(--ui-button) 23%, transparent);color:var(--ui-gold);font-size:8px}.eh-family-row{display:flex;align-items:center;gap:10px;padding:11px 2px;border-bottom:1px solid var(--ui-line);color:var(--ui-ink)}.eh-family-row [data-family-profile]{display:flex;align-items:center;gap:10px;flex:1;min-width:0;border:0;background:transparent;color:var(--ui-ink);text-align:left;cursor:pointer}.eh-family-row [data-family-message]{flex:none;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-raised) 3%, transparent);color:var(--ui-ink);border-radius:9px;padding:7px;font-size:9px}.eh-family-row .eh-family-avatar{width:48px;height:48px;flex:none;margin:0}.eh-family-row small{display:block;color:var(--ui-muted);font-size:9px;margin-top:4px}.eh-family-section-title{display:flex;justify-content:space-between;align-items:center;margin:18px 0 9px;font-size:13px;font-weight:900}.eh-family-inline{display:flex;gap:7px;margin:9px 0}.eh-family-inline input,.eh-family-form input{min-width:0;flex:1;padding:10px;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-panel) 3%, transparent);color:var(--ui-ink)}.eh-family-empty{padding:20px;border:1px solid var(--ui-line);border-radius:18px;background:color-mix(in srgb, var(--ui-panel) 2%, transparent);text-align:center;color:var(--ui-ink);font-size:11px;line-height:1.5}.eh-family-menu summary{list-style:none;cursor:pointer;border:1px solid var(--ui-line);border-radius:10px;padding:6px 10px}.eh-family-menu summary::-webkit-details-marker{display:none}.eh-family-menu button{display:block;width:100%;min-height:34px;text-align:left;padding:7px 9px}.eh-family-confirm{padding:12px;margin:10px 0;border:1px solid var(--ui-line);border-radius:15px;background:color-mix(in srgb, var(--ui-primary) 7%, transparent)}.eh-family-confirm-actions{display:flex;gap:8px;margin-top:10px}.eh-family-confirm-actions button{flex:1}";document.head.append(style)}
    panel.innerHTML='<div class="eh-family-shell" id="ehFamilyShell"><div class="eh-family-empty" data-l10n="Aile bilgileri yükleniyor…">Aile bilgileri yükleniyor…</div></div>';
    const shell=panel.querySelector('#ehFamilyShell');let id=localStorage.getItem('eris_family_id')||'';let families=[];
    async function showInvitations(alreadyMember){
      const session=familyDiscoverToken(),valid=()=>familyDiscoverValid(shell,session);
      if(!valid())return;
      try{
        const rows=await api('/families/invitations');if(!valid()||!rows.length)return;
        const section=document.createElement('section');section.innerHTML='<div class="eh-family-section-title"><span data-l10n="Aile davetleri">Aile davetleri</span> <span>'+rows.length+'</span></div>';
        rows.forEach(invite=>{
          const card=document.createElement('div');card.className='eh-card';
          const name=document.createElement('b');roomHubText(name,'{0} · {1}',[()=>invite.family_name||roomHubTr('Aile'),()=>invite.inviter_nickname||roomHubTr('Kullanıcı')]);
          const note=document.createElement('small');roomHubText(note,alreadyMember?'Başka bir aileye katılmak için mevcut ailenden ayrılmalısın.':'Seni aileye davet etti.');card.append(name,note);
          const actions=document.createElement('div');actions.className='eh-family-actions';let busy=false;
          const respond=async decision=>{
            if(busy||!valid()||!card.isConnected||(alreadyMember&&decision==='accept'))return;
            busy=true;actions.querySelectorAll('button').forEach(b=>b.disabled=true);
            try{
              await api('/families/invitations/'+encodeURIComponent(invite.id)+'/'+decision,{method:'POST'});
              if(!valid())return;
              if(decision==='reject')window.toast?.(roomHubTr('Aile davetini reddettiniz.'));
              await family(panel);
            }catch(err){if(valid()){window.toast?.(roomHubTr(err.message||'İşlem tamamlanamadı.'));busy=false;actions.querySelectorAll('button').forEach(b=>b.disabled=false);}}
          };
          actions.append(roomHubText(btn('Reddet',()=>respond('reject')),'Reddet'));
          if(!alreadyMember)actions.append(roomHubText(btn('Kabul et',()=>respond('accept')),'Kabul et'));
          card.append(actions);section.append(card);
        });shell.prepend(section);window.LidyaI18n?.apply(section);
      }catch(_){}
    }
    async function showFamilyNotifications(){
      const session=familyDiscoverToken(),valid=()=>familyDiscoverValid(shell,session);
      if(!valid())return;
      try{
        const rows=await api('/me/notifications?limit=50');if(!valid())return;
        const unread=(rows||[]).filter(n=>String(n.kind||'').startsWith('family_')&&n.kind!=='family_invite'&&!n.read).slice(0,8);
        if(!unread.length)return;
        const section=document.createElement('section');section.innerHTML='<div class="eh-family-section-title"><span data-l10n="Aile bildirimleri">Aile bildirimleri</span> <span>'+unread.length+'</span></div>';
        unread.forEach(n=>{
          const card=document.createElement('div');card.className='eh-card';card.style.margin='7px 0';
          const title=document.createElement('b');if(n.title)title.textContent=n.title;else roomHubText(title,'Aile bildirimi');
          const marker=String(n.body||'').match(/\[family_request:([^:]+):([^\]]+)\]/);
          const body=document.createElement('small');body.textContent=String(n.body||'').replace(/\s*\[family_request:[^\]]+\]/,'');card.append(title,body);
          if(marker){
            const actions=document.createElement('div');actions.className='eh-family-actions';let busy=false;
            const respond=async decision=>{
              if(busy||!valid()||!card.isConnected)return;
              busy=true;actions.querySelectorAll('button').forEach(b=>b.disabled=true);
              const path='/families/'+encodeURIComponent(marker[1])+'/applications/'+encodeURIComponent(marker[2])+'/'+decision;
              try{await api(path,{method:'POST'});if(!valid())return;window.toast?.(roomHubTr(decision==='accept'?'Aile başvurusu kabul edildi.':'Aile başvurusu reddedildi.'));await family(panel);}
              catch(err){if(valid()){busy=false;actions.querySelectorAll('button').forEach(b=>b.disabled=false);window.toast?.(roomHubTr(err.message||'İşlem tamamlanamadı.'));}}
            };
            actions.append(roomHubText(btn('Kabul et',()=>respond('accept')),'Kabul et'),roomHubText(btn('Reddet',()=>respond('reject')),'Reddet'));card.append(actions);
          }
          section.append(card);api('/me/notifications/'+encodeURIComponent(n.id)+'/read',{method:'POST'}).catch(()=>{});
        });shell.append(section);window.LidyaI18n?.apply(section);
      }catch(_){}
    }
    const membershipSession=familyDiscoverToken();
    try{
      const raw=await api('/families');
      if(!familyDiscoverValid(shell,membershipSession))return;
      families=Array.isArray(raw)?raw:raw?.families;
      if(!Array.isArray(families))throw Error('Aile üyeliği doğrulanamadı. Tekrar dene.');
      if(!id||!families.some(f=>f.id===id)){id=families[0]?.id||'';if(id)localStorage.setItem('eris_family_id',id);}
    }catch(_){
      if(!familyDiscoverValid(shell,membershipSession))return;
      const note=document.createElement('div');note.className='eh-family-empty';
      roomHubText(note,'Aile üyeliği doğrulanamadı. Tekrar dene.');
      shell.replaceChildren(note,roomHubText(btn('Tekrar dene',()=>family(panel)),'Tekrar dene'));
      return;
    }
    if(!id){
      localStorage.removeItem('eris_family_id');
      renderFamilyCreate(shell,()=>family(panel));
      await showInvitations(false);
      if(!familyDiscoverValid(shell,membershipSession))return;
      await showFamilyNotifications();
      if(!familyDiscoverValid(shell,membershipSession))return;
      await renderFamilyDiscover(shell,false);
      return;
    }
    try{
      const [f,members]=await Promise.all([api('/families/'+encodeURIComponent(id)),api('/families/'+encodeURIComponent(id)+'/members')]);
      const level=Number(f.level||1),pct=Number(f.next_level_progress||100),next=Number(f.next_level_required||0),left=next?Math.max(0,next-Number(f.balance||0)):0;
      const authorities=(members||[]).filter(m=>m.role==='owner'||m.role==='admin');const ordinaryMembers=(members||[]).filter(m=>m.role==='member');const viewerRole=f.viewer_role||members.find(m=>m.user_id===window.ErisAuth?.user?.id)?.role||'member';const isManager=viewerRole==='owner'||viewerRole==='admin';
const familyAssetUrl=value=>{
  if(!value)return '';
  const raw=String(value);
  return window.ErisChatCosmetics?.assetUrl?.(raw)
    || (/^(https?:|data:|blob:)/i.test(raw)
      ? raw : raw.startsWith('/') ? raw : '/'+raw);
};

const familyMemberAvatar=m=>{
  const royal=window.LidyaNobilityAppearance?.royalPortrait?.(m);
  const avatar=familyAssetUrl(royal?.avatar||m.avatar_asset);
  const frame=royal?.embedded?'':familyAssetUrl(
    royal?.frame||m.frame_asset
  );
  return `<div data-king-family-id="${esc(m.user_id)}" class="eh-family-avatar ef-member-avatar${frame?' has-frame':''}">
    ${avatar
      ? `<img class="ef-member-avatar-main" src="${esc(avatar)}" alt="">`
      : `<div class="ef-member-avatar-main">${esc(m.avatar||'👤')}</div>`}
    ${frame
      ? `<img class="ef-member-frame" src="${esc(frame)}" alt="">`
      : ''}
    ${Number(m.vip_level)>0
      ? `<span class="eh-family-vip">VIP ${Number(m.vip_level)}</span>`
      : ''}
  </div>`;
};


const familyPeople=new Map(
  (members||[]).map(m=>[String(m.user_id),m])
);

const watchFamilyPortraits=root=>{
  if(!root)return;

  root.querySelectorAll('[data-king-family-id]')
    .forEach(node=>{
      const member=familyPeople.get(
        node.dataset.kingFamilyId
      );

      if(!member)return;

      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(node,member.nobility,member.user_id,()=>{
            node.outerHTML=familyMemberAvatar(member);
          }
        );
    });
};

const people=authorities.map(m=>{
  const label=m.role==='owner'?'Kurucu':'Aile yetkilisi';
  return '<div class="eh-family-person">'
    +familyMemberAvatar(m)
    +'<b data-eris-role-user="'+esc(m.user_id)+'">'
    +esc(m.nickname)+'</b>'
    +'<span class="eh-family-role" data-l10n="'+label+'">'+label+'</span></div>';
}).join('');

      shell.innerHTML='<div class="eh-family-hero"><div class="eh-family-head"><div class="eh-family-crest" data-family-crest>♛</div><div style="min-width:0"><b style="font-size:18px">'+esc(f.name)+'</b><div class="eh-family-meta"><span data-family-id-label>AİLE ID · '+esc(f.id)+'</span><br><span data-family-rank-label>🏆 Sıralama #'+Number(f.rank||1)+'</span></div></div><div class="eh-family-level">'+level+'</div></div><div class="eh-family-meta" data-family-level-label>Seviye '+level+' · '+Number(f.member_count||0)+' / '+Number(f.capacity||0)+' üye</div><div class="eh-family-progress"><i style="width:'+pct+'%"></i></div><div class="eh-family-progress-label"><span>'+Number(f.balance||0).toLocaleString('tr-TR')+' aile deneyimi</span><span>'+(next?left.toLocaleString('tr-TR')+' sonraki seviyeye':'MAX SEVİYE')+'</span></div></div>'+(viewerRole==='owner'?'<button data-action="family-avatar" class="eh-btn alt" style="margin-top:10px" data-l10n="🖼 Aile görselini değiştir">🖼 Aile görselini değiştir</button>':'')+'<div class="eh-family-actions"><button data-action="members" data-l10n="👥 Üyeler">👥 Üyeler</button><button data-action="chat" data-l10n="💬 Aile sohbeti">💬 Aile sohbeti</button>'+(isManager?'<button data-action="invite" data-l10n="＋ Üye davet et">＋ Üye davet et</button><button data-action="applications" data-l10n="📨 Başvurular">📨 Başvurular</button><button data-action="manage" data-l10n="⚙️ Aileyi yönet">⚙️ Aileyi yönet</button>':'')+(viewerRole==='owner'?'<button data-action="referral-reward" class="er-ref-family-shortcut" data-l10n="✦ Referans Kod Talep Et">✦ Referans Kod Talep Et</button>':'')+"<button data-action=\"donate\" data-l10n=\"💎 Aileye destek\">💎 Aileye destek</button><button data-action=\"leave\" data-l10n=\"🚪 Aileden ayrıl\">🚪 Aileden ayrıl</button></div><div class=\"eh-family-section-title\"><span data-l10n=\"Aile yetkilileri\">Aile yetkilileri</span><span style=\"color:var(--ui-ink);font-size:10px\">"+authorities.length+' yetkili</span></div><div class="eh-family-member-strip">'+(people||'<span class="eh-note" data-l10n="Aile üyesi bulunamadı.">Aile üyesi bulunamadı.</span>')+'</div><div data-family-panel></div>';
      localizeFamilyHome(shell,f,level,next,left,authorities);
      watchFamilyPortraits(shell);

      if(f.avatar_url)loadFamilyAvatar(shell.querySelector('[data-family-crest]'),id);
      shell.querySelector('[data-action=family-avatar]')?.addEventListener('click',()=>{const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.onchange=async()=>{const file=input.files?.[0];if(!file)return;const form=new FormData();form.append('file',file);try{await api('/families/'+encodeURIComponent(id)+'/avatar',{method:'PUT',body:form});window.toast?.(roomHubTr('Aile görseli güncellendi.'));await family(panel)}catch(err){window.toast?.(roomHubTr(err.message||'Görsel yüklenemedi.'))}};input.click()});
      await showInvitations(true);await showFamilyNotifications();
      const out=shell.querySelector('[data-family-panel]');
      shell.addEventListener('click',e=>{const msg=e.target.closest('[data-family-message]');if(msg){e.preventDefault();window.ErisChatDM?.create?.(msg.dataset.familyMessage,msg.dataset.familyName);return}const row=e.target.closest('[data-family-profile]');if(row){e.preventDefault();window.openUserProfile?.(row.dataset.familyProfile)}});
      shell.querySelector('[data-action=referral-reward]')?.addEventListener('click',()=>window.ErisReferral?.openFamily?.(id));
      shell.querySelector('[data-action=donate]').onclick=()=>{out.innerHTML='<div class="eh-card"><b data-l10n="Aile deneyimine katkı">Aile deneyimine katkı</b><small data-l10n="Katkı doğrudan aile bakiyesine eklenir.">Katkı doğrudan aile bakiyesine eklenir.</small><form class="eh-family-inline" id="ehDonate"><input type="number" min="1" max="10000000" required placeholder="Lidya miktarı" data-l10n-placeholder="Lidya miktarı"><button class="eh-btn" data-l10n="Bağış yap">Bağış yap</button></form></div>';window.LidyaI18n?.apply(out);let pending=false;out.querySelector('form').onsubmit=async e=>{e.preventDefault();if(pending||!familyDiscoverValid(shell,membershipSession))return;pending=true;const submit=out.querySelector('button');submit.disabled=true;try{const amount=Number(out.querySelector('input').value);await api('/families/'+encodeURIComponent(id)+'/donate',{method:'POST',body:JSON.stringify({amount})});if(!familyDiscoverValid(shell,membershipSession))return;window.toast?.(roomHubTr('Aile bakiyesine eklendi ✓'));await family(panel)}catch(err){if(familyDiscoverValid(shell,membershipSession)){window.toast?.(err.message);roomHubText(submit,'Tekrar işlem yapmadan kontrol et');}}}};
      if(isManager)shell.querySelector('[data-action=invite]').onclick=()=>{out.innerHTML='<div class="eh-card"><b data-l10n="Aileye davet gönder">Aileye davet gönder</b><small data-l10n="Kullanıcı ID ile davet et.">Kullanıcı ID ile davet et.</small><form class="eh-family-inline"><input name="uid" required placeholder="Kullanıcı ID" data-l10n-placeholder="Kullanıcı ID"><button class="eh-btn" data-l10n="Davet et">Davet et</button></form></div>';window.LidyaI18n?.apply(out);out.querySelector('form').onsubmit=async e=>{e.preventDefault();try{await api('/families/'+encodeURIComponent(id)+'/members',{method:'POST',body:JSON.stringify({user_id:out.querySelector('[name=uid]').value.trim()})});out.innerHTML='<div class="eh-note" data-l10n="✓ Aile daveti gönderildi.">✓ Aile daveti gönderildi.</div>';window.LidyaI18n?.apply(out)}catch(err){window.toast?.(err.message)}}};
      shell.querySelector('[data-action=members]').onclick=()=>{out.innerHTML='<div class="eh-family-section-title"><span data-l10n="Üye listesi">Üye listesi</span> <span>'+ordinaryMembers.length+'</span></div><div>'+ordinaryMembers.map(m=>'<div class="eh-family-row"><button type="button" data-family-profile="'+esc(m.user_id)+'">'+familyMemberAvatar(m)+'<div style="flex:1;min-width:0"><b data-eris-role-user="'+esc(m.user_id)+'">'+esc(m.nickname)+'</b><small data-family-member-meta>Üye · VIP '+Number(m.vip_level||0)+' · ID '+esc(m.public_id||'')+'</small></div><span aria-hidden="true">›</span></button><button type="button" data-family-message="'+esc(m.user_id)+'" data-family-name="'+esc(m.nickname)+'" data-l10n="💬 Mesaj">💬 Mesaj</button></div>').join('')+'</div>'+(ordinaryMembers.length?'':'<div class="eh-note" data-l10n="Henüz normal üye bulunmuyor.">Henüz normal üye bulunmuyor.</div>');out.querySelectorAll('[data-family-member-meta]').forEach((node,i)=>{const m=ordinaryMembers[i];roomHubText(node,'Üye · VIP {0} · ID {1}',[Number(m.vip_level||0),m.public_id||'']);});window.LidyaI18n?.apply(out);watchFamilyPortraits(out)};
      if(viewerRole==='owner'){
        const closeButton=document.createElement('button');closeButton.type='button';closeButton.dataset.action='close';roomHubText(closeButton,'Aileyi kapat');
        shell.querySelector('.eh-family-actions').append(closeButton);
        closeButton.onclick=()=>{
          out.replaceChildren();const box=document.createElement('div');box.className='eh-family-confirm';
          const title=document.createElement('b');roomHubText(title,'Aileyi kalıcı olarak kapatmak istiyor musunuz?');
          const note=document.createElement('small');roomHubText(note,'Tüm üyeler aileden çıkarılır ve aile sohbetine erişim kapanır. Yapılan katkılar iade edilmez.');
          const controls=document.createElement('div');controls.className='eh-family-confirm-actions';
          const yes=document.createElement('button');yes.type='button';roomHubText(yes,'Aileyi kapat');
          const no=document.createElement('button');no.type='button';roomHubText(no,'Vazgeç');no.onclick=()=>box.remove();
          yes.onclick=async()=>{if(yes.disabled||!box.isConnected||!familyDiscoverValid(shell,membershipSession))return;yes.disabled=true;no.disabled=true;try{
            await api('/families/'+encodeURIComponent(id),{method:'DELETE'});if(!familyDiscoverValid(shell,membershipSession))return;localStorage.removeItem('eris_family_id');
            document.getElementById('chat')?.classList.remove('show');window.ErisChatDM?.load?.();
            window.toast?.(roomHubTr('Aile kapatıldı.'));await family(panel);
          }catch(err){window.toast?.(err.message||roomHubTr('Aile kapatılamadı.'));yes.disabled=false;no.disabled=false}};
          controls.append(yes,no);box.append(title,note,controls);out.append(box);
        };
      }
      shell.querySelector('[data-action=leave]').onclick=()=>{out.innerHTML='';const box=document.createElement('div');box.className='eh-family-confirm';const title=document.createElement('b');roomHubText(title,'Aileden ayrılmak istiyor musun?');const note=document.createElement('small');roomHubText(note,'Ayrılırsan aile sohbetinden çıkarılacaksın. Kurucu önce aile sahipliğini devretmelidir.');const actions=document.createElement('div');actions.className='eh-family-confirm-actions';const yes=document.createElement('button');roomHubText(yes,'Kabul et');const no=document.createElement('button');roomHubText(no,'Reddet');no.onclick=()=>box.remove();yes.onclick=async()=>{if(yes.disabled||!box.isConnected||!familyDiscoverValid(shell,membershipSession))return;yes.disabled=no.disabled=true;try{const result=await api('/families/'+encodeURIComponent(id)+'/leave',{method:'DELETE'});if(!familyDiscoverValid(shell,membershipSession))return;localStorage.removeItem('eris_family_id');window.toast?.(roomHubFormat('{0} ailesinden ayrıldınız.',[result.family_name||f.name]));await family(panel)}catch(err){if(familyDiscoverValid(shell,membershipSession))window.toast?.(err.message);yes.disabled=no.disabled=false}};actions.append(yes,no);box.append(title,note,actions);out.append(box)};
      shell.querySelector('[data-action=chat]').onclick=async()=>{try{const chat=await api('/families/'+encodeURIComponent(id)+'/chat');if(!familyDiscoverValid(shell,membershipSession))return;if(window.ErisChatDM?.open){window.__erisActiveDmUserId=null;window.ErisChatDM.open(chat.conversation_id,roomHubFormat('{0} aile sohbeti',[f.name]),'👪',null);return}window.toast?.(roomHubTr('Mesaj kutusu henüz hazır değil.'))}catch(err){window.toast?.(err.message)}};
      if(isManager)shell.querySelector('[data-action=applications]').onclick=async()=>{try{const rows=await api('/families/'+encodeURIComponent(id)+'/applications');out.innerHTML='<div class="eh-family-section-title"><span data-l10n="Bekleyen başvurular">Bekleyen başvurular</span> <span>'+rows.length+'</span></div>'+(rows.map(r=>'<div class="eh-card" style="margin:7px 0"><b data-eris-role-user="'+esc(r.user_id)+'">'+esc(r.nickname||r.user_id)+'</b><small'+(r.message?'':' data-l10n="Başvuru mesajı yok"')+'>'+esc(r.message||'Başvuru mesajı yok')+'</small><div class="eh-family-actions"><button data-accept="'+esc(r.id)+'" data-l10n="Kabul et">Kabul et</button><button data-reject="'+esc(r.id)+'" data-l10n="Reddet">Reddet</button></div></div>').join('')||'<div class="eh-note" data-l10n="Bekleyen başvuru yok.">Bekleyen başvuru yok.</div>');window.LidyaI18n?.apply(out);out.querySelectorAll('[data-accept]').forEach(b=>b.onclick=async()=>{try{await api('/families/'+encodeURIComponent(id)+'/applications/'+encodeURIComponent(b.dataset.accept)+'/accept',{method:'POST'});await shell.querySelector('[data-action=applications]').click();await family(panel)}catch(err){window.toast?.(err.message)}});out.querySelectorAll('[data-reject]').forEach(b=>b.onclick=async()=>{try{await api('/families/'+encodeURIComponent(id)+'/applications/'+encodeURIComponent(b.dataset.reject)+'/reject',{method:'POST'});window.toast?.(roomHubFormat('{0} adlı kullanıcının aile katılma isteğini reddettiniz.',[b.closest('.eh-card')?.querySelector('b')?.textContent||roomHubTr('Kullanıcı')]));await shell.querySelector('[data-action=applications]').click()}catch(err){window.toast?.(err.message)}})}catch(err){window.toast?.(err.message)}};
      if(isManager)shell.querySelector('[data-action=manage]').onclick=async()=>{try{const roster=await api('/families/'+encodeURIComponent(id)+'/members');if(!familyDiscoverValid(shell,membershipSession))return;const manageable=viewerRole==='owner'?roster.filter(m=>m.role!=='owner'):roster.filter(m=>m.role==='member');out.innerHTML='<div class="eh-family-section-title"><span data-l10n="Üye işlemleri">Üye işlemleri</span> <span>'+manageable.length+'</span></div><div class="eh-note" data-legacy-role-note>'+ (viewerRole==='owner'?'Kurucu üyeleri çıkarabilir ve yetki verip alabilir.':'Yetkili yalnızca normal üyeleri aileden çıkarabilir.')+'</div>';roomHubText(out.querySelector('[data-legacy-role-note]'),viewerRole==='owner'?'Kurucu üyeleri çıkarabilir ve yetki verip alabilir.':'Yetkili yalnızca normal üyeleri aileden çıkarabilir.');window.LidyaI18n?.apply(out);if(!manageable.length){out.insertAdjacentHTML('beforeend','<div class="eh-note" data-l10n="Yönetilecek üye yok.">Yönetilecek üye yok.</div>');return}manageable.forEach(m=>{const row=document.createElement('div');row.className='eh-family-row';const avatar=document.createElement('div');avatar.className='eh-family-avatar';avatar.textContent=m.avatar||'👤';const identity=document.createElement('div');identity.style.cssText='flex:1;min-width:0';const name=document.createElement('b');name.textContent=m.nickname;window.ErisRoleBadges?.bind(name,m);const meta=document.createElement('small');roomHubText(meta,'{0} · ID {1}',[()=>roomHubTr(m.role==='admin'?'Aile yetkilisi':'Üye'),m.public_id||m.user_id]);identity.append(name,meta);const menu=document.createElement('details');menu.className='eh-family-menu';const summary=document.createElement('summary');summary.textContent='⋯';menu.append(summary);const addAction=(label,run)=>{const b=document.createElement('button');roomHubText(b,label);b.onclick=()=>{if(!familyDiscoverValid(shell,membershipSession)||out.querySelector('.eh-family-confirm'))return;menu.open=false;const ask=document.createElement('div');ask.className='eh-family-confirm';const h=document.createElement('b');roomHubText(h,label==='Ailemden çıkar'?'Üyeyi aileden çıkarmayı onaylıyor musunuz?':label==='Kurucu yap'?'Aile sahipliğini bu üyeye devretmeyi onaylıyor musunuz?':(m.role==='admin'?'Yetki almayı onaylıyor musunuz?':'Bu üyeye yetki vermeyi onaylıyor musunuz?'));const d=document.createElement('small');roomHubText(d,'{0} için bu işlem uygulanacak.',[m.nickname]);const controls=document.createElement('div');controls.className='eh-family-confirm-actions';const accept=document.createElement('button');roomHubText(accept,'Kabul et');const reject=document.createElement('button');roomHubText(reject,'Reddet');reject.onclick=()=>{ask.remove();if(label==='Yetki ver')window.toast?.(roomHubFormat('{0} adlı kullanıcıya yetki verme işlemi reddedildi.',[m.nickname]))};accept.onclick=async()=>{if(accept.disabled||!familyDiscoverValid(shell,membershipSession)||!ask.isConnected)return;accept.disabled=reject.disabled=true;try{await run();if(!familyDiscoverValid(shell,membershipSession))return;ask.remove();if(label==='Kurucu yap'){window.toast?.(roomHubFormat('{0} yeni aile kurucusu oldu.',[m.nickname]));await family(panel);return}window.toast?.(roomHubFormat(label==='Ailemden çıkar'?'{0} adlı kullanıcı aileden çıkarıldı.':'{0} adlı kullanıcıya yetki işlemi uygulandı.',[m.nickname]));shell.querySelector('[data-action=manage]').click()}catch(err){window.toast?.(err.message);accept.disabled=reject.disabled=false}};controls.append(accept,reject);ask.append(h,d,controls);out.append(ask)};menu.append(b)};addAction('Ailemden çıkar',()=>api('/families/'+encodeURIComponent(id)+'/members/'+encodeURIComponent(m.user_id),{method:'DELETE'}));if(viewerRole==='owner'){addAction(m.role==='admin'?'Yetki al':'Yetki ver',()=>api('/families/'+encodeURIComponent(id)+'/members/'+encodeURIComponent(m.user_id),{method:'PATCH',body:JSON.stringify({user_id:m.user_id,role:m.role==='admin'?'member':'admin'})}));addAction('Kurucu yap',()=>api('/families/'+encodeURIComponent(id)+'/transfer-ownership',{method:'POST',body:JSON.stringify({user_id:m.user_id})}))}row.append(avatar,identity,menu);out.append(row)})}catch(err){window.toast?.(err.message)}};
      // ERIS_FAMILY_V2_INTEGRATION: progressive enhancement after all handlers.
      try {
        if (!window.__erisFamilyV2Ready) {
          window.__erisFamilyV2Ready = new Promise((resolve,reject)=>{
            const script=document.createElement('script');
            const source=document.querySelector('script[src*="feature-hub-live.js"]');
            script.src=new URL('family-v2.js?v=king-global-avatar-v51i',source?.src||location.href).href;
            script.onload=resolve;script.onerror=()=>reject(new Error('Aile V2 dosyası yüklenemedi'));
            document.head.appendChild(script);
          });
        }
        await window.__erisFamilyV2Ready;
        await window.ErisFamilyV2?.enhance(shell,f,members,viewerRole,api,()=>family(panel));
      } catch(error) { console.error('Family V3 load failed:',error); const alert=document.createElement('div');alert.className='eh-note';alert.setAttribute('role','alert');roomHubText(alert,'Yeni Aile Merkezi yüklenemedi. Sayfayı yenileyin. Sorun sürerse destek ekibine bildirin.');shell.prepend(alert); }
      shell.querySelectorAll('[data-family-discover]').forEach(el=>el.closest('section')?.remove());
      // FAMILY_PREMIUM_DISCOVERY_GUARD: aile üyelerine keşfet gösterilmez.
    }catch(e){shell.innerHTML='<div class="eh-family-empty"></div>';roomHubText(shell.firstElementChild,'Aile bilgileri alınamadı: {0}',[e.message||''])}
  }
  async function renderFamilyDiscover(shell,alreadyMember){
    if(alreadyMember)return;
    const session=familyDiscoverToken();
    const valid=()=>familyDiscoverValid(shell,session);
    if(!valid())return;
    try{
      const rows=await api('/families/discover?limit=12');
      if(!valid())return;
      const section=document.createElement('section');
      section.innerHTML='<div class="eh-family-section-title" style="margin-top:20px"><span data-l10n="Aile keşfet">Aile keşfet</span> <span>›</span></div><div data-family-discover></div>';
      const list=section.querySelector('[data-family-discover]');
      if(!rows.length){list.innerHTML='<div class="eh-note" data-l10n="Şu anda keşfedilecek aile yok.">Şu anda keşfedilecek aile yok.</div>';}
      rows.forEach(f=>{
        const card=document.createElement('article');card.className='eh-card';card.style.margin='8px 0';
        const status=f.is_member?'Bu ailenin üyesisin':f.application_status==='pending'?'Başvurun bekliyor':f.application_status==='rejected'?'Başvurun reddedildi · Yeniden başvur':'＋ Başvur';
        card.innerHTML='<div style="display:flex;gap:10px;align-items:center"><div class="eh-family-crest" style="width:48px;height:48px;border-radius:15px;font-size:22px">♛</div><div style="flex:1"><b></b><small data-family-discover-meta></small><small data-family-discover-owner></small></div></div><button class="eh-btn" type="button" style="margin-top:8px"></button>';
        card.querySelector('b').textContent=f.name??'';
        roomHubText(card.querySelector('[data-family-discover-meta]'),'Seviye {0} · {1}/{2} üye · #{3} sıra',[Number(f.level),Number(f.member_count),Number(f.capacity),Number(f.rank)]);
        roomHubText(card.querySelector('[data-family-discover-owner]'),'Kurucu · {0}',[()=>f.owner_name||roomHubTr('LidyaChat üyesi')]);
        const b=roomHubText(card.querySelector('button'),status);
        b.disabled=!!f.is_member||f.application_status==='pending';
        b.onclick=async()=>{
          if(b.disabled||!valid())return;
          b.disabled=true;roomHubText(b,'Başvuru gönderiliyor…');
          try{
            await api('/families/'+encodeURIComponent(f.id)+'/applications',{method:'POST',body:JSON.stringify({message:''})});
            if(!valid())return;
            roomHubText(b,'Başvurun iletildi');window.toast?.(roomHubTr('Aile başvurun gönderildi.'));
          }catch(e){if(valid()){roomHubText(b,status);b.disabled=false;window.toast?.(roomHubTr(e.message||'Aile başvurusu gönderilemedi.'));}}
        };
        list.append(card);
      });
      shell.append(section);window.LidyaI18n?.apply(section);
    }catch(_){
      if(!valid())return;
      const section=document.createElement('section');
      const note=document.createElement('div');note.className='eh-note';
      roomHubText(note,'Aileler yüklenemedi.');
      section.append(note,roomHubText(btn('Tekrar dene',()=>{section.remove();renderFamilyDiscover(shell,false); }),'Tekrar dene'));
      shell.append(section);
    }
  }
  async function discover(panel){
    panel.innerHTML='<div class="eh-note" data-disc-note></div><div class="eh-grid" id="ehDiscActions"></div><div id="ehDiscResults" style="margin-top:9px"></div>';
    roomHubText(panel.querySelector('[data-disc-note]'),'Konum/discovery izinleri backend tercihleriyle çalışır. Konum izni verilmeden yakın kullanıcılar listelenmez.');
    const g=panel.querySelector('#ehDiscActions'),out=panel.querySelector('#ehDiscResults');
    const render=(title,rows,empty='Sonuç bulunamadı.',args=[])=>{
      if(!out.isConnected||panel.querySelector('#ehDiscResults')!==out)return;
      const arr=Array.isArray(rows)?rows:(rows?.users||rows?.items||rows?.results||rows?.data||rows?.rooms||[]);
      const heading=document.createElement('div');heading.className='eh-kicker';roomHubText(heading,title);out.replaceChildren(heading);
      if(!arr.length){const note=document.createElement('div');note.className='eh-note';roomHubText(note,empty,args);out.append(note);return;}
      const grid=document.createElement('div');grid.className='eh-grid';
      for(const u of arr){
        const uid=u.user_id||u.id||u.user?.id||'',rid=u.room_id||u.room?.id||'';
        const card=document.createElement('div');card.className='eh-card';
        const name=document.createElement('b');name.dataset.erisRoleUser=String(uid);
        const raw=u.nickname||u.display_name||u.name||u.user?.nickname;
        if(raw)name.textContent=raw;else roomHubText(name,'Kullanıcı');
        const meta=document.createElement('small');const rawMeta=u.room_name||u.title||u.conversation_id||rid;
        if(u.distance_km!=null)meta.textContent=String(u.distance_km)+' km';else if(rawMeta)meta.textContent=rawMeta;else roomHubText(meta,'Eşleşme bulundu');
        card.append(name,meta);
        if(rid&&window.openRoom){const b=btn('Odayı aç',()=>{});b.dataset.discRoom=String(rid);roomHubText(b,'Odayı aç');card.append(b);}
        else if(uid&&window.ErisChatDM?.create){const b=btn('Sohbet',()=>{});b.dataset.discUser=String(uid);roomHubText(b,'Sohbet');card.append(b);}
        grid.append(card);
      }
      out.append(grid);
    };
    out.addEventListener('click',e=>{const rb=e.target.closest('[data-disc-room]');if(rb){window.openRoom?.(rb.dataset.discRoom);return;}const ub=e.target.closest('[data-disc-user]');if(ub){window.ErisChatDM?.create?.(ub.dataset.discUser,ub.dataset.discUser);}});
    const action=(key,fn)=>{const b=btn(key,fn);roomHubText(b,key);g.append(b);};
    action('Yakındakiler',async()=>{
      try{const x=await api('/discover/nearby');render('Yakındaki kullanıcılar',x,'Yakında kullanıcı yok.');}
      catch(e){render('Yakındaki kullanıcılar',[], 'Yakındakiler şu anda kullanılamıyor: {0}',[e.message||roomHubTr('servis hatası')]);}
    });
    action('Rastgele sohbet',async()=>{
      try{const x=await api('/discover/random-chat',{method:'POST'});render('Rastgele sohbet',x?.users||[x],'Eşleşme bulunamadı.');}
      catch(e){render('Rastgele sohbet',[], 'Rastgele sohbet şu anda kullanılamıyor: {0}',[e.message||roomHubTr('servis hatası')]);}
    });
    action('Rastgele oda',async()=>{
      try{const x=await api('/discover/random-room',{method:'POST'});render('Rastgele oda',x?.rooms||[x],'Uygun oda bulunamadı.');}
      catch(e){render('Rastgele oda',[], 'Rastgele oda şu anda kullanılamıyor: {0}',[e.message||roomHubTr('servis hatası')]);}
    });
  }
  async function profile(panel){
    try{
      const me=await api('/me');
      panel.innerHTML=`<div class="eh-card"><b data-eris-role-user="${esc(me.id)}">${esc(me.nickname||me.display_name||me.id)}</b><small>Lidya: ${me.lidya??0} • Cinsiyet: ${esc(me.gender||'-')}</small></div><div class="eh-grid" style="margin-top:8px"><div class="eh-card"><b>Avatar</b><small>${esc(me.avatar_asset||'varsayılan')}</small></div><div class="eh-card"><b>Çerçeve</b><small>${esc(me.frame_asset||'varsayılan')}</small></div></div><div id="ehSocial" class="eh-note" style="margin-top:8px">Sosyal istatistikler yükleniyor…</div>`;
      const id=me.id, social=panel.querySelector('#ehSocial');
      const loadCount=async(path)=>{
        try{
          const data=await api(path);
          return Array.isArray(data)?data.length:Number(data?.total??data?.count??0);
        }catch(e){return null;}
      };
      const [fans,gifts]=await Promise.all([
        loadCount(`/users/${encodeURIComponent(id)}/fans`),
        loadCount(`/users/${encodeURIComponent(id)}/profile-gifts`)
      ]);
      const fanText=fans===null?'Kullanılamıyor':String(fans);
      const giftText=gifts===null?'Kullanılamıyor':String(gifts);
      social.outerHTML=`<div class="eh-kicker">Sosyal profil</div><div class="eh-grid"><div class="eh-card"><b>Hayran</b><small>${fanText}</small></div><div class="eh-card"><b>Profil hediyesi</b><small>${giftText}</small></div></div>`;
    }catch(e){panel.innerHTML=`<div class="eh-err">${esc(e.message||'Profil yüklenemedi.')}</div>`;}
  }
  async function privacy(panel){
    try{
      const p=await api('/me/privacy');
      window.ErisNotifications?.apply(p); const labels={hide_vip:'VIP görünürlüğünü gizle',hide_location:'Konumu gizle',hide_notifications:'Bildirimleri gizle'};const entries=Object.keys(labels).map(key=>[key,!!p[key]]);
      panel.innerHTML='<div class="eh-note">VIP görünürlüğünü, konumunu ve bildirimlerini yönet.</div><div id="privacyRows"></div><div id="privacyStatus" class="eh-note" style="margin-top:8px">Değişiklikler kaydedildiğinde burada gösterilir.</div>';
      const rows=panel.querySelector('#privacyRows'),status=panel.querySelector('#privacyStatus');
      if(!entries.length){rows.innerHTML='<div class="eh-card"><b>Gizlilik ayarı bulunamadı</b><small>Backend henüz bu hesap için görünürlük alanı döndürmedi.</small></div>';return;}
      entries.forEach(([key,val])=>{
        const row=document.createElement('label');row.className='eh-row';
        row.innerHTML=`<span>${esc(labels[key])}</span><input type="checkbox" ${val?'checked':''}></label>`;
        const input=row.querySelector('input');
        input.onchange=async e=>{
          input.disabled=true;
          try{
            const saved=await api('/me/privacy',{method:'PATCH',body:JSON.stringify({[key]:e.target.checked})});window.ErisNotifications?.apply(saved);
            status.textContent='✓ '+key+' gizlilik ayarı güncellendi.';
          }catch(err){
            e.target.checked=!e.target.checked;
            status.textContent='Güncelleme başarısız: '+(err.message||'bilinmeyen hata');
          }finally{input.disabled=false;}
        };
        rows.append(row);
      });
    }catch(e){panel.innerHTML=`<div class="eh-err">${esc(e.message||'Gizlilik ayarları alınamadı.')}</div>`;}
  }
  async function support(panel){
    panel.innerHTML='<div class="eh-note">Destek kaydı oluştur, önceki taleplerini ve yönetici yanıtlarını buradan takip et.</div><form id="ehSupportForm"><select class="eh-input" name="category" required><option value="account">Hesap</option><option value="payment">Ödeme ve bakiye</option><option value="safety">Güvenlik</option><option value="bug">Teknik sorun</option><option value="other">Diğer</option></select><input class="eh-input" name="subject" maxlength="120" required placeholder="Konu"><textarea class="eh-input" name="message" maxlength="4000" minlength="3" required rows="4" placeholder="Sorunu açıkla"></textarea><button class="eh-btn" type="submit">Destek talebi gönder</button><span class="eh-note" data-support-status role="status"></span></form><div class="eh-kicker" style="margin-top:12px">Destek kayıtlarım</div><div data-support-list>Yükleniyor…</div><div data-support-detail></div>';
    const form=panel.querySelector('#ehSupportForm'),status=form.querySelector('[data-support-status]'),list=panel.querySelector('[data-support-list]'),detail=panel.querySelector('[data-support-detail]');
    const stateLabel=value=>({pending:'Beklemede',open:'Açık',accepted:'İşlemde',rejected:'Reddedildi',closed:'Kapatıldı'}[value]||value||'Durum bilinmiyor');
    async function showTicket(id){
      detail.textContent=(globalThis.window?.LidyaI18n?.t?.("Kayıt yükleniyor…")??"Kayıt yükleniyor…");
      try{const ticket=await api('/support/tickets/'+encodeURIComponent(id));detail.replaceChildren();const card=document.createElement('div');card.className='eh-card';const title=document.createElement('b');title.textContent=ticket.subject;const meta=document.createElement('small');meta.textContent='Durum: '+stateLabel(ticket.status)+' • '+ticket.category;const original=document.createElement('p');original.textContent=ticket.message;card.append(title,meta,original);detail.append(card);
        const messages=document.createElement('div');messages.className='eh-note';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(messages,"Yanıtlar",[],"textContent"):messages.textContent="Yanıtlar");detail.append(messages);for(const row of ticket.messages||[]){const item=document.createElement('div');item.className='eh-row';item.textContent=(row.sender_role==='US'?'Sen':'Destek ekibi')+': '+row.message;messages.append(item)}
        if(['pending','open','accepted'].includes(ticket.status)){const reply=document.createElement('div');reply.style.cssText='display:flex;gap:6px;margin-top:8px';reply.innerHTML='<input class="eh-input" maxlength="4000" placeholder="Yanıt yaz"><button type="button" class="eh-btn">Gönder</button>';reply.querySelector('button').onclick=async()=>{const input=reply.querySelector('input'),message=input.value.trim();if(!message)return;const button=reply.querySelector('button');button.disabled=true;try{await api('/support/tickets/'+encodeURIComponent(id)+'/messages',{method:'POST',body:JSON.stringify({message})});await showTicket(id)}catch(error){window.toast?.(error.message||'Yanıt gönderilemedi.');button.disabled=false}};detail.append(reply)}
      }catch(error){detail.textContent=error.message||'Destek kaydı açılamadı.'}
    }
    async function loadTickets(){try{const rows=await api('/support/tickets');list.replaceChildren();if(!rows.length){list.textContent=(globalThis.window?.LidyaI18n?.t?.("Henüz destek kaydı yok.")??"Henüz destek kaydı yok.");return}for(const ticket of rows){const row=document.createElement('div');row.className='eh-row';const label=document.createElement('span');label.textContent=ticket.subject+' • '+stateLabel(ticket.status);const open=btn('Aç',()=>showTicket(ticket.id),true);row.append(label,open);list.append(row)}}catch(error){list.textContent=error.message||'Destek kayıtları yüklenemedi.'}}
    form.onsubmit=async event=>{event.preventDefault();const data=new FormData(form),button=form.querySelector('button[type="submit"]');button.disabled=true;status.textContent=(globalThis.window?.LidyaI18n?.t?.("Gönderiliyor…")??"Gönderiliyor…");try{await api('/support/tickets',{method:'POST',body:JSON.stringify({category:data.get('category'),subject:String(data.get('subject')||'').trim(),message:String(data.get('message')||'').trim()})});form.reset();status.textContent=(globalThis.window?.LidyaI18n?.t?.("Talep gönderildi.")??"Talep gönderildi.");await loadTickets()}catch(error){status.textContent=error.message||'Talep gönderilemedi.'}finally{button.disabled=false}};
    await loadTickets();
  }
  function report(panel){panel.innerHTML='<div class="eh-note">İhlal gördüğün kullanıcıyı, odayı veya mesajı bildir. Bir hedef seçip kategori ve açıklama ekle.</div><div class="eh-grid"><label>Kullanıcı ID (isteğe bağlı)<input id="ehTarget" class="eh-input" inputmode="numeric" autocomplete="off" placeholder="Örn. 0038121455"></label><label>Oda ID (isteğe bağlı)<input id="ehRoom" class="eh-input" inputmode="numeric" autocomplete="off" placeholder="Oda numarası"></label></div><label>Mesaj ID (isteğe bağlı)<input id="ehMsg" class="eh-input" inputmode="numeric" placeholder="Mesaj numarası"></label><label>Kategori<select id="ehCat" class="eh-input"><option value="">Kategori seç</option><option value="harassment">Taciz veya zorbalık</option><option value="spam">Spam</option><option value="inappropriate">Uygunsuz içerik</option><option value="impersonation">Taklit veya sahte hesap</option><option value="other">Diğer</option></select></label><label>Açıklama<textarea id="ehReason" class="eh-input" rows="4" maxlength="2000" placeholder="Ne olduğunu kısaca açıkla"></textarea></label><div id="ehReportStatus" class="eh-note" role="status" aria-live="polite">Henüz gönderilmedi.</div><div id="ehReportBtn"></div>';const root=panel.querySelector('#ehReportBtn'),status=panel.querySelector('#ehReportStatus');root.append(btn('Şikayeti gönder',async()=>{const category=panel.querySelector('#ehCat').value.trim(),reason=panel.querySelector('#ehReason').value.trim(),target=panel.querySelector('#ehTarget').value.trim(),room=panel.querySelector('#ehRoom').value.trim(),message=panel.querySelector('#ehMsg').value.trim();if(!category||reason.length<3){status.textContent=(globalThis.window?.LidyaI18n?.t?.("Kategori seçip en az 3 karakterlik açıklama yaz.")??"Kategori seçip en az 3 karakterlik açıklama yaz.");return}if(!target&&!room&&!message){status.textContent=(globalThis.window?.LidyaI18n?.t?.("Kullanıcı, oda veya mesaj ID gir.")??"Kullanıcı, oda veya mesaj ID gir.");return}if(message&&!Number.isSafeInteger(Number(message))){status.textContent=(globalThis.window?.LidyaI18n?.t?.("Mesaj ID sayısal olmalı.")??"Mesaj ID sayısal olmalı.");return}const buttonEl=root.querySelector('button');if(buttonEl)buttonEl.disabled=true;status.textContent=(globalThis.window?.LidyaI18n?.t?.("Şikayet gönderiliyor…")??"Şikayet gönderiliyor…");try{const [user,roomRecord]=await Promise.all([target?api('/users/'+encodeURIComponent(target)):null,room?api('/rooms/'+encodeURIComponent(room)):null]);const payload={target_user_id:user?.id||null,room_id:roomRecord?.id||null,message_id:message?Number(message):null,category,reason};await api('/reports',{method:'POST',body:JSON.stringify(payload)});status.textContent=(globalThis.window?.LidyaI18n?.t?.("Şikayetin alındı. Güvenlik ekibi inceleyecek.")??"Şikayetin alındı. Güvenlik ekibi inceleyecek.");panel.querySelector('#ehCat').value='';panel.querySelector('#ehReason').value='';}catch(e){status.textContent='Gönderilemedi: '+(e.message||'servis hatası');}finally{if(buttonEl)buttonEl.disabled=false;}}));}
  // Main VIP page uses vip-rewards-live.js; this hub keeps its own VIP tab renderer.
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

/* ERIS FAMILY PREMIUM UI V2 */
;(()=>{
  if(document.getElementById('erisFamilyPremiumV2'))return;
  const s=document.createElement('style');
  s.id='erisFamilyPremiumV2';
  s.textContent=`
  .eh-family-shell{
    --ef-line:var(--ui-line);
    --ef-soft:var(--ui-raised);
    --ef-muted:var(--ui-muted);
    color:var(--ui-ink);
    padding-bottom:28px
  }

  .eh-family-hero{
    padding:20px!important;
    border:1px solid var(--ui-line)!important;
    border-radius:26px!important;
    background:
      radial-gradient(circle at 92% 5%,color-mix(in srgb, var(--ui-button) 13%, transparent) 0,transparent 28%),
      radial-gradient(circle at 4% 100%,color-mix(in srgb, var(--ui-button) 14%, transparent) 0,transparent 38%),
      linear-gradient(145deg,var(--ui-panel) 0%,var(--ui-panel) 52%,var(--ui-panel) 100%)!important;
    box-shadow:0 18px 55px var(--ui-shadow),inset 0 1px var(--ui-shadow);
  }

  .eh-family-head{gap:15px!important}

  .eh-family-crest{
    width:76px!important;height:76px!important;
    border-radius:23px!important;
    border:1px solid var(--ui-line)!important;
    box-shadow:0 10px 30px var(--ui-shadow),0 0 28px var(--ui-shadow)!important;
  }

  .eh-family-head b{
    font-size:20px!important;
    letter-spacing:-.3px
  }

  .eh-family-meta{
    color:var(--ui-muted)!important;
    font-size:11px!important;
    line-height:1.55!important
  }

  .eh-family-level{
    min-width:48px;
    text-align:center;
    font-size:31px!important;
    color:var(--ui-gold)!important;
    text-shadow:0 0 22px var(--ui-shadow)
  }

  .eh-family-progress{
    height:9px!important;
    margin:17px 0 8px!important;
    background:color-mix(in srgb, var(--ui-panel) 5%, transparent)!important;
    border:1px solid var(--ui-line)
  }

  .eh-family-progress i{
    background:linear-gradient(90deg,var(--ui-button),var(--ui-button) 48%,var(--ui-button))!important;
    box-shadow:0 0 16px var(--ui-shadow)
  }

  .eh-family-progress-label{
    font-size:10px!important;
    color:var(--ui-muted)!important
  }

  [data-action="family-avatar"]{
    width:100%!important;
    min-height:45px!important;
    margin:12px 0 4px!important;
    border-radius:15px!important;
    border:1px solid var(--ui-line)!important;
    background:linear-gradient(180deg,color-mix(in srgb, var(--ui-raised) 4%, transparent),color-mix(in srgb, var(--ui-raised) 2%, transparent))!important;
    color:var(--ui-ink)!important;
    font-size:11px!important;
    font-weight:800!important
  }

  .eh-family-actions{
    grid-template-columns:repeat(2,minmax(0,1fr))!important;
    gap:9px!important;
    margin:12px 0 20px!important
  }

  .eh-family-actions button{
    position:relative;
    min-height:58px!important;
    padding:10px 12px!important;
    border:1px solid var(--ui-line)!important;
    border-radius:17px!important;
    background:linear-gradient(145deg,var(--ui-raised),var(--ui-raised))!important;
    box-shadow:inset 0 1px var(--ui-shadow),0 6px 18px var(--ui-shadow);
    color:var(--ui-ink)!important;
    font-size:11px!important;
    font-weight:850!important;
    transition:transform .15s,border-color .15s,background .15s
  }

  .eh-family-actions button:active{
    transform:scale(.975);
    background:var(--ui-raised)!important
  }

  .eh-family-actions button[data-action="members"]{
    border-color:var(--ui-line)!important
  }

  .eh-family-actions button[data-action="chat"]{
    border-color:#58b7ff25!important
  }

  .eh-family-actions button[data-action="invite"],
  .eh-family-actions button[data-action="applications"],
  .eh-family-actions button[data-action="manage"]{
    border-color:var(--ui-line)!important
  }

  .eh-family-actions button[data-action="donate"]{
    border-color:#65d9d72b!important
  }

  .eh-family-actions button[data-action="leave"]{
    color:var(--ui-danger)!important;
    border-color:var(--ui-line)!important;
    background:linear-gradient(145deg,var(--ui-raised),var(--ui-raised))!important
  }

  .eh-family-section-title{
    margin:23px 2px 12px!important;
    padding-bottom:10px;
    border-bottom:1px solid var(--ui-line);
    font-size:15px!important;
    letter-spacing:-.2px
  }

  .eh-family-member-strip{
    display:grid!important;
    grid-template-columns:repeat(2,minmax(0,1fr));
    gap:9px!important;
    overflow:visible!important;
    padding:0!important
  }

  .eh-family-person{
    min-width:0!important;
    min-height:115px;
    padding:14px 8px 11px;
    border:1px solid var(--ui-line);
    border-radius:18px;
    background:linear-gradient(145deg,var(--ui-panel),var(--ui-panel));
    box-shadow:inset 0 1px var(--ui-shadow);
    text-align:center!important
  }

  .eh-family-avatar{
    width:62px!important;height:62px!important;
    margin:0 auto 8px!important;
    border:2px solid var(--ui-line)!important;
    box-shadow:0 0 0 3px var(--ui-shadow),0 8px 22px var(--ui-shadow);
  }

  .eh-family-vip{
    right:-8px!important;
    bottom:-4px!important;
    padding:3px 7px!important;
    border:1px solid var(--ui-line);
    background:var(--ui-button)!important;
    box-shadow:0 4px 12px var(--ui-shadow)
  }

  .eh-family-person b{
    max-width:100%!important;
    padding:0 3px;
    font-size:11px!important
  }

  .eh-family-role{
    margin-top:6px!important;
    padding:4px 9px!important;
    background:linear-gradient(135deg,color-mix(in srgb, var(--ui-button) 19%, transparent),color-mix(in srgb, var(--ui-button) 13%, transparent))!important;
    border:1px solid var(--ui-line);
    color:var(--ui-gold)!important;
    font-size:8px!important;
    font-weight:850
  }

  .eh-family-row{
    min-height:68px;
    padding:10px!important;
    margin-bottom:7px;
    border:1px solid var(--ui-line)!important;
    border-radius:15px;
    background:color-mix(in srgb, var(--ui-raised) 2%, transparent)
  }

  .eh-family-row .eh-family-avatar{
    width:48px!important;height:48px!important;
    margin:0!important
  }

  .eh-family-empty{
    border-radius:17px!important;
    border-color:var(--ui-line)!important;
    background:color-mix(in srgb, var(--ui-panel) 2%, transparent)!important
  }

  .eh-family-inline input,.eh-family-form input{
    min-height:44px;
    border-color:var(--ui-line)!important;
    background:color-mix(in srgb, var(--ui-panel) 3%, transparent)!important
  }

  @media(max-width:380px){
    .eh-family-hero{padding:16px!important}
    .eh-family-crest{width:66px!important;height:66px!important}
    .eh-family-level{font-size:27px!important}
    .eh-family-actions button{min-height:54px!important;font-size:10px!important}
  }
  `;
  document.head.appendChild(s);
})();
