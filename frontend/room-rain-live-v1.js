(()=>{'use strict';
const api=(p,o)=>window.ErisPlatform.api(p,o);
const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,azText)=>az()?azText:tr;
const room=()=>String(window.ErisCurrentRoomId||window.currentRoomId||'');
const root=()=>document.querySelector('#erisRoomSurface.show');
const path=r=>'/rooms/'+encodeURIComponent(r)+'/rain';
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
const post=(p,data)=>api(p,{method:'POST',body:JSON.stringify(data)});
const button=(txt,fn)=>{const n=el('button',txt,'lrv-choice');n.type='button';n.dataset.lidyaDynamic='1';n.onclick=fn;return n;};
const msg=(s)=>window.toast?.(s);
const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
let seenRoom='',shown='',resultShown='',busy=false,market=[],catalogRoom='',catalogAt=0,enabled=false,lastActivePoll=0;
async function refresh(r,force=false){
 if(!force&&catalogRoom===r&&Date.now()-catalogAt<15000)return enabled;
 const epoch=rainEpoch;
 const account=rainAccount();
 const data=await api(path(r)+'/catalog');

 if(room()!==r||
    epoch!==rainEpoch||
    rainAccount()!==account)return false;
 catalogRoom=r;catalogAt=Date.now();enabled=data.enabled===true;market=Array.isArray(data.market)?data.market:[];return enabled;
}
let rainEpoch=0;
let rainDeniedUntil=0;

const rainAccount=()=>String(
 window.ErisCurrentUserId
 ||window.__erisCurrentRoomUserId
 ||''
);

async function poll(){
 if(busy||!root()||!room()||!window.ErisPlatform?.api)return;
 if(Date.now()<rainDeniedUntil)return;
 const r=room();
 const surface=root();
 const account=rainAccount();
 const epoch=rainEpoch;

 const valid=()=>rainEpoch===epoch
  &&room()===r
  &&root()===surface
  &&rainAccount()===account;

 busy=true;
 try{
  if(seenRoom!==r){seenRoom=r;shown='';resultShown='';catalogRoom='';enabled=false;}
  await refresh(r);
  if(!valid())return;
  if(!enabled&&Date.now()-lastActivePoll<5000)return;
  lastActivePoll=Date.now();
  const data=await api(path(r)+'/active');
  if(!valid())return;
  const x=data.rain;if(!x)return;
  if(!x.settled&&x.now_ms>=x.starts_ms&&x.now_ms<x.ends_ms&&shown!==x.id){
   const detail={
    ...x,
    accepted:false,
    remaining:x.ends_ms-x.now_ms,
    join:async()=>{
     if(!valid())throw Error('Room changed');

     const result=await post(
      path(r)+'/'+encodeURIComponent(x.id)+'/join',
      {}
     );

     if(!valid())throw Error('Room changed');

     if(result?.joined!==true)
      throw Error('join_not_confirmed');

     return result;
    }
   };

   window.dispatchEvent(new CustomEvent(
    'lidyachat:live-rain',{detail}
   ));

   if(detail.accepted===true)shown=x.id;
  }
  if(!x.settled&&x.joined===true){
   window.dispatchEvent(new CustomEvent(
    'lidyachat:rain-joined',
    {detail:{id:x.id}}
   ));
  }

  if(x.settled&&resultShown!==x.id){
   resultShown=x.id;
   const list=root()?.querySelector('#erisLiveChat');if(!list)return;
   const card=el('div',undefined,'lrv-local-result');
   card.append(el('strong',x.kind==='coin'?t('Lidya Yağmuru','Lidya Yağışı'):t('Hediye Yağmuru','Hədiyyə Yağışı')));
   let label=t('Yağmur tamamlandı.','Yağış bitdi.');
   if(x.refunded)label=x.payer?t('Katılım yok: Lidya iade edildi.','İştirak yoxdur: Lidya qaytarıldı.'):t('Katılım olmadı.','İştirak olmadı.');
   else if(typeof x.award==='number')label=`${x.award.toLocaleString()} Lidya`;
   else if(Array.isArray(x.award))label=x.award.map(i=>i.kind==='coin'?`${i.price*i.quantity} Lidya`:`${i.quantity} × ${i.key.startsWith('market:')?t('Market nesnesi','Market əşyası'):i.key}`).join(' · ');
   card.append(el('div',label));list.append(card);
  }
 }catch(e){
  if(valid()&&[401,403].includes(e?.status))
   rainDeniedUntil=Date.now()+30000;
 }finally{busy=false;}
}
function resetRainContext(){
 rainEpoch++;
 rainDeniedUntil=0;
 market=[];
 catalogAt=0;
 seenRoom='';
 catalogRoom='';
 shown='';
 resultShown='';
 enabled=false;
 lastActivePoll=0;
}

window.addEventListener(
 'erischat:room-closing',resetRainContext
);

window.addEventListener(
 'erischat:room-closed',resetRainContext
);

window.addEventListener(
 'erischat:auth',resetRainContext
);
window.addEventListener('erischat:room-opened',poll);
setInterval(poll,1000);
function selectField(options){const s=el('select');for(const [value,label] of options){const o=el('option',label);o.value=value;s.append(o);}return s;}
function titleFor(x){return x.name||x.asset_key||x.key;}
function quantity(){const q=el('input');q.type='number';q.min='1';q.max='1000';q.value='1';return q;}
let pending=null,purchaseBusy=false;
function purchaseRequest(r,payload){
 const serialized=JSON.stringify(payload), key='lidya-rain-pending-v1';
 try{pending=JSON.parse(sessionStorage.getItem(key)||'null');}catch{}
 if(pending&&(pending.room!==r||pending.body!==serialized))throw Error(t('Önce önceki satın alma isteğini aynı seçimle tekrar deneyin.','Əvvəlki alış sorğusunu eyni seçimlə təkrarlayın.'));
 if(!pending){pending={room:r,body:serialized,request_id:id()};try{sessionStorage.setItem(key,JSON.stringify(pending));}catch{}}
 return {...payload,request_id:pending.request_id};
}
function clearPending(){pending=null;try{sessionStorage.removeItem('lidya-rain-pending-v1');}catch{}}
async function decorate(sheet,context){
 const r=room();if(!r||!window.ErisPlatform?.api)return;
 const sameView=()=>Boolean(
  sheet.isConnected&&root()&&room()===r
 );

 const note=sheet.querySelector('.lrv-note');

 try{
  const available=await refresh(r,true);

  if(!sameView())return;

  if(!available){
   if(note)note.textContent=t(
    'Yağmur satın alma sunucuda aktif değil.',
    'Yağış satınalması serverdə aktiv deyil.'
   );
   return;
  }
 }catch(e){
  if(sameView()&&note)note.textContent=t(
   'Satın alma durumu doğrulanamadı.',
   'Satınalma vəziyyəti təsdiqlənmədi.'
  );
  return;
 }

 if(context.start!==0)return;
 const buy=sheet.querySelector('[data-lrv-purchase]');if(!buy)return;
 buy.disabled=false;buy.dataset.lrvPurchase='enabled';
 sheet.querySelector('.lrv-note').textContent=t('Gerçek Lidya harcanır. Yağmur 15 saniyedir.','Real Lidya xərclənir. Yağış 15 saniyədir.');
 sheet.querySelectorAll('[data-lrv-choice^="time-"]').forEach(n=>{n.disabled=n.dataset.lrvChoice!=='time-0';});
 if(context.kind==='gift'&&market.length){
  const box=el('div',undefined,'lrv-chest');box.append(el('strong',t('Market ödülü ekle','Market mükafatı əlavə et')));
  const s=selectField(market.map(m=>[m.key,`${titleFor(m)} · ${m.duration} ${m.duration_unit==='months'?t('ay','ay'):t('gün','gün')} · ${m.price} Lidya`]));
  const q=quantity();box.append(s,q,button(t('Ekle','Əlavə et'),()=>{const item=market.find(x=>x.key===s.value);if(item)context.addMarket(item,Number(q.value));}));
  buy.before(box);
 }
 buy.onclick=async()=>{
  if(buy.disabled||purchaseBusy||
  !sameView()||context.start!==0)return;
  const lines=context.items();const total=context.kind==='coin'?context.amount:lines.reduce((n,x)=>n+x.price*x.quantity,0);
  if(!Number.isSafeInteger(total)||total<=0)return;
  const payload={kind:context.kind,expected_total:total,payload:context.kind==='coin'?context.amount:lines.map(x=>x.kind==='coin'?{kind:'coin',price:x.price,quantity:x.quantity}:{kind:'gift',gift_key:x.key,quantity:x.quantity})};
  if(!window.confirm(`${total.toLocaleString()} Lidya · 15 ${t('saniye','saniyə')}?`))return;
  if(!sameView())return;

  buy.disabled=true;
  purchaseBusy=true;

  try{
   await post(
    path(r)+'/purchase',
    purchaseRequest(r,payload)
   );

   clearPending();

   if(sameView())context.close();

   if(room()===r&&root())poll();

  }catch(e){
   if(sameView())msg(e.message||t(
    'Satın alma doğrulanamadı. Tekrar deneyin.',
    'Satınalma təsdiqlənmədi.'
   ));
  }finally{
   purchaseBusy=false;
   if(sameView())buy.disabled=false;
  }
 };
 const bag=button(t('Hediye Çantam','Hədiyyə çantam'),()=>showBag(sheet,r));buy.before(bag);
}
async function showBag(sheet,r){
 const existing=sheet.querySelector('[data-live-bag]');if(existing){existing.remove();return;}
 const panel=el('section',undefined,'lrv-chest');panel.dataset.liveBag='1';sheet.append(panel);
 async function draw(){
  panel.replaceChildren(el('strong',t('Hediye Çantam','Hədiyyə çantam')));
  try{
   const [data,members,me]=await Promise.all([api('/me/gift-bag'),api('/rooms/'+encodeURIComponent(r)+'/members'),window.ErisPlatform.getMe()]);
   if(!sheet.isConnected||room()!==r)return;
   const account=String(me?.id||me?.user_id||'');
   const recipients=(Array.isArray(members)?members:[]).map(m=>[String(m.user_id),m.nickname||m.user_id]);
   if(!(data.items||[]).length)panel.append(el('p',t('Çantan boş.','Çantan boşdur.')));
   for(const item of data.items||[]){
    const row=el('div',undefined,'lrv-chest-item');row.style.display='block';
    const m=item.entitlement;row.append(el('strong',`${m?`${m.asset_key} · ${m.duration} ${m.duration_unit==='months'?t('ay','ay'):t('gün','gün')}`:item.gift_key} × ${item.quantity}`));
    const send=selectField(recipients),q=quantity();q.max=String(Math.min(1000,item.quantity));
    let sending=false,attempt=null;
    const requestSlot=account?'lidya-bag-action:'+account+':'+item.gift_key:null;
    try{if(requestSlot)attempt=JSON.parse(sessionStorage.getItem(requestSlot)||'null');}catch{}
    async function action(p,data){if(sending)return;const signature=JSON.stringify([p,data]);if(attempt&&attempt.signature!==signature){msg(t('Önce aynı işlemi tekrar deneyin.','Əvvəl eyni əməliyyatı təkrarlayın.'));return;}if(!attempt){attempt={signature,request_id:id()};try{if(requestSlot)sessionStorage.setItem(requestSlot,JSON.stringify(attempt));}catch{}}sending=true;try{if(p==='room-gift'){await post('/rooms/'+encodeURIComponent(r)+'/gifts',{target:'user',recipient_id:data.recipient_id,gift_key:data.item_key,quantity:data.quantity,bag_request_id:attempt.request_id});}else{await post('/me/gift-bag/'+p,{...data,request_id:attempt.request_id});}attempt=null;try{if(requestSlot)sessionStorage.removeItem(requestSlot);}catch{}await draw();}catch(e){msg(e.message||'İşlem başarısız');}finally{sending=false;}}
    if(m)row.append(button(t('Kendim kullan','Özüm istifadə et'),()=>{if(window.confirm(t('Kullanım süresi başlasın mı?','Müddət başlasın?')))action('redeem',{item_key:item.gift_key,room_id:m.type==='room_wallpaper'?r:null});}));
    if(recipients.length){row.append(send,q,button(t('Çantaya gönder','Çantaya göndər'),()=>{if(window.confirm(t('Bu nesneyi göndermek istiyor musun?','Bu əşyanı göndərmək istəyirsən?')))action('transfer',{item_key:item.gift_key,recipient_id:send.value,quantity:Number(q.value)});}));}
    if(!m&&item.sendable_quantity>0&&recipients.length){row.append(button(t('Odada hediye gönder','Otaqda hədiyyə göndər'),()=>{const n=Number(q.value);if(!Number.isInteger(n)||n<1||n>Math.min(99,item.sendable_quantity)){msg(t('Geçerli adet seçin.','Düzgün say seçin.'));return;}if(window.confirm(t('Çantadan hediye gönderilsin mi?','Çantadan hədiyyə göndərilsin?')))action('room-gift',{item_key:item.gift_key,recipient_id:send.value,quantity:n,room_id:r});}));}
    panel.append(row);
   }
  }catch(e){panel.append(el('p',e.message||t('Çanta açılmadı.','Çanta açılmadı.')));}
 }
 await draw();
}
window.LidyaRainLive={decorate};
})();
