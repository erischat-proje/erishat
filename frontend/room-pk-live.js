/* LidyaChat PK V1.4B: server snapshots only; never calculate gift credit locally. */
(()=>{
'use strict';
const $=(s,r=document)=>r.querySelector(s);
const room=()=>String(window.ErisCurrentRoomId||window.currentRoomId||'');
const me=()=>String(window.ErisCurrentUserId||window.__erisCurrentRoomUserId||'');
const surface=()=>$('#erisRoomSurface.show');
const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;
const el=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;n.dataset.lidyaDynamic='1';return n;};
const btn=(txt,fn,cls='lpk-btn')=>{const b=el('button',cls,txt);b.type='button';b.onclick=fn;return b;};
const api=(id,path='',opts)=>window.ErisPlatform.api('/rooms/'+encodeURIComponent(id)+'/pk'+path,opts);
const post=(id,path,data)=>api(id,path,{method:'POST',body:JSON.stringify(data)});
let ctx=null,timer=null,clock=null,dialog=null,profileWatch=null;
function active(c){return c&&ctx===c&&room()===c.id&&!!surface()&&me()===c.uid&&!!c.access&&c.access===profileToken();}
function gameMode(s){return ['ludo-mode','okey-mode','okey101-mode','uno-mode'].some(x=>s.classList.contains(x));}
function panelFits(height,header,chat,compact){return [height,header,chat].every(Number.isFinite)&&height-header-chat-58>=(compact?89:124)+100;}
function showPanel(c,s){if(!c.enabled||!running(c)||gameMode(s))return false;const css=getComputedStyle(s);return panelFits(s.clientHeight,parseFloat(css.getPropertyValue('--fit-header')),parseFloat(css.getPropertyValue('--fit-chat')),matchMedia('(max-height:500px)').matches);}
function canAutoOpen(){return !document.hidden&&!dialog&&!$('dialog[open]')&&!$('#erischatGiftPanel.show')&&!$('.eris-gift-cinema')&&!$('.eris-admin-overlay')&&!$('.lm-command-overlay');}
function score(v){try{if(typeof v==='number'&&!Number.isSafeInteger(v))return 0n;if(!/^\d+$/.test(String(v)))return 0n;return BigInt(v);}catch{return 0n;}}
function fmt(v){return score(v).toLocaleString(az()?'az-AZ':'tr-TR');}
function percent(a,b){a=score(a);b=score(b);return a+b?Number(a*10000n/(a+b))/100:50;}
function remain(c,at){return Math.max(0,Math.ceil((Date.parse(at)-(performance.now()+c.offset))/1000)||0);}
function time(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
function running(c){return c?.battle?.status==='running';}
function toastError(){window.toast?.(t('PK işlemi tamamlanamadı. Tekrar deneyin.','PK əməliyyatı tamamlanmadı. Yenidən cəhd edin.'));}
function close(){clearInterval(profileWatch);profileWatch=null;if(dialog){dialog.remove();dialog=null;}}
function clear(){ctx=null;window.ErisRoomGiftUI?.closePK?.();clearTimeout(timer);clearInterval(clock);timer=clock=null;close();ctx=null;const s=$('#erisRoomSurface');s?.classList.remove('lpk-enabled','lpk-active');$('#erisRoomPKButton')?.remove();$('#erisRoomPKViewer')?.remove();$('#erisRoomPKPanel')?.remove();}
function avatar(p){const a=el('span','lpk-avatar','♟');const raw=p?.avatar_asset||p?.avatar;if(raw){const img=el('img');img.alt='';const value=window.ErisChatCosmetics?.assetUrl?.(raw)||raw;try{const u=new URL(value,location.href);if(['http:','https:'].includes(u.protocol)){img.src=u.href;img.onerror=()=>img.remove();a.append(img);}}catch{}}return a;}
function canManage(c){return !!(c?.enabled&&c.fresh&&c.canManage===true&&c.pairEnabled===true);}
function canView(c,s){return !!(c?.enabled&&c.fresh&&((c.battle?.status==='pending'&&approval(c.battle,c.uid)!==null&&remain(c,c.battle.invite_expires_at)>0)||(running(c)&&!showPanel(c,s))));}
function ensure(c){
  const s=surface();if(!s||!active(c))return;const q=$('.eris-room-quick-actions',s);if(!q)return;
  const manage=canManage(c),view=!manage&&canView(c,s);
  let b=$('#erisRoomPKButton',s);if(!manage){b?.remove();if(dialog?.dataset.pkManage)close();}
  else{if(!b){b=btn('PK ⚔',()=>{if(canManage(c))open(c);},'room-action lpk-top');b.id='erisRoomPKButton';q.prepend(b);}b.setAttribute('aria-label',t('PK Hediye Savaşı','PK Hədiyyə Döyüşü'));b.disabled=c.action;}
  let v=$('#erisRoomPKViewer',s);if(!view)v?.remove();else{
    const pending=c.battle?.status==='pending';const label=pending?t('Davet','Dəvət'):t('İzle','İzlə');
    if(!v){v=btn(label,()=>{if(active(c)&&canView(c,s))open(c);},'room-action lpk-top');v.id='erisRoomPKViewer';q.prepend(v);}
    if(v.textContent!==label)v.textContent=label;
    v.setAttribute('aria-label',pending?t('PK davetini aç','PK dəvətini aç'):t('Aktif savaşı izle','Aktiv döyüşü izlə'));v.disabled=c.action;
  }
  if(s.classList.contains('lpk-enabled')!==(manage||view))s.classList.toggle('lpk-enabled',manage||view);
}
function refreshClock(){window.ErisRoomGiftUI?.closePK?.();if(dialog?.pkBagValid&&!dialog.pkBagValid())close();const c=ctx;if(!active(c)){if(c)sync();return;}const b=c.battle;if(!b)return;const inviteClock=$('.lpk-invite-clock',dialog||document);if(inviteClock&&b.status==='pending')inviteClock.textContent=time(remain(c,b.invite_expires_at));const countdown=remain(c,b.starts_at),left=remain(c,b.ends_at);for(const n of document.querySelectorAll('#lpkClock,.lpk-dialog .lpk-live-clock')){n.textContent=countdown?String(countdown):time(left);n.classList.toggle('lpk-last',running(c)&&!countdown&&left<=10);}for(const x of document.querySelectorAll('#erisRoomPKPanel .lpk-support,.lpk-dialog .lpk-support'))x.disabled=!c.fresh||!running(c)||countdown>0||left===0;}
function support(c,uid){
  const b=c.battle,p=[b?.left,b?.right].find(x=>x?.user_id===uid);
  const valid=()=>active(c)&&c.fresh&&running(c)&&c.battle.id===b?.id&&remain(c,c.battle.starts_at)===0&&remain(c,c.battle.ends_at)>0;
  if(!p||!valid())return;
  const storageKey=(kind,key,qty)=>'lidya-pk-gift-v1:'+JSON.stringify([c.uid,c.id,b.id,uid,kind,key,qty]);
  const scope={id:b.id,uid,name:p.nickname,valid,
    request(kind,key,qty){const k=storageKey(kind,key,qty);let id=sessionStorage.getItem(k);if(!id){id=crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');sessionStorage.setItem(k,id);}return id;},
    complete(kind,key,qty,id){const k=storageKey(kind,key,qty);try{if(sessionStorage.getItem(k)===id)sessionStorage.removeItem(k);}catch{}},
    openBag:()=>openSupportBag(c,scope)};
  if(dialog)close();window.ErisRoomGiftUI?.openForPK?.(c.id,uid,scope);
}
function openSupportBag(c,scope){
  if(!scope.valid())return;
  const d=modal(t('PK Çanta Desteği','PK Çanta Dəstəyi'));d.dataset.pkBag=scope.id;d.pkBagValid=scope.valid;d.pkReopen=()=>openSupportBag(c,scope);
  d.append(el('p','',scope.name||t('Kullanıcı','İstifadəçi')));
  const body=el('div','lpk-candidates');d.append(body);
  if(c.uid===scope.uid){body.append(el('p','',t('Kendine çantadan hediye gönderemezsin. Lidya ile destekleyebilirsin.','Özünə çantadan hədiyyə göndərə bilməzsən. Lidya ilə dəstək ola bilərsən.')));return;}
  let busy=false;
  const valid=()=>dialog===d&&scope.valid();
  async function load(){
    body.replaceChildren(el('p','',t('Yükleniyor…','Yüklənir…')));
    try{
      const data=await window.ErisPlatform.api('/me/gift-bag');if(!valid())return;
      body.replaceChildren();
      for(const item of data.items||[]){
        if(item.kind!=='gift'||!item.available||!Number.isSafeInteger(item.sendable_quantity)||item.sendable_quantity<1||typeof item.gift_key!=='string')continue;
        const row=el('div','lpk-bag-row'),label=el('label','',`${item.presentation?.name||item.gift_key} · ${item.sendable_quantity}`),q=el('input');q.type='number';q.min='1';q.max=String(Math.min(99,item.sendable_quantity));q.step='1';q.value='1';q.setAttribute('aria-label',t('Adet','Say'));label.append(q);
        const send=btn(t('Gönder 🎁','Göndər 🎁'),async()=>{
          if(busy||!valid())return;const qty=Number(q.value);if(!Number.isSafeInteger(qty)||qty<1||qty>Math.min(99,item.sendable_quantity))return;
          if(!window.confirm(t('Çantadan PK desteği gönderilsin mi?','Çantadan PK dəstəyi göndərilsin?')))return;
          busy=true;for(const n of body.querySelectorAll('button,input'))n.disabled=true;
          try{const request=scope.request('bag',item.gift_key,qty);await window.ErisPlatform.api('/rooms/'+encodeURIComponent(c.id)+'/gifts',{method:'POST',body:JSON.stringify({target:'user',recipient_id:scope.uid,gift_key:item.gift_key,quantity:qty,bag_request_id:request,pk_battle_id:scope.id,pk_request_id:request})});scope.complete('bag',item.gift_key,qty,request);if(valid()){close();refresh(c);window.toast?.(t('PK desteği gönderildi.','PK dəstəyi göndərildi.'));}}catch{if(valid()){toastError();for(const n of body.querySelectorAll('button,input'))n.disabled=false;}}finally{busy=false;}
        });row.append(label,send);body.append(row);
      }
      if(!body.children.length)body.append(el('p','',t('Gönderilebilir çanta hediyesi yok.','Göndərilə bilən çanta hədiyyəsi yoxdur.')));
    }catch{if(valid())body.replaceChildren(el('p','',t('Çanta yüklenemedi.','Çanta yüklənmədi.')),btn(t('Yenile','Yenilə'),load));}
  }
  load();
}

function person(c,p,side,v){const col=el('div','lpk-person lpk-'+side);const name=el('b','lpk-name',p?.nickname||t('Kullanıcı','İstifadəçi'));const total=el('strong','lpk-score',fmt(v));total.title=fmt(v);col.append(avatar(p),name,total,btn(t('Destekle 🎁','Dəstək ol 🎁'),()=>support(c,p.user_id),'lpk-btn lpk-support'));return col;}
function paintBattle(c,host){
  const b=c.battle,a=b.left_score_exact??b.left_score,d=b.right_score_exact??b.right_score;
  const key=JSON.stringify([b.id,b.left,b.right,az()]);
  if(host.dataset.pkPaint!==key){const grid=el('div','lpk-grid'),center=el('div','lpk-center'),timerNode=el('strong','lpk-clock lpk-live-clock');if(host.id==='erisRoomPKPanel')timerNode.id='lpkClock';center.append(el('b','','VS'),timerNode,el('small','lpk-connection'));grid.append(person(c,b.left,'left',a),center,person(c,b.right,'right',d));const track=el('div','lpk-track');track.append(el('i'));host.replaceChildren(grid,track);host.dataset.pkPaint=key;}
  for(const [side,v] of [['left',a],['right',d]]){const n=$('.lpk-'+side+' .lpk-score',host);const label=fmt(v);if(n.textContent!==label)n.textContent=label;n.title=label;}
  const connection=$('.lpk-connection',host),label=c.fresh?'PK':t('Bağlantı…','Bağlantı…');if(connection.textContent!==label)connection.textContent=label;
  $('.lpk-track i',host).style.width=percent(a,d)+'%';refreshClock();
}
function render(c){if(!active(c))return;ensure(c);const s=surface();let panel=$('#erisRoomPKPanel',s);const show=showPanel(c,s);if(!show){panel?.remove();s.classList.remove('lpk-active');}else{if(!panel){panel=el('section','lpk-panel');panel.id='erisRoomPKPanel';panel.setAttribute('aria-label','PK');s.append(panel);}s.classList.add('lpk-active');paintBattle(c,panel);}const live=dialog&&$('.lpk-modal-battle',dialog);if(live){if(running(c)&&dialog.dataset.pkLive===c.battle.id)paintBattle(c,live);else close();}}
function schedule(c){if(!active(c))return;clearTimeout(timer);const delay=c.enabled?(running(c)||c.battle?.status==='pending'?2000:5000):15000;
  timer=setTimeout(
    ()=>refresh(c),
    ((c.deniedUntil||0)>performance.now()?(c.deniedUntil-performance.now()):delay)
  );}
function apply(c,data){if(!active(c))return;const before=c.battle;c.enabled=true;c.fresh=true;if('can_manage_pk' in data)c.canManage=data.can_manage_pk===true;if('pair_enabled' in data)c.pairEnabled=data.pair_enabled===true;c.battle=data.battle||null;const now=Date.parse(data.server_time);if(Number.isFinite(now))c.offset=now-performance.now();render(c);const b=c.battle;if(dialog?.dataset.battle&&(dialog.dataset.battle!==b?.id||b?.status!=='pending'))close();else if(dialog?.dataset.battle&&dialog.dataset.pkConsent!==pendingKey(b))openPending(c,b);if(dialog?.dataset.pkResult&&(dialog.dataset.pkResult!==b?.id||b?.status!=='finished'))close();if(shouldShowResult(before,b))c.pendingResult=b.id;if(c.pendingResult&&c.pendingResult!==b?.id)c.pendingResult=null;if(b?.status==='pending'&&needsConsent(b,c.uid)&&c.seen!==b.id&&remain(c,b.invite_expires_at)>0&&canAutoOpen()){c.seen=b.id;openPending(c,b);}else if(c.pendingResult===b?.id&&b?.status==='finished'&&canAutoOpen()){c.pendingResult=null;openResult(c,b);}}
async function refresh(c=ctx){if(!active(c)||c.busy||c.action)return;
  if(performance.now()<(c.deniedUntil||0)){
    schedule(c);
    return;
  }
  if(document.hidden){schedule(c);return;}c.busy=true;const epoch=c.epoch;try{const data=await api(c.id);if(active(c)&&c.epoch===epoch){
      c.deniedUntil=0;
      apply(c,{...data,can_manage_pk:data.can_manage_pk===true,pair_enabled:data.pair_enabled===true});
    }}catch(e){if(active(c)&&c.epoch===epoch){c.fresh=false;
    if([401,403].includes(e.status))
      c.deniedUntil=performance.now()+30000;
    if([401,403,404,409].includes(e.status)){c.enabled=false;c.battle=null;close();}render(c);}}finally{c.busy=false;schedule(c);}}
function modal(title){close();const d=el('dialog','lpk-dialog');const head=el('header');head.append(el('b','',title),btn('×',close));d.append(head);document.body.append(d);dialog=d;d.addEventListener('cancel',e=>{e.preventDefault();close();});d.showModal();return d;}
async function action(c,path,data){if(!active(c)||c.action||!c.fresh)return;if((path==='/pair-invite'||path.endsWith('/pair-rematch'))&&!canManage(c))return;c.action=true;c.epoch++;ensure(c);try{const result=await post(c.id,path,data);if(active(c)){close();apply(c,result);if(c.battle?.status==='pending'&&!dialog&&(organizer(c.battle)===c.uid||approval(c.battle,c.uid)!==null))openPending(c,c.battle);}}catch{if(active(c))toastError();}finally{c.action=false;if(active(c)){ensure(c);refresh(c);}}}
function approval(b,uid){if(b?.left?.user_id===uid)return b.left_accepted??true;if(b?.right?.user_id===uid)return b.right_accepted??false;return null;}
function organizer(b){return b?.pair_invite?b.organizer_id:b?.left?.user_id;}
function needsConsent(b,uid){return b?.status==='pending'&&approval(b,uid)===false;}
function pendingKey(b){return JSON.stringify([b.id,b.left_accepted,b.right_accepted,b.organizer_id,b.pair_invite]);}
function openPending(c,b){
  if(!active(c)||b?.status!=='pending')return;
  if(needsConsent(b,c.uid))c.seen=b.id;
  const d=modal(t('PK Daveti','PK Dəvəti'));d.dataset.battle=b.id;d.dataset.pkConsent=pendingKey(b);
  d.pkReopen=()=>{if(c.battle?.id===b.id&&c.battle.status==='pending')openPending(c,c.battle);};
  const pair=el('div','lpk-invite-pair');
  for(const [side,tr,a] of [['left','Sol taraf','Sol tərəf'],['right','Sağ taraf','Sağ tərəf']]){
    const p=b[side],col=el('div','lpk-invite-side lpk-'+side);
    const accepted=approval(b,p.user_id);
    col.append(el('small','',t(tr,a)),avatar(p),el('b','',p.nickname),el('small','lpk-consent',accepted?t('Onaylandı ✓','Təsdiqləndi ✓'):t('Onay bekliyor','Təsdiq gözlənilir')));pair.append(col);
  }
  d.append(pair,el('p','',b.duration_seconds+' '+t('saniye','saniyə')),el('p','lpk-invite-clock',''),el('p','',t('İki yarışmacının onayı gerekiyor.','Hər iki iştirakçının təsdiqi lazımdır.')));
  const sendDecision=accept=>action(c,'/'+encodeURIComponent(b.id)+'/decision',{accept});
  if(needsConsent(b,c.uid))d.append(btn(t('Kabul et','Qəbul et'),()=>sendDecision(true)),btn(t('Reddet','Rədd et'),()=>sendDecision(false)));
  else if(b.pair_invite&&approval(b,c.uid)===true&&organizer(b)!==c.uid)d.append(btn(t('Onayı geri çek','Təsdiqi geri götür'),()=>sendDecision(false)));
  if(organizer(b)===c.uid)d.append(btn(t('Daveti iptal et','Dəvəti ləğv et'),()=>action(c,'/'+encodeURIComponent(b.id)+'/cancel',{})));
  d.append(rankButton(c));refreshClock();
}
async function open(c,forceNew=false,draft=null){
  if(!active(c)||!c.enabled||c.action)return;
  const b=c.battle;
  if(b?.status==='finished'&&!forceNew){if(canManage(c))openResult(c,b);return;}
  if(b?.status==='pending'){if(canManage(c)||approval(b,c.uid)!==null)openPending(c,b);return;}
  if(running(c)){const d=modal(t('PK Hediye Savaşı','PK Hədiyyə Döyüşü'));d.dataset.pkLive=b.id;d.pkReopen=()=>open(c);const host=el('div','lpk-modal-battle');d.append(host,rankButton(c));paintBattle(c,host);return;}
  if(!canManage(c))return;
  const d=modal(t('PK Hediye Savaşı','PK Hədiyyə Döyüşü'));d.dataset.pkManage='1';
  d.append(el('p','',t('Sol ve sağ yarışmacıyı seç','Sol və sağ iştirakçını seç')));
  let left=draft?.left||'',right=draft?.right||'',duration=draft?.duration===180?180:90,people=[];
  d.pkReopen=()=>open(c,forceNew,{left,right,duration});
  const lists=el('div','lpk-invite-pair');d.append(lists);
  const choices=el('div','lpk-choices');
  for(const n of [90,180]){const x=btn(n+' '+t('saniye','saniyə'),()=>{duration=n;for(const item of choices.children)item.setAttribute('aria-pressed',String(item===x));});x.setAttribute('aria-pressed',String(n===duration));choices.append(x);}
  const send=btn(t('PK daveti gönder ⚔','PK dəvəti göndər ⚔'),()=>{if(canManage(c)&&left&&right&&left!==right)action(c,'/pair-invite',{left_id:left,right_id:right,duration});});send.disabled=true;
  d.append(choices,el('p','','1 Lidya = 1 PK '+t('puanı','xalı')),send,rankButton(c));
  function paint(){
    lists.replaceChildren();
    for(const [side,tr,a] of [['left','Sol taraf','Sol tərəf'],['right','Sağ taraf','Sağ tərəf']]){
      const selected=side==='left'?left:right,other=side==='left'?right:left;
      const col=el('section','lpk-invite-side lpk-'+side),label=el('b','',t(tr,a)),list=el('div','lpk-candidates');list.dataset.side=side;
      col.append(label,list);lists.append(col);
      for(const p of people){const x=btn('',()=>{if(side==='left')left=p.user_id;else right=p.user_id;paint();});x.dataset.uid=p.user_id;x.setAttribute('aria-pressed',String(p.user_id===selected));x.disabled=p.user_id===other;x.append(avatar(p),el('span','',p.nickname||t('Kullanıcı','İstifadəçi')));list.append(x);}
      if(!people.length)list.append(el('small','',t('Koltukta kullanıcı yok','Oturacaqda istifadəçi yoxdur')));
    }
    send.disabled=!left||!right||left===right||!people.some(p=>p.user_id===left)||!people.some(p=>p.user_id===right)||!canManage(c);
  }
  lists.append(el('p','',t('Yükleniyor…','Yüklənir…')));
  try{const r=await api(c.id,'/pair-candidates');if(!active(c)||dialog!==d||!canManage(c))return;people=Array.isArray(r.candidates)?r.candidates:[];if(!people.some(p=>p.user_id===left))left='';if(!people.some(p=>p.user_id===right)||right===left)right='';paint();}
  catch(e){if(dialog===d){if(e?.status===403||e?.status===404){close();refresh(c);}else lists.replaceChildren(el('p','',t('Yarışmacılar yüklenemedi.','İştirakçılar yüklənmədi.')),btn(t('Yenile','Yenilə'),()=>open(c,forceNew,{left,right,duration})));}}
}

function shouldShowResult(before,after){return before?.id===after?.id&&before?.status==='running'&&after?.status==='finished';}
function resultTitle(b){if(b.result==='draw')return t('Beraberlik','Bərabərlik');if(b.result==='no_contest')return t('Sonuçsuz savaş','Nəticəsiz döyüş');return t('PK Kazananı','PK qalibi');}
function openResult(c,b){
  if(!active(c)||b?.status!=='finished'||c.battle?.id!==b.id)return;
  c.pendingResult=null;const d=modal(resultTitle(b));d.dataset.pkResult=b.id;d.pkReopen=()=>openResult(c,c.battle);d.classList.add('lpk-result');
  const winner=b.result==='left'?b.left:b.result==='right'?b.right:null;
  if(winner){const hero=el('div','lpk-victory');hero.append(el('span','lpk-crown','♛'),avatar(winner),el('strong','',winner.nickname));d.append(hero);}
  const pair=el('div','lpk-result-pair');
  for(const side of ['left','right']){const col=el('div','lpk-result-side lpk-'+side);const p=b[side];col.append(avatar(p),el('b','',p.nickname),el('strong','lpk-score',fmt(b[side+'_score_exact']??b[side+'_score'])));const list=el('ol','lpk-supporters');for(const supporter of b.supporters?.[side]||[]){const li=el('li');li.append(el('span','',supporter.nickname),el('strong','',fmt(supporter.points_exact)));list.append(li);}col.append(el('small','',t('İlk 3 destekçi','İlk 3 dəstəkçi')),list);if(!list.children.length)col.append(el('small','',t('Destek yok','Dəstək yoxdur')));pair.append(col);}d.append(pair);
  if(b.mvp){const m=el('div','lpk-mvp');m.append(avatar(b.mvp),el('span','','MVP · '+b.mvp.nickname),el('strong','',fmt(b.mvp.points_exact)));d.append(m);}
  if(canManage(c)&&[b.left.user_id,b.right.user_id,organizer(b)].includes(c.uid)){d.dataset.pkManage='1';const retry=btn(t('Rövanş ⚔','Revanş ⚔'),()=>{if(c.battle?.id===b.id)action(c,'/'+encodeURIComponent(b.id)+'/pair-rematch',{duration:b.duration_seconds});});retry.disabled=!c.fresh||c.action;d.append(retry);}
  if(canManage(c)){d.dataset.pkManage='1';d.append(btn(t('Yeni PK','Yeni PK'),()=>open(c,true)));}
  d.append(rankButton(c));
}
function rankButton(c){return btn(t('PK Sıralaması ♛','PK sıralaması ♛'),()=>openRanks(c));}
function openRanks(c,selected={}){
  if(!active(c)||!c.enabled)return;
  const d=modal(t('Oda PK Sıralaması','Otaq PK sıralaması'));
  const tabs=el('div','lpk-rank-tabs'),list=el('div','lpk-rank-list');let rev=0,period=selected.period||'daily',kind=selected.kind||'players';d.pkReopen=()=>openRanks(c,{period,kind});
  const types=el('div','lpk-choices');
  const valid=()=>active(c)&&dialog===d&&c.enabled;
  async function load(){const r=++rev;list.replaceChildren(el('p','',t('Yükleniyor…','Yüklənir…')));try{const data=await api(c.id,'/rankings?period='+period);if(!valid()||r!==rev)return;list.replaceChildren();for(const [i,p] of (data[kind]||[]).entries()){const row=el('div','lpk-rank-row');row.append(el('b','',String(i+1)),avatar(p),el('span','',p.nickname),el('strong','',fmt(p.points_exact)));list.append(row);}if(!list.children.length)list.append(el('p','',t('Henüz kayıt yok','Hələ qeyd yoxdur')));}catch{if(valid()&&r===rev)list.replaceChildren(el('p','',t('Sıralama yüklenemedi','Sıralama yüklənmədi')),btn(t('Yenile','Yenilə'),load));}}
  for(const [k,tr,a] of [['hourly','Saatlik','Saatlıq'],['daily','Günlük','Günlük'],['weekly','Haftalık','Həftəlik'],['monthly','Aylık','Aylıq']]){const b=btn(t(tr,a),()=>{period=k;for(const n of tabs.children)n.setAttribute('aria-pressed',String(n===b));load();});b.setAttribute('aria-pressed',String(k===period));tabs.append(b);}
  for(const [k,tr,a] of [['players','Yarışmacılar','İştirakçılar'],['supporters','Destekçiler','Dəstəkçilər']]){const b=btn(t(tr,a),()=>{kind=k;for(const n of types.children)n.setAttribute('aria-pressed',String(n===b));load();});b.setAttribute('aria-pressed',String(k===kind));types.append(b);}
  d.append(tabs,types,list);load();
}
const profileToken=()=>window.ErisPlatform?.getAccessToken?.()||'';
const profileVisible=()=>Boolean($('#profile.show'))&&!surface();
let profileRevision=0;
function profileStats(token,initialOffset=0){
  if(!token||token!==profileToken()||!profileVisible())return;
  const d=modal(t('PK İstatistiklerim','PK statistikalarım'));d.dataset.pkProfile='1';d.pkAccess=token;let currentOffset=initialOffset;d.pkReopen=()=>profileStats(token,currentOffset);
  const body=el('div','lpk-profile-body');d.append(body);let rev=0;
  const valid=()=>dialog===d&&profileToken()===token&&profileVisible();profileWatch=setInterval(()=>{if(!valid()){if(dialog===d)close();syncProfile();}},250);
  async function load(offset){currentOffset=offset;const r=++rev;body.replaceChildren(el('p','',t('Yükleniyor…','Yüklənir…')));try{const data=await window.ErisPlatform.api('/rooms/pk/me/stats?offset='+offset);if(!valid()||r!==rev)return;body.replaceChildren();const grid=el('div','lpk-stats-grid');for(const [label,v] of [[t('Toplam PK','Ümumi PK'),data.total],[t('Galibiyet','Qələbə'),data.win],[t('Mağlubiyet','Məğlubiyyət'),data.loss],[t('Beraberlik','Bərabərlik'),data.draw],[t('Sonuçsuz','Nəticəsiz'),data.no_contest],[t('Galibiyet oranı','Qələbə faizi'),(Number(data.win_rate_bp)/100).toFixed(2)+'%'],[t('Toplam puan','Ümumi xal'),fmt(data.points_exact)]]){const cell=el('div');cell.append(el('small','',label),el('strong','',String(v)));grid.append(cell);}body.append(grid,el('h3','',t('PK Geçmişim','PK tarixçəm')));const names={win:t('Galibiyet','Qələbə'),loss:t('Mağlubiyet','Məğlubiyyət'),draw:t('Beraberlik','Bərabərlik'),no_contest:t('Sonuçsuz','Nəticəsiz')};for(const h of data.history||[]){const row=el('div','lpk-history');row.append(el('b','',names[h.result]||'—'),el('span','',fmt(h.points_exact)+' : '+fmt(h.rival_points_exact)),el('small','',new Date(h.ended_at).toLocaleString(az()?'az-AZ':'tr-TR',{timeZone:'Europe/Istanbul'})));body.append(row);}if(!data.history?.length)body.append(el('p','',t('Henüz kayıt yok','Hələ qeyd yoxdur')));const nav=el('div','lpk-choices');if(offset>0)nav.append(btn(t('Önceki','Əvvəlki'),()=>load(Math.max(0,offset-20))));if(data.next_offset!==null&&data.next_offset!==undefined)nav.append(btn(t('Sonraki','Növbəti'),()=>load(data.next_offset)));body.append(nav);}catch{if(valid()&&r===rev)body.replaceChildren(el('p','',t('İstatistikler yüklenemedi','Statistikalar yüklənmədi')),btn(t('Yenile','Yenilə'),()=>load(offset)));}}
  load(initialOffset);
}
async function syncProfile(){const rev=++profileRevision,token=profileToken();const old=$('#lpkProfileEntry');if(old)old.remove();if(dialog?.dataset.pkProfile&&(!token||!profileVisible()||dialog.pkAccess!==token))close();if(!token||!profileVisible())return;try{await window.ErisPlatform.api('/rooms/pk/me/stats');if(rev!==profileRevision||token!==profileToken()||!profileVisible())return;const anchor=$('#profile > .toolbar');if(!anchor)return;const b=btn(t('PK İstatistiklerim ♛','PK statistikalarım ♛'),()=>profileStats(token));b.id='lpkProfileEntry';anchor.after(b);}catch{}}
function sync(){const id=room(),uid=me(),access=profileToken();if(!surface()||!id||!uid||!access){if(ctx)clear();return;}if(ctx&&ctx.id===id&&ctx.uid===uid&&ctx.access===access){ensure(ctx);const s=surface();if(Boolean($('#erisRoomPKPanel',s))!==showPanel(ctx,s))render(ctx);return;}clear();const c={id,uid,access,enabled:false,fresh:false,canManage:false,pairEnabled:false,battle:null,offset:0,epoch:0,busy:false,action:false,seen:'',pendingResult:null};ctx=c;clock=setInterval(refreshClock,200);refresh(c);}
function relocalize(){syncProfile();if(active(ctx))render(ctx);const reopen=dialog?.pkReopen;if(reopen)reopen();}
window.addEventListener('erischat:room-opened',sync);window.addEventListener('erischat:view-changed',syncProfile);window.addEventListener('erischat:room-closing',clear);
window.addEventListener('erischat:room-closed',clear);window.addEventListener('erischat:room-state-updated',sync);window.addEventListener('lidyachat:language-change',relocalize);window.addEventListener('lidyachat:pk-gift',()=>{if(active(ctx)&&ctx.enabled)refresh(ctx);});document.addEventListener('visibilitychange',()=>{if(!document.hidden){sync();refresh();}});
let layoutFrame=0;function scheduleLayout(){if(!layoutFrame)layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;sync();});}
new MutationObserver(records=>{if(records.some(r=>r.target.id==='erisRoomSurface'||[...r.addedNodes].some(n=>n.id==='erisRoomSurface')))scheduleLayout();}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style']});
for(const e of ['resize','orientationchange','erischat:viewport-changed','storage'])window.addEventListener(e,scheduleLayout);window.visualViewport?.addEventListener('resize',scheduleLayout);
window.LidyaRoomPK={close,refresh:()=>refresh(),isOpen:()=>!!dialog?.open};sync();
})();
