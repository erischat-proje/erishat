(()=>{'use strict';
const script=document.currentScript;
const asset=new URL('./assets/lidya-rain-v1/',script?.src||document.baseURI);
const amounts=[480,960,4800,9600], durations=[0,5,15];
const words={
 title:['Lidya Yağmuru','Lidya Yağışı'], open:['Yağmur ayarlarını aç','Yağış ayarlarını aç'],timer:['Yağmur süre alanı','Yağış vaxtı sahəsi'],close:['Kapat','Bağla'],sub:['Yağmur türünü, tutarı ve süreyi seç.','Yağış növünü, məbləği və müddəti seç.'],coin:['Coin Yağmuru','Coin Yağışı'],gift:['Hediye Yağmuru','Hədiyyə Yağışı'],amount:['Tutar','Məbləğ'],duration:['Başlangıç zamanı','Başlama vaxtı'],
 now:['Şimdi','İndi'],minute:['dakika','dəqiqə'],buy:['Satın Al','Satın al'],preview:['Animasyonu ön izle','Animasiyaya ön baxış'],note:['Satın alma henüz aktif değil. Ön izleme gerçek ödül vermez.','Satınalma hələ aktiv deyil. Ön baxış real mükafat vermir.'],demo:['Ön izleme · Gerçek ödül yok','Ön baxış · Real mükafat yoxdur'],send:['Gönder','Göndər'], catchCoin:['Coin yakala','Coin tut'], demoUser:['Ön izleme kullanıcısı','Ön baxış istifadəçisi'], result:['Coin Yağmuru Sonuçları','Coin Yağışı Nəticələri'], won:['Coin yağmurundan','Coin yağışından'], earned:['kazandı.','qazandı.']
};
const tr=k=>words[k][window.LidyaI18n?.language?.()==='az'?1:0];
let host=null, modal=null, opener=null, rain=null, session=null, localResult=null, type='coin', amount=480, duration=0;
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function art(kind){const img=el('img','lrv-art '+(kind==='coin'?'lrv-coin':''));img.src=new URL(kind==='coin'?'coin.webp':'lidya-chest.webp',asset).href;img.alt='';img.draggable=false;return img;}
function btn(cls,label){const b=el('button',cls,label);b.type='button';b.dataset.lidyaDynamic='1';return b;}
// Local preview only. No wallet, network or authoritative participation.
const MAX_DROPS=5, GIFT_COUNT=35,
      DROP_MS=1800, SPAWN_MS=380, PREVIEW_MS=15000;
const COIN_COUNT=35, COIN_DROP_MS=1800,
      COIN_SPAWN_MS=380, COIN_PREVIEW_MS=15000;
function clearResult(){localResult?.remove();localResult=null;}
function clearRain(){
 const active=session;session=null;
 if(active){clearTimeout(active.end);clearInterval(active.spawn);for(const timer of active.removals)clearTimeout(timer);active.removals.clear();}
 if(rain?.tagName==='DIALOG'&&rain.open){
  rain.close();
 }
 rain?.remove();rain=null;
}
function showPreviewResult(active){
 if(active.kind!=='coin'||!active.joined||host!==active.host||!host?.classList.contains('show'))return;
 const list=host.querySelector('#erisLiveChat');if(!list)return;
 clearResult();
 const atBottom=list.scrollHeight-list.clientHeight-list.scrollTop<24;
 const card=el('div','lrv-local-result');card.dataset.lrvLocalResult='1';
 card.append(el('strong','',tr('result')),el('small','',tr('demo')),
   el('div','',`${tr('demoUser')} ${tr('won')} ${active.amount.toLocaleString('tr-TR')} Coin ${tr('earned')}`));
 list.append(card);localResult=card;if(atBottom)list.scrollTop=list.scrollHeight;
}
function rainText(t,a){
 return window.LidyaI18n?.language?.()==='az'
   ?a:t;
}

function paintJoin(active,state){
 if(session!==active||!active.live||!rain)return;

 const status=rain.querySelector(
   '.lrv-join-status'
 );

 if(!status)return;

 const labels={
  waiting:rainText(
    active.kind==='coin'
      ?'Coin yakala ve katıl'
      :'Sandığa dokun ve katıl',
    active.kind==='coin'
      ?'Coin tut və qoşul'
      :'Sandığa toxun və qoşul'
  ),
  pending:rainText(
    'Katılım doğrulanıyor…',
    'İştirak təsdiqlənir…'
  ),
  joined:rainText(
    '✓ Yağmura katıldın',
    '✓ Yağışa qoşuldun'
  ),
  retry:rainText(
    'Tekrar dokun ve katıl',
    'Yenidən toxun və qoşul'
  )
 };

 status.dataset.state=state;
 status.textContent=labels[state];
}

window.addEventListener(
 'lidyachat:rain-joined',e=>{
  const active=session;

  if(!active?.live
    ||active.id!==e.detail?.id)return;

  active.joined=true;
  paintJoin(active,'joined');
 }
);

function spawnDrop(active){
 if(session!==active||!rain||!active.host.classList.contains('show')||active.spawned>=active.limit)return;
 const lanes=[0,1,2,3,4].filter(i=>!active.lanes.has(i));if(!lanes.length||rain.querySelectorAll('.lrv-drop').length>=MAX_DROPS)return;
 const lane=lanes[Math.floor(Math.random()*lanes.length)],size=46+Math.floor(Math.random()*9);
 const d=(active.kind==='coin'||active.live)?btn('lrv-drop'):el('div','lrv-drop');
 if(active.kind==='coin'||active.live){
  d.setAttribute('aria-label',
    active.kind==='coin'
      ?tr('catchCoin')
      :rainText('Sandığı yakala','Sandığı tut')
  );

  function catchDrop(e){
    if(e.type==='pointerdown'
      &&e.button!==0)return;

    if(session!==active||removed)return;

    if(e.cancelable)e.preventDefault();
    e.stopPropagation();

    // Remove immediately, regardless of network latency.
    remove();

    if(!active.live){
      active.joined=true;
      return;
    }

    if(active.joined||active.joining)return;

    active.joining=true;
    paintJoin(active,'pending');

    Promise.resolve()
      .then(()=>active.join())
      .then(result=>{
        if(result?.joined!==true)
          throw Error('join_not_confirmed');

        if(session!==active)return;

        active.joined=true;
        paintJoin(active,'joined');
      })
      .catch(()=>{
        if(session!==active||active.joined)return;

        paintJoin(active,'retry');
      })
      .finally(()=>{
        active.joining=false;
      });
  }

  if(active.live){
    if(window.PointerEvent){
      d.addEventListener(
        'pointerdown',catchDrop,
        {passive:false}
      );
    }else{
      d.addEventListener(
        'touchstart',catchDrop,
        {passive:false}
      );
    }
  }

  // Mouse, keyboard and accessibility fallback.
  d.addEventListener('click',catchDrop);

 }else d.setAttribute('aria-hidden','true');
 active.lanes.add(lane);
 const fallMs=active.dropMs-200+Math.floor(Math.random()*201);
 const delayMs=Math.floor(Math.random()*61);
 // V2.12.7: expanded live touch target.
 const hitSize=size+(active.live?14:0);
 const center=(lane+.5)*20;
 const x=active.kind==='coin'
   ?center:center+(Math.random()*12-6);
 d.style.left=active.kind==='coin'
   ?`calc(${center}% - ${hitSize/2}px)`
   :`clamp(0px, calc(${x}% - ${hitSize/2}px), calc(100% - ${hitSize}px))`;
 d.style.setProperty('--size',size+'px');d.style.setProperty('--delay',delayMs+'ms');d.style.setProperty('--dur',fallMs+'ms');
 const drift=active.kind==='coin'?24:56;
 d.style.setProperty('--drift',(Math.random()*drift-drift/2)+'px');d.style.setProperty('--static-top',(22+lane*12)+'%');
 d.append(art(active.kind));rain.append(d);active.spawned++;
 let removed=false,timer;
 function remove(){if(removed)return;removed=true;clearTimeout(timer);active.removals.delete(timer);active.lanes.delete(lane);d.remove();}
 d.addEventListener('animationend',remove,{once:true});timer=setTimeout(remove,fallMs+delayMs+20);active.removals.add(timer);
}
function close(restore=true){
 const owner=modal;
 modal=null;

 const picking=chestPickerOwner===owner&&!!owner;
 chestPickerOwner=null;

 if(picking)
  window.ErisRoomGiftUI?.closeSelection?.();

 owner?.remove();

 if(restore&&opener?.isConnected)
  opener.focus();
}
function preview(){
 close(false);clearRain();clearResult();if(!host?.classList.contains('show'))return;
 const active={host,kind:type,amount,joined:false,lanes:new Set(),removals:new Set(),spawn:null,end:null,
 spawned:0,
 limit:type==='coin'?COIN_COUNT:GIFT_COUNT,
 dropMs:type==='coin'?COIN_DROP_MS:DROP_MS,
 spawnMs:type==='coin'?COIN_SPAWN_MS:SPAWN_MS,
 previewMs:type==='coin'?COIN_PREVIEW_MS:PREVIEW_MS
 };session=active;
 rain=el('div','lrv-rain');rain.append(el('div','lrv-demo',tr('demo')));host.append(rain);
 spawnDrop(active);
 active.spawn=setInterval(()=>spawnDrop(active),active.spawnMs);
 active.end=setTimeout(()=>{if(session!==active)return;clearRain();showPreviewResult(active);},active.previewMs);
}

// V2.8: local chest composition; catalogue is read-only, no purchase.
let chestItems=[],chestSelected=null;
let chestPickerOwner=null;
const chestWords={
 heading:['Sandık içeriği','Sandıq məzmunu'], lidya:['Lidya miktarı','Lidya miqdarı'], qty:['Adet','Ədəd'], add:['Ekle','Əlavə et'], catalog:['Hediye seç','Hədiyyə seç'], loading:['Hediyeler yükleniyor…','Hədiyyələr yüklənir…'], failed:['Katalog yüklenemedi.','Kataloq yüklənmədi.'], retry:['Tekrar dene','Yenidən cəhd et'], remove:['Kaldır','Sil'], total:['Toplam maliyet','Ümumi xərc'], units:['Toplam ödül adedi','Ümumi mükafat sayı'], empty:['Henüz ödül eklenmedi.','Hələ mükafat əlavə edilməyib.'], invalid:['Geçerli miktar ve adet gir.','Düzgün miqdar və say daxil et.'], limit:['Sandık sınırına ulaşıldı.','Sandıq həddinə çatıldı.']
};
const ct=k=>chestWords[k][window.LidyaI18n?.language?.()==='az'?1:0];
const chestRoom=()=>String(window.ErisCurrentRoomId||window.currentRoomId||'');
const fmt=n=>n.toLocaleString(window.LidyaI18n?.language?.()==='az'?'az-AZ':'tr-TR');
function chestComposer(){
 const panel=el('section','lrv-chest');panel.dataset.lrvChest='1';
 panel.append(el('h3','',ct('heading')));
 const note=el('div','lrv-chest-status');note.setAttribute('role','status');
 function numberField(label,field,max,value){const lab=el('label','lrv-chest-field',label);const n=el('input');n.type='number';n.min='1';n.max=String(max);n.step='1';n.inputMode='numeric';n.value=String(value);n.dataset.lrvChestField=field;lab.append(n);return [lab,n];}
 const [valueLabel,value]=numberField(ct('lidya'),'value',1000000,100);
 const [qtyLabel,qty]=numberField(ct('qty'),'coinQty',1000,10);
 const addCoin=btn('lrv-choice',ct('add'));addCoin.dataset.lrvChestAdd='coin';
 const coinRow=el('div','lrv-chest-fields');coinRow.append(valueLabel,qtyLabel,addCoin);panel.append(coinRow);
 const select=btn(
   'lrv-choice lrv-gift-select',
   ct('catalog')
 );

 select.dataset.lrvChestCatalog='1';

 const [giftQtyLabel,giftQty]=numberField(
   ct('qty'),'giftQty',1000,1
 );

 const addGift=btn('lrv-choice',ct('add'));
 addGift.dataset.lrvChestAdd='gift';
 addGift.disabled=true;

 const giftRow=el('div','lrv-chest-fields');
 giftRow.append(giftQtyLabel,addGift);

 panel.append(select,giftRow,note);

 const list=el('div','lrv-chest-list');const total=el('strong','lrv-chest-total');total.dataset.lrvChestTotal='1';panel.append(list,total);
 const valid=(v,max)=>Number.isSafeInteger(v)&&v>=1&&v<=max;
 function display(g){const i=window.LidyaI18n,k=i?.giftNameKey?.(g.key,g.name);return k?i.catalogText(k):g.name;}
 function giftArt(g){
  const image=el('img','lrv-reward-art');

  image.alt='';
  image.draggable=false;

  if(g.image)image.src=g.image;

  return image;
 }

 function syncSelection(){
  select.replaceChildren();

  if(chestSelected){
   select.append(
     giftArt(chestSelected),
     el(
       'span','',
       display(chestSelected)+' · '+
       fmt(chestSelected.price)+' Lidya'
     )
   );
  }else{
   select.append(el('span','',ct('catalog')));
  }

  select.append(el('span','lrv-gift-arrow','›'));

  addGift.disabled=!chestSelected;
 }

 function totals(){return chestItems.reduce((a,g)=>({units:a.units+g.quantity,cost:a.cost+g.quantity*g.price}),{units:0,cost:0});}
 function draw(){list.replaceChildren();if(!chestItems.length)list.append(el('p','',ct('empty')));
  for(const [index,g] of chestItems.entries()){const row=el('div','lrv-chest-item');const name=g.kind==='coin'?`${fmt(g.price)} Lidya`:display(g);const label=el('div','lrv-reward-label');

   label.append(
     g.kind==='coin'?art('coin'):giftArt(g)
   );

   const details=el('div');

   details.append(
     el('span','',name),
     el(
       'small','',
       `${fmt(g.price)} Lidya × ${fmt(g.quantity)}`
     )
   );

   label.append(details);

   row.append(
     label,
     el('strong','',`${fmt(g.price*g.quantity)} Lidya`)
   );const b=btn('lrv-choice','×');b.setAttribute('aria-label',`${ct('remove')} ${name}`);b.onclick=()=>{chestItems.splice(index,1);draw();};row.append(b);list.append(row);}
  const t=totals();total.textContent=`${ct('units')}: ${fmt(t.units)} · ${ct('total')}: ${fmt(t.cost)} Lidya`;
 }
 function add(g,q){note.textContent='';if(!valid(g.price,1000000)||!valid(q,1000)){note.textContent=ct('invalid');return;}const t=totals();if(t.units+q>1000||t.cost+g.price*q>1000000000){note.textContent=ct('limit');return;}
  const existing=chestItems.find(i=>i.kind===g.kind&&i.key===g.key&&i.price===g.price);if(existing)existing.quantity+=q;else{if(chestItems.length>=50){note.textContent=ct('limit');return;}chestItems.push({...g,quantity:q});}draw();}
 addCoin.onclick=()=>add({kind:'coin',key:'lidya',price:Number(value.value)},Number(qty.value));
 addGift.onclick=()=>{
  if(chestSelected)
   add({...chestSelected},Number(giftQty.value));
 };

 select.onclick=()=>{
  const owner=modal;
  const room=chestRoom();

  if(!owner||chestPickerOwner)return;

  const picker=window.ErisRoomGiftUI;

  if(!picker?.openSelection||!room){
   note.textContent=ct('failed');
   return;
  }

  const language=window.LidyaI18n?.language?.();

  note.textContent='';
  chestPickerOwner=owner;
  owner.style.display='none';

  const opened=picker.openSelection(room,item=>{
   if(chestPickerOwner!==owner||modal!==owner)
    return;

   chestPickerOwner=null;

   if(room!==chestRoom()){
    close(false);
    return;
   }

   owner.style.removeProperty('display');

   if(item)chestSelected=item;

   if(language!==window.LidyaI18n?.language?.()){
    render();

    owner.querySelector(
      '[data-lrv-chest-catalog]'
    )?.focus();

   }else{
    syncSelection();
    select.focus();
   }
  });

  if(!opened){
   chestPickerOwner=null;
   owner.style.removeProperty('display');
   note.textContent=ct('failed');
   select.focus();
  }
 };

 panel.addMarket=(m,q)=>add({kind:'gift',key:m.key,name:m.name||m.asset_key,price:m.price,image:m.asset_url},q);
 draw();
 syncSelection();
 return panel;
}

function render(){if(!modal||chestPickerOwner)return;const old=modal.querySelector('.lrv-sheet');const focused=document.activeElement?.dataset.lrvChoice;const sheet=el('section','lrv-sheet');sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-labelledby','lrv-heading');
 const head=el('div','lrv-head'),title=el('h2','',tr('title'));title.id='lrv-heading';const x=btn('lrv-close','×');x.setAttribute('aria-label',tr('close'));x.onclick=()=>close();head.append(title,x);sheet.append(head,el('p','lrv-sub',tr('sub')));
 const types=el('div','lrv-grid');for(const k of ['coin','gift']){const b=btn('lrv-choice lrv-type');b.dataset.lrvChoice=k;b.setAttribute('aria-pressed',String(type===k));b.append(art(k),el('span','',tr(k)));b.onclick=()=>{type=k;render();};types.append(b);}sheet.append(types);if(type==='gift')sheet.append(chestComposer());else{sheet.append(el('div','lrv-section',tr('amount')));
 const opts=el('div','lrv-grid');for(const n of amounts){const b=btn('lrv-choice');b.dataset.lrvChoice='amount-'+n;b.setAttribute('aria-pressed',String(amount===n));b.append(art(type),el('span','',n.toLocaleString('tr-TR')));b.onclick=()=>{amount=n;render();};opts.append(b);}sheet.append(opts);}sheet.append(el('div','lrv-section',tr('duration')));
 const times=el('div','lrv-grid');for(const n of durations){const b=btn('lrv-choice',n===0?tr('now'):`${n} ${tr('minute')}`);b.dataset.lrvChoice='time-'+n;
 b.disabled=n!==0;b.setAttribute('aria-pressed',String(duration===n));b.onclick=()=>{duration=n;render();};times.append(b);}sheet.append(times);
 const buy=btn('lrv-primary',tr('buy'));buy.disabled=true;buy.dataset.lrvPurchase='disabled';const demo=btn('lrv-preview',tr('preview'));demo.onclick=preview;sheet.append(buy,demo,el('p','lrv-note',tr('note')));if(old)old.replaceWith(sheet);else modal.append(sheet);window.LidyaRainLive?.decorate(sheet,{kind:type,amount,start:duration,items:()=>chestItems.slice(),close:()=>close(false),addMarket:(m,q)=>sheet.querySelector('[data-lrv-chest]')?.addMarket?.(m,q)});if(focused){[...sheet.querySelectorAll('[data-lrv-choice]')].find(b=>b.dataset.lrvChoice===focused)?.focus();}}
function open(){if(!host?.classList.contains('show')||modal)return;type='coin';amount=480;duration=0;chestItems=[];chestSelected=null;modal=el('div','lrv-overlay');modal.addEventListener('click',e=>{if(e.target===modal)close();});host.append(modal);render();modal.querySelector('.lrv-close').focus();}
function mount(){const s=document.getElementById('erisRoomSurface'),gift=s?.querySelector('#erisRoomGift');if(!s?.classList.contains('show')||!gift){if(host){close(false);clearRain();clearResult();host=null;opener=null;}return;}if(host&&host!==s){close(false);clearRain();clearResult();}host=s;let wrap=s.querySelector('#lrv-wrap');if(!wrap){wrap=el('div','lrv-wrap');wrap.id='lrv-wrap';const b=btn('lrv-open');b.id='lrv-open';b.append(art('coin'));b.onclick=open;const timer=el('div','lrv-timer');timer.id='lrv-timer';wrap.append(b,timer);}if(wrap.parentNode!==gift.parentNode||wrap.nextElementSibling!==gift)gift.before(wrap);opener=wrap.querySelector('button');opener.setAttribute('aria-label',tr('open'));opener.title=tr('open');wrap.querySelector('.lrv-timer').setAttribute('aria-label',tr('timer'));const send=s.querySelector('#erisLiveSend');if(send){if(!send.classList.contains('lrv-send'))send.classList.add('lrv-send');send.dataset.lidyaDynamic='1';send.setAttribute('aria-label',tr('send'));}}
let queued=false;function schedule(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;mount();});}
function start(){mount();new MutationObserver(records=>{if(records.some(r=>r.target.id==='erisRoomSurface'||r.target.classList?.contains('eris-room-quick-actions')||[...r.addedNodes].some(n=>n.nodeType===1&&(n.id==='erisRoomSurface'||n.id==='erisRoomGift'||n.id==='erisLiveSend'||n.querySelector?.('#erisRoomSurface,#erisRoomGift,#erisLiveSend')))))schedule();}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});}
window.addEventListener('erischat:room-opened',schedule);window.addEventListener('erischat:room-closed',()=>{close(false);clearRain();clearResult();host=null;opener=null;});window.addEventListener('lidyachat:language-change',()=>{mount();render();});document.addEventListener('keydown',e=>{if(!modal||chestPickerOwner)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='Tab'){const bs=[...modal.querySelectorAll('button:not(:disabled):not([hidden]),input:not(:disabled),select:not(:disabled)')];const first=bs[0],last=bs.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}},true);
window.addEventListener('lidyachat:live-rain',e=>{
 const x=e.detail;mount();if(!host?.classList.contains('show')||!x||!['coin','gift'].includes(x.kind)||!(x.remaining>0)||typeof x.join!=='function')return;
 close(false);clearRain();clearResult();
 const active={host,id:x.id,kind:x.kind,amount:x.total,joined:x.joined===true,joining:false,live:true,join:x.join,lanes:new Set(),removals:new Set(),spawn:null,end:null,spawned:0,limit:35,dropMs:1800,spawnMs:380,previewMs:Math.min(15000,x.remaining)};
 session=active;

 // RAIN V2.12.6: native modal touch isolation.
 rain=el('dialog','lrv-rain lrv-rain-live');
 rain.setAttribute('aria-label',tr(x.kind));

 rain.addEventListener('cancel',event=>{
  event.preventDefault();
 });

 const blockedEvents=[
  'pointerdown','pointerup',
  'touchstart','touchend','touchmove',
  'click','dblclick','wheel','contextmenu'
 ];

 for(const name of blockedEvents){
  rain.addEventListener(name,event=>{
   event.stopPropagation();

   const drop=event.target.closest?.(
    'button.lrv-drop'
   );

   if(!drop||name==='wheel'||name==='contextmenu'){
    if(event.cancelable)event.preventDefault();
   }
  },{passive:false});
 }

 rain.addEventListener('keydown',event=>{
  event.stopPropagation();
  if(event.key==='Escape')event.preventDefault();
 });

 const banner=el('div','lrv-demo');
 const status=el('div','lrv-join-status');

 status.setAttribute('role','status');

 banner.append(
   el('strong','',tr(x.kind)),
   status
 );

 rain.append(banner);
 host.append(rain);

 // Native top layer makes all background controls inert.
 try{
  rain.showModal();
 }catch(error){
  clearRain();
  console.error('Rain modal unavailable',error);
  return;
 }

 paintJoin(
   active,active.joined?'joined':'waiting'
 );

 x.accepted=true;
 spawnDrop(active);active.spawn=setInterval(()=>spawnDrop(active),active.spawnMs);
 active.end=setTimeout(()=>{if(session===active)clearRain();},active.previewMs);
});
window.addEventListener('erischat:auth',()=>{
 close(false);
 clearRain();
 clearResult();
});

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
