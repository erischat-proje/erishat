(()=>{
'use strict';

const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;
const room=()=>String(
 window.ErisCurrentRoomId||window.currentRoomId||''
);

let body=null;
let busy=false;
let current=null;

const el=(tag,txt,cls)=>{
 const n=document.createElement(tag);
 if(txt!==undefined)n.textContent=txt;
 if(cls)n.className=cls;
 n.dataset.lidyaDynamic='1';
 return n;
};

const number=n=>Number(n||0).toLocaleString(
 az()?'az-AZ':'tr-TR'
);

function duration(seconds){
 const n=Math.max(0,Math.ceil(Number(seconds)||0));

 return [
  Math.floor(n/3600),
  Math.floor(n%3600/60),
  n%60
 ].map(v=>String(v).padStart(2,'0')).join(':');
}

function ready(){
 return body?.isConnected&&
  document.querySelector('#erisRoomSurface.show')&&
  current?.roomId===room()&&
  current?.fire?.can_manage;
}

async function start(kind){
 if(busy||!ready())return;

 const id=current.roomId;
 const state=current.fire;
 const originBody=body;

 const sameView=()=>Boolean(
  originBody?.isConnected&&
  body===originBody&&
  room()===id&&
  document.querySelector('#erisRoomSurface.show')
 );

 if(!state['can_start_'+kind])return;

 if(kind==='purple'&&!window.confirm(t(
  '1 Mor Ateş hakkı kullanılsın mı?',
  '1 Bənövşəyi alov haqqı istifadə edilsin?'
 )))return;

 busy=true;
 render();

 try{
  await window.ErisPlatform.api(
   '/rooms/'+encodeURIComponent(id)+
   '/fire/start/'+kind,
   {
    method:'POST',
    body:JSON.stringify({})
   }
  );

  if(sameView()){
   window.LidyaRoomFireControls?.close();

   window.toast?.(t(
    'Davet sistemi başlatıldı',
    'Dəvət sistemi başladıldı'
   ));
  }

 }catch(e){
  if(sameView())window.toast?.(t(
   'Ateş başlatılamadı. Durumu yeniden kontrol edin.',
   'Alov başladılmadı. Vəziyyəti yenidən yoxlayın.'
  ));
 }finally{
  busy=false;
  await window.LidyaRoomFire?.refresh();
  render();
 }
}

function option(kind,title,description,detail,enabled){
 const card=el('section',undefined,'lrf-option');
 card.dataset.fireKind=kind;

 const b=el('button',undefined,'lrf-option-button');
 b.type='button';
 b.disabled=busy||!enabled;

 const info=el('span',undefined,'lrf-option-info');
 info.append(
  el('strong',title),
  el('small',description),
  el('small',detail,'lrf-option-detail')
 );

 const icon=el('img',undefined,'lrf-option-icon');

 icon.src='./assets/room-fire/'+(
  kind==='followers'
   ?'member-icon.png'
   :kind+'-still.png'
 );
 icon.alt='';
 icon.draggable=false;

 icon.setAttribute('aria-hidden','true');

 b.append(info,icon);
 b.onclick=()=>start(kind);

 card.append(b);
 body.append(card);

 return card;
}

function render(){
 if(!ready())return;

 const f=current.fire;

 body.replaceChildren();

 const available=t('Kullanılabilir','İstifadəyə hazır');
 const active=t('Ateş aktif','Alov aktivdir');

 option(
  'followers',
  t('Takipçileri Davet Et','İzləyiciləri dəvət et'),
  t('Oda üyeleri ve takipçileri','Otaq üzvləri və izləyiciləri'),
  f.followers_remaining
   ?duration(f.followers_remaining):available,
  f.can_start_followers
 );

 option(
  'normal',
  t('Normal Ateş','Normal alov'),
  t('10 kişilik katılım hedefi','10 nəfərlik iştirak hədəfi'),
  f.active_fire?.kind==='normal'
   ?active+' · '+f.active_fire.arrived+'/10'
   :f.normal_remaining
    ?duration(f.normal_remaining):available,
  f.can_start_normal
 );

 const purple=option(
  'purple',
  t('Mor Ateş','Bənövşəyi alov'),
  t('30 kişilik katılım hedefi','30 nəfərlik iştirak hədəfi'),
  number(f.purple_rights)+' '+t(
   'kullanılabilir hak','istifadə hüququ'
  ),
  f.can_start_purple
 );

 const progress=Math.max(
  0,Math.min(1499,Number(f.gift_progress)||0)
 );

 const track=el('div',undefined,'lrf-progress');
 const fill=el('i');

 fill.style.width=(progress/1500*100)+'%';
 track.append(fill);

 purple.append(
  el('small',
   t('Sonraki hak: ','Növbəti hüquq: ')+
   number(progress)+' / '+number(1500)+' Lidya'
  ),
  track,
  el('small',
   number(1500-progress)+' Lidya '+
   t('kaldı','qaldı')
  )
 );

 if(f.active_fire?.kind==='purple'){
  purple.append(el('strong',
   active+' · '+f.active_fire.arrived+'/30'
  ));
 }

 if(!f.start_enabled){
  body.append(el('small',t(
   'Davet sistemi şu anda kapalı.',
   'Dəvət sistemi hazırda bağlıdır.'
  )));
 }
}

window.addEventListener(
 'lidyachat:room-fire-menu-opened',e=>{
  body=e.detail.body;
  current=e.detail.state;
  render();
 }
);

window.addEventListener(
 'lidyachat:room-fire-state',e=>{
  current=e.detail;

  if(body?.isConnected&&!ready()){
   window.LidyaRoomFireControls?.close();
   body=null;
   return;
  }

  render();
 }
);

window.addEventListener(
 'erischat:room-closing',()=>{
  body=null;
  current=null;
 }
);

window.addEventListener(
 'erischat:room-closed',()=>{
  body=null;
  current=null;
 }
);

})();
