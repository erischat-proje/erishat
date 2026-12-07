/* Room controls, floating room and contribution ranking. */
(() => {
  const tr=key=>window.LidyaI18n?.t(key)??key;

  function roomText(node,key){
    if(!node)return;
    node.setAttribute('data-l10n',key);
    node.textContent=tr(key);
  }

  function roomAttr(node,attr,key){
    if(!node)return;
    node.setAttribute('data-l10n-'+attr,key);
    node.setAttribute(attr,tr(key));
  }

  const locale=()=>window.LidyaI18n?.language()==='az'
    ?'az-AZ':'tr-TR';
  const surface = () => document.getElementById('erisRoomSurface');
  const roomId = () => String(window.ErisCurrentRoomId || window.currentRoomId || '');
  const api = (id, period) => window.ErisPlatform.api(`/rooms/${encodeURIComponent(id)}/gift-leaderboard?period=${period}`);
  // ROOM_CONTRIBUTION_V1_BEGIN
  function formatContribution(value){
    if(typeof value==='number' &&
       (!Number.isSafeInteger(value)||value<0))
      return '—';

    if(!['number','string','bigint'].includes(typeof value))
      return '—';

    if(!/^[0-9]+$/.test(String(value)))return '—';

    const total=BigInt(value);
    const units=[
      [1000000000000n,'T'],
      [1000000000n,'B'],
      [1000000n,'M'],
      [1000n,'K']
    ];

    for(const [base,suffix] of units){
      if(total>=base){
        const whole=total/base;
        const remainder=(total%base)*1000n/base;
        const fraction=String(remainder)
          .padStart(3,'0').replace(/0+$/,'');

        return String(whole)
          +(fraction?'.'+fraction:'')
          +suffix;
      }
    }
    return String(total);
  }
  // ROOM_CONTRIBUTION_V1_END

  function updateContribution(event){
    const room=event?.detail?.room;
    const active=roomId();
    if(!room||!active)return;

    if(String(room.id)!==active &&
       String(room.public_id)!==active)return;

    const button=surface()?.querySelector(
      '#erisRoomContributionButton'
    );
    const amount=button?.querySelector(
      '.lidya-contribution-total'
    );
    if(!amount)return;

    const formatted=formatContribution(room.spent_lidya);
    if(amount.textContent!==formatted)
      amount.textContent=formatted;
  }


  function contributionStyle(node,styles){
    if(!node)return;
    for(const [key,value] of Object.entries(styles)){
      if(node.style.getPropertyValue(key)!==value ||
         node.style.getPropertyPriority(key)!=='important'){
        node.style.setProperty(key,value,'important');
      }
    }
  }

  function cleanContributionButton(){
    const button=surface()?.querySelector(
      '#erisRoomContributionButton'
    );
    if(!button)return;

    button.dataset.lidyaDynamic='1';
    button.removeAttribute('data-l10n');
    roomAttr(button,'aria-label','Oda katkısı');

    let amount=button.querySelector(
      '.lidya-contribution-total'
    );

    if(!amount){
      amount=document.createElement('span');
      amount.className='lidya-contribution-total';
      amount.dataset.lidyaDynamic='1';
      amount.textContent='—';
      button.append(amount);
    }

    contributionStyle(button,{
      'background':'var(--rc-total-bg)',
      'background-image':'none',
      'color':'var(--rc-total-ink)',
      '-webkit-text-fill-color':'var(--rc-total-ink)',
      'text-shadow':'none'
    });

    contributionStyle(amount,{
      'color':'var(--rc-total-ink)',
      '-webkit-text-fill-color':'var(--rc-total-ink)',
      'white-space':'nowrap',
      'font-weight':'800',
      'text-shadow':'none'
    });

    for(const node of [...button.childNodes]){
      if(node===amount)continue;
      if(node.nodeType===1 &&
         node.classList.contains('rp-icon'))continue;
      node.remove();
    }
  }

  function polishContributionDialog(){
    const d=dialog();
    if(!d)return;

    d.classList.add('lidya-contribution-dialog');

    contributionStyle(d.querySelector('.rc-panel'),{
      'background':'var(--rc-window-bg)',
      'color':'var(--rc-window-ink)'
    });

    for(const heading of d.querySelectorAll('header h2,header small,.rc-list')){
      contributionStyle(heading,{
        'color':'var(--rc-window-ink)',
        '-webkit-text-fill-color':'var(--rc-window-ink)',
        'text-shadow':'none'
      });
    }

    contributionStyle(d.querySelector('.rc-periods'),{
      'display':'grid',
      'grid-template-columns':'repeat(4,minmax(0,1fr))',
      'gap':'5px',
      'overflow':'visible'
    });

    for(const button of d.querySelectorAll('[data-period]')){
      const key=labels[button.dataset.period];
      if(!key)continue;

      button.dataset.lidyaDynamic='1';
      button.removeAttribute('data-l10n');
      button.classList.add('lidya-contribution-period');

      let label=button.querySelector(
        '.lidya-contribution-period-label'
      );

      if(!label){
        label=document.createElement('span');
        label.className='lidya-contribution-period-label';
        button.replaceChildren(label);
      }

      roomText(label,key);

      contributionStyle(button,{
        'background-image':'none',
        'background':button.dataset.period===activePeriod
          ?'var(--rc-period-active-bg)'
          :'var(--rc-period-bg)',
        'width':'100%',
        'min-width':'0',
        'padding':'6px 2px',
        'justify-content':'center',
        'color':'var(--rc-period-ink)',
        '-webkit-text-fill-color':'var(--rc-period-ink)',
        'white-space':'nowrap',
        'text-shadow':'none'
      });

      contributionStyle(label,{
        'color':'var(--rc-period-ink)',
        '-webkit-text-fill-color':'var(--rc-period-ink)',
        'font-family':'system-ui,sans-serif',
        'font-size':'clamp(10px,3vw,12px)',
        'white-space':'nowrap',
        'word-break':'normal',
        'overflow-wrap':'normal',
        'text-shadow':'none'
      });
    }
  }

  let minimized = false;
  let activePeriod = 'daily';
  let requestNumber = 0;
  const labels = {daily:'Günlük',weekly:'Haftalık',monthly:'Aylık',season:'Sezonluk'};
  const bubble = document.createElement('button');
  bubble.id = 'erisRoomFloatingBubble'; bubble.type = 'button'; bubble.hidden = true;
  roomAttr(bubble,'aria-label','Odaya geri dön');
  bubble.innerHTML = '<span aria-hidden="true">⌂</span><small data-l10n="Odaya dön">Odaya dön</small>';
  document.body.appendChild(bubble);
  window.LidyaI18n?.apply(bubble);
  const exitTarget = document.createElement('div');
  exitTarget.id = 'erisRoomBubbleExit'; exitTarget.hidden = true;
  exitTarget.setAttribute('aria-hidden', 'true');
  exitTarget.innerHTML = '<span>×</span>';
  document.body.appendChild(exitTarget);
  const overExit = () => {
    const b=bubble.getBoundingClientRect(), x=exitTarget.getBoundingClientRect();
    return b.left+b.width/2 >= x.left && b.left+b.width/2 <= x.right && b.top+b.height/2 >= x.top && b.top+b.height/2 <= x.bottom;
  };
  const hideExit = () => {exitTarget.hidden=true;exitTarget.classList.remove('near')};
  let start = null, moved = false;
  bubble.addEventListener('pointerdown', e => {
    start = {x:e.clientX, y:e.clientY, left:bubble.getBoundingClientRect().left, top:bubble.getBoundingClientRect().top};
    moved = false; exitTarget.hidden=false; bubble.setPointerCapture(e.pointerId);
  });
  bubble.addEventListener('pointermove', e => {
    if (!start) return;
    const dx=e.clientX-start.x, dy=e.clientY-start.y;
    if (Math.abs(dx)+Math.abs(dy)<6 && !moved) return;
    moved=true;
    const left=Math.min(window.innerWidth-bubble.offsetWidth-8,Math.max(8,start.left+dx));
    const top=Math.min(window.innerHeight-bubble.offsetHeight-8,Math.max(8,start.top+dy));
    bubble.style.left=left+'px';bubble.style.top=top+'px';bubble.style.right='auto';bubble.style.bottom='auto';
    exitTarget.classList.toggle('near',overExit());
  });
  bubble.addEventListener('pointerup', () => {
    const exit=moved&&overExit();start=null;hideExit();
    if(exit){
      moved=true;minimized=false;bubble.hidden=true;
      bubble.style.left='';bubble.style.top='';bubble.style.right='';bubble.style.bottom='';
      Promise.resolve(window.closeRealRoom?.()).catch(e=>window.toast?.(tr(e.message||'Odadan çıkılamadı.')));
    }
  });
  bubble.addEventListener('pointercancel', () => { start=null;hideExit(); });
  bubble.onclick=() => {
    if (moved || !roomId()) return;
    clearSeatUi();
    minimized=false;bubble.hidden=true;hideExit();
    const s=surface();
    if(s){
      s.classList.add('show');
      s.style.setProperty('display','block','important');
    }
    window.ErisScreenProtection?.set?.('room',!!window.__erisCurrentRoomLocked);
  };
  function clearSeatUi(){
    document.getElementById('eris-seat-actions')?.remove();
    document.querySelector('.eris-seat-action-sheet')?.remove();
    window.ErisSeatPermissions?.closeUi?.();
    window.ErisRoomGiftUI?.close?.();
    window.ErisRoomMusicUI?.close?.();
    window.ErisChatRoomWallpaper?.close?.();
    document.getElementById('erischatGiftPanel')?.classList.remove('show');
    const music=document.getElementById('erisMusicPanel');if(music)music.style.display='none';
    document.getElementById('erisRoomWallpaperZoom')?.remove();
    document.getElementById('erisRoomWallpaperModal')?.remove();
  }
  function minimize(){
    if (!roomId()) return;
    clearSeatUi();
    const s=surface();
    minimized=true;
    if(s){
      s.classList.remove('show');
      s.style.setProperty('display','none','important');
    }
    bubble.hidden=false;
    window.ErisScreenProtection?.set?.('room',false);
  }
  function dialog(){
    const s=surface();if(!s)return null;
    let d=s.querySelector('#erisRoomContribution');
    if(d)return d;
    d=document.createElement('div');d.id='erisRoomContribution';d.hidden=true;
    d.innerHTML='<div class="rc-shade"></div><section class="rc-panel" role="dialog" aria-modal="true" aria-label="Oda katkısı" data-l10n-aria-label="Oda katkısı"><header><div><small data-l10n="LİDYACHAT · ODA">LİDYACHAT · ODA</small><h2>Oda katkısı</h2></div><button class="rc-close" type="button" aria-label="Kapat" data-l10n-aria-label="Kapat">×</button></header><nav class="rc-periods" aria-label="Sıralama dönemi" data-l10n-aria-label="Sıralama dönemi"></nav><div class="rc-list" aria-live="polite"></div></section>';
    roomText(
      d.querySelector('h2'),
      window.__erisCurrentCoupleId
        ?'Çift hediyesi':'Oda katkısı'
    );s.appendChild(d);
    d.querySelector('.rc-close').onclick=close;
    d.querySelector('.rc-shade').onclick=close;
    d.querySelector('.rc-periods').innerHTML=Object.entries(labels).map(([key,label])=>`<button type="button" data-period="${key}" data-l10n="${label}">${tr(label)}</button>`).join('');
    d.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>load(b.dataset.period));
    window.LidyaI18n?.apply(d);
    return d;
  }
  function close(){const d=dialog();if(d)d.hidden=true;requestNumber++;}
  async function load(period){
    const d=dialog(), id=roomId();if(!d || !id)return;roomText(
      d.querySelector('h2'),
      window.__erisCurrentCoupleId
        ?'Çift hediyesi':'Oda katkısı'
    );
    activePeriod=period;
    polishContributionDialog();
    d.querySelectorAll('[data-period]').forEach(b=>{const selected=b.dataset.period===period;b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected));});
    const list=d.querySelector('.rc-list');roomText(list,'Sıralama yükleniyor…');
    const request=++requestNumber;
    try{
      const rows=await api(id,period);
      if(request!==requestNumber||id!==roomId())return;
      list.removeAttribute('data-l10n');
      list.replaceChildren();
      if(!Array.isArray(rows)||!rows.length){roomText(
        list,
        'Bu dönemde henüz odaya hediye gönderilmedi.'
      );return;}
      for(const row of rows){
        const item=document.createElement('div');item.className='rc-row';
        const rank=document.createElement('span');rank.className='rc-rank';rank.textContent=String(row.rank||'');
        const avatar=document.createElement('span');avatar.className='rc-avatar';
        const asset=row.avatar_asset && window.ErisChatCosmetics?.assetUrl?.(row.avatar_asset);
        if(asset){const img=document.createElement('img');img.src=asset;img.alt='';avatar.appendChild(img)}else avatar.textContent=row.avatar||'◈';
        const name=document.createElement('span');name.className='rc-name';if(row.nickname)name.textContent=row.nickname;
        else roomText(name,'Kullanıcı');window.ErisRoleBadges?.bind(name,row);
        const amount=document.createElement('span');amount.className='rc-amount';const amountValue=Number(row.total_lidya||0);
        const formatted=()=>amountValue.toLocaleString(locale());

        if(window.LidyaI18n?.bindText){
          window.LidyaI18n.bindText(
            amount,'{0} Lidya',[formatted]
          );
        }else{
          amount.textContent=formatted()+' Lidya';
        }
        if(row.user_id){avatar.style.cursor='pointer';name.style.cursor='pointer';avatar.onclick=name.onclick=()=>window.ErisFloatingProfile?.open(row.user_id)}
        item.append(rank,avatar,name,amount);list.appendChild(item);
      }
    }catch(e){if(request===requestNumber)
        roomText(list,e.message||'Sıralama yüklenemedi.');}
  }
  function runRoomControl(kind){
    const id=roomId();
    if(!id)return window.toast?.(tr('Önce bir oda aç.'));
    try{
      if(kind==='gift'){
        if(typeof window.openRoomGift!=='function')throw new Error(tr('Hediye paneli hazır değil.'));
        window.openRoomGift(id);
      }else if(kind==='music'){
        if(typeof window.ErisChatMusic?.open!=='function')throw new Error(tr('Müzik paneli hazır değil.'));
        window.ErisChatMusic.open();
      }else if(kind==='wallpaper'){
        if(typeof window.ErisChatRoomWallpaper?.open!=='function')throw new Error(tr('Duvar kâğıdı paneli hazır değil.'));
        if(!window.__erisRoomPermissions?.is_owner)return window.toast?.(tr('Duvar kâğıdını yalnızca oda sahibi değiştirebilir.'));
        window.ErisChatRoomWallpaper.open(id,window.__erisLiveRoom||{id,is_owner:true});
      }
    }catch(error){window.toast?.(tr(error?.message||'Oda aracı açılamadı.'));}
  }
  function bindMediaControls(){
    const s=surface();if(!s)return;
    const map={erisRoomGift:'gift',erisRoomMusic:'music',erisRoomWallpaper:'wallpaper',erisRoomGiftInline:'gift'};
    for(const [id,kind] of Object.entries(map)){
      const button=s.querySelector('#'+id);if(!button)continue;
      button.dataset.erisMediaControl=kind;
      button.onclick=null;
    }
  }

  /* Tek medya event sahibi. Capture DEGIL: Ludo'nun document-capture guard'iyla
     listener sirasi yarisi olusmasin diye olay butondan document'a normal bubble ile gelir. */
  document.addEventListener('click',event=>{
    const host=surface();
    if(!host?.classList.contains('show'))return;
    const button=event.target instanceof Element ? event.target.closest('[data-eris-media-control]') : null;
    if(!button||!host.contains(button))return;
    event.preventDefault();
    event.stopPropagation();
    runRoomControl(button.dataset.erisMediaControl);
  });

  function setup(event){
    const s=surface();if(!s)return;
    bindMediaControls();
    const icons={
      erisRoomGift:'<rect x="3" y="9" width="18" height="12" rx="2"/><path d="M3 13h18M12 9v12M12 9C6 9 6 3 9 3c2 0 3 3 3 6Zm0 0c6 0 6-6 3-6-2 0-3 3-3 6Z"/>',
      erisRoomMusic:'<path d="M9 18V5l12-2v13M9 8l12-2"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
      erisRoomWallpaper:'<rect x="2" y="3" width="20" height="18" rx="2"/><circle cx="8" cy="9" r="2"/><path d="m3 18 6-5 4 3 3-3 5 5"/>'
    };
    for(const [id,paths] of Object.entries(icons)){
      const button=s.querySelector('#'+id);
      if(!button)continue;
      if(!button.querySelector('svg'))button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths+'</svg>';
      const label={erisRoomGift:'Hediye',erisRoomMusic:'Müzik',erisRoomWallpaper:'Duvar'}[id];
      roomAttr(
        button,'title',
        button.getAttribute('data-l10n-title')
        ||button.getAttribute('data-l10n-aria-label')
        ||button.getAttribute('aria-label')
        ||label
      );
      if(!button.querySelector('span')){const caption=document.createElement('span');roomText(caption,label);button.append(caption)}
    }
    const actions=s.querySelector('.eris-room-quick-actions');
    if(actions&&actions.parentElement!==s)s.appendChild(actions);
    const emblem=s.querySelector('.eris-room-emblem');
    if(emblem && emblem.tagName!=='BUTTON'){
      const home=document.createElement('button');home.id='erisRoomMinimize';home.type='button';home.className='eris-room-emblem';
      home.textContent='⌂';roomAttr(home,'title','Odayı balona küçült');
      roomAttr(home,'aria-label','Odayı balona küçült');
      home.onclick=minimize;emblem.replaceWith(home);
    }
    let contribution=s.querySelector('#erisRoomContributionButton');
    if(!contribution){
      contribution=document.createElement('button');
      contribution.id='erisRoomContributionButton';
      contribution.type='button';

      contribution.dataset.lidyaDynamic='1';
      roomAttr(contribution,'aria-label','Oda katkısı');

      const amount=document.createElement('span');
      amount.className='lidya-contribution-total';
      amount.dataset.lidyaDynamic='1';
      amount.textContent='—';

      contribution.append(amount);

      contribution.onclick=()=>{
        const d=dialog();
        d.hidden=false;
        polishContributionDialog();
        load(activePeriod);
        setTimeout(polishContributionDialog,0);
        setTimeout(polishContributionDialog,150);
      };

      s.appendChild(contribution);
    }

    cleanContributionButton();
    updateContribution(event);
    polishContributionDialog();
    bindMediaControls();
    if(minimized){minimized=false;bubble.hidden=true;hideExit();s.classList.add('show')}
  }
  window.addEventListener('erischat:room-opened',setup);
  window.addEventListener(
    'erischat:room-state-updated',
    e=>{
      cleanContributionButton();
      updateContribution(e);
    }
  );
  window.addEventListener('erischat:room-closed',()=>{
    const amount=surface()?.querySelector(
      '.lidya-contribution-total'
    );
    if(amount)amount.textContent='—';
  });
  window.addEventListener('erischat:room-closed',()=>{clearSeatUi();bubble.hidden=true;hideExit();minimized=false;close()});
  window.addEventListener('erischat:ludo-view-closed',clearSeatUi);
  const originalClose=window.closeRealRoom;
  if(typeof originalClose==='function')window.closeRealRoom=async(...args)=>{clearSeatUi();bubble.hidden=true;hideExit();minimized=false;close();return originalClose(...args)};
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog()?.hidden)close()});
})();
