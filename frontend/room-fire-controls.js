(()=>{
'use strict';

const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;
const room=()=>String(
 window.ErisCurrentRoomId||window.currentRoomId||''
);

const icons={
 fire:`<img class="lrf-premium-badge" src="./assets/room-fire/fire-badge.png" alt="" draggable="false">`,
 member:`<img class="lrf-premium-member" src="./assets/room-fire/member-icon.png" alt="" draggable="false">`
};

let state=null;
let panel=null;
let pending=false;

function close(){
 panel?.remove();
 panel=null;
}

function element(tag,label){
 const n=document.createElement(tag);
 if(label!==undefined)n.textContent=label;
 return n;
}

function openPanel(title){
 close();

 const d=element('dialog');
 d.className='lrf-dialog';
 d.dataset.lidyaDynamic='1';

 d.setAttribute('aria-label',title);
 const head=element('header');
 head.className='lrf-heading';

 const dismiss=element('button','×');
 dismiss.type='button';
 dismiss.className='lrf-close';
 dismiss.dataset.lidyaDynamic='1';
 dismiss.setAttribute('aria-label',t('Kapat','Bağla'));
 dismiss.onclick=close;

 head.append(element('h3',title),dismiss);
 d.append(head);

 const x=element('button',t('Vazgeç','İmtina et'));
 x.type='button';
 x.className='lrf-cancel';
 x.onclick=close;

 const body=element('div');
 d.append(body,x);

 document.body.append(d);
 panel=d;

 d.addEventListener('close',()=>{
  if(panel===d)close();
 });

 d.showModal();
 return body;
}

function valid(){
 return Boolean(
  state&&state.roomId===room()&&
  document.querySelector('#erisRoomSurface.show')
 );
}

function openMembershipJoin(){
 if(!valid()||!state.membership.can_subscribe)return;

 const id=state.roomId;
 const price=Number(state.membership.price_lidya);
 const sessionToken=window.ErisAuth?.getToken?.();

 const sameSession=()=>Boolean(
  sessionToken&&
  window.ErisAuth?.getToken?.()===sessionToken
 );

 if(!Number.isSafeInteger(price)||price<0)return;

 const body=openPanel(
  t('Odaya Üye Ol','Otağa üzv ol')
 );

 body.append(element('p',t(
  'Bu odanın kalıcı üyesi olmak ister misiniz?',
  'Bu otağın daimi üzvü olmaq istəyirsiniz?'
 )));

 const amount=element('strong',price===0
  ?t('Ücretsiz','Pulsuz')
  :price.toLocaleString(az()?'az-AZ':'tr-TR')+' Lidya');

 amount.className='lrf-price';
 body.append(amount);

 const join=element('button',t('Üye Ol','Üzv ol'));
 join.type='button';
 const paidAvailable=()=>price===0||
  state?.membership?.paid_membership_enabled===true;

 const currentOffer=()=>sameSession()&&valid()&&
  state.roomId===id&&
  state.membership.enabled===true&&
  state.membership.can_subscribe===true&&
  Number(state.membership.price_lidya)===price&&
  paidAvailable();

 join.disabled=pending||!paidAvailable();

 if(price>0&&!paidAvailable())body.append(element('p',t(
  'Ücretli üyelik henüz aktif değil.',
  'Ödənişli üzvlük hələ aktiv deyil.'
 )));

 if(price>0&&paidAvailable()){
  body.append(element('p',t(
   'Üyelik kalıcıdır. Belirtilen ücret bakiyenizden bir kez düşülür.',
   'Üzvlük daimidir. Göstərilən məbləğ balansınızdan bir dəfə çıxılır.'
  )));
 }

 join.onclick=async()=>{
  if(pending||!body.isConnected)return;

  if(!currentOffer()){
   close();
   window.toast?.(t(
    'Üyelik bilgileri değişti. Tekrar kontrol edin.',
    'Üzvlük məlumatları dəyişdi. Yenidən yoxlayın.'
   ));
   window.LidyaRoomFire?.refresh();
   return;
  }

  pending=true;
  join.disabled=true;

  try{
   await window.ErisPlatform.api(
    '/rooms/'+encodeURIComponent(id)+'/membership/join',
    {
     method:'POST',
     body:JSON.stringify({expected_price:price})
    }
   );

   if(!sameSession())return;

   // Wallet refresh is independent of purchase success.
   if(price>0){
    Promise.resolve().then(()=>{
     if(sameSession()){
      return window.ErisProfile?.refresh?.();
     }
    }).catch(error=>{
     console.warn('[Room Fire] Wallet refresh failed',error);
    });
   }

   if(room()===id&&valid()){
    if(panel===body.parentElement)close();
    window.toast?.(t('Üyelik tamamlandı','Üzvlük tamamlandı'));
    window.LidyaRoomFire?.refresh();
   }
  }catch(e){
   if(sameSession()&&body.isConnected&&room()===id){
    window.toast?.(e.message);
    join.disabled=!currentOffer();
    window.LidyaRoomFire?.refresh();
   }
  }finally{
   pending=false;
  }
 };

 body.append(join);
}

function openMembership(){
 if(!valid()||!state.membership?.enabled)return;
 const id=state.roomId, token=window.ErisAuth?.getToken?.();
 if(!token)return;
 const body=openPanel(t('Oda Üyeleri','Otaq üzvləri'));
 const current=()=>body.isConnected&&valid()&&room()===id&&
  window.ErisAuth?.getToken?.()===token;
 const api=(path,options)=>window.ErisPlatform.api(
  '/rooms/'+encodeURIComponent(id)+'/membership'+path,options);
 const controls=element('section');
 const list=element('section');list.className='lrf-members-list';
 body.append(controls,list);
 const m=state.membership;
 if(m.is_permanent_member){
  controls.append(element('p',t('Üyeliğiniz aktif','Üzvlüyünüz aktivdir')));
  const leave=element('button',t('Üyelikten ayrıl','Üzvlükdən çıx'));leave.type='button';
  leave.onclick=async()=>{
   if(!current()||pending)return;
   if(!window.confirm(t('Üyelikten ayrılmak istiyor musunuz? Ödenen ücret iade edilmez.','Üzvlükdən çıxmaq istəyirsiniz? Ödənilmiş məbləğ geri qaytarılmır.')))return;
   if(!current())return;
   pending=true;leave.disabled=true;
   try{
    await api('/leave',{method:'POST',body:JSON.stringify({})});
    if(current()){
     close();window.toast?.(t('Üyelikten ayrıldınız','Üzvlükdən çıxdınız'));
    }
   }catch(e){if(current())window.toast?.(t('İşlem başarısız. Tekrar deneyin.','Əməliyyat uğursuz oldu. Yenidən cəhd edin.'));}
   finally{pending=false;if(current())leave.disabled=false;window.LidyaRoomFire?.refresh();}
  };
  controls.append(leave);
 }else if(m.can_subscribe){
  const join=element('button',t('Üye ol','Üzv ol'));join.type='button';
  join.onclick=()=>{if(current())openMembershipJoin();};controls.append(join);
 }else if(!m.is_following&&!m.can_manage_fire){
  controls.append(element('p',t('Üye olmak için önce odayı takip edin.','Üzv olmaq üçün əvvəlcə otağı izləyin.')));
 }
 let offset=0,loading=false;
 const seen=new Set();
 const more=element('button',t('Daha fazla','Daha çox'));more.type='button';
 const message=element('p');
 body.append(message,more);
 function person(p){
  const row=element('div');row.className='lrf-member-row';
  const avatar=element('span','♟');avatar.className='lrf-member-avatar';
  const raw=p.avatar_asset||p.avatar;
  if(raw){try{
   const u=new URL(window.ErisChatCosmetics?.assetUrl?.(raw)||raw,location.href);
   if(['http:','https:'].includes(u.protocol)){
    const img=element('img');img.src=u.href;img.alt='';img.loading='lazy';
    img.onerror=()=>img.remove();avatar.append(img);
   }
  }catch{}}
  const info=element('div');info.append(element('strong',p.nickname||t('Kullanıcı','İstifadəçi')),
   element('small',p.role==='owner'?t('Oda sahibi','Otaq sahibi'):p.role==='moderator'?t('Moderatör','Moderator'):t('Üye','Üzv')));
  row.append(avatar,info);return row;
 }
 async function load(){
  if(!current()||loading||offset===null)return;
  loading=true;more.disabled=true;message.textContent=t('Yükleniyor…','Yüklənir…');
  try{
   const r=await api('/members?offset='+offset+'&limit=50');
   if(!current())return;
   if(offset===0){
    const staff=Array.isArray(r.staff)?r.staff:[];
    if(staff.length){list.append(element('h4',t('Oda yönetimi','Otaq idarəetməsi')));for(const p of staff)list.append(person(p));}
    list.append(element('h4',t('Kalıcı üyeler','Daimi üzvlər')));
   }
   const rows=Array.isArray(r.members)?r.members:[];
   for(const p of rows){if(!seen.has(p.user_id)){seen.add(p.user_id);list.append(person(p));}}
   if(offset===0&&!rows.length)list.append(element('p',t('Henüz üye yok','Hələ üzv yoxdur')));
   offset=r.next_offset??null;message.textContent='';more.hidden=offset===null;
   more.textContent=t('Daha fazla','Daha çox');
  }catch(e){if(current()){message.textContent=t('Üyeler yüklenemedi.','Üzvlər yüklənmədi.');more.hidden=false;more.textContent=t('Tekrar dene','Yenidən cəhd et');}}
  finally{loading=false;if(current())more.disabled=false;}
 }
 more.onclick=load;load();
}

function openFire(){
 if(!valid()||!state.fire?.can_manage)return;

 const body=openPanel(t('Oda Ateşi','Otaq alovu'));

 body.append(element('p',t(
  'Takipçi daveti, Normal Ateş ve Mor Ateş',
  'İzləyici dəvəti, Normal alov və Bənövşəyi alov'
 )));
 const members=element('button',t('Oda Üyeleri','Otaq üzvləri'));
 members.type='button';members.onclick=openMembership;body.parentElement.insertBefore(members,body);

 window.dispatchEvent(new CustomEvent(
  'lidyachat:room-fire-menu-opened',{
   detail:{body,state}
  }
 ));
}

function renderFlame(node,active){
 const kind=active.kind;
 const key='burning-'+kind;

 if(node.dataset.visual!==key){
  node.dataset.visual=key;

  node.innerHTML=`
   <picture class="lrf-approved-flame" aria-hidden="true">
    <source media="(prefers-reduced-motion: reduce)"
     srcset="./assets/room-fire/${kind}-still.png">
    <img src="./assets/room-fire/${kind}.gif" alt=""
     draggable="false">
   </picture>
   <small class="lrf-counter"></small>`;
 }

 node.dataset.activeFire=kind;

 const target=kind==='purple'?30:10;

 const arrived=Math.max(0,Math.min(
  target,Number(active.arrived)||0
 ));

 node.querySelector('.lrf-counter').textContent=
  arrived+'/'+target;

 node.setAttribute('aria-label',
  (kind==='purple'
   ?t('Mor Ateş','Bənövşəyi alov')
   :t('Normal Ateş','Normal alov'))
   +' '+arrived+'/'+target
 );
}

function render(){
 const level=document.getElementById('erisRoomLevel');
 let b=document.getElementById('lidyaRoomFireControl');
 let indicator=document.getElementById('lidyaRoomFireActive');

 const m=state?.membership;
 const f=state?.fire;

 const active=valid()&&f?.enabled&&
  ['normal','purple'].includes(f.active_fire?.kind)&&
  Number(f.active_fire.arrived)<Number(f.active_fire.target)
   ?f.active_fire:null;

 const kind=valid()&&f?.enabled&&f.can_manage
  ?'fire'
  :valid()&&m?.enabled
   ?'member':null;

 if(!level||!valid()){
  close();
  b?.remove();
  indicator?.remove();
  return;
 }

 if(!kind){
  b?.remove();
  b=null;
 }else{
  if(!b){
   b=element('button');
   b.id='lidyaRoomFireControl';
   b.type='button';
   b.dataset.lidyaDynamic='1';
  }

  if(b.previousElementSibling!==level){
   level.after(b);
  }

  b.dataset.kind=kind;

  if(kind==='fire'&&active){
   renderFlame(b,active);
  }else{
   delete b.dataset.activeFire;

   if(b.dataset.visual!==kind){
    b.dataset.visual=kind;
    b.innerHTML=icons[kind];
   }

   b.setAttribute('aria-label',kind==='fire'
    ?t('Oda Ateşi','Otaq alovu')
    :t('Oda Üyeleri','Otaq üzvləri'));
  }

  b.onclick=kind==='fire'?openFire:openMembership;
 }

 if(active&&kind!=='fire'){
  if(!indicator){
   indicator=element('div');
   indicator.id='lidyaRoomFireActive';
   indicator.dataset.lidyaDynamic='1';
  }

  const anchor=b||level;

  if(indicator.previousElementSibling!==anchor){
   anchor.after(indicator);
  }

  renderFlame(indicator,active);
 }else{
  indicator?.remove();
 }
}

window.addEventListener(
 'lidyachat:room-fire-state',event=>{
  state=event.detail;
  if(!valid())close();
  render();
 }
);

window.addEventListener(
 'erischat:room-closing',()=>{
  state=null;
  close();
 }
);

window.addEventListener(
 'erischat:room-closed',()=>{
  state=null;
  close();
  render();
 }
);

window.addEventListener(
 'erischat:room-opened',()=>{
  close();
  setTimeout(render,0);
 }
);

window.addEventListener(
 'lidyachat:language-change',()=>{
  close();
  render();
 }
);

window.addEventListener(
 'erischat:theme',render
);

window.LidyaRoomFireControls={
 close,render
};

})();
