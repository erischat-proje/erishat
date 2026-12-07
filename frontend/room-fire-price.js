(()=>{
'use strict';

const az=()=>window.LidyaI18n?.language?.()==='az';
const t=(tr,a)=>az()?a:tr;
const room=()=>String(
 window.ErisCurrentRoomId||window.currentRoomId||''
);

const el=(tag,label,cls)=>{
 const n=document.createElement(tag);
 if(label!==undefined)n.textContent=label;
 if(cls)n.className=cls;
 n.dataset.lidyaDynamic='1';
 return n;
};

const api=(id,options)=>
 window.ErisPlatform.api(
  '/rooms/'+encodeURIComponent(id)+
  '/membership/'+(options?'price':'status'),
  options
 );

async function mount(body,roomData){
 if(!body||!roomData?.is_owner)return;

 const id=room();
 if(!id)return;

 const anchor=body.querySelector(
  '[data-level-seat-permission]'
 )?.closest('.room-v3-control-card');

 if(!anchor)return;

 let status;

 try{
  status=await api(id);
 }catch(e){
  return;
 }

 if(
  room()!==id||
  !body.isConnected||
  !anchor.isConnected||
  !status?.enabled||
  !status.can_set_price
 )return;

 body.querySelector('[data-room-fire-price]')?.remove();

 const card=el(
  'section',undefined,
  'room-v3-card lrf-price-card'
 );

 card.dataset.roomFirePrice='1';

 const title=el('strong',t(
  'Oda Üyelik Fiyatı',
  'Otaq üzvlük qiyməti'
 ));

 const description=el('small',t(
  'Ücretsiz üyelik için 0 Lidya belirleyin.',
  'Pulsuz üzvlük üçün 0 Lidya təyin edin.'
 ));

 const row=el('div',undefined,'lrf-price-input');

 const input=el('input');
 input.type='number';
 input.inputMode='numeric';
 input.min='0';
 input.max='1000000000';
 input.step='1';
 input.value=String(status.price_lidya);
 input.setAttribute('aria-label',title.textContent);

 row.append(input,el('strong','Lidya'));

 const notice=el('small');
 notice.setAttribute('role','status');

 const free=el('button',t(
  'Ücretsiz Yap','Pulsuz et'
 ));

 const save=el('button',t(
  'Fiyatı Kaydet','Qiyməti saxla'
 ));

 free.type=save.type='button';
 free.className=save.className='room-v3-btn';

 let busy=false;

 free.onclick=()=>{
  input.value='0';
 };

 save.onclick=async()=>{
  if(busy||room()!==id)return;

  const raw=input.value.trim();
  const price=Number(raw);

  if(
   !/^\d+$/.test(raw)||
   !Number.isSafeInteger(price)||
   price<0||price>1000000000
  ){
   notice.textContent=t(
    'Geçerli bir Lidya miktarı girin.',
    'Düzgün Lidya məbləği daxil edin.'
   );
   return;
  }

  busy=true;
  input.disabled=free.disabled=save.disabled=true;

  try{
   const result=await api(id,{
    method:'PUT',
    body:JSON.stringify({price_lidya:price})
   });

   if(room()!==id||!card.isConnected)return;

   input.value=String(result.price_lidya);

   notice.textContent=t(
    'Üyelik fiyatı kaydedildi.',
    'Üzvlük qiyməti saxlanıldı.'
   );

   window.LidyaRoomFire?.refresh();

  }catch(e){
   notice.textContent=t(
    'Fiyat kaydedilemedi.',
    'Qiymət saxlanılmadı.'
   );
  }finally{
   busy=false;
   input.disabled=free.disabled=save.disabled=false;
  }
 };

 card.append(
  title,description,row,
  free,save,notice
 );

 anchor.before(card);

 const refreshLanguage=()=>{
  title.textContent=t(
   'Oda Üyelik Fiyatı','Otaq üzvlük qiyməti'
  );
  description.textContent=t(
   'Ücretsiz üyelik için 0 Lidya belirleyin.',
   'Pulsuz üzvlük üçün 0 Lidya təyin edin.'
  );
  free.textContent=t('Ücretsiz Yap','Pulsuz et');
  save.textContent=t('Fiyatı Kaydet','Qiyməti saxla');
  input.setAttribute('aria-label',title.textContent);
  notice.textContent='';
 };

 card.refreshLanguage=refreshLanguage;
}

window.addEventListener(
 'lidyachat:language-change',()=>{
  document.querySelectorAll(
   '[data-room-fire-price]'
  ).forEach(card=>card.refreshLanguage?.());
 }
);

window.LidyaRoomFirePrice={mount};

})();
