(() => {
 'use strict';

 const endpoint='/me/custom-avatar';
 const api=(path,opt)=>window.ErisPlatform.api(path,opt);
 const token=()=>window.ErisPlatform?.getAccessToken?.();
 const prices={1:3500,3:10000,6:28000,12:50000};

 const dictionary={
  'Ücretli Avatar':'Ödənişli avatar',
  'Kendi avatarını kullan':'Öz avatarından istifadə et',
  'Süre boyunca sınırsız değiştir.':
   'Müddət ərzində məhdudiyyətsiz dəyişdir.',
  'Kapat':'Bağla',
  'Yükleniyor…':'Yüklənir…',
  'Ay':'Ay',
  'Satın al':'Satın al',
  'Süreyi uzat':'Müddəti uzat',
  'Avatarımı değiştir':'Avatarımı dəyişdir',
  'Görseli gönder':'Şəkli göndər',
  'Kalan süre':'Qalan müddət',
  'Gün':'Gün',
  'Sınırsız değişim':'Məhdudiyyətsiz dəyişiklik',
  'Onay bekliyor':'Təsdiq gözləyir',
  'Onaylandı':'Təsdiqləndi',
  'Ret nedeni':'Rədd səbəbi',
  'Bakiye':'Balans',
  'Yetersiz bakiye':'Balans kifayət deyil',
  'Özellik henüz aktif değil.':
   'Funksiya hələ aktiv deyil.',
  'Bu özellik hesabınızda kullanılamıyor.':
   'Bu funksiya hesabınızda istifadə edilə bilməz.',
  'Ödemeyi onayla':'Ödənişi təsdiqlə',
  'Ödeme başarılı.':'Ödəniş uğurludur.',
  'Görsel onaya gönderildi.':
   'Şəkil təsdiqə göndərildi.',
  'Tekrar dene':'Yenidən cəhd et',
  'İşlem doğrulanamadı. Aynı işlemi tekrar deneyin.':
   'Əməliyyat təsdiqlənmədi. Eyni əməliyyatı yenidən sınayın.',
  'En fazla 5 MB, JPG, PNG veya WebP.':
   'Maksimum 5 MB, JPG, PNG və ya WebP.',
  'Reklam Lidya kullan':'Reklam Lidya istifadə et',
  'Normal Lidya':'Adi Lidya',
  'Reklam Lidya':'Reklam Lidya',
  'Ödeme kaydı oluşturulamadı.':
   'Ödəniş qeydi yaradıla bilmədi.',
  'Yenile':'Yenilə'
 };

 const language=()=>window.LidyaI18n?.language?.()==='az'
  ?'az':'tr';

 const t=key=>language()==='az'
  ?dictionary[key]||key:key;

 const number=n=>Number(n).toLocaleString(
  language()==='az'?'az-AZ':'tr-TR'
 );

 const element=(tag,cls,content)=>{
  const el=document.createElement(tag);
  if(cls)el.className=cls;
  if(content!==undefined)el.textContent=content;
  return el;
 };

 const label=(tag,cls,key)=>{
  const el=element(tag,cls,t(key));
  el.dataset.lcaText=key;
  return el;
 };

 const button=(key,handler,cls='',icon='')=>{
  const b=element('button',cls);
  b.type='button';
  b.append(label('span','',key));

  if(icon){
   const i=element('span','',icon);
   i.setAttribute('aria-hidden','true');
   b.append(i);
  }

  b.onclick=handler;
  return b;
 };

 const translate=root=>{
  root.querySelectorAll('[data-lca-text]').forEach(el=>{
   el.textContent=t(el.dataset.lcaText);
  });
 };

 const base=()=>(
  window.ERIS_API||
  'https://erischat-api-production.up.railway.app/v1'
 ).replace(/\/+$/,'');

 const storageKey=id=>'lidya.custom-avatar.purchase.v1:'+id;

 const requestKeys={
  get(id){
   if(!id)return null;
   const raw=localStorage.getItem(storageKey(id));
   return raw?JSON.parse(raw):null;
  },
  set(id,payload){
   const raw=JSON.stringify(payload);
   localStorage.setItem(storageKey(id),raw);
   if(localStorage.getItem(storageKey(id))!==raw){
    throw Error('Payment storage unavailable');
   }
  },
  delete(id){
   localStorage.removeItem(storageKey(id));
  }
 };

 let current=null;

 function mount(){
  const privacy=document.querySelector(
   '#profile #eris-profile-private-button'
  );

  if(!privacy)return;
  if(document.getElementById('lidya-paid-avatar-button'))return;

  const b=button(
   'Ücretli Avatar',
   ()=>open(b),
   '',
   '▣'
  );

  b.id='lidya-paid-avatar-button';
  privacy.after(b);
 }

 function open(trigger){
  if(current)return;

  const session=token();
  if(!session)return;

  let accountId=null;
  let selected=1;
  let state=null;
  let busy=false;
  let previewUrl=null;
  let pendingFile=null;
  let renew=false;
  let useAds=false;

  const shade=element('div','lca-overlay');
  const panel=element('section','lca-panel');
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-modal','true');
  panel.setAttribute('aria-labelledby','lca-title');

  const head=element('header');
  const heading=label('h2','','Ücretli Avatar');
  heading.id='lca-title';

  const closeButton=button('Kapat',()=>close());
  closeButton.className='lca-close';
  closeButton.textContent='×';
  closeButton.setAttribute('aria-label',t('Kapat'));

  const body=element('div','lca-body');
  const message=element('div','lca-status');
  message.setAttribute('role','status');
  message.setAttribute('aria-live','polite');

  head.append(heading,closeButton);
  panel.append(head,body,message);
  shade.append(panel);

  const valid=()=>shade.isConnected&&token()===session;

  function close(force=false){
   if(busy&&!force)return;

   if(previewUrl)URL.revokeObjectURL(previewUrl);

   shade.remove();

   if(current?.shade===shade)current=null;

   if(trigger?.isConnected)trigger.focus();
  }

  current={
   shade,close,
   languageChanged:()=>{
    closeButton.setAttribute('aria-label',t('Kapat'));
    if(!busy&&state)render();
   }
  };

  document.body.append(shade);

  shade.onclick=e=>{
   if(e.target===shade)close();
  };

  shade.onkeydown=e=>{
   if(e.key==='Escape')close();

   if(e.key==='Tab'){
    const nodes=[...shade.querySelectorAll(
     'button:not(:disabled),input:not(:disabled):not([hidden])'
    )];

    if(!nodes.length)return;

    if(e.shiftKey&&document.activeElement===nodes[0]){
     e.preventDefault();
     nodes.at(-1).focus();
    }else if(
     !e.shiftKey&&document.activeElement===nodes.at(-1)
    ){
     e.preventDefault();
     nodes[0].focus();
    }
   }
  };

  closeButton.focus();

  function notice(key){
   message.textContent=t(key);
  }

  function setBusy(value){
   busy=value;

   shade.querySelectorAll('button,input').forEach(el=>{
    if(value){
     el.dataset.lcaDisabled=String(el.disabled);
     el.disabled=true;
    }else{
     el.disabled=el.dataset.lcaDisabled==='true';
     delete el.dataset.lcaDisabled;
    }
   });
  }

  function showPicture(){
   const preview=element('div','lca-preview','👤');

   if(previewUrl||state.image_path){
    const image=element('img');
    image.alt='';
    image.src=previewUrl||base()+state.image_path;
    image.onerror=()=>preview.replaceChildren(
     document.createTextNode('👤')
    );
    preview.replaceChildren(image);
   }

   body.append(preview);
  }

  function render(){
   if(!valid()||!state)return;

   body.replaceChildren();

   if(!state.enabled){
    body.append(label('p','lca-info','Özellik henüz aktif değil.'));
    return;
   }

   if(!state.eligible){
    body.append(label('p','lca-info',
     'Bu özellik hesabınızda kullanılamıyor.'
    ));
    return;
   }

   showPicture();

   body.append(
    label('b','','Kendi avatarını kullan'),
    label('div','lca-description',
     'Süre boyunca sınırsız değiştir.'
    )
   );

   if(state.active){
    const expiry=Date.parse(state.expires_at);
    const days=Math.max(
     0,Math.ceil((expiry-Date.now())/86400000)
    );

    body.append(element(
     'div','lca-info',
     `${t('Kalan süre')}: ${days} ${t('Gün')}\n`+
     `${t('Sınırsız değişim')} · 0 Lidya`
    ));

    if(state.pending){
     body.append(label('div','lca-info','Onay bekliyor'));
    }else if(state.approved_id){
     body.append(label('div','lca-info','Onaylandı'));
    }

    if(state.rejection_reason){
     body.append(element(
      'div','lca-info',
      t('Ret nedeni')+': '+state.rejection_reason
     ));
    }

    const file=element('input');

    file.type='file';
    file.accept='image/jpeg,image/png,image/webp';
    file.hidden=true;

    file.onchange=()=>{
     const picked=file.files?.[0];
     if(!picked)return;

     if(picked.size>5*1024*1024){
      notice('En fazla 5 MB, JPG, PNG veya WebP.');
      return;
     }

     pendingFile=picked;

     if(previewUrl)URL.revokeObjectURL(previewUrl);
     previewUrl=URL.createObjectURL(picked);

     render();
    };

    body.append(
     file,
     button('Avatarımı değiştir',()=>file.click(),
      'lca-primary','▣'),
     label('small','lca-description',
      'En fazla 5 MB, JPG, PNG veya WebP.'
     )
    );

    if(pendingFile){
     body.append(button(
      'Görseli gönder',upload,'lca-primary','✓'
     ));
    }

    body.append(button('Süreyi uzat',()=>{
     renew=true;
     render();
    },'','＋'));
   }

   body.append(button('Yenile',load));

   const saved=requestKeys.get(accountId);

   if(!state.active||renew||saved){
    renderPlans(saved);
   }
  }

  function renderPlans(saved){
   if(saved)selected=saved.months;

   body.append(element(
    'div','lca-info',
    `${t('Bakiye')}: ${number(state.total_lidya)} Lidya`
   ));

   const ads=element('input');
   ads.type='checkbox';
   ads.checked=saved?Number(saved.ad_reward_spend)>0:useAds;
   ads.disabled=!!saved;

   ads.onchange=()=>{
    useAds=ads.checked;
    render();
   };

   const choice=element('label','lca-info');
   choice.append(
    ads,
    label('span','','Reklam Lidya kullan')
   );

   body.append(choice);

   const adSpend=saved
    ?Number(saved.ad_reward_spend)
    :useAds
     ?Math.min(prices[selected],Number(state.ad_reward_balance)||0)
     :0;

   const normalSpend=prices[selected]-adSpend;

   body.append(element(
    'div','lca-info',
    `${t('Normal Lidya')}: ${number(normalSpend)} · `+
    `${t('Reklam Lidya')}: ${number(adSpend)}`
   ));

   const affordable=Number(state.lidya)>=normalSpend&&
    Number(state.ad_reward_balance)>=adSpend;

   const plans=element('div','lca-plans');

   for(const months of [1,3,6,12]){
    const b=element('button');
    b.type='button';

    b.setAttribute(
     'aria-pressed',String(selected===months)
    );

    b.append(
     element('span','',`${months} ${t('Ay')}`),
     element('strong','lca-price',
      `${number(prices[months])} Lidya`)
    );

    b.disabled=!!saved;

    b.onclick=()=>{
     selected=months;
     render();
    };

    plans.append(b);
   }

   body.append(plans);

   const buy=button(
    saved?'Tekrar dene':'Ödemeyi onayla',
    purchase,
    'lca-primary',
    `${number(prices[selected])} Lidya`
   );

   const serverPrice=Number(state.prices?.[selected]);

   buy.disabled=!saved&&(
    !affordable||
    serverPrice!==prices[selected]
   );

   body.append(buy);

   if(!saved&&!affordable){
    body.append(label('small','','Yetersiz bakiye'));
   }
  }

  async function purchase(){
   if(busy||!valid()||!accountId)return;

   let payload;
   try{
    payload=requestKeys.get(accountId);
   }catch(e){
    notice('Ödeme kaydı oluşturulamadı.');
    return;
   }

   const retry=!!payload;

   if(!payload){
    try{
    const price=prices[selected];

    if(Number(state.prices?.[selected])!==price)return;

    payload={
     months:selected,
     expected_price:price,
     request_key:crypto.randomUUID(),
     ad_reward_spend:useAds?Math.min(
      price,Number(state.ad_reward_balance)||0
     ):0
    };

    requestKeys.set(accountId,payload);
    }catch(e){
     notice('Ödeme kaydı oluşturulamadı.');
     return;
    }
   }

   setBusy(true);

   try{
    await api(endpoint+'/purchase',{
     method:'POST',
     body:JSON.stringify(payload)
    });

    requestKeys.delete(accountId);

    if(!valid())return;

    renew=false;
    await load();

    if(valid())notice('Ödeme başarılı.');

    window.ErisChatCosmetics?.load?.();
    window.ErisProfile?.refresh?.();

   }catch(e){
    if(!valid())return;

    // Explicit client rejections did not complete payment.
    if(!retry&&[400,403,404,409,422].includes(e.status)){
     requestKeys.delete(accountId);
     message.textContent=e.message;
    }else{
     notice(
      'İşlem doğrulanamadı. Aynı işlemi tekrar deneyin.'
     );
    }
   }finally{
    if(valid()){
     setBusy(false);
     render();
    }
   }
  }

  async function upload(){
   if(!valid()||busy||!pendingFile)return;

   const form=new FormData();
   form.append('file',pendingFile);

   setBusy(true);

   try{
    await api(endpoint+'/upload',{
     method:'POST',
     body:form,
     timeout:30000
    });

    if(!valid())return;

    pendingFile=null;

    if(previewUrl)URL.revokeObjectURL(previewUrl);

    previewUrl=null;

    await load();

    if(valid())notice('Görsel onaya gönderildi.');

   }catch(e){
    if(valid())message.textContent=e.message;
   }finally{
    if(valid()){
     setBusy(false);
     render();
    }
   }
  }

  async function load(){
   state=null;
   try{
    const me=await api('/me');

    if(!valid())return;

    accountId=me.id;

    const result=await api(endpoint,{cache:'no-store'});

    if(!valid())return;

    state=result;
    render();

   }catch(e){
    if(!valid())return;

    body.replaceChildren(
     element('div','lca-info',e.message),
     button('Tekrar dene',load)
    );
   }
  }

  body.append(label('p','','Yükleniyor…'));

  load();
 }

 window.addEventListener('erischat:auth',()=>{
  current?.close(true);
  mount();
 });

 window.addEventListener('lidyachat:language-change',()=>{
  translate(document);
  current?.languageChanged?.();
 });

 function start(){
  mount();

  const profile=document.getElementById('profile');

  if(profile)new MutationObserver(mount).observe(profile,{
   childList:true,subtree:true
  });
 }

 if(document.readyState==='loading'){
  document.addEventListener(
   'DOMContentLoaded',start,{once:true}
  );
 }else start();

})();
