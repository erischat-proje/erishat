(() => {
 'use strict';
 // V1410_BATCH_UI: bind system labels only; never translate catalog/user values.
 const uiTr=k=>window.LidyaI18n?.t(k)??k;
 const uiFmt=(k,a=[])=>window.LidyaI18n?.format(k,a)??uiTr(k).replace(/[{]([0-9]+)[}]/g,(_,i)=>{const v=a[Number(i)];return String((typeof v==='function'?v():v)??'')});
 const uiText=(n,k,a=[],attr='textContent')=>{if(!n)return;if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(n,k,a,attr);const v=uiFmt(k,a);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const uiRaw=(n,v,attr='textContent')=>{if(window.LidyaI18n?.rawText)return window.LidyaI18n.rawText(n,v,attr);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const titleNameKey=item=>[item.asset_key,item.asset,item.asset_url].map(asset=>(window.LidyaI18n?.shopTitleKey?.(asset,item.name)||window.LidyaI18n?.catalogNameKey?.(asset,item.name))).find(Boolean);
 const titleName=(node,item)=>{const key=titleNameKey(item);return key?uiText(node,'{0}',[()=>window.LidyaI18n?.catalogText?.(key)??uiTr(key)]):uiRaw(node,item.name)};
 const uiError=(n,e,k)=>e?.message?uiRaw(n,e.message):uiText(n,k);
 const uiApply=n=>window.LidyaI18n?.apply?.(n);
 const uiDate=v=>()=>new Date(v).toLocaleDateString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR',{timeZone:'Europe/Istanbul'});

 const api=(p,o)=>window.ErisPlatform.api(p,o),list=x=>Array.isArray(x)?x:x?.items||[],url=x=>window.ErisChatCosmetics.assetUrl(x);
 const shopTr=key=>window.LidyaI18n?.t(key)??key;
 function shopText(node,key,args=[],attr='textContent'){
  if(!node)return;
  if(window.LidyaI18n?.bindText){window.LidyaI18n.bindText(node,key,args,attr);return}
  const value=shopTr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>String(args[Number(i)]??''));
  if(attr==='textContent')node.textContent=value;else node.setAttribute(attr,value);
 }
 function shopRaw(node,value){if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(node,value);else node.textContent=value}
 const state={account:null,gender:null,kind:'avatar',page:0,search:'',owned:false};let epoch=0;const busy=new Set();
 const labels={avatar:'Avatar',frame:'Çerçeve',bubble:'Sohbet balonu',entrance:'Oda girişi',profile:'Profil görünümü'};
 const button=(text,fn)=>{const b=document.createElement('button');b.type='button';uiText(b,text);b.onclick=fn;return b};
 function style(){}
 function closePreview(){const shade=document.getElementById('shop800preview');shade?.querySelectorAll('*').forEach(el=>el._artObserver?.disconnect());shade?.remove()}
 function preview(item){
  if(item.type==='entrance'){window.ErisRoomEntrance.previewAsset(item.asset_key);return}style();closePreview();const shade=document.createElement('div');shade.id='shop800preview';shade.className='shop800-preview';
if(/^welcome_(male|female)_(bronze|silver|gold)_(frame|bubble|title)_v1$/.test(String(item.asset_key||''))){
  shade.classList.add('lidya-welcome-reward-preview');
}
shade.innerHTML='<section role="dialog" aria-modal="true" aria-label="Tasarım önizlemesi" data-l10n-aria-label="Tasarım önizlemesi"><header><strong></strong></header><div data-art></div></section>';const rewardNameKey=window.LidyaI18n?.welcomeRewardKey?.(item.asset_key,item.name);if(rewardNameKey)uiText(shade.querySelector('strong'),rewardNameKey);else if(item.name)titleName(shade.querySelector('strong'),item);else uiText(shade.querySelector('strong'),'Tasarım önizlemesi');const close=closePreview;const b=button('×',close);uiText(b,'Kapat',[],'aria-label');shade.querySelector('header').append(b);shade.onclick=e=>{if(e.target===shade)close()};shade.onkeydown=e=>{if(e.key==='Escape')close()};const area=shade.querySelector('[data-art]');
  if(item.type==='bubble'){const bubble=document.createElement('div');bubble.className='shop800-bubble';uiText(bubble,"Merhaba! Bu balon, kısa mesajlarda da uzun konuşmalarda da içeriğe göre büyür. Tasarım, bütün mesajın çevresini sarar.");const controls=document.createElement('div');controls.className='shop800-preview-controls';for(const [label,text] of [['Kısa mesaj','Merhaba!'],['Uzun mesaj','Merhaba! Bu sohbet balonu mesaj uzadıkça genişler, satırları ve tasarımın kenarlarını korur. ']])controls.append(button(label,()=>label==='Uzun mesaj'?uiText(bubble,'{0}',[()=>uiTr(text).repeat(8)]):uiText(bubble,text)));area.append(controls,bubble);document.body.append(shade);window.ErisVisualLayout.bubble(bubble,item.asset_key)}else if(item.type==='profile'){const card=document.createElement('div');card.className='shop800-profile';card.innerHTML='<div class="shop800-profile-identity"><span class="shop800-avatar">E</span><div><b>LidyaChat</b><small>ID: 0038121455</small></div></div><div class="shop800-profile-stats"><div><b>128</b><small data-l10n="Takipçi">Takipçi</small></div><div><b>86</b><small data-l10n="Takip">Takip</small></div><div><b>25.334.778</b><small data-l10n="Alınan hediye">Alınan hediye</small></div></div><button type="button" class="shop800-profile-action" data-l10n="Mesaj gönder">Mesaj gönder</button><small class="shop800-profile-caption" data-l10n="Profil görünümü önizlemesi">Profil görünümü önizlemesi</small>';card.querySelector('.shop800-profile-action').onclick=()=>{card.querySelector('.shop800-profile-caption').removeAttribute('data-l10n');uiText(card.querySelector('.shop800-profile-caption'),'Buton çalışıyor · Profil görünümü önizlemesi')};area.append(card);document.body.append(shade);window.ErisVisualLayout.popup(card,item.asset_key)}else if(item.type==='frame'){const portrait=document.createElement('div');portrait.className='shop800-preview-portrait';const face=document.createElement('img');face.src=url(window.ErisAuth?.user?.avatar_asset||'shop-expansion/avatar-female-01.png');uiText(face,'Örnek avatar',[],'alt');const frame=document.createElement('img');frame.className='eris-mini-frame';frame.src=url(item.asset_key);frame.alt='';portrait.append(face,frame);area.append(portrait);document.body.append(shade);window.ErisVisualLayout?.portraits(portrait)}else{const img=document.createElement('img');img.src=url(item.asset_url||item.asset||item.asset_key);if(rewardNameKey)uiText(img,rewardNameKey,[],'alt');else if(item.name)uiRaw(img,item.name,'alt');else uiText(img,'Tasarım',[],'alt');area.append(img);document.body.append(shade)}uiApply(shade);b.focus();
 }
 function confirmPurchase(item,me){return new Promise(resolve=>{const shade=document.createElement('div');shade.className='shop-buy-confirm';shade.innerHTML='<section role="dialog" aria-modal="true" aria-label="Satın alma onayı" data-l10n-aria-label="Satın alma onayı"><span class="shop-kicker" data-l10n="KOLEKSİYONUNA EKLE">KOLEKSİYONUNA EKLE</span><h2></h2><p></p><div><button data-cancel data-l10n="Vazgeç">Vazgeç</button><button data-buy data-l10n="Satın al">Satın al</button></div></section>';if(item.name)titleName(shade.querySelector('h2'),item);else uiText(shade.querySelector('h2'),'Tasarım');uiText(shade.querySelector('p'),'{0} Lidya · Bakiyen: {1} Lidya',[Number(item.price||0).toLocaleString('tr-TR'),Number(me.lidya||0).toLocaleString('tr-TR')]);const previous=document.activeElement;let done=false;const close=value=>{if(done)return;done=true;shade.remove();if(previous?.isConnected)previous.focus();resolve(value)};shade.querySelector('[data-cancel]').onclick=()=>close(false);shade.querySelector('[data-buy]').onclick=()=>close(true);shade.onclick=e=>{if(e.target===shade)close(false)};shade.onkeydown=e=>{if(e.key==='Escape')close(false);if(e.key==='Tab'){const b=[...shade.querySelectorAll('button')];e.preventDefault();b[document.activeElement===b[0]?1:0].focus()}};document.body.append(shade);uiApply(shade);shade.querySelector('[data-cancel]').focus()})}
 function rentalPayment(me,price){
  const normal=Number(me.lidya);
  const total=Number(me.total_lidya??me.lidya);

  if(!Number.isSafeInteger(normal)||
     !Number.isSafeInteger(total)||
     !Number.isSafeInteger(price)||
     normal<0||total<normal||price<=0||
     total<price)return null;

  return {
   ad_reward_spend:Math.min(price,total-normal)
  };
 }

 async function chooseRental(item,prices,me,coupon){
  const sessionToken=window.ErisPlatform.getAccessToken();

  if(!sessionToken)return null;

  const [freshMe,freshCoupon]=await Promise.all([
   api('/me',{cache:'no-store'}),
   api('/me/vip/benefits/coupon',{cache:'no-store'})
  ]);

  if(sessionToken!==window.ErisPlatform.getAccessToken()||
     freshMe.id!==me.id)return null;

  me=freshMe;
  coupon=freshCoupon;

  return new Promise(resolve=>{
  const shade=document.createElement('div');shade.className='shop-buy-confirm shop-rent-modal';
  shade.innerHTML='<section role="dialog" aria-modal="true" aria-label="Kiralama süresi" data-l10n-aria-label="Kiralama süresi"><header><span class="shop-kicker" data-l10n="LİDYA KİRALAMA">LİDYA KİRALAMA</span><button type="button" data-close aria-label="Kapat" data-l10n-aria-label="Kapat">×</button></header><h2></h2><p data-l10n="Bir süre seçin. Aynı ürünü tekrar kiralarsanız süre uzar.">Bir süre seçin. Aynı ürünü tekrar kiralarsanız süre uzar.</p><div class="shop-rent-options"></div></section>';
  if(item.name)titleName(shade.querySelector('h2'),item);else uiText(shade.querySelector('h2'),'Görünüm');const previous=document.activeElement;
  const close=value=>{shade.remove();previous?.focus?.();resolve(value)};
  shade.querySelector('[data-close]').onclick=()=>close(null);shade.onclick=e=>{if(e.target===shade)close(null)};shade.onkeydown=e=>{if(e.key==='Escape')close(null)};
  for(const m of [1,3,6,12]){const original=Number(prices?.[m]);const price=Math.max(1,original-Math.floor(original*Number(coupon?.percent||0)/100));if(!Number.isFinite(price))continue;
   const payment=rentalPayment(me,price);
   const b=button('',()=>close(
    payment&&sessionToken===window.ErisPlatform.getAccessToken()
      ?{months:m,expected_price:price,
        ad_reward_spend:payment.ad_reward_spend,
        sessionToken}
      :null
   ));uiText(b,coupon?.percent?'{0} ay · {1} 🪙 Lidya · VIP %{2} · Kirala':'{0} ay · {1} 🪙 Lidya · Kirala',[m,price.toLocaleString('tr-TR'),coupon?.percent]);b.disabled=!payment;shade.querySelector('.shop-rent-options').append(b)}
  document.body.append(shade);uiApply(shade);shade.querySelector('[data-close]').focus();
 })}


 // SHOP_GIFT_V13: existing market catalogue and bag.
 const giftTr=(tr,az)=>window.LidyaI18n?.language?.()==='az'?az:tr;

 const giftNumber=n=>Number(n).toLocaleString(
   window.LidyaI18n?.language?.()==='az'?'az-AZ':'tr-TR'
 );

 const giftPendingKey=uid=>'lidya-shop-gift-pending-v1:'+uid;

 const giftRequestId=()=>crypto.randomUUID?.()||
   Array.from(
     crypto.getRandomValues(new Uint8Array(16)),
     n=>n.toString(16).padStart(2,'0')
   ).join('');

 let shopGiftBusy=false;

 function giftNode(tag,text,cls){
   const el=document.createElement(tag);
   if(text!==undefined)uiRaw(el,text);
   if(cls)el.className=cls;
   return el;
 }

 function giftButton(text,fn,cls){
   const b=giftNode('button',undefined,cls);
   b.type='button';
   b.dataset.lidyaDynamic='1';
   b.append(giftNode('span',text));
   b.onclick=fn;
   return b;
 }

 function giftIcon(b){
   const svg=document.createElementNS(
     'http://www.w3.org/2000/svg','svg'
   );

   svg.setAttribute('viewBox','0 0 24 24');
   svg.setAttribute('width','19');
   svg.setAttribute('height','19');
   svg.setAttribute('fill','none');
   svg.setAttribute('stroke','currentColor');
   svg.setAttribute('stroke-width','1.8');
   svg.setAttribute('stroke-linecap','round');
   svg.setAttribute('stroke-linejoin','round');
   svg.setAttribute('aria-hidden','true');

   for(const d of [
     'M3 8h18v4H3z',
     'M5 12h14v9H5z',
     'M12 8v13',
     'M12 8C3 8 5 0 9 3c2 1 3 5 3 5',
     'M12 8c9 0 7-8 3-5-2 1-3 5-3 5'
   ]){
     const p=document.createElementNS(
       'http://www.w3.org/2000/svg','path'
     );
     p.setAttribute('d',d);
     svg.append(p);
   }

   b.append(svg);
 }

 function giftPending(uid){
   const raw=localStorage.getItem(giftPendingKey(uid));

   if(!raw)return null;

   const p=JSON.parse(raw);

   if(!p||
      typeof p.request_id!=='string'||
      typeof p.recipient_id!=='string'||
      typeof p.item_key!=='string'||
      !p.item_key.startsWith('market:')||
      !Number.isSafeInteger(p.expected_price)||
      p.expected_price<=0){
     throw Error(giftTr(
       'Bekleyen hediye kaydı geçersiz.',
       'Gözləyən hədiyyə qeydi etibarsızdır.'
     ));
   }

   return p;
 }

 function giftStyle(){
   if(document.getElementById('shopGiftV13Style'))return;

   const style=document.createElement('style');
   style.id='shopGiftV13Style';

   style.textContent=`
   .liveShopCard .shop-gift-action{
     display:flex!important;
     align-items:center;
     justify-content:space-between;
     gap:6px;
     min-height:42px;
     width:100%;
     padding:8px 12px!important;
     border:1px solid var(--ui-line)!important;
     border-radius:12px;
     background:var(--ui-button)!important;
     color:var(--ui-ink)!important;
     font-size:12px;
     font-weight:700;
     box-sizing:border-box;
     position:relative;
     background-image:none!important
   }
   .shop-gift-action svg{
     flex:none;
     margin-left:auto
   }
   .shop-gift-overlay{
     position:fixed;
     inset:0;
     z-index:2147482000;
     display:flex;
     align-items:center;
     justify-content:center;
     padding:12px;
     background:rgba(0,0,0,.65);
     box-sizing:border-box
   }
   .shop-gift-panel{
     --sg-bg:#fff7e7;
     --sg-raised:#f2e4c7;
     --sg-line:#c8a567;
     --sg-ink:#49331c;
     --sg-accent:#e1c28a;
     width:min(100%,440px);
     max-height:85vh;
     max-height:85dvh;
     overflow:auto;
     padding:18px;
     display:grid;
     gap:12px;
     background:var(--sg-bg);
     color:var(--sg-ink);
     border:1px solid var(--sg-line);
     border-radius:22px;
     box-sizing:border-box;
     font-size:13px
   }
   html[data-eris-theme="dark"] .shop-gift-panel{
     --sg-bg:#291c15;
     --sg-raised:#3c291e;
     --sg-line:#9e7145;
     --sg-ink:#f5e1c5;
     --sg-accent:#815632
   }
   .shop-gift-panel h2,
   .shop-gift-panel p{
     margin:0;
     overflow-wrap:anywhere
   }
   .shop-gift-panel button,
   .shop-gift-panel input{
     box-sizing:border-box;
     min-height:44px;
     min-width:0;
     width:100%;
     padding:10px;
     border:1px solid var(--sg-line)!important;
     background:var(--sg-raised)!important;
     color:var(--sg-ink)!important;
     border-radius:12px;
     font:inherit
   }
   .shop-gift-panel button{
     display:flex;
     align-items:center;
     justify-content:space-between;
     gap:8px;
     font-weight:700
   }
   .shop-gift-panel button:disabled{opacity:.45}
   .shop-gift-panel button[aria-pressed="true"],
   .shop-gift-panel .sg-send{
     background:var(--sg-accent)!important;
     box-shadow:inset 0 0 0 1px var(--sg-line)
   }
   .shop-gift-panel button:focus-visible,
   .shop-gift-panel input:focus-visible{
     outline:2px solid var(--sg-line);
     outline-offset:2px
   }
   .sg-head,.sg-product{
     display:flex;
     align-items:center;
     gap:12px
   }
   .sg-head h2,.sg-product b{flex:1}
   .sg-head button{width:44px}
   .sg-product img{
     width:78px;
     height:78px;
     object-fit:contain
   }
   .sg-search{
     display:grid;
     grid-template-columns:minmax(0,1fr) 76px;
     gap:8px
   }
   .sg-results{
     display:grid;
     gap:5px;
     max-height:180px;
     overflow:auto
   }
   .sg-options{
     display:grid;
     grid-template-columns:repeat(2,minmax(0,1fr));
     gap:8px
   }
   .sg-summary{
     padding:12px;
     border:1px solid var(--sg-line);
     border-radius:12px;
     background:var(--sg-raised);
     line-height:1.6
   }
   .sg-status{
     font-size:12px;
     overflow-wrap:anywhere
   }
   `;

   document.head.append(style);
 }

 async function openShopGift(item,me){
   if(shopGiftBusy||
      document.getElementById('shopGiftV13'))return;

   const token=window.ErisPlatform.getAccessToken?.();
   const uid=String(me?.id||'');

   if(!token||!uid)return;

   const sameSession=()=>token===
     window.ErisPlatform.getAccessToken?.();

   giftStyle();

   const previous=document.activeElement;
   const shade=giftNode('div',undefined,'shop-gift-overlay');
   shade.id='shopGiftV13';

   const panel=giftNode('section',undefined,'shop-gift-panel');

   panel.setAttribute('role','dialog');
   panel.setAttribute('aria-modal','true');
   panel.setAttribute('aria-label',giftTr(
     'Hediye Et','Hədiyyə et'
   ));

   const head=giftNode('header',undefined,'sg-head');

   let sending=false;
   let generation=0;
   let selected=null;
   let option=null;
   let balance=0;
   let pending=null;
   let available=false;

   const active=()=>shade.isConnected&&sameSession();

   function close(force=false){
     if(sending&&!force)return;
     generation++;
     window.removeEventListener('erischat:auth',authChanged);
     window.removeEventListener(
       'lidyachat:language-change',languageChanged
     );
     shade.remove();
     if(previous?.isConnected)previous.focus();
   }

   function authChanged(e){
     if(!sameSession()||e.detail?.state==='logged_out'){
       close(true);
     }
   }

   function languageChanged(){
     if(!sending)close();
   }

   const closeButton=giftButton('×',()=>close());
   closeButton.setAttribute('aria-label',giftTr(
     'Kapat','Bağla'
   ));

   head.append(
     giftNode('h2',giftTr('Hediye Et','Hədiyyə et')),
     closeButton
   );

   const product=giftNode('div',undefined,'sg-product');

   if(item){
     const img=giftNode('img');
     img.src=url(item.asset_url||item.asset||item.asset_key);
     img.alt='';
     const name=giftNode('b');
     titleName(name,item);
     product.append(img,name);
   }

   const search=giftNode('form',undefined,'sg-search');
   const query=giftNode('input');

   query.type='search';
   query.maxLength=80;
   query.placeholder=giftTr(
     'Kullanıcı adı veya Lidya ID',
     'İstifadəçi adı və ya Lidya ID'
   );

   query.setAttribute('aria-label',query.placeholder);

   const find=giftButton(
     giftTr('Ara','Axtar'),
     ()=>search.requestSubmit()
   );

   search.append(query,find);

   const results=giftNode('div',undefined,'sg-results');
   const recipient=giftNode('p');
   const durationLabel=giftNode('b',giftTr(
     'Hediye süresi','Hədiyyə müddəti'
   ));
   const options=giftNode('div',undefined,'sg-options');
   const summary=giftNode('div',undefined,'sg-summary');
   const status=giftNode('p',undefined,'sg-status');

   status.setAttribute('role','status');

   const send=giftButton(
     giftTr('Hediye Gönder','Hədiyyə göndər'),
     submitGift,
     'sg-send'
   );

   giftIcon(send);

   send.disabled=true;
   query.disabled=true;
   find.disabled=true;

   panel.append(
     head,product,search,results,
     recipient,durationLabel,options,
     summary,status,send
   );

   shade.append(panel);
   document.body.append(shade);

   shade.onclick=e=>{
     if(e.target===shade)close();
   };

   shade.onkeydown=e=>{
     if(e.key==='Escape'){
       e.preventDefault();
       close();
     }

     if(e.key==='Tab'){
       const focusable=[...panel.querySelectorAll(
         'button:not(:disabled),input:not(:disabled)'
       )].filter(x=>x.getClientRects().length);

       if(!focusable.length)return;

       const first=focusable[0];
       const last=focusable[focusable.length-1];

       if(e.shiftKey&&document.activeElement===first){
         e.preventDefault();
         last.focus();
       }else if(!e.shiftKey&&document.activeElement===last){
         e.preventDefault();
         first.focus();
       }
     }
   };

   window.addEventListener('erischat:auth',authChanged);
   window.addEventListener(
     'lidyachat:language-change',languageChanged
   );

   function update(){

     if(!active())return;

     summary.textContent=pending
       ?giftTr('Bekleyen ödeme: ','Gözləyən ödəniş: ')+
         giftNumber(pending.expected_price)+' Lidya'
       :giftTr('Toplam: ','Cəmi: ')+
         giftNumber(option?.price||0)+' Lidya · '+
         giftTr('Bakiyen: ','Balansın: ')+
         giftNumber(balance)+' Lidya';

     send.disabled=sending||(
       !pending&&(
         !available||
         !selected||
         !option||
         balance<option.price
       )
     );
   }

   function showPending(){

     search.style.display='none';
     results.replaceChildren();
     options.replaceChildren();

     durationLabel.textContent=giftTr(
       'Bekleyen hediye işlemi',
       'Gözləyən hədiyyə əməliyyatı'
     );

     product.replaceChildren();

     recipient.textContent=giftTr(
       'Alıcı: ','Alıcı: '
     )+(pending.recipient_name||pending.recipient_id);

     send.querySelector('span').textContent=giftTr(
       'Aynı işlemi tekrar dene',
       'Eyni əməliyyatı təkrar sına'
     );

     status.textContent=giftTr(
       'Yeni ödeme oluşturulmaz. Önceki işlem aynı kimlikle doğrulanır.',
       'Yeni ödəniş yaradılmır. Əvvəlki əməliyyat eyni kimliklə yoxlanılır.'
     );

     update();
   }

   query.oninput=()=>{
     generation++;
     selected=null;
     recipient.textContent='';
     results.replaceChildren();
     update();
   };

   search.onsubmit=async e=>{
     e.preventDefault();

     const q=query.value.trim();

     if(!active()||sending||pending||q.length<2)return;

     const g=++generation;
     selected=null;
     recipient.textContent='';
     results.textContent=giftTr(
       'Aranıyor…','Axtarılır…'
     );
     update();

     try{
       const data=await api(
         '/discover/search?'+new URLSearchParams({
           q,
           kind:'people',
           limit:'20',
           offset:'0'
         })
       );

       if(!active()||g!==generation||pending)return;

       results.replaceChildren();

       for(const r of (data.items||[]).filter(
         r=>r.user_id&&String(r.user_id)!==uid
       )){
         const name=String(
           r.nickname||r.public_id||r.user_id
         );

         const b=giftButton(
           name+' · '+(r.public_id||''),
           ()=>{
             if(!active()||sending||pending)return;

             generation++;
             selected={
               id:String(r.user_id),
               name
             };

             recipient.textContent=giftTr(
               'Seçilen kişi: ','Seçilən şəxs: '
             )+name;

             results.replaceChildren();
             update();
           }
         );

         results.append(b);
       }

       if(!results.children.length){
         results.textContent=giftTr(
           'Kullanıcı bulunamadı.',
           'İstifadəçi tapılmadı.'
         );
       }

     }catch(e){
       if(active()&&g===generation){
         results.textContent=String(e.message||'');
       }
     }
   };

   async function submitGift(){

     if(!active()||sending||shopGiftBusy)return;

     let payload;

     try{
       const saved=giftPending(uid);

       if(saved){
         pending=saved;
         payload=saved;
       }else{
         if(!available||!selected||!option||
            balance<option.price)return;

         const confirmed=window.confirm(
           selected.name+' · '+
           option.duration+' '+
           giftTr('ay','ay')+' · '+
           giftNumber(option.price)+' Lidya?'
         );

         if(!confirmed||!active())return;

         payload={
           request_id:giftRequestId(),
           recipient_id:selected.id,
           recipient_name:selected.name,
           item_key:option.key,
           expected_price:option.price
         };

         localStorage.setItem(
           giftPendingKey(uid),
           JSON.stringify(payload)
         );

         pending=payload;
       }
     }catch(e){
       status.textContent=String(e.message||'');
       return;
     }

     sending=true;
     shopGiftBusy=true;

     showPending();
     closeButton.disabled=true;

     status.textContent=giftTr(
       'Hediye gönderiliyor…',
       'Hədiyyə göndərilir…'
     );

     try{
       const result=await api(
         '/me/gift-bag/market-gift/purchase',
         {
           method:'POST',
           body:JSON.stringify({
             request_id:payload.request_id,
             recipient_id:payload.recipient_id,
             item_key:payload.item_key,
             expected_price:payload.expected_price
           })
         }
       );

       if(!result?.ok||
          result.delivery!=='gift_bag'||
          result.recipient_id!==payload.recipient_id||
          result.item_key!==payload.item_key||
          result.spent!==payload.expected_price){
         throw Error(giftTr(
           'Teslimat doğrulanamadı.',
           'Çatdırılma təsdiqlənmədi.'
         ));
       }

       const saved=giftPending(uid);

       if(saved?.request_id===payload.request_id){
         localStorage.removeItem(giftPendingKey(uid));
       }

       pending=null;
       sending=false;

       if(active()){
         close();

         window.toast?.(giftTr(
           'Hediye alıcının çantasına eklendi.',
           'Hədiyyə alıcının çantasına əlavə edildi.'
         ));

         window.ErisProfile?.refresh?.()?.catch?.(()=>{});
         await render();
       }

     }catch(e){
       if(active()){
         status.textContent=String(e.message||'')+' · '+
           giftTr(
             'Aynı isteği tekrar deneyebilirsin.',
             'Eyni sorğunu təkrar sınaya bilərsən.'
           );
       }
     }finally{
       sending=false;
       shopGiftBusy=false;

       if(active()){
         closeButton.disabled=false;
         update();
       }
     }
   }

   closeButton.focus();

   try{
     pending=giftPending(uid);

     if(pending){
       showPending();
       return;
     }

     if(!item)throw Error(giftTr(
       'Bekleyen işlem bulunamadı.',
       'Gözləyən əməliyyat tapılmadı.'
     ));

     const [quotes,freshMe]=await Promise.all([
       api('/me/gift-bag/market-gift/options?'+
         new URLSearchParams({
           cosmetic_type:item.type,
           asset_key:item.asset_key
         })),
       api('/me',{cache:'no-store'})
     ]);

     if(!active()||String(freshMe.id)!==uid){
       close(true);
       return;
     }

     balance=Number(freshMe.lidya);

     if(!Number.isSafeInteger(balance)||balance<0){
       throw Error(giftTr(
         'Bakiye doğrulanamadı.',
         'Balans təsdiqlənmədi.'
       ));
     }

     const rows=(quotes.items||[]).filter(
       x=>x.type===item.type&&
          x.asset_key===item.asset_key&&
          x.duration_unit==='months'&&
          [1,3,6,12].includes(x.duration)&&
          typeof x.key==='string'&&
          x.key.startsWith('market:')&&
          Number.isSafeInteger(x.price)&&x.price>0
     );

     if(!rows.length){
       throw Error(giftTr(
         'Bu ürün hediye edilemiyor.',
         'Bu məhsul hədiyyə edilə bilməz.'
       ));
     }

     for(const row of rows){
       const b=giftButton(
         row.duration+' '+giftTr('Ay','Ay')+
         ' · '+giftNumber(row.price)+' Lidya',
         ()=>{
           if(!active()||sending||pending)return;

           option=row;

           for(const other of options.children){
             other.setAttribute(
               'aria-pressed',String(other===b)
             );
           }

           update();
         }
       );

       b.setAttribute('aria-pressed','false');
       options.append(b);
     }

     available=true;
     query.disabled=false;
     find.disabled=false;

     options.firstElementChild?.click();

   }catch(e){
     if(active())status.textContent=String(e.message||'');
   }

   update();
 }

 function replaceShopContent(root, html){
   const preserved = Array.from(root.childNodes)
     .filter(node =>
       node.id === 'lidyaAdmobRewardMount' ||
       (node.nodeType === 8 &&
        node.data === 'admob-original-position')
     );

   const template = document.createElement('template');
   template.innerHTML = html;

   const children = Array.from(
     template.content.childNodes
   );

   root.replaceChildren(
     ...children.slice(0,1),
     ...preserved,
     ...children.slice(1)
   );
 }

 async function render(){
  const root=document.getElementById('shop');if(!root||!window.ErisPlatform)return;const ticket=++epoch;
    const session=window.ErisPlatform.getAccessToken?.();
    const sameSession=()=>session===window.ErisPlatform.getAccessToken?.();
    style();replaceShopContent(root,'<h1 data-l10n="Lidya mağazası">Lidya mağazası</h1><p class="shop-note" data-l10n="Tasarım koleksiyonu yükleniyor…">Tasarım koleksiyonu yükleniyor…</p>');window.LidyaI18n?.apply?.(root);
  try{const [catalog,owned,me,walls,coupon,giftStatus]=await Promise.all([api('/cosmetics'),api('/me/cosmetics'),api('/me'),api('/wallpapers').catch(()=>({items:[]})),
    api('/me/vip/benefits/coupon').catch(()=>null),
    api('/me/gift-bag/market-gift/status')
      .catch(()=>({enabled:false}))]);
    if(ticket!==epoch||!sameSession())return;const items=[...list(catalog).filter(x=>!x.vip),...list(walls).filter(x=>x.room_only).map(x=>({...x,type:'wallpaper',asset_key:x.key}))],keys=new Set(list(owned).map(x=>(x.cosmetic_type||x.type)+':'+x.asset_key));const rentals=new Map(list(owned)
    .filter(x=>x.rental&&x.expires_at)
    .map(x=>[(x.cosmetic_type||x.type)+':'+x.asset_key,x]));
    const account=JSON.stringify([session,me.id,me.gender]);
    if(state.account!==account){
      state.account=account;
      state.gender=me.gender==='male'?'male':'female';
      state.kind='avatar';
      state.page=0;
      state.search='';
      state.owned=false;
    }
   replaceShopContent(root,'<header class="shop-hero"><div><span class="shop-kicker" data-l10n="SARDİS KOLEKSİYONU">SARDİS KOLEKSİYONU</span><h1 data-l10n="Lidya mağazası">Lidya mağazası</h1><p class="shop-note" data-l10n="Aslan mühürleri, palmetler ve antik işçilik. Tarzını önizle, koleksiyonuna ekle.">Aslan mühürleri, palmetler ve antik işçilik. Tarzını önizle, koleksiyonuna ekle.</p></div><div class="shop-balance"><small data-l10n="Bakiyen">Bakiyen</small><strong data-balance></strong><span>Lidya</span></div></header><div class="shop-nav" data-genders></div><div class="shop-nav" data-categories></div><div class="shop-tools"><input type="search" aria-label="Tasarım ara" placeholder="Tasarım ara…" data-l10n-aria-label="Tasarım ara" data-l10n-placeholder="Tasarım ara…"></div><div class="shop-count" role="status"></div><div class="liveShopGrid"></div><div class="shop-pages"></div>');
   root.querySelector('[data-balance]').textContent=
     Number(me.total_lidya??me.lidya??0).toLocaleString('tr-TR');for(const [key,name] of [['female','Kadın koleksiyonu'],['male','Erkek koleksiyonu']]){const b=button(name,()=>{state.gender=key;state.page=0;draw()});shopText(b,name);b.dataset.gender=key;b.setAttribute('aria-pressed',String(key===state.gender));root.querySelector('[data-genders]').append(b)}for(const [key,name] of Object.entries(labels)){const b=button(name,()=>{state.kind=key;state.page=0;draw()});shopText(b,name);b.dataset.kind=key;root.querySelector('[data-categories]').append(b)}const search=root.querySelector('input');search.value=state.search;search.oninput=e=>{state.search=e.target.value;state.page=0;draw()};const ownedButton=button('Koleksiyonum',()=>{state.owned=!state.owned;state.page=0;draw()});shopText(ownedButton,'Koleksiyonum');root.querySelector('.shop-tools').append(ownedButton);
   if(giftStatus?.enabled===true){
     let saved=null;
     try{saved=giftPending(String(me.id))}
     catch(e){window.toast?.(e.message)}
     if(saved){
       const resume=giftButton(
         giftTr('Bekleyen hediye','Gözləyən hədiyyə'),
         ()=>openShopGift(null,me),
         'shop-gift-action'
       );
       resume.dataset.shopGiftLabel='resume';
       giftIcon(resume);
       root.querySelector('.shop-tools').append(resume);
     }
   }
window.LidyaI18n?.apply?.(root);
   function draw(){if(ticket!==epoch||!sameSession())return;root.querySelectorAll('[data-gender]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.gender===state.gender)));root.querySelectorAll('[data-categories] [data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.kind===state.kind)));ownedButton.setAttribute('aria-pressed',String(state.owned));const kind=state.kind.replace('vip-',''),isVip=state.kind.startsWith('vip-'),filtered=items.filter(x=>x.type===kind&&!!x.vip===isVip&&(!x.gender||x.gender===state.gender)&&(state.owned?keys.has(kind+':'+x.asset_key):!keys.has(kind+':'+x.asset_key))&&String(x.name||x.asset_key).toLocaleLowerCase('tr-TR').includes(state.search.toLocaleLowerCase('tr-TR'))).sort((a,b)=>Number(!!window.ErisLidyaPremium?.describe(b.asset_key))-Number(!!window.ErisLidyaPremium?.describe(a.asset_key)));const pages=Math.max(1,Math.ceil(filtered.length/18));state.page=Math.min(state.page,pages-1);shopText(root.querySelector('.shop-count'),'{0} tasarım · {1} / {2}',[filtered.length,state.page+1,pages]);const grid=root.querySelector('.liveShopGrid');grid.replaceChildren();
    for(const [i,item] of filtered.slice(state.page*18,state.page*18+18).entries()){
     const key=item.asset_key,owned=keys.has(kind+':'+key),rentable=!!catalog.rental_prices?.[kind]&&!item.free&&!item.vip&&!item.task_only&&!item.relationship,compatible=!item.gender||item.gender===me.gender,unlocked=true,card=document.createElement('article');card.className='liveShopCard';const art=button('',()=>preview(item));art.className='liveShopPreview';art.dataset.kind=kind;uiText(art,item.name?'{0} önizle':'Tasarımı önizle',[()=>{const key=titleNameKey(item);return key?(window.LidyaI18n?.catalogText?.(key)??uiTr(key)):item.name}],'aria-label');const img=document.createElement('img');img.src=url(item.asset_url||item.asset||key);img.alt='';img.loading='lazy';img.decoding='async';art.append(img);const name=document.createElement('b');name.className='liveShopName';if(item.name)titleName(name,item);else uiText(name,'Avatar {0}',[state.page*18+i+1]);const meta=document.createElement('div');meta.className='liveShopMeta';if(item.room_only)uiText(meta,'1 gün: {0} Lidya · 7 / 30 gün seçenekleri',[Number(item.price).toLocaleString('tr-TR')]);else if(item.task_only)uiText(meta,'Görev ödülü');else if(item.vip)uiRaw(meta,'VIP '+item.vip_level);else if(item.free)uiText(meta,'Ücretsiz');else if(rentable)uiText(meta,'1 ay · {0} 🪙 Lidya',[Number(catalog.rental_prices[kind][1]).toLocaleString('tr-TR')]);else uiRaw(meta,Number(item.price).toLocaleString('tr-TR')+' Lidya');
     const rental=rentals.get(kind+':'+key);
     if(rental){
       const expiry=new Date(rental.expires_at);
       const days=Math.max(0,Math.ceil((expiry-Date.now())/86400000));
       uiText(meta,'Kalan süre: {0} gün · Bitiş: {1}',[days,uiDate(expiry)]);
     }
     const action=button(item.room_only?'Odada kirala':item.task_only?(owned?'Uygula':'Görevleri aç'):!compatible?'Diğer koleksiyon':item.vip&&!unlocked?'VIP '+item.vip_level+' gerekli':item.free||owned||item.vip?'Uygula':rentable?'Kirala':'Satın al',async()=>{
      if(!sameSession()||!compatible)return;if(item.room_only){window.showView?.('explore');window.toast?.(uiTr('Kendi odanda Duvar bölümünden süre seçebilirsin.'));return}if(item.task_only&&!owned){window.showView?.('profile');window.ErisProfileHub.show('tasks');return}const lock=kind+':'+key;if(busy.has(lock))return;busy.add(lock);action.disabled=true;
      try{if(rentable&&!owned){const quote=await chooseRental(item,catalog.rental_prices[kind],me,coupon);if(!quote||quote.sessionToken!==window.ErisPlatform.getAccessToken()){
       action.disabled=false;return
      }await api('/me/cosmetics/rent',{method:'POST',body:JSON.stringify({cosmetic_type:kind,asset_key:key,months:quote.months,
      expected_price:quote.expected_price,
      ...(quote.ad_reward_spend>0
        ?{ad_reward_spend:quote.ad_reward_spend}
        :{})})});busy.delete(lock);await window.ErisChatCosmetics.load();await render();window.ErisProfile?.refresh?.()?.catch?.(()=>{});
    window.toast?.(uiTr('Kiralama tamamlandı.'));return}if(!owned&&!item.free&&!item.vip&&!await confirmPurchase(item,me)){action.disabled=false;return}if(!sameSession())return;await api(kind==='entrance'&&(owned||item.free)?'/me/vip/entrance/equip':owned||item.free||item.vip?'/me/cosmetics/apply':'/me/cosmetics/purchase',{method:'POST',body:JSON.stringify({cosmetic_type:kind,asset_key:key})});busy.delete(lock);await window.ErisChatCosmetics.load();await render();window.toast?.(uiTr(owned||item.free||item.vip?'Görünüm uygulandı.':'Koleksiyonuna eklendi.'))}catch(e){action.disabled=false;window.toast?.(e.message);if(e.message?.includes('Kiralama fiyatı değişti')){busy.delete(lock);await render()}}finally{busy.delete(lock)}
     });action.className='liveShopAction';action.disabled=!compatible||item.vip&&!unlocked||busy.has(kind+':'+key);card.append(art,name,meta,action);
     if(giftStatus?.enabled===true&&rentable){
       const gift=giftButton(
         giftTr('Hediye Et','Hədiyyə et'),
         ()=>openShopGift(item,me),
         'liveShopAction shop-gift-action'
       );
       gift.dataset.shopGiftLabel='send';
       giftIcon(gift);
       giftStyle();
       card.append(gift);
     }

     if(rental&&rentable&&compatible){
       const renew=button('Süreyi uzat',async()=>{
    if(!sameSession()||!compatible)return;
         const lock=kind+':'+key;
         if(busy.has(lock))return;
         busy.add(lock);
         renew.disabled=true;
         action.disabled=true;
         try{
           const [freshMe,freshCoupon]=await Promise.all([
             api('/me'),
             api('/me/vip/benefits/coupon')
           ]);
           const quote=await chooseRental(
             item,catalog.rental_prices[kind],me,freshCoupon
           );
           if(!quote||
              quote.sessionToken!==window.ErisPlatform.getAccessToken())
             return;
           await api('/me/cosmetics/rent',{
             method:'POST',
             body:JSON.stringify({
               cosmetic_type:kind,
               asset_key:key,
               months:quote.months,
               expected_price:quote.expected_price,
               ...(quote.ad_reward_spend>0
        ?{ad_reward_spend:quote.ad_reward_spend}
        :{})
             })
           });
           window.ErisProfile?.refresh?.()?.catch?.(()=>{});
           window.toast?.(uiTr('Kiralama süresi uzatıldı.'));
           busy.delete(lock);
           await render();
         }catch(e){
           window.toast?.(e.message);
           if(e.message?.includes('Kiralama fiyatı değişti')){
             busy.delete(lock);
             await render();
           }
         }finally{
           busy.delete(lock);
           renew.disabled=false;
           action.disabled=false;
         }
       });
       renew.className='liveShopAction';
       renew.dataset.renewRental='true';
       card.append(renew);
     }
     grid.append(card);
    }if(!filtered.length)grid.innerHTML='<div class="shop-empty" data-l10n="Bu seçimde ürün bulunamadı. Kategori veya aramayı değiştir.">Bu seçimde ürün bulunamadı. Kategori veya aramayı değiştir.</div>';const pager=root.querySelector('.shop-pages');pager.replaceChildren();for(const [name,step] of [['Önceki',-1],['Sonraki',1]]){const b=button(name,()=>{state.page+=step;draw()});shopText(b,name);b.disabled=step<0?state.page===0:state.page>=pages-1;pager.append(b)}
   }draw();
  }catch(e){if(ticket===epoch&&sameSession()){const note=root.querySelector('.shop-note');note.removeAttribute('data-l10n');if(e.message)shopRaw(note,e.message);else shopText(note,'Mağaza yüklenemedi.');const retry=button('Tekrar dene',render);shopText(retry,'Tekrar dene');root.append(retry)}}
 }
 window.ErisChatLiveShop={render,preview};
 window.addEventListener('lidyachat:language-change',()=>{
   for(const b of document.querySelectorAll('[data-shop-gift-label]')){
     const label=b.querySelector('span');
     if(!label)continue;
     uiRaw(label,b.dataset.shopGiftLabel==='resume'
       ?giftTr('Bekleyen hediye','Gözləyən hədiyyə')
       :giftTr('Hediye Et','Hədiyyə et'));
   }
 });window.addEventListener('erischat:cosmetics-updated',render);window.addEventListener('erischat:auth',e=>{if(e.detail?.state==='ready')render()});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',render,{once:true});else render();
})();
