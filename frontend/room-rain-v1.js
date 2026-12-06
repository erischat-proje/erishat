(()=>{'use strict';
const script=document.currentScript;
const asset=new URL('./assets/lidya-rain-v1/',script?.src||document.baseURI);
const amounts=[480,960,4800,9600], durations=[5,15];
const words={
 title:['Lidya Yağmuru','Lidya Yağışı'], open:['Yağmur ayarlarını aç','Yağış ayarlarını aç'],timer:['Yağmur süre alanı','Yağış vaxtı sahəsi'],close:['Kapat','Bağla'],sub:['Yağmur türünü, tutarı ve süreyi seç.','Yağış növünü, məbləği və müddəti seç.'],coin:['Coin Yağmuru','Coin Yağışı'],gift:['Hediye Yağmuru','Hədiyyə Yağışı'],amount:['Tutar','Məbləğ'],duration:['Süre','Müddət'],minute:['dakika','dəqiqə'],buy:['Satın Al','Satın al'],preview:['Animasyonu ön izle','Animasiyaya ön baxış'],note:['Satın alma henüz aktif değil. Ön izleme gerçek ödül vermez.','Satınalma hələ aktiv deyil. Ön baxış real mükafat vermir.'],demo:['Ön izleme · Gerçek ödül yok','Ön baxış · Real mükafat yoxdur'],send:['Gönder','Göndər'], catchCoin:['Coin yakala','Coin tut'], demoUser:['Ön izleme kullanıcısı','Ön baxış istifadəçisi'], result:['Coin Yağmuru Sonuçları','Coin Yağışı Nəticələri'], won:['Coin yağmurundan','Coin yağışından'], earned:['kazandı.','qazandı.']
};
const tr=k=>words[k][window.LidyaI18n?.language?.()==='az'?1:0];
let host=null, modal=null, opener=null, rain=null, session=null, localResult=null, type='coin', amount=480, duration=5;
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
function art(kind){const img=el('img','lrv-art '+(kind==='coin'?'lrv-coin':''));img.src=new URL(kind==='coin'?'coin.webp':'gift.svg',asset).href;img.alt='';img.draggable=false;return img;}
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
function spawnDrop(active){
 if(session!==active||!rain||!active.host.classList.contains('show')||active.spawned>=active.limit)return;
 const lanes=[0,1,2,3,4].filter(i=>!active.lanes.has(i));if(!lanes.length||rain.querySelectorAll('.lrv-drop').length>=MAX_DROPS)return;
 const lane=lanes[Math.floor(Math.random()*lanes.length)],size=46+Math.floor(Math.random()*9);
 const d=active.kind==='coin'?btn('lrv-drop'):el('div','lrv-drop');
 if(active.kind==='coin'){
  d.setAttribute('aria-label',tr('catchCoin'));
  d.addEventListener('click',e=>{e.stopPropagation();if(session!==active||removed)return;active.joined=true;remove();});
 }else d.setAttribute('aria-hidden','true');
 active.lanes.add(lane);
 const fallMs=active.dropMs-200+Math.floor(Math.random()*201);
 const delayMs=Math.floor(Math.random()*61);
 const center=(lane+.5)*20;
 const x=active.kind==='coin'
   ?center:center+(Math.random()*12-6);
 d.style.left=active.kind==='coin'
   ?`calc(${center}% - ${size/2}px)`
   :`clamp(0px, calc(${x}% - ${size/2}px), calc(100% - ${size}px))`;
 d.style.setProperty('--size',size+'px');d.style.setProperty('--delay',delayMs+'ms');d.style.setProperty('--dur',fallMs+'ms');
 const drift=active.kind==='coin'?24:56;
 d.style.setProperty('--drift',(Math.random()*drift-drift/2)+'px');d.style.setProperty('--static-top',(22+lane*12)+'%');
 d.append(art(active.kind));rain.append(d);active.spawned++;
 let removed=false,timer;
 function remove(){if(removed)return;removed=true;clearTimeout(timer);active.removals.delete(timer);active.lanes.delete(lane);d.remove();}
 d.addEventListener('animationend',remove,{once:true});timer=setTimeout(remove,fallMs+delayMs+20);active.removals.add(timer);
}
function close(restore=true){modal?.remove();modal=null;if(restore&&opener?.isConnected)opener.focus();}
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

function render(){if(!modal)return;const old=modal.querySelector('.lrv-sheet');const focused=document.activeElement?.dataset.lrvChoice;const sheet=el('section','lrv-sheet');sheet.setAttribute('role','dialog');sheet.setAttribute('aria-modal','true');sheet.setAttribute('aria-labelledby','lrv-heading');
 const head=el('div','lrv-head'),title=el('h2','',tr('title'));title.id='lrv-heading';const x=btn('lrv-close','×');x.setAttribute('aria-label',tr('close'));x.onclick=()=>close();head.append(title,x);sheet.append(head,el('p','lrv-sub',tr('sub')));
 const types=el('div','lrv-grid');for(const k of ['coin','gift']){const b=btn('lrv-choice lrv-type');b.dataset.lrvChoice=k;b.setAttribute('aria-pressed',String(type===k));b.append(art(k),el('span','',tr(k)));b.onclick=()=>{type=k;render();};types.append(b);}sheet.append(types,el('div','lrv-section',tr('amount')));
 const opts=el('div','lrv-grid');for(const n of amounts){const b=btn('lrv-choice');b.dataset.lrvChoice='amount-'+n;b.setAttribute('aria-pressed',String(amount===n));b.append(art(type),el('span','',n.toLocaleString('tr-TR')));b.onclick=()=>{amount=n;render();};opts.append(b);}sheet.append(opts,el('div','lrv-section',tr('duration')));
 const times=el('div','lrv-grid');for(const n of durations){const b=btn('lrv-choice',`${n} ${tr('minute')}`);b.dataset.lrvChoice='time-'+n;b.setAttribute('aria-pressed',String(duration===n));b.onclick=()=>{duration=n;render();};times.append(b);}sheet.append(times);
 const buy=btn('lrv-primary',tr('buy'));buy.disabled=true;buy.dataset.lrvPurchase='disabled';const demo=btn('lrv-preview',tr('preview'));demo.onclick=preview;sheet.append(buy,demo,el('p','lrv-note',tr('note')));if(old)old.replaceWith(sheet);else modal.append(sheet);if(focused){[...sheet.querySelectorAll('[data-lrv-choice]')].find(b=>b.dataset.lrvChoice===focused)?.focus();}}
function open(){if(!host?.classList.contains('show')||modal)return;type='coin';amount=480;duration=5;modal=el('div','lrv-overlay');modal.addEventListener('click',e=>{if(e.target===modal)close();});host.append(modal);render();modal.querySelector('.lrv-close').focus();}
function mount(){const s=document.getElementById('erisRoomSurface'),gift=s?.querySelector('#erisRoomGift');if(!s?.classList.contains('show')||!gift){if(host){close(false);clearRain();clearResult();host=null;opener=null;}return;}if(host&&host!==s){close(false);clearRain();clearResult();}host=s;let wrap=s.querySelector('#lrv-wrap');if(!wrap){wrap=el('div','lrv-wrap');wrap.id='lrv-wrap';const b=btn('lrv-open');b.id='lrv-open';b.append(art('coin'));b.onclick=open;const timer=el('div','lrv-timer');timer.id='lrv-timer';wrap.append(b,timer);}if(wrap.parentNode!==gift.parentNode||wrap.nextElementSibling!==gift)gift.before(wrap);opener=wrap.querySelector('button');opener.setAttribute('aria-label',tr('open'));opener.title=tr('open');wrap.querySelector('.lrv-timer').setAttribute('aria-label',tr('timer'));const send=s.querySelector('#erisLiveSend');if(send){if(!send.classList.contains('lrv-send'))send.classList.add('lrv-send');send.dataset.lidyaDynamic='1';send.setAttribute('aria-label',tr('send'));}}
let queued=false;function schedule(){if(queued)return;queued=true;queueMicrotask(()=>{queued=false;mount();});}
function start(){mount();new MutationObserver(records=>{if(records.some(r=>r.target.id==='erisRoomSurface'||r.target.classList?.contains('eris-room-quick-actions')||[...r.addedNodes].some(n=>n.nodeType===1&&(n.id==='erisRoomSurface'||n.id==='erisRoomGift'||n.id==='erisLiveSend'||n.querySelector?.('#erisRoomSurface,#erisRoomGift,#erisLiveSend')))))schedule();}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});}
window.addEventListener('erischat:room-opened',schedule);window.addEventListener('erischat:room-closed',()=>{close(false);clearRain();clearResult();host=null;opener=null;});window.addEventListener('lidyachat:language-change',()=>{mount();render();});document.addEventListener('keydown',e=>{if(!modal)return;if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}else if(e.key==='Tab'){const bs=[...modal.querySelectorAll('button:not(:disabled)')];const first=bs[0],last=bs.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}}},true);
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
