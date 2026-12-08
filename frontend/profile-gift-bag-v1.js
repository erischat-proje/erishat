(()=>{'use strict';
const api=(path,options)=>window.ErisPlatform.api(path,options);
const tr=(a,b)=>window.LidyaI18n?.language?.()==='az'?b:a;
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(label,fn)=>{const b=node('button',label,'lgb-button');b.type='button';b.dataset.lidyaDynamic='1';b.onclick=fn;return b};
const field=(tag,label)=>{const f=node(tag);f.setAttribute('aria-label',label);return f};
const id=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
const post=(path,data)=>api(path,{method:'POST',body:JSON.stringify(data)});
const title=i=>i.entitlement?(i.market_display?.name||i.entitlement.asset_key):(i.presentation?.name||i.gift_key);
const labelType=i=>({avatar:tr('Avatar','Avatar'),frame:tr('Çerçeve','Çərçivə'),bubble:tr('Mesaj balonu','Mesaj balonu'),entrance:tr('Giriş efekti','Giriş effekti'),profile:tr('Profil görünümü','Profil görünüşü'),room_wallpaper:tr('Oda arka planı','Otaq fonu')})[i.entitlement?.type]||tr('Market nesnesi','Market əşyası');
const safeImage=value=>{if(typeof value!=='string'||!value.trim())return null;try{const u=new URL(value,location.href);return ['https:','http:'].includes(u.protocol)?u.href:null}catch{return null}};
const pendingKey=uid=>'lidya-profile-bag-pending-v1:'+uid;
function loadPending(uid){const s=sessionStorage.getItem(pendingKey(uid));if(!s)return null;const p=JSON.parse(s);if(!p||typeof p.request_id!=='string'||!['transfer','redeem','dm'].includes(p.kind)||!p.body||typeof p.body.item_key!=='string')throw Error(tr('Bekleyen işlem kaydı okunamadı.','Gözləyən əməliyyat oxunmadı.'));return p}
function savePending(uid,p){sessionStorage.setItem(pendingKey(uid),JSON.stringify(p))}
function removePending(uid){sessionStorage.removeItem(pendingKey(uid))}
let bagSyncTimer=null;

async function render(body,me,isCurrent,initialMode='market'){
 if(bagSyncTimer!==null){
   clearInterval(bagSyncTimer);
   bagSyncTimer=null;
 }
 const uid=String(me?.id||'');if(!uid)throw Error(tr('Oturum bulunamadı.','Sessiya tapılmadı.'));
 const root=node('section',undefined,'lgb-root');body.replaceChildren(root);
 const active=()=>isCurrent()&&body.contains(root);
 const heading=node('div',undefined,'lgb-heading');heading.append(node('small','LİDYACHAT • '+tr('ÇANTA','ÇANTA')),node('h3',tr('Çanta','Çanta')),node('p',tr('Kazandığın hediyeler ve süreli market ödülleri burada saklanır.','Qazandığın hədiyyələr və müddətli market mükafatları burada saxlanır.')));root.append(heading);
 const summary=node('div',undefined,'lgb-summary'),tabs=node('div',undefined,'lgb-tabs'),status=node('p',undefined,'lgb-status'),content=node('div',undefined,'lgb-list');status.setAttribute('role','status');root.append(summary,tabs,status,content);
 let mode=initialMode,items=[],busy=false,version=0,pending=null;
 const showStatus=s=>{if(active())status.textContent=s};
 const tabLabels=[
 ['appearance',tr('Görünümler','Görünüşlər')],['gift',tr('Hediyeler','Hədiyyələr')],['market',tr('Mağaza hediyeleri','Mağaza hədiyyələri')],['shop-history',tr(
      'Hediye geçmişi','Hədiyyə tarixçəsi'
    )],['history',tr('Geçmiş','Tarixçə')]];
 for(const [k,label] of tabLabels){const b=button(label,()=>{if(busy)return;mode=k;
 if(k==='market')reload();
 else draw()});b.dataset.bagTab=k;tabs.append(b)}
 const refresh=button(tr('Yenile','Yenilə'),()=>reload());tabs.append(refresh);
 function counts(){summary.replaceChildren();for(const [label,n] of [[tr('Hediye','Hədiyyə'),items.filter(i=>!i.entitlement).reduce((a,i)=>a+i.quantity,0)],[tr('Market ödülü','Market mükafatı'),items.filter(i=>i.entitlement).reduce((a,i)=>a+i.quantity,0)]]){const tile=node('div');tile.append(node('b',Number(n).toLocaleString()),node('span',label));summary.append(tile)}}
 function setBusy(v){busy=v;for(const b of tabs.querySelectorAll('button'))b.disabled=v;for(const b of content.querySelectorAll('button,input,select'))b.disabled=v;}
 async function execute(p){
  if(busy||!active())return;setBusy(true);showStatus(tr('İşlem doğrulanıyor…','Əməliyyat yoxlanılır…'));
  try{
   // Persist the exact idempotency identity before any network mutation.
   savePending(uid,p);pending=p;
   const data={...p.body,request_id:p.request_id};
   if(p.kind==='dm'){
    if(!p.conversation_id){const c=await post('/conversations',{participant_id:p.body.recipient_id});if(!active())return;if(!c?.id)throw Error(tr('Sohbet açılamadı.','Söhbət açıla bilmədi.'));p={...p,conversation_id:String(c.id)};savePending(uid,p);pending=p;}
    if(!active())return;
    await post('/messages/'+encodeURIComponent(p.conversation_id)+'/gifts',{gift_key:data.item_key,quantity:data.quantity,bag_request_id:p.request_id});
   }else await post('/me/gift-bag/'+p.kind,data);
   removePending(uid);pending=null;
   if(active()){showStatus(tr('İşlem tamamlandı.','Əməliyyat tamamlandı.'));if(p.kind==='redeem'){
      mode='appearance';

      try{
        await window.ErisChatCosmetics?.load?.();

        if(active()){
          await window.ErisProfile?.refresh?.();
        }
      }catch(error){
        if(active())showStatus(tr(
          'Ürün kaydedildi. Görünümleri yenileyebilirsin.',
          'Məhsul saxlanıldı. Görünüşləri yeniləyə bilərsən.'
        ));
      }
    }}
  }catch(e){if(active())showStatus((e.message||tr('İşlem doğrulanamadı.','Əməliyyat təsdiqlənmədi.'))+' · '+tr('Bekleyen isteği aynı kimlikle tekrar deneyebilirsin.','Gözləyən sorğunu eyni kimliklə təkrar sınaya bilərsən.'))}
  finally{busy=false;if(active()){for(const b of tabs.querySelectorAll('button'))b.disabled=false;await reload(false)}}
 }
 function begin(kind,data,confirmation){if(busy||pending||!active())return;if(!window.confirm(confirmation))return;execute({kind,body:data,request_id:id()})}
 function pendingPanel(){if(!pending)return;const p=node('div',undefined,'lgb-pending');p.append(node('b',tr('Bekleyen işlem','Gözləyən əməliyyat')),node('p',`${pending.body.item_key} · ${pending.body.quantity||1} × · ${pending.kind==='dm'?tr('DM hediyesi','DM hədiyyəsi'):pending.kind==='transfer'?tr('Çantaya transfer','Çantaya köçürmə'):tr('Kullanım','İstifadə')}`),button(tr('Aynı işlemi tekrar dene','Eyni əməliyyatı təkrar sına'),()=>execute(pending)),button(tr('Bekleyen isteği kapat','Gözləyən sorğunu bağla'),()=>{if(busy||!window.confirm(tr('Bu işlem sunucuda tamamlanmış olabilir. Geçmişini kontrol etmeden yeniden gönderme. Bekleyen isteği kapat?','Əməliyyat serverdə tamamlanmış ola bilər. Tarixçəni yoxlamadan yenidən göndərmə. Gözləyən sorğunu bağla?')))return;try{removePending(uid);pending=null;mode='history';reload()}catch(e){showStatus(e.message)}}));content.append(p)}
 async function reload(loading=true){if(busy||!active())return;const v=++version;if(loading)showStatus(tr('Çanta yükleniyor…','Çanta yüklənir…'));refresh.disabled=true;try{pending=loadPending(uid);
 const noticeSnapshot=bagNoticeSnapshot();
 const r=await api('/me/gift-bag');if(!active()||v!==version)return;if(!Array.isArray(r.items))throw Error(tr('Çanta yanıtı geçersiz.','Çanta cavabı yanlışdır.'));items=r.items.filter(i=>i&&typeof i.gift_key==='string'&&Number.isSafeInteger(i.quantity)&&i.quantity>0);counts();if(loading)showStatus('');refresh.disabled=false;
 await draw();

 if(active()&&mode==='market'){
   acknowledgeBagNotice(noticeSnapshot);
 }
 }catch(e){if(active()&&v===version){content.replaceChildren();showStatus(e.message||tr('Çanta yüklenemedi.','Çanta yüklənmədi.'));pendingPanel();
    mode='appearance';
    await draw();
  }}finally{if(active()&&v===version)refresh.disabled=busy}}
 async function draw(){
  const v=++version;for(const b of tabs.querySelectorAll('[data-bag-tab]'))b.setAttribute('aria-pressed',String(b.dataset.bagTab===mode));content.replaceChildren();pendingPanel();
  if(mode==='appearance'){
    const appearance=node('div');
    content.append(appearance);
    if(!window.ErisAppearanceInventory){
      appearance.textContent=tr(
        'Görünümler yüklenemedi.',
        'Görünüşlər yüklənmədi.'
      );
      return;
    }
    await window.ErisAppearanceInventory.render(
      appearance,
      ()=>active()&&v===version&&
          mode==='appearance'&&
          content.contains(appearance)
    );
    return;
  }
  if(mode==='shop-history'){
    const controls=node('div',undefined,'lgb-actions');
    const list=node('div',undefined,'lgb-history');

    let historyVersion=0;

    async function loadHistory(direction){
      const hv=++historyVersion;

      for(const btn of controls.children){
        btn.setAttribute(
          'aria-pressed',
          String(btn.dataset.direction===direction)
        );
      }

      list.textContent=tr(
        'Yükleniyor…','Yüklənir…'
      );

      const valid=()=>(
        active()&&v===version&&
        hv===historyVersion&&
        mode==='shop-history'
      );

      try{
        const data=await api(
          '/me/gift-bag/market-gift/history?'+
          new URLSearchParams({direction,limit:'100'})
        );

        if(!valid())return;

        list.replaceChildren();

        for(const item of data.items||[]){
          const card=node(
            'article',undefined,'lgb-item'
          );

          const peer=item.peer_name||tr(
            'Kullanıcı','İstifadəçi'
          );

          const unit=item.duration_unit==='months'
            ?tr('ay','ay'):tr('gün','gün');

          const who=direction==='received'
            ?tr('Gönderen: ','Göndərən: ')
            :tr('Alıcı: ','Alıcı: ');

          const date=new Date(item.created_at);

          card.append(
            node('b',item.item_name),
            node('small',who+peer),
            node('span',item.duration+' '+unit),
            node('small',tr(
              'Çantaya teslim edildi',
              'Çantaya çatdırıldı'
            ))
          );

          if(direction==='sent'){
            card.append(node(
              'small',
              Number(item.spent).toLocaleString()+
              ' Lidya'
            ));
          }

          if(!Number.isNaN(date.getTime())){
            card.append(node(
              'small',
              date.toLocaleString(
                window.LidyaI18n?.language?.()==='az'
                  ?'az-AZ':'tr-TR'
              )
            ));
          }

          list.append(card);
        }

        if(!list.children.length){
          list.textContent=tr(
            'Henüz hediye kaydı yok.',
            'Hələ hədiyyə qeydi yoxdur.'
          );
        }

      }catch(error){
        if(valid())list.textContent=error.message;
      }
    }

    for(const [direction,label] of [
      ['received',tr(
        'Alınan hediyeler','Alınan hədiyyələr'
      )],
      ['sent',tr(
        'Gönderilen hediyeler',
        'Göndərilən hədiyyələr'
      )]
    ]){
      const btn=button(
        label,()=>loadHistory(direction)
      );
      btn.dataset.direction=direction;
      controls.append(btn);
    }

    content.append(controls,list);
    await loadHistory('received');
    return;
  }
  if(mode==='history'){const list=node('div',undefined,'lgb-history');content.append(list);list.textContent=tr('Yükleniyor…','Yüklənir…');try{const h=await api('/me/gift-bag/history?limit=100');if(!active()||v!==version)return;list.replaceChildren();for(const row of h.items||[]){const line=node('div',undefined,'lgb-history-row'),d=new Date(row.created_at);line.append(node('b',items.find(i=>i.gift_key===row.gift_key)?title(items.find(i=>i.gift_key===row.gift_key)):row.gift_key),node('span',(row.delta>0?'+':'')+row.delta),node('small',Number.isNaN(d.getTime())?'':d.toLocaleString()));list.append(line)}if(!list.children.length)list.textContent=tr('Henüz işlem yok.','Hələ əməliyyat yoxdur.')}catch(e){if(active()&&v===version)list.textContent=e.message}return}
  const shown=items.filter(i=>mode==='market'?!!i.entitlement:!i.entitlement);
  if(!shown.length){content.append(node('p',tr('Bu kategoride henüz ödülün yok.','Bu kateqoriyada hələ mükafatın yoxdur.'),'lgb-empty'));return}
  for(const i of shown){const card=node('article',undefined,'lgb-item'),top=node('div',undefined,'lgb-item-top'),visual=node('div',undefined,'lgb-visual'),url=safeImage(i.entitlement?i.market_display?.asset_url:i.presentation?.image_url);if(url){const img=node('img');img.src=url;img.alt='';img.loading='lazy';img.onerror=()=>{img.remove();visual.textContent=i.entitlement?'✦':'🎁'};visual.append(img)}else visual.textContent=i.entitlement?'✦':'🎁';const info=node('div',undefined,'lgb-info');info.append(node('b',title(i)),node('small',i.entitlement?`${labelType(i)} · ${i.entitlement.duration} ${i.entitlement.duration_unit==='months'?tr('ay','ay'):tr('gün','gün')}`:tr('Normal hediye','Adi hədiyyə')));top.append(visual,info,node('span','×'+i.quantity,'lgb-count'));card.append(top);
   const actions=node('div',undefined,'lgb-actions'),editor=node('div',undefined,'lgb-editor');editor.hidden=true;card.append(actions,editor);
   if(i.entitlement)actions.append(button(tr('Kendim kullan','Özüm istifadə et'),async()=>{editor.hidden=false;editor.replaceChildren();if(i.entitlement.type!=='room_wallpaper'){begin('redeem',{item_key:i.gift_key,room_id:null},tr('Ödülün kullanım süresi şimdi başlasın mı?','Mükafatın istifadə müddəti indi başlasın?'));return}editor.append(node('p',tr('Sahibi olduğun odayı seç.','Sahibi olduğun otağı seç.')));try{const r=await api('/rooms/me/rooms');if(!active()||!editor.isConnected)return;const select=field('select',tr('Oda','Otaq'));for(const room of (Array.isArray(r)?r:r.rooms||r.items||[]).filter(x=>x.role==='owner'&&x.id)){const o=node('option',room.name);o.value=room.id;select.append(o)}if(!select.options.length){editor.append(node('p',tr('Sahibi olduğun oda bulunamadı.','Sahibi olduğun otaq tapılmadı.')));return}editor.append(select,button(tr('Odaya uygula','Otağa tətbiq et'),()=>begin('redeem',{item_key:i.gift_key,room_id:select.value},tr('Kullanım süresi başlasın mı?','İstifadə müddəti başlasın?'))))}catch(e){editor.append(node('p',e.message))}}));
   actions.append(button(tr('Başkasına gönder','Başqasına göndər'),()=>recipientEditor(editor,i,'transfer')));
   if(!i.entitlement&&i.sendable_quantity>0)actions.append(button(tr('DM hediyesi gönder','DM hədiyyəsi göndər'),()=>recipientEditor(editor,i,'dm')));
   if(!i.entitlement&&i.sendable_quantity===0)card.append(node('small',tr('Bu stok doğrudan hediye olarak gönderilemez; çantaya transfer edilebilir.','Bu ehtiyat birbaşa hədiyyə kimi göndərilə bilməz; çantaya köçürülə bilər.'),'lgb-muted'));
   if(pending)for(const b of actions.querySelectorAll('button'))b.disabled=true;content.append(card);
  }
 }
 function recipientEditor(editor,i,kind){if(busy||pending)return;editor.hidden=false;editor.replaceChildren();const query=field('input',tr('Kullanıcı adı veya ID','İstifadəçi adı və ya ID'));query.type='search';query.maxLength=80;query.placeholder=tr('Kullanıcı adı veya ID','İstifadəçi adı və ya ID');const form=node('form',undefined,'lgb-search'),results=node('div',undefined,'lgb-recipients'),selected=node('div',undefined,'lgb-selection');const search=button(tr('Ara','Axtar'),()=>form.requestSubmit());form.append(query,search);editor.append(form,results,selected);let generation=0;
  query.oninput=()=>{generation++;results.replaceChildren();selected.replaceChildren()};
  form.onsubmit=async e=>{e.preventDefault();const q=query.value.trim();if(q.length<2||busy)return;const g=++generation;results.textContent=tr('Aranıyor…','Axtarılır…');selected.replaceChildren();try{const data=await api('/discover/search?'+new URLSearchParams({q,kind:'people',limit:'20',offset:'0'}));if(!active()||!editor.isConnected||g!==generation)return;results.replaceChildren();for(const r of (data.items||[]).filter(r=>r.user_id&&String(r.user_id)!==uid)){const b=button(`${r.nickname||tr('Kullanıcı','İstifadəçi')} · ${r.public_id||''}`,()=>{selected.replaceChildren(node('b',r.nickname||r.public_id||r.user_id));const qty=field(kind==='dm'?'select':'input',tr('Adet','Say'));if(kind==='dm'){for(const n of [1,3,5,9,49,99].filter(n=>n<=Math.min(i.quantity,i.sendable_quantity))){const o=node('option',String(n));o.value=n;qty.append(o)}}else{qty.type='number';qty.min=1;qty.max=Math.min(1000,i.quantity);qty.value=1}selected.append(qty,button(tr('Gönder','Göndər'),()=>{const n=Number(qty.value);if(!Number.isSafeInteger(n)||n<1||n>Math.min(i.quantity,kind==='dm'?i.sendable_quantity:1000)||kind==='dm'&&![1,3,5,9,49,99].includes(n))return;begin(kind,{item_key:i.gift_key,recipient_id:String(r.user_id),quantity:n},`${n} × ${title(i)} → ${r.nickname||r.public_id}?`)}))});results.append(b)}if(!results.children.length)results.textContent=tr('Kullanıcı bulunamadı.','İstifadəçi tapılmadı.')}catch(e){if(active()&&g===generation)results.textContent=e.message}};
 }
 let syncBusy=false;

 const canSync=()=>(
   active()&&
   root.isConnected&&
   !document.hidden&&
   !busy&&
   !pending&&
   !refresh.disabled&&
   mode!=='appearance'&&
   !content.querySelector('.lgb-editor:not([hidden])')
 );

 async function syncBag(){
   if(!canSync()||syncBusy)return;

   syncBusy=true;
   const v=version;
   const noticeSnapshot=bagNoticeSnapshot();

   try{
     const response=await api(
       '/me/gift-bag',
       {cache:'no-store'}
     );

     if(!canSync()||v!==version)return;
     if(!Array.isArray(response.items))return;

     const fresh=response.items.filter(
       i=>i&&
          typeof i.gift_key==='string'&&
          Number.isSafeInteger(i.quantity)&&
          i.quantity>0
     );

     if(JSON.stringify(fresh)!==JSON.stringify(items)){
       items=fresh;
       counts();
       await draw();
     }

     if(active()&&mode==='market'){
       acknowledgeBagNotice(noticeSnapshot);
     }

   }catch(error){
     // Temporary network failure preserves visible stock.
   }finally{
     syncBusy=false;
   }
 }

 await reload();

 if(active()){
   const timer=setInterval(()=>{
     if(!active()||!root.isConnected){
       clearInterval(timer);

       if(bagSyncTimer===timer){
         bagSyncTimer=null;
       }
       return;
     }

     syncBag();
   },20000);

   bagSyncTimer=timer;
 }
}

// V1.5B: authoritative unread shop gift counter.
const noticeToken=()=>(
 window.ErisPlatform?.getAccessToken?.()||null
);

let bagNotice={
 token:null,unread:0,anchor:0,enabled:false
};

let noticeFlight=null;
let noticeSeen=null;

function paintBagBadges(){
 const count=bagNotice.token===noticeToken()
   ?bagNotice.unread:0;

 for(const b of document.querySelectorAll(
   '#lidyaGlobalBag,.lidya-surface-bag,'+
   '#erisProfileHub [data-tab="gift-bag"]'
 )){
   let badge=b.querySelector('.lgb-notice-count');

   if(!badge&&count>0){
     badge=node('span',undefined,'lgb-notice-count');
     badge.setAttribute('aria-hidden','true');
     b.append(badge);
   }

   if(!badge)continue;

   const label=count>99?'99+':String(count);

   if(badge.textContent!==label){
     badge.textContent=label;
   }

   badge.hidden=count===0;
 }
}


// V1.5C: non-blocking incoming gift notification.
let shownNoticeAnchor=0;
let giftPopupTimer=null;

function dismissGiftPopup(){
 if(giftPopupTimer!==null){
   clearTimeout(giftPopupTimer);
   giftPopupTimer=null;
 }
 document.getElementById('lidyaGiftNotice')?.remove();
}

function showGiftPopup(){
 if(document.hidden||
    bagNotice.token!==noticeToken()||
    !bagNotice.enabled||
    !bagNotice.unread||
    bagNotice.anchor<=shownNoticeAnchor)return;

 if(document.querySelector(
   '.eph-overlay:not([hidden]),'+
   '#shopGiftV13,.shop-buy-confirm,'+
   '.pa-overlay,.lp-overlay,.dm-vault-modal,'+
   'dialog[open]'
 ))return;

 dismissGiftPopup();

 const panel=node('section',undefined,'lgb-popup');
 panel.id='lidyaGiftNotice';
 panel.setAttribute('role','region');
 panel.setAttribute('aria-label',tr(
   'Yeni hediye','Yeni hədiyyə'
 ));

 const head=node('div',undefined,'lgb-popup-head');
 const icon=node('span','🎁','lgb-popup-icon');
 icon.setAttribute('aria-hidden','true');

 const message=node('div');
 message.setAttribute('role','status');
 message.append(
   node('b',tr(
     'Sana Hediye Geldi!',
     'Sənə hədiyyə gəldi!'
   )),
   node('p',tr(
     'Yeni hediyen çantana eklendi.',
     'Yeni hədiyyən çantana əlavə edildi.'
   ))
 );

 const close=button('×',dismissGiftPopup);
 close.classList.add('lgb-popup-close');
 close.setAttribute('aria-label',tr(
   'Kapat','Bağla'
 ));

 head.append(icon,message,close);

 const open=button(tr('Çanta','Çanta'),()=>{
   if(bagNotice.token!==noticeToken()){
     dismissGiftPopup();
     return;
   }

   dismissGiftPopup();

   const trigger=[...document.querySelectorAll(
     '.lidya-surface-bag,#lidyaGlobalBag'
   )].find(b=>b.getClientRects().length);

   openGlobalBag(trigger||null);
 });

 const svg=document.querySelector(
   '#lidyaGlobalBag svg'
 );

 if(svg)open.append(svg.cloneNode(true));

 open.classList.add('lgb-popup-open');
 panel.append(head,open);

 document.body.append(panel);

 shownNoticeAnchor=bagNotice.anchor;

 giftPopupTimer=setTimeout(
   dismissGiftPopup,8000
 );
}

window.addEventListener(
 'lidyachat:language-change',
 dismissGiftPopup
);

document.addEventListener(
 'visibilitychange',
 ()=>{
   if(document.hidden)dismissGiftPopup();
 }
);

async function refreshBagNotice(){
 const token=noticeToken();

 if(bagNotice.token!==token){
   dismissGiftPopup();
   shownNoticeAnchor=0;
   bagNotice={
     token,unread:0,anchor:0,enabled:false
   };
   noticeFlight=null;
   noticeSeen=null;
   paintBagBadges();
 }

 if(!token||document.hidden||
    noticeFlight||noticeSeen)return;

 const job={token};
 noticeFlight=job;

 try{
   const r=await api(
     '/me/gift-bag/market-gift/inbox',
     {cache:'no-store'}
   );

   if(noticeFlight!==job||
      noticeToken()!==token)return;

   if(!Number.isSafeInteger(r.unread)||
      !Number.isSafeInteger(r.anchor)||
      r.unread<0||r.anchor<0)return;

   bagNotice={
     token,
     unread:r.unread,
     anchor:r.anchor,
     enabled:r.notifications_enabled===true
   };

   paintBagBadges();

   if(bagNotice.unread&&bagNotice.enabled){
     showGiftPopup();
   }else{
     dismissGiftPopup();
   }

 }catch(error){
   // Retain last verified counter on network failure.
 }finally{
   if(noticeFlight===job)noticeFlight=null;
 }
}

function bagNoticeSnapshot(){
 return bagNotice.token===noticeToken()
   ?{...bagNotice}:null;
}

async function acknowledgeBagNotice(snapshot){
 if(!snapshot||!snapshot.unread||
    !snapshot.anchor||noticeSeen||
    snapshot.token!==noticeToken())return;

 const job={token:snapshot.token};

 noticeSeen=job;
 noticeFlight=null;

 try{
   const result=await post(
     '/me/gift-bag/market-gift/seen',
     {anchor:snapshot.anchor}
   );

   if(noticeSeen!==job||
      noticeToken()!==job.token)return;

   if(result?.ok!==true)return;

   if(bagNotice.anchor<=snapshot.anchor){
     bagNotice={
       ...bagNotice,unread:0,anchor:0
     };
     dismissGiftPopup();
     paintBagBadges();
   }

 }catch(error){
   // Failed acknowledgement does not clear the counter.
 }finally{
   if(noticeSeen===job){
     noticeSeen=null;
     refreshBagNotice();
   }
 }
}

for(const event of [
 'erischat:auth',
 'erischat:auth-state',
 'erischat:auth-ready',
 'erischat:auth-state-changed'
]){
 window.addEventListener(event,refreshBagNotice);
}

document.addEventListener(
 'visibilitychange',refreshBagNotice
);

window.addEventListener(
 'lidyachat:language-change',paintBagBadges
);

setInterval(refreshBagNotice,45000);

if(document.readyState==='loading'){
 document.addEventListener(
  'DOMContentLoaded',refreshBagNotice,{once:true}
 );
}else refreshBagNotice();

function openGlobalBag(trigger){
 const token=window.ErisPlatform?.getAccessToken?.();
 if(!token)return;
 window.ErisProfileHub?.show?.(
   'gift-bag',false,trigger||null
 );
}

function syncGlobalBag(){
 const b=document.getElementById('lidyaGlobalBag');
 if(!b)return;
 const token=window.ErisPlatform?.getAccessToken?.();
 b.hidden=!token;
 b.onclick=()=>openGlobalBag(b);
 b.querySelector('span').textContent=tr('Çanta','Çanta');
 b.setAttribute('aria-label',tr('Çanta','Çanta'));
}


// Shared bag access from active application surfaces.
function mountSurfaceBags(){
 const template=document.getElementById('lidyaGlobalBag');
 if(!template)return;

 const token=window.ErisPlatform?.getAccessToken?.();

 const headers=new Set(document.querySelectorAll(
   '#erischatGiftPanel .agora-picker-body,'+
   '#chat .chatHead,'+
   '.uno-header,.o101-head'
 ));

 for(const game of document.querySelectorAll(
   '.gv-fit,.sf-overlay,#erisGamesModal'
 )){
   const header=game.querySelector('header,.eg-head');
   if(header)headers.add(header);
 }

 document.querySelectorAll(
   '#erisRoomSurface .eris-room-top .lidya-surface-bag'
 ).forEach(button=>button.remove());

 for(const header of headers){
   let button=header.querySelector('.lidya-surface-bag');

   if(header.matches('.agora-picker-body')&&
      header.closest('[data-lrv-pick]')){
     if(button)button.remove();
     continue;
   }

   if(!button&&token){
     button=template.cloneNode(true);
     button.removeAttribute('id');
     button.className='lidya-surface-bag';
     button.dataset.lidyaDynamic='1';

     button.onclick=e=>{
       e.preventDefault();
       e.stopPropagation();
       openGlobalBag(button);
     };

     const close=header.querySelector(
       '[data-close],[data-action="hide"],.close'
     );

     if(header.matches('.agora-picker-body')){
       button.classList.add('lidya-room-gift-bag');
       button.onclick=e=>{
         e.preventDefault();
         e.stopPropagation();

         if(header.closest('[data-lrv-pick]'))return;
         if(window.ErisRoomGiftUI?.openPKBag?.())return;

         window.ErisRoomGiftUI?.close?.();
         openGlobalBag(button);
       };

       header.prepend(button);
     }
     else if(close)close.before(button);
     else header.append(button);
   }

   if(button){
     button.hidden=!token;
     button.querySelector('span').textContent=
       tr('Çanta','Çanta');
   }
 }
 paintBagBadges();
}

let surfaceBagQueued=false;

function scheduleSurfaceBags(){
 if(surfaceBagQueued)return;
 surfaceBagQueued=true;

 const schedule=
   typeof window.requestAnimationFrame==='function'
     ? window.requestAnimationFrame.bind(window)
     : callback=>window.setTimeout(callback,0);

 schedule(()=>{
   surfaceBagQueued=false;
   mountSurfaceBags();
 });
}

function startSurfaceBags(){
 new MutationObserver(records=>{
   if(records.some(r=>
      (r.type==='attributes'&&
       r.attributeName==='data-lrv-pick')||
      (r.type==='childList'&&
       [...r.addedNodes].some(n=>n.nodeType===1))
   )){
     scheduleSurfaceBags();
   }
 }).observe(document.body,{
   childList:true,
   subtree:true,
   attributes:true,
   attributeFilter:['data-lrv-pick']
 });

 scheduleSurfaceBags();
}

window.addEventListener('erischat:auth',scheduleSurfaceBags);
window.addEventListener('lidyachat:language-change',scheduleSurfaceBags);

if(document.readyState==='loading'){
 document.addEventListener(
  'DOMContentLoaded',startSurfaceBags,{once:true}
 );
}else startSurfaceBags();

window.LidyaProfileGiftBag={
 render,
 open:openGlobalBag,
 label:()=>tr('Çanta','Çanta')
};

for(const event of [
 'erischat:auth',
 'erischat:auth-state',
 'erischat:auth-ready',
 'erischat:auth-state-changed',
 'lidyachat:language-change'
]){
 window.addEventListener(event,syncGlobalBag);
}

if(document.readyState==='loading'){
 document.addEventListener(
  'DOMContentLoaded',syncGlobalBag,{once:true}
 );
}else syncGlobalBag();
})();
