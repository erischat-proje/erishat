(()=>{
  'use strict';
  // V1412a: bind system-owned display text without touching purchase data.
  const wpTr=k=>window.LidyaI18n?.t(k)??k;
  function wpText(e,k,args=[],attr='textContent'){
    if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(e,k,args,attr);
    const value=wpTr(k).replace(/\{(\d+)\}/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
    if(attr==='textContent')e.textContent=value;else e.setAttribute(attr,value);
  }

  const home=document.getElementById('home');
  const trigger=document.getElementById('lidyaWelcomePackages');
  if(!home||!trigger)return;
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const number=n=>new Intl.NumberFormat('tr-TR').format(n);
  const price=n=>new Intl.NumberFormat('tr-TR',{style:'currency',currency:'TRY'}).format(n/100);
  const packagePrice=p=>{
    const tr=price(p.price_kurus);

    if(!Number.isSafeInteger(p.azn_price_qepik)
       ||p.azn_price_qepik<=0)return tr;

    const az=new Intl.NumberFormat('az-AZ',{
      style:'currency',currency:'AZN'
    }).format(p.azn_price_qepik/100);

    return `${tr} (TR) / ${az} (AZ)`;
  };
  const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
  const lnode=(tag,key,cls,args=[])=>{const e=node(tag,undefined,cls);wpText(e,key,args);return e};
  let account='', revision=0, state=null, deadline=0, lastRequest=-Infinity, pending=false, overlay=null, priorFocus=null;

  // WELCOME_CHECKOUT_V109
  let checkoutPending=null;
  let checkoutRevision=0;
  let checkoutLoading=0;
  let checkoutRecheckUntil=0;
  let checkoutRecheckAt=0;
  let allowedTiers=new Set();
  let launchTiers=new Set();
  let licenseTest=false;

  function nativeLaunchAvailable(){
    try{
      return bridge()?.welcomeLaunchAvailable?.()===true
        && typeof bridge()?.startWelcomePurchase==='function';
    }catch(_){
      return false;
    }
  }

  const bridge=()=>window.ErisChatAndroid;

  function cancelCheckout(){
    checkoutRecheckUntil=0;
    checkoutRecheckAt=0;
    checkoutRevision++;
    if(checkoutPending){
      clearTimeout(checkoutPending.timer);
      checkoutPending=null;

      try{
        bridge()?.cancelWelcomePreflight?.();
        bridge()?.cancelWelcomeLaunch?.();
      }catch(_){}
    }

    allowedTiers.clear();launchTiers.clear();licenseTest=false;
  }

  function checkoutMessage(message){
    const output=overlay?.querySelector('.lwp-checkout-status');
    if(output)wpText(output,message);
  }

  function paintCheckout(){
    if(!overlay)return;

    for(const button of overlay.querySelectorAll('.lwp-buy')){
      const allowed=eligible()&&
        allowedTiers.has(button.dataset.tier)&&
        typeof bridge()?.prepareWelcomePurchase==='function';

      button.disabled=!allowed||!!checkoutPending;

      wpText(button,checkoutPending?.tier===button.dataset.tier
        ?'Güvenli kontrol yapılıyor…'
        :allowed
          ?(launchTiers.has(button.dataset.tier)
            ?(licenseTest?'Google Play ücretsiz test':'Google Play ile satın al')
            :'Ödeme uygunluğunu kontrol et')
          :'Satış henüz açık değil');
    }
  }

  async function loadCheckout(){
    licenseTest=false;
    const version=++checkoutRevision;
    const panel=overlay;
    const owner=account;

    allowedTiers.clear();launchTiers.clear();
    paintCheckout();

    if(!panel||
       typeof bridge()?.prepareWelcomePurchase!=='function')
      return;

    checkoutLoading=version;
    checkoutRecheckAt=performance.now()+5000;

    try{
      const result=await window.ErisPlatform.api(
        '/welcome-packages/checkout-status',
        {method:'GET',cache:'no-store'}
      );

      if(version!==checkoutRevision||
         panel!==overlay||
         owner!==token()||
         !eligible())return;

      licenseTest=result.license_test===true;
      if(licenseTest) checkoutMessage("Yalnızca Google Play test kartı kullanın. Gerçek kart seçmeyin.");

      if(result.preparation_enabled===true&&
         result.launch_allowed===false&&
         Array.isArray(result.available_tiers)){

        allowedTiers=new Set(
          result.available_tiers.filter(
            tier=>['bronze','silver','gold'].includes(tier)
          )
        );
      }


      if(result.launch_allowed===true &&
         result.preparation_enabled===true &&
         nativeLaunchAvailable() &&
         Array.isArray(result.available_tiers) &&
         Array.isArray(result.launch_tiers)){

        launchTiers=new Set(
          result.launch_tiers.filter(
            tier=>['bronze','silver','gold'].includes(tier)
              && result.available_tiers.includes(tier)
          )
        );

        allowedTiers=new Set(launchTiers);
      }

      paintCheckout();

    }catch(_){
      if(version!==checkoutRevision||panel!==overlay)return;
      allowedTiers.clear();launchTiers.clear();
      paintCheckout();
    }finally{
      if(checkoutLoading===version)
        checkoutLoading=0;
    }
  }

  function startCheckout(tier){
    if(!syncAccount()||
       !eligible()||
       !overlay||
       checkoutPending||
       !allowedTiers.has(tier))
      return;

    const productId=`welcome_${tier}_v1`;

    const bytes=new Uint8Array(16);
    crypto.getRandomValues(bytes);

    const requestId=Array.from(bytes,b=>
      b.toString(16).padStart(2,'0')
    ).join('');

    const pending={
      tier,
      productId,
      requestId,
      owner:account,
      panel:overlay,
      mode:launchTiers.has(tier)?'launch':'prepare',
      timer:null
    };

    checkoutPending=pending;

    pending.timer=setTimeout(()=>{
      if(checkoutPending!==pending)return;

      cancelCheckout();

      if(pending.mode==='launch'){
        checkoutRecheckUntil=performance.now()+60000;
        checkoutRecheckAt=performance.now()+5000;
      }

      checkoutMessage(
        pending.mode==='launch'
          ?'Ödeme durumu kontrol ediliyor. Tekrar ödeme yapmayın.'
          :'Bağlantı zaman aşımına uğradı. Yeniden deneyin.'
      );
      loadCheckout();
    },25000);

    paintCheckout();

    checkoutMessage(
      'Hesabınız ve paket uygunluğu doğrulanıyor.'
    );

    try{
      if(pending.mode==='launch'){

        if(!nativeLaunchAvailable())
          throw Error('Native checkout unavailable');

        bridge().startWelcomePurchase(
          productId,
          pending.owner,
          requestId
        );

      }else{

        bridge().prepareWelcomePurchase(
          productId,
          pending.owner,
          requestId
        );
      }

    }catch(_){
      cancelCheckout();

      checkoutMessage(
        'Android ödeme bağlantısı kurulamadı.'
      );

      loadCheckout();
    }
  }

  window.addEventListener(
    'lidyachat:welcome-preflight',
    event=>{

      const pending=checkoutPending;
      const detail=event.detail;

      if(!pending||
         pending.mode!=='prepare'||
         !detail||
         pending.owner!==token()||
         pending.panel!==overlay||
         !eligible()||
         detail.requestId!==pending.requestId||
         detail.productId!==pending.productId)
        return;

      clearTimeout(pending.timer);
      checkoutPending=null;

      const messages={
        prepared_locked:
          'Uygunluk doğrulandı. Gerçek ödeme henüz etkin değil.',
        checkout_disabled:
          'Paket satışları şu anda kapalı.',
        access_denied:
          'Hesabınız bu paket için uygun değil.',
        package_conflict:
          'Bu paket daha önce işleme alınmış.',
        offer_expired:
          'Kampanya süreniz sona erdi.'
      };

      if(detail.launchAllowed!==false){
        cancelCheckout();
        checkoutMessage('Güvenli ödeme izni doğrulanamadı.');
        paintCheckout();
        return;
      }

      checkoutMessage(
        messages[detail.state]||
        'Ödeme uygunluğu doğrulanamadı.'
      );

      loadCheckout();
    }
  );



  // WELCOME_PAYMENT_NOTICE_V1035

  window.addEventListener(
    'lidyachat:welcome-payment-notice',
    event=>{

      const pending=checkoutPending;
      const detail=event.detail;

      if(!pending||
         pending.mode!=='launch'||
         !detail||
         pending.owner!==token()||
         pending.panel!==overlay||
         !eligible()||
         detail.productId!==pending.productId||
         detail.advisoryOnly!==true||
         detail.googleVerified!==false||
         detail.repurchaseAllowed!==false||
         detail.credited!==false)
        return;

      const messages=new Map([

        ['cancel_reported',
         'Google Play iptal bildirimi alındı. İşlem sonucu henüz doğrulanmadı. Tekrar ödeme yapmayın.'],

        ['pending',
         'Google Play bekleyen ödeme bildirimi alındı. Kesin sonuç doğrulanıyor.'],

        ['receipt_observed',
         'Google Play makbuz bildirimi alındı. Sunucu doğrulaması bekleniyor.'],

        ['payment_unknown',
         'Ödeme sonucu henüz doğrulanamadı. Tekrar ödeme yapmayın.']

      ]);

      if(!messages.has(detail.state))
        return;

      // Advisory notification only.
      // Never unlock, credit or confirm payment.

      checkoutMessage(messages.get(detail.state));

    }
  );


  window.addEventListener(
    'lidyachat:welcome-payment-notice',
    event=>{

      const detail=event.detail;

      if(detail&&
         detail.state==='retry_reported'&&
         detail.advisoryOnly===true&&
         detail.googleVerified===false&&
         detail.repurchaseAllowed===false&&
         detail.credited===false&&
         overlay&&eligible()&&
         !checkoutPending&&!checkoutLoading){

        // Only the server may restore purchasing permissions.
        loadCheckout();
      }
    }
  );

  // V11: catalogue preview is separate from the authenticated purchase overlay.
  let previewOverlay=null, previewFocus=null;
  function closePreview(restore=true){
    if(!previewOverlay)return;
    previewOverlay.remove();previewOverlay=null;
    if(restore&&previewFocus?.isConnected&&!previewFocus.hidden)previewFocus.focus();
    previewFocus=null;
  }
  function openPreview(){
    if(!account||account!==token()||previewOverlay||overlay)return;
    previewFocus=document.activeElement;
    const panel=node('div',undefined,'lwp-overlay lwp-preview-overlay');
    panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby','lwp-preview-title');
    const head=node('header',undefined,'lwp-head');const title=lnode('h2','Hoş Geldin Paketleri');title.id='lwp-preview-title';
    const x=node('button','×','lwp-close');x.type='button';wpText(x,'Kapat',[],'aria-label');x.onclick=()=>closePreview();head.append(title,x);
    const body=node('div',undefined,'lwp-body');body.append(lnode('p','Paketleri inceleyebilirsin. Satın alma uygunluğun doğrulanmadıysa bu ekrandan ödeme başlatılamaz. Uygunluk değişirse ekranı yeniden aç.','lwp-note'));
    if(window.LidyaWelcomeCatalogPreview)window.LidyaWelcomeCatalogPreview.render(body);
    else body.append(lnode('p','Katalog yüklenemedi. Sayfayı yenileyin.','lwp-note'));
    panel.append(head,body);panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closePreview()}});
    previewOverlay=panel;document.body.append(panel);x.focus();
  }
  const now=()=>performance.now();
  const remaining=()=>Math.max(0,Math.floor((deadline-now())/1000));
  const eligible=()=>!!(account&&token()===account&&state&&remaining()>0);
  function close(restore=true){
    if(!overlay)return;
    cancelCheckout();
    overlay.remove();overlay=null;
    if(restore&&priorFocus?.isConnected&&!priorFocus.hidden)priorFocus.focus();
    priorFocus=null;
  }
  function localizeHomeWelcome(){
    const label=trigger.querySelector('small');
    const tr=key=>window.LidyaI18n?.t(key)??key;
    label.removeAttribute('data-l10n');
    label.textContent=eligible()
      ?tr('Kalan süre')+': '+countdown()
      :tr('Paketleri incele · Önizleme');
  }
  window.addEventListener('lidyachat:language-change',localizeHomeWelcome);
  window.addEventListener('languagechange',localizeHomeWelcome);
  function clear(){state=null;deadline=0;trigger.hidden=!account;localizeHomeWelcome();close(false)}
  function syncAccount(){const next=token();if(next!==account){
      try{bridge()?.cancelWelcomeLaunch?.()}catch(_){}
      closePreview(false);account=next;revision++;pending=false;lastRequest=-Infinity;clear()}return !!account}
  function valid(data){
    if(data?.eligible_for_offer!==true||!['male','female'].includes(data.collection)||!Number.isInteger(data.remaining_seconds)||data.remaining_seconds<=0||data.remaining_seconds>604800||!Array.isArray(data.packages)||data.packages.length!==3)return false;
    const tiers=['bronze','silver','gold'];
    return tiers.every((tier,i)=>{const p=data.packages[i];return p?.id===tier&&p.collection===data.collection&&typeof p.name==='string'&&Number.isSafeInteger(p.lidya)&&p.lidya>0&&Number.isSafeInteger(p.price_kurus)&&p.price_kurus>0&&p.currency==='TRY'&&p.purchase_limit===1&&p.duration_days===[7,15,30][i]&&Array.isArray(p.cosmetic_rewards)&&p.cosmetic_rewards.length===[2,4,5][i]&&p.cosmetic_rewards.every(r=>['frame','bubble','profile','entrance','title'].includes(r.type)&&r.gender===data.collection&&r.tier===tier&&r.asset_key===`welcome_${data.collection}_${tier}_${r.type}_v1`&&r.preview_asset===`welcome-premium-v3/${r.asset_key}.svg`&&r.preview_ready===true&&typeof r.name==='string')&&new Set(p.cosmetic_rewards.map(r=>r.type)).size===p.cosmetic_rewards.length});
  }
  function countdown(){let s=remaining();return `${Math.floor(s/86400)}g ${String(Math.floor(s%86400/3600)).padStart(2,'0')}:${String(Math.floor(s%3600/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`}
  function update(){if(!eligible()){clear();return}trigger.hidden=false;localizeHomeWelcome();if(overlay)overlay.querySelector('[data-wp-time]').textContent=countdown()}
  async function refresh(force=false){
    if(!syncAccount()||!window.ErisPlatform?.api||pending)return;
    if(!force&&(document.hidden||!home.classList.contains('show')||now()-lastRequest<60000))return;
    const captured=account, rev=++revision, start=now();pending=true;lastRequest=start;
    try{
      const data=await window.ErisPlatform.api('/welcome-packages/status',{method:'GET',cache:'no-store'});
      if(rev!==revision||captured!==token())return;
      if(!valid(data)){clear();return}
      const previous=state?.collection;state=data;deadline=start+data.remaining_seconds*1000;
      if(overlay&&previous!==state.collection)close(false);update();
    }catch(_){if(rev===revision&&captured===token())clear()}
    finally{if(rev===revision)pending=false}
  }
  const labels={frame:'Çerçeve',bubble:'Sohbet balonu',profile:'Profil kartı',entrance:'Oda girişi',title:'Ünvan'};
  function open(){
    if(!syncAccount()||overlay||previewOverlay)return;
    if(!eligible()){openPreview();return;}
    priorFocus=document.activeElement;overlay=node('div',undefined,'lwp-overlay');
    overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','lwp-title');
    const head=node('header',undefined,'lwp-head'), headText=node('div');headText.append(node('small','LİDYACHAT • PREMIUM'));const title=lnode('h2','Hoş Geldin Paketleri');title.id='lwp-title';headText.append(title);
    const x=node('button','×','lwp-close');x.type='button';wpText(x,'Kapat',[],'aria-label');x.onclick=()=>close();head.append(headText,x);
    const body=node('div',undefined,'lwp-body'), intro=node('div',undefined,'lwp-intro');intro.append(lnode('strong',state.collection==='male'?'Erkek koleksiyonu':'Kadın koleksiyonu'),lnode('p','Yeni üyeliğine özel üç farklı koleksiyon. Her seviyeden en fazla bir paket.'));
    const time=node('div',countdown(),'lwp-time');time.dataset.wpTime='';intro.append(time);body.append(intro);
    for(const p of state.packages){const card=node('article',undefined,'lwp-card');card.dataset.tier=p.id;card.append(node('h3',p.name),node('div',number(p.lidya)+' Lidya','lwp-amount'),lnode('p','{0} günlük özel görünüm hakkı',undefined,[p.duration_days]));
      const grid=node('div',undefined,'lwp-rewards');for(const r of p.cosmetic_rewards){const item=node('figure');const img=node('img');img.src='./'+r.preview_asset;img.alt=r.name;img.loading='lazy';const preview=node('button',undefined,'lwp-reward-preview');
preview.type='button';
preview.setAttribute('aria-expanded','false');
wpText(preview,'{0} önizle',[r.name],'aria-label');
preview.append(img);
preview.onclick=()=>{
  const opened=item.classList.toggle('expanded');
  preview.setAttribute('aria-expanded',String(opened));
};
const entryKey=String(r.preview_asset).split('/').pop().replace(/\.svg$/,'');
    if(/^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(entryKey)){
      const play=lnode('button','▶ Animasyonu izle','lwp-reward-preview');
      play.type='button';
      play.onclick=()=>{
        if(!window.ErisRoomEntrance?.previewWelcome(entryKey))
          alert(wpTr('Animasyon şu anda kullanılamıyor.'));
      };
      item.append(play);
    }

    if(/^welcome_(male|female)_(silver|gold)_profile_v1$/.test(entryKey)){
      const profile=lnode('button','Profili önizle','lwp-reward-preview');
      profile.type='button';
      profile.onclick=()=>{
        if(!window.ErisChatVIP?.previewWelcomeProfile(entryKey))
          alert(wpTr('Profil önizlemesi kullanılamıyor.'));
      };
      item.append(profile);
    }

    const rewardMatch=entryKey.match(
      /^welcome_(male|female)_(bronze|silver|gold)_(frame|bubble|title)_v1$/
    );
    if(rewardMatch){
      const kind=rewardMatch[3];
      const label={
        frame:'Avatar üzerinde gör',
        bubble:'Balonu önizle',
        title:'Unvanı önizle'
      }[kind];
      const demo=lnode('button',label,'lwp-reward-preview');
      demo.type='button';
      demo.onclick=()=>{
        const shop=window.ErisChatLiveShop;
        if(typeof shop?.preview!=='function'){
          alert(wpTr('Önizleme kullanılamıyor.'));
          return;
        }
        shop.preview({
          type:kind,name:label,asset_key:entryKey
        });
      };
      item.append(demo);
    }
item.append(preview,lnode('figcaption',labels[r.type]));grid.append(item)}card.append(grid);
      const buy=lnode('button','Satış henüz açık değil','lwp-buy');buy.type='button';buy.disabled=true;buy.dataset.tier=p.id;buy.onclick=()=>startCheckout(p.id);card.append(node('strong',packagePrice(p),'lwp-price'),buy);body.append(card)}
    const checkoutInfo=node('p','','lwp-checkout-status');
    checkoutInfo.setAttribute('role','status');
    checkoutInfo.setAttribute('aria-live','polite');
    body.append(checkoutInfo);
    body.append(lnode('p','Gösterilen fiyat katalog fiyatıdır. Satın almadan önce Google Play ödeme ekranındaki fiyatı kontrol edin.','lwp-note'));
    overlay.append(head,body);overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}});document.body.append(overlay);x.focus();
    loadCheckout();
    refresh(true);
  }
  trigger.addEventListener('click',open);
  function tick(){
    syncAccount();
    if(state)update();
    refresh();

    const t=performance.now();

    if(overlay&&eligible()&&!document.hidden&&
       !checkoutPending&&!checkoutLoading&&
       t<checkoutRecheckUntil&&t>=checkoutRecheckAt){

      loadCheckout();
    }
  }
  window.addEventListener('storage',tick);window.addEventListener('focus',tick);document.addEventListener('visibilitychange',tick);
  for(const event of [
    'erischat:auth',
    'erischat:auth-state',
    'erischat:auth-ready',
    'erischat:auth-state-changed'
  ]){
    window.addEventListener(event,tick);
  }
  setInterval(tick,1000);tick();
  async function refreshPackagePermissionsV23(){
    const owner=token();

    await refresh(true);

    if(owner&&owner===token()&&
       overlay&&eligible()&&!checkoutPending){
      await loadCheckout();
    }
  }

  window.LidyaWelcomePackages={refresh:refreshPackagePermissionsV23,close:()=>{close();closePreview()}};
})();
