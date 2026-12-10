/* LidyaChat dealer inventory. Inventory is separate from personal Lidya. */
(()=>{'use strict';
const badgeAsset=new URL('./role-icons/dealer-lb-v3.svg?v=lb-classic-v4',document.currentScript.src).href;
const premiumAsset=new URL('./role-icons/bayi-temsilcisi-orijinal-v5.png?v=bt-v2',document.currentScript.src).href;
const coinAsset=new URL('./role-icons/coin-temsilcisi-v1.png?v=20261121',document.currentScript.src).href;
const supportAsset=new URL('./role-icons/bayi-temsilcisi-bt-v1.png?v=20261121',document.currentScript.src).href;
const roleAsset=k=>k==='support'?supportAsset:badgeAsset;
const roleTitle=k=>k==='support'?'Bayi Temsilcisi':'Lidya Bayisi';
const token=()=>localStorage.getItem('erischat.accessToken.v1')||localStorage.getItem('erischat_access_token')||'';
const base=(window.ERISCHAT_API_BASE||window.ERIS_API||localStorage.getItem('erischat.apiBase')||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'').replace(/\/v1$/,'');
async function api(path,method='GET',payload){const bearer=token();if(!bearer)throw Error('Oturum açılmalı');const r=await fetch(base+'/v1/dealers'+path,{method,cache:'no-store',headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},body:payload?JSON.stringify(payload):undefined});const j=await r.json().catch(()=>({}));if(bearer!==token())throw Error('Oturum değişti');if(!r.ok)throw Error(j.detail||'İşlem başarısız ('+r.status+')');return j;}
const elt=(tag,cls,txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;};
const amount=v=>Number(v).toLocaleString('tr-TR')+' Lidya';
const css=`.lb-dealer-badge img{display:block;width:100%;height:100%;object-fit:contain}.lb-dealer-badge.lb-dealer-badge{display:inline-grid!important;place-items:center!important;width:2.1em!important;min-width:2.1em!important;max-width:2.1em!important;height:1.4em!important;min-height:1.4em!important;max-height:1.4em!important;padding:0!important;margin:0 .3em 0 0!important;vertical-align:middle!important;border:0!important;border-radius:0!important;background:none!important;box-shadow:none!important;pointer-events:none!important}.seat-name .lb-dealer-badge{width:26px!important;min-width:26px!important;height:26px!important}.profile .name h2 .lb-dealer-badge{width:44px!important;min-width:44px!important;height:44px!important}.lb-panel .lb-list-item{display:block;width:100%;margin:6px 0;text-align:left;overflow-wrap:anywhere;font-size:12px}.lb-panel .lb-admin-result{border-top:1px solid var(--ui-line,#ac894d);margin-top:12px;padding-top:12px}.lb-mask{position:fixed;inset:0;z-index:110005;background:#080602d9;display:flex;align-items:center;justify-content:center;padding:12px}.lb-panel{box-sizing:border-box;width:min(100%,550px);max-height:calc(100dvh - 24px);overflow:auto;background:var(--ui-panel,#fffaf0);border:1px solid var(--ui-gold,#b58e4b);border-radius:20px;color:var(--ui-ink,#3d2a17);padding:18px;box-shadow:0 16px 60px #0008}.lb-panel h2{font-size:20px;margin:0}.lb-panel p{color:var(--ui-muted,#796b55)}.lb-panel header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px}.lb-panel button{cursor:pointer;border:1px solid var(--ui-line,#ac894d);padding:12px;border-radius:12px;background:var(--ui-raised,#f8e8c7);color:var(--ui-ink,#3d2a17);font-weight:800}.lb-panel button.lb-primary{background:var(--ui-button,#cba45e);color:#20160b}.lb-panel button:disabled{opacity:.55}.lb-panel label{display:block;font-weight:700;font-size:13px;margin:13px 0}.lb-panel input{display:block;width:100%;margin-top:6px;box-sizing:border-box;border:1px solid var(--ui-line,#ad946f);border-radius:10px;min-height:44px;padding:10px;background:var(--ui-raised,#fff);color:var(--ui-ink,#302314);font-size:16px}.lb-panel form{border-top:1px solid var(--ui-line,#ac894d);padding:12px 0}.lb-panel .lb-msg{font-size:13px;min-height:22px;white-space:pre-wrap}.lb-panel .lb-stock{font-weight:900;font-size:27px;color:var(--ui-gold,#996820)}.lb-dealer-badge{display:inline-flex;align-items:center;justify-content:center;background:linear-gradient(145deg,#e9c67f,#a7712c);border:1px solid #f6daa1;border-radius:6px;padding:1px 5px;color:#211405;font-size:11px!important;line-height:1.4;font-weight:900;vertical-align:middle;margin-right:4px}.lb-panel .lb-history{max-height:170px;overflow:auto;font-size:12px}.lb-panel .lb-history>div{padding:8px;border-bottom:1px solid var(--ui-line,#ad946f)}.lb-panel .lb-actions{display:flex;gap:8px;flex-wrap:wrap}`;
if(!document.getElementById('lb-style')){const style=elt('style');style.id='lb-style';style.textContent=css;document.head.append(style);}
// V5: Accessible, branded confirmations shared by LB dealer and DA inventory grants.
function confirmDealerTransfer({kind,publicId,quantity}){
 return new Promise(resolve=>{
  const existing=document.querySelector('.lb-confirm-mask');
  if(existing){resolve(false);return;}
  const mask=elt('div','lb-confirm-mask');
  const dialog=elt('section','lb-confirm-card');
  mask.setAttribute('role','presentation');
  dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');
  const heading=elt('h2','lb-confirm-heading','LidyaChat · İşlem Onayı');
  heading.id='lb-confirm-heading';dialog.setAttribute('aria-labelledby',heading.id);
  const sub=elt('p','lb-confirm-sub',kind==='grant'?'Yönetimden Bayiye Stok Yükleme':'Bayi Stokundan Kullanıcıya Aktarım');
  const note=elt('p','lb-confirm-note','Aşağıdaki işlemi onaylıyor musunuz?');
  const details=elt('div','lb-confirm-details');
  const recipient=elt('div','lb-confirm-row');
  recipient.append(elt('span','',kind==='grant'?'Bayi profil ID':'Alıcı profil ID'),elt('strong','',String(publicId)));
  const qty=elt('div','lb-confirm-quantity');
  qty.append(elt('small','','Aktarılacak miktar'),elt('strong','',amount(quantity)));
  details.append(recipient,qty);
  const foot=elt('p','lb-confirm-foot','İşlem sunucuda yetki ve stok doğrulamasından geçirilecektir.');
  const actions=elt('div','lb-confirm-actions');
  const cancel=elt('button','lb-confirm-cancel','Vazgeç');
  const approve=elt('button','lb-confirm-approve','Onayla');
  cancel.type=approve.type='button';
  let done=false;const previous=document.activeElement;
  function finish(value){if(done)return;done=true;document.removeEventListener('keydown',onKey,true);mask.remove();if(previous?.isConnected&&typeof previous.focus==='function')previous.focus();resolve(value);}
  function onKey(event){if(!mask.isConnected)return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(false);}else if(event.key==='Tab'){const a=[cancel,approve];const index=a.indexOf(document.activeElement);if(event.shiftKey&&index<=0){event.preventDefault();approve.focus();}else if(!event.shiftKey&&index>=1){event.preventDefault();cancel.focus();}}}
  cancel.addEventListener('click',()=>finish(false));approve.addEventListener('click',()=>finish(true));
  mask.addEventListener('click',event=>{if(event.target===mask)finish(false)});
  actions.append(cancel,approve);dialog.append(heading,sub,note,details,foot,actions);mask.append(dialog);
  document.body.append(mask);document.addEventListener('keydown',onKey,true);cancel.focus();
 });
}
const confirmCss=`
.lb-confirm-mask{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(10,7,4,.78);box-sizing:border-box}
.lb-confirm-card{box-sizing:border-box;width:min(100%,440px);max-height:calc(100dvh - 32px);overflow-y:auto;border-radius:22px;border:1px solid #b78a44;background:linear-gradient(155deg,#30271c,#17120e);color:#fff1d8;padding:24px 18px;box-shadow:0 18px 65px #000b;text-align:center;font-family:inherit}
.lb-confirm-heading{color:#f4d49a!important;font-size:21px!important;font-weight:900!important;margin:0 0 7px!important;line-height:1.35!important}
.lb-confirm-sub{color:#eac382!important;font-weight:800!important;font-size:15px!important;margin:0 0 14px!important}
.lb-confirm-note{color:#f8eedf!important;font-size:14px!important;margin:0 0 16px!important}
.lb-confirm-details{border-radius:14px;background:rgba(0,0,0,.27);border:1px solid #705333;padding:14px 12px;text-align:left}
.lb-confirm-row{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;color:#d7b88e;overflow-wrap:anywhere}
.lb-confirm-row strong{color:#fff3d9;font-size:15px;text-align:right}
.lb-confirm-quantity{display:flex;flex-direction:column;align-items:center;gap:7px;padding:13px 0 2px;margin-top:12px;border-top:1px solid #6d5236}
.lb-confirm-quantity small{color:#cfb58d;font-size:13px}.lb-confirm-quantity strong{font-size:27px;color:#f9cf7b;overflow-wrap:anywhere;text-align:center}
.lb-confirm-foot{color:#ccb592!important;font-size:12px!important;margin:15px 0!important}
.lb-confirm-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.lb-confirm-actions button{min-height:49px;border-radius:12px;border:1px solid #8e724d;font-weight:900;font-size:15px;cursor:pointer;font-family:inherit}
.lb-confirm-cancel{background:#473b30;color:#fff!important}.lb-confirm-approve{background:linear-gradient(145deg,#f2d495,#b8893d);color:#20160c!important}
.lb-confirm-actions button:focus-visible{outline:3px solid #fff6d1;outline-offset:3px}
@media(max-width:360px){.lb-confirm-card{padding:19px 12px}.lb-confirm-quantity strong{font-size:22px}}
`;
if(!document.getElementById('lb-confirm-style')){const st=elt('style');st.id='lb-confirm-style';st.textContent=confirmCss;document.head.append(st);}

function overlay(title){document.querySelector('.lb-mask')?.remove();const mask=elt('div','lb-mask'),panel=elt('section','lb-panel');mask.setAttribute('role','dialog');mask.setAttribute('aria-modal','true');const header=elt('header');header.append(elt('h2','',title));const close=elt('button','', '×');close.type='button';close.setAttribute('aria-label','Kapat');close.onclick=()=>mask.remove();header.append(close);panel.append(header);mask.append(panel);mask.onclick=e=>{if(e.target===mask)mask.remove()};mask.onkeydown=e=>{if(e.key==='Escape')mask.remove()};document.body.append(mask);close.focus();return panel;}
// LIDYA_EVIDENCE_FORM_V36
function readDealerEvidence(file){
 return new Promise((resolve,reject)=>{
  if(!file){
   reject(Error('Dekont seçmeniz zorunludur.'));
   return;
  }
  const types=[
   'image/jpeg','image/png',
   'image/webp','application/pdf'
  ];
  if(!types.includes(file.type)){
   reject(Error('JPG, PNG, WEBP veya PDF seçin.'));
   return;
  }
  if(!file.size||file.size>5*1024*1024){
   reject(Error('Dekont en fazla 5 MB olabilir.'));
   return;
  }
  const reader=new FileReader();
  reader.onerror=()=>reject(Error('Dekont okunamadı.'));
  reader.onload=()=>resolve(reader.result);
  reader.readAsDataURL(file);
 });
}

function form(panel,title,fields,buttonText,submit){
 const f=elt('form'),h=elt('h3','',title);
 f.append(h);
 const inputs={};
 for(const [key,caption,kind] of fields){
  const l=elt('label','',caption);
  const input=elt('input');
  input.name=key;
  input.type=kind||'text';
  input.required=true;
  if(kind==='number'){
   input.min='1';
   input.step='1';
   input.max='9000000000000000';
  }else if(kind==='file'){
   input.accept='.jpg,.jpeg,.png,.webp,.pdf';
  }else{
   input.maxLength=64;
  }
  input.autocomplete='off';
  inputs[key]=input;
  l.append(input);
  f.append(l);
 }
 const btn=elt('button','lb-primary',buttonText);
 const status=elt('p','lb-msg');
 btn.type='submit';
 status.setAttribute('role','status');
 f.append(btn,status);
 f.onsubmit=async e=>{
  e.preventDefault();
  if(btn.disabled)return;
  btn.disabled=true;
  status.textContent=(globalThis.window?.LidyaI18n?.t?.("İşlem hazırlanıyor…")??"İşlem hazırlanıyor…");
  try{
   const values={};
   for(const [key,input] of Object.entries(inputs)){
    if(input.type==='file'){
     values[key]=await readDealerEvidence(
      input.files?.[0]
     );
    }else if(input.type==='number'){
     values[key]=Number(input.value);
    }else{
     values[key]=input.value.trim();
    }
   }
   const data=await submit(values);
   status.textContent=data.message||'İşlem tamamlandı';
   if(data.stock!==undefined){
    panel.querySelector('.lb-stock')?.replaceChildren(
     document.createTextNode(amount(data.stock))
    );
   }
   if(data.ok){
    for(const input of Object.values(inputs)){
     if(input.type==='file')input.value='';
    }
   }
  }catch(err){
   status.textContent=err.message||'İşlem başarısız';
  }finally{
   btn.disabled=false;
  }
 };
 panel.append(f);
 return f;
}
async function openAdmin(which){
 const kind=which==='support'?'support':null;
 const panel=overlay(kind==='support'?'Bayi Temsilcisi Ata':'Lidya Bayisi / BT Atama Merkezi');
 panel.append(elt('p','','Yalnızca DA, LB veya BT yetkisi verebilir. İki rol ortak güvenli bayi stok sistemini kullanır.'));
 if(kind===null)form(panel,'Lidya Bayisi Ata', [['public_id','Profil ID']], 'Lidya Bayisi olarak ata', async v=>{
   const r=await api('/admin/assign','POST',{...v,kind:'dealer'});
   return {...r,message:'Lidya Bayisi atandı · Stok: '+amount(r.stock)};
 });
 if(kind===null||kind==='support')form(panel,'Bayi Temsilcisi Ata (BT)', [['public_id','Profil ID']], 'Bayi Temsilcisi olarak ata', async v=>{
   const r=await api('/admin/assign','POST',{...v,kind:'support'});
   return {...r,message:'BT yetkisi atandı · Stok: '+amount(r.stock)};
 });
 form(panel,'Temsilciye Stok Yükle',[['public_id','Temsilci Profil ID'],['amount','Lidya stoğu','number']], 'Stoğa yükle',async v=>{
   if(!await confirmDealerTransfer({kind:'grant',publicId:v.public_id,quantity:v.amount}))throw Error('İşlem iptal edildi');
   const r=await api('/admin/stock','POST',{...v,request_key:crypto.randomUUID()});
   return {...r,message:'Stok yüklendi: '+amount(r.stock)};
 });
}
async function openRepresentatives(){
 const panel=overlay('Bayi Temsilcileri');
 const intro=elt('p','','Aktif Bayi Temsilcilerimiz · Çevrimiçi temsilcilere özel mesaj gönderebilirsiniz.');
 const status=elt('p','lb-msg','Temsilciler yükleniyor…');
 const list=elt('div','lb-bt-list');
 const back=elt('button','lb-primary','← Stok Yönetimine Dön');back.type='button';back.onclick=openDealer;
 panel.append(intro,status,list,back);
 let busy=false;
 async function refresh(){
  if(!panel.isConnected||busy)return;
  busy=true;
  try{
   const data=await api('/representatives');
   if(!panel.isConnected)return;
   list.replaceChildren();
   const members=data.items||[];
   status.textContent=members.length?('Çevrimiçi: '+data.online_count+' / '+members.length):'Henüz atanmış Bayi Temsilcisi bulunmuyor.';
   for(const person of members){
    const row=elt('div','lb-bt-person');
    const symbol=elt('span','lb-bt-presence'+(person.online?' online':''),'●');
    const label=elt('div','lb-bt-identity');
    label.append(elt('strong','',person.nickname||'Lidya Bayisi'),
      elt('small','',person.online?'Çevrimiçi · Bayi Temsilcisi':'Çevrimdışı · Bayi Temsilcisi'));
    const btn=elt('button','lb-primary','Mesaj Gönder');btn.type='button';
    btn.disabled=!person.online;
    btn.onclick=async()=>{
      if(!window.ErisChatDM?.create){window.toast?.((globalThis.window?.LidyaI18n?.t?.("Mesajlaşma henüz yüklenmedi.")??"Mesajlaşma henüz yüklenmedi."));return;}
      btn.disabled=true;
      try{
       const conversation=await window.ErisChatDM.create(person.user_id,person.nickname);
       if(!conversation)throw Error('Sohbet açılamadı');
       panel.closest('.lb-mask')?.remove();
      }catch(err){window.toast?.(err.message||'Sohbet açılamadı');btn.disabled=false;}
    };
    row.append(symbol,label,btn);list.append(row);
   }
  }catch(err){if(panel.isConnected)status.textContent=err.message||'Temsilciler yüklenemedi';}
  finally{busy=false;}
 }
 await refresh();
 const timer=setInterval(()=>{if(!panel.isConnected){clearInterval(timer);return;}if(document.visibilityState==='visible')refresh();},30000);
}
/* BT_REFERENCE_UI_V1 */
async function btReferenceState(){return api('/reference/me');}
function btReferenceModal(title){return overlay(title);}
async function showMyBTReference(){
 const panel=btReferenceModal('BT Referans Kodum');
 const info=elt('p','lb-msg','Bilgiler alınıyor…');panel.append(info);
 try{
  const ref=await btReferenceState();info.textContent=(globalThis.window?.LidyaI18n?.t?.("Bu 16 haneli kodu LB hesaplarına verebilirsiniz.")??"Bu 16 haneli kodu LB hesaplarına verebilirsiniz.");
  const code=elt('div','lb-stock',ref.code);code.style.cssText='font-variant-numeric:tabular-nums;letter-spacing:.08em;overflow-wrap:anywhere';panel.append(code);
  const copy=elt('button','lb-primary','Referans kodunu kopyala');copy.type='button';
  copy.onclick=async()=>{try{await navigator.clipboard.writeText(ref.code);copy.textContent=(globalThis.window?.LidyaI18n?.t?.("Kod kopyalandı")??"Kod kopyalandı");}catch{copy.textContent=(globalThis.window?.LidyaI18n?.t?.("Kopyalanamadı — kodu seçerek kopyalayın")??"Kopyalanamadı — kodu seçerek kopyalayın");}};
  panel.append(copy);
  if(ref.parent_locked)panel.append(elt('p','lb-msg','Bağlandığınız referans kalıcı olarak kilitlenmiştir.'));
 }catch(e){info.textContent=e.message||'Referans bilgisi alınamadı';}
}

async function showBTTransactions(person,page=1){
 const panel=btReferenceModal('Lidya İşlem Geçmişi');
 const info=elt('p','lb-msg','İşlemler yükleniyor…');
 panel.append(info);
 try{
  const id=encodeURIComponent(person.public_id);
  const data=await api(
   '/representatives/team-history?public_id='+id+'&page='+page
  );
  const items=data.items||[];
  info.textContent=person.nickname+' · '+data.total+' işlem';
  if(!items.length){
   panel.append(elt('p','lb-msg','Henüz işlem bulunmuyor.'));
   return;
  }
  for(const tx of items){
   const card=elt('div','lb-list-item');
   card.style.cssText='padding:12px 0;border-bottom:1px solid var(--ui-line,#ad946f)';
   const date=new Date(tx.created_at).toLocaleString('tr-TR');
   const title=elt('strong','',Number(tx.amount).toLocaleString('tr-TR')+' Lidya');
   const detail=elt('small','',
    'Alıcı ID: '+tx.recipient_public_id+' · '+date
   );
   detail.style.cssText='display:block;margin:6px 0';
   const receipt=elt('button','lb-primary','Dekont Görüntüle');
   receipt.type='button';
   receipt.onclick=()=>showBTReceipt(tx.id);
   card.append(title,detail,receipt);
   panel.append(card);
  }
  const nav=elt('div');
  nav.style.cssText='display:flex;gap:8px;margin-top:12px';
  if(page>1){
   const prev=elt('button','lb-primary','Önceki');
   prev.onclick=()=>showBTTransactions(person,page-1);
   nav.append(prev);
  }
  if(page<data.total_pages){
   const next=elt('button','lb-primary','Sonraki');
   next.onclick=()=>showBTTransactions(person,page+1);
   nav.append(next);
  }
  panel.append(nav);
 }catch(e){
  info.textContent=e.message||'İşlem geçmişi alınamadı';
 }
}


async function openBTUploadedEvidence(id){
 const bearer=token();
 if(!bearer)throw Error('Oturum açılmalı');
 const url=base+'/v1/dealers/transfers/'+
  encodeURIComponent(id)+'/evidence';
 const response=await fetch(url,{
  headers:{Authorization:'Bearer '+bearer},
  cache:'no-store'
 });
 if(bearer!==token())throw Error('Oturum değişti');
 if(!response.ok){
  const error=await response.json().catch(()=>({}));
  throw Error(error.detail||'Dekont açılamadı');
 }
 const blob=await response.blob();
 const type=blob.type;
 if(!['image/jpeg','image/png','image/webp',
       'application/pdf'].includes(type)){
  throw Error('Desteklenmeyen dosya türü');
 }
 const objectUrl=URL.createObjectURL(blob);
 const link=document.createElement('a');
 link.href=objectUrl;
 link.download='LidyaChat-Dekont-'+id+
  (type==='application/pdf'?'.pdf':
   type==='image/png'?'.png':
   type==='image/webp'?'.webp':'.jpg');
 document.body.append(link);
 link.click();
 link.remove();
 setTimeout(()=>URL.revokeObjectURL(objectUrl),60000);
}

async function showBTReceipt(id){
 const panel=btReferenceModal('Lidya Aktarım Dekontu');
 const info=elt('p','lb-msg','Dekont yükleniyor…');
 panel.append(info);
 try{
  const data=await api(
   '/transfers/'+encodeURIComponent(id)+'/receipt'
  );
  const r=data.receipt;
  info.textContent=(globalThis.window?.LidyaI18n?.t?.("İşlem başarıyla tamamlandı")??"İşlem başarıyla tamamlandı");
  const fields=[
   ['İşlem No',r.transaction_id],
   ['Gönderen ID',r.sender_public_id],
   ['Alıcı ID',r.recipient_public_id],
   ['Lidya Miktarı',Number(r.amount).toLocaleString('tr-TR')],
   ['Tarih',new Date(r.created_at).toLocaleString('tr-TR')],
   ['Durum',r.status==='completed'?'Tamamlandı':r.status]
  ];
  const fileButton=elt(
   'button','lb-primary','📎 Yüklenen Dekontu Aç'
  );
  fileButton.type='button';
  fileButton.onclick=async()=>{
   fileButton.disabled=true;
   try{
    await openBTUploadedEvidence(id);
   }catch(err){
    info.textContent=err.message||'Dekont açılamadı';
   }finally{
    fileButton.disabled=false;
   }
  };
  panel.append(fileButton);
  for(const [label,value] of fields){
   const line=elt('div','lb-list-item');
   line.style.cssText='padding:9px 0;border-bottom:1px solid var(--ui-line,#ad946f)';
   line.append(
    elt('strong','',label+': '),
    elt('span','',String(value??'—'))
   );
   panel.append(line);
  }
 }catch(e){
  info.textContent=e.message||'Dekont alınamadı';
 }
}

async function showBTTeam(){
 const panel=btReferenceModal('Lidya Temsilcilerim');
 const info=elt('p','lb-msg','Liste yükleniyor…');panel.append(info);
 try{
  const data=await api('/reference/team?limit=500');const people=data.items||[];
  info.textContent=people.length?people.length+' bağlı Lidya Bayisi':'Henüz size bağlı Lidya Bayisi yok.';
  for(const person of people){
   const item=elt('div','lb-list-item');item.style.cssText='padding:10px 0;border-bottom:1px solid var(--ui-line,#ad946f)';
   const name=elt('strong','',person.nickname||'Lidya Bayisi');
   const detail=elt('small','',String(person.public_id||'')+' · '+(person.activated_at?new Date(person.activated_at).toLocaleDateString('tr-TR'):'—'));
   detail.style.cssText='display:block;margin-top:4px';
   const historyBtn=elt('button','lb-primary','İşlemleri Gör');
   historyBtn.type='button';
   historyBtn.style.cssText='margin-top:8px;width:100%';
   historyBtn.onclick=()=>showBTTransactions(person);
   item.append(name,detail,historyBtn);panel.append(item);
  }
 }catch(e){info.textContent=e.message||'Liste alınamadı';}
}
async function showBTActivation(onActivated){
 const panel=btReferenceModal('LB Referans Kodu Gir');
 const note=elt('p','lb-msg','Aktif bir BT’nin 16 haneli referans kodunu girin. Onaydan sonra bu bağlantı bir daha değiştirilemez.');panel.append(note);
 const label=elt('label','','16 haneli referans kodu');
 const input=elt('input');input.type='text';input.inputMode='numeric';input.autocomplete='off';input.maxLength=16;input.placeholder='0000000000000000';
 label.append(input);panel.append(label);
 const submit=elt('button','lb-primary','Kodu onayla ve sistemi aktifleştir');submit.type='button';panel.append(submit);
 submit.onclick=async()=>{
  const code=input.value.trim();if(!/^\d{16}$/.test(code)){note.textContent=(globalThis.window?.LidyaI18n?.t?.("Tam 16 rakam girmeniz gerekiyor.")??"Tam 16 rakam girmeniz gerekiyor.");return;}
  if(!window.confirm('Bu referans koduyla aktivasyon KALICIDIR. Başka bir koda geçemezsiniz. Onaylıyor musunuz?'))return;
  submit.disabled=true;
  try{await api('/reference/activate','POST',{code});note.textContent=(globalThis.window?.LidyaI18n?.t?.("Referans bağlantınız kalıcı olarak kaydedildi. Sisteminiz aktif.")??"Referans bağlantınız kalıcı olarak kaydedildi. Sisteminiz aktif.");input.disabled=true;submit.remove();onActivated?.();}
  catch(e){note.textContent=e.message||'Aktivasyon yapılamadı';submit.disabled=false;}
 };
}
async function mountLBReferencePanel(panel,balance){
 const wrap=elt('div','lb-reference-activation');
 wrap.style.cssText='display:grid;gap:8px;margin:12px 0 16px;width:100%;';
 const status=elt('p','lb-msg','Referans durumu kontrol ediliyor…');
 const button=elt('button','lb-primary','🔑 Referans Kodu Gir');
 button.type='button';
 button.style.cssText='width:100%;box-sizing:border-box;padding:12px;';
 wrap.append(status,button);
 balance.insertAdjacentElement('afterend',wrap);

 const refresh=async()=>{
  try{
   const ref=await btReferenceState();
   status.textContent=ref.active
    ?'Referans aktivasyonunuz tamamlandı. Bayi sisteminiz aktif.'
    :'Bayi sistemini aktifleştirmek için BT referans kodunu girin.';
   button.hidden=!!ref.active;
   button.disabled=false;
  }catch(e){
   status.textContent=e.message||'Referans bilgisi alınamadı';
   button.disabled=true;
  }
 };
 button.onclick=()=>showBTActivation(refresh);
 await refresh();
}
async function mountBTReferencePanel(panel,balance){
 const tools=elt('div','lb-bt-reference-tools');
 tools.style.cssText='display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;width:100%;margin:12px 0 16px;';

 const codeBtn=elt('button','lb-primary','🔐 Referans Kodum');
 codeBtn.type='button';
 codeBtn.style.cssText='width:100%;min-width:0;box-sizing:border-box;white-space:normal;overflow-wrap:break-word;padding:12px 6px;font-size:13px;line-height:1.3;';
 codeBtn.onclick=showMyBTReference;

 const teamBtn=elt('button','lb-primary','👥 Lidya Temsilcilerim');
 teamBtn.type='button';
 teamBtn.style.cssText='width:100%;min-width:0;box-sizing:border-box;white-space:normal;overflow-wrap:break-word;padding:12px 6px;font-size:13px;line-height:1.3;';
 teamBtn.onclick=showBTTeam;

 tools.append(codeBtn,teamBtn);
 balance.insertAdjacentElement('afterend',tools);
}

// REFERRAL_DEALER_UI_V15

const refT15=key=>window.LidyaI18n?.t?.(key)??key;

function refLabel15(tag,cls,key){

 const node=elt(tag,cls);

 if(window.LidyaI18n?.bindText){
  window.LidyaI18n.bindText(node,key);
 }else{
  node.textContent=refT15(key);
 }

 return node;
}

function refError15(error){

 const message=error?.message||
  'İşlem tamamlanamadı.';

 return window.LidyaI18n?.displayError?.(
  message
 )??message;
}


const refDate15=value=>value?
 new Date(value).toLocaleString(
  window.LidyaI18n?.language()==='az'?
   'az-AZ':'tr-TR',
  {timeZone:'Europe/Istanbul'}
 ):'—';

function refButton15(parent,label,icon,action){

 const b=elt('button','lb-primary lb-referral-button-v15');

 b.type='button';
 b.style.cssText=
  'display:flex;align-items:center;justify-content:space-between;'+
  'gap:8px;width:100%;box-sizing:border-box;'+
  'min-height:44px;margin:4px 0;white-space:normal';

 const symbol=elt('span','',icon);
 symbol.setAttribute('aria-hidden','true');

 b.append(
  refLabel15('span','',label),
  symbol
 );

 b.onclick=async()=>{

  if(b.disabled)return;

  b.disabled=true;

  try{
   await action();
  }catch(error){

   if(b.isConnected){
    const status=elt(
     'p','lb-msg',
     refError15(error)
    );

    status.setAttribute('role','alert');

    b.after(status);
   }

  }finally{
   b.disabled=false;
  }

 };

 parent.append(b);

 return b;
}


function refGuard15(panel,session){

 if(!panel.isConnected)return false;

 if(!session||session!==token()){
  panel.closest('.lb-mask')?.remove();
  return false;
 }

 return true;
}


async function refApi15(path,session){

 if(!session||session!==token()){
  throw Error(refT15('Oturum değişti.'));
 }

 const response=await fetch(
  base+'/v1/referrals/assigned/me'+path,
  {
   method:'GET',
   cache:'no-store',
   headers:{
    Authorization:'Bearer '+session
   }
  }
 );

 const data=await response.json().catch(()=>({}));

 if(session!==token()){
  throw Error(refT15('Oturum değişti.'));
 }

 if(!response.ok){
  throw Error(
   typeof data.detail==='string'?
    data.detail:
    refT15('Referans bilgileri alınamadı.')
  );
 }

 return data;
}


function refCard15(parent){

 const card=elt('section','lb-referral-card-v15');

 card.style.cssText=
  'border:1px solid var(--ui-line,#ac894d);'+
  'background:var(--ui-raised,#f8e8c7);'+
  'border-radius:14px;padding:12px;margin:8px 0;'+
  'overflow-wrap:anywhere;box-sizing:border-box;'+
  'min-width:0';

 parent.append(card);

 return card;
}


function refState15(row){

 const states={
  active:'Aktif',
  exhausted:'Kullanım sınırı doldu',
  cancelled:'Pasif / iptal edildi',
  historical:'Geçmiş atama'
 };

 return refT15(states[row.state]||'Pasif');
}


function refCounters15(parent,counts){

 const grid=elt('div','lb-referral-counters-v15');

 grid.style.cssText=
  'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));'+
  'gap:8px;margin:10px 0';

 for(const [label,key] of [
  ['Toplam kullanım','total'],
  ['Bugün','today'],
  ['Bu hafta','week'],
  ['Bu ay','month']
 ]){

  const item=elt('div','');

  item.style.cssText=
   'padding:9px;border:1px solid var(--ui-line,#ac894d);'+
   'border-radius:10px;text-align:center;min-width:0';

  const title=refLabel15('small','',label);

  const value=elt(
   'strong','',
   String(Number(counts?.[key]||0))
  );

  value.style.cssText=
   'display:block;font-size:23px;'+
   'color:var(--ui-gold,#996820)';

  item.append(title,value);

  grid.append(item);
 }

 parent.append(grid);
}


async function showAssignedReferralsV15(){

 const session=token();

 const panel=overlay(
  refT15('Özel Referans Kodlarım')
 );

 refTrack15(panel,session);

 refButton15(
  panel,'Stok Yönetimine Dön','←',
  openDealer
 );

 const status=elt(
  'p','lb-msg',
  refT15('Referans bilgileri yükleniyor…')
 );

 status.setAttribute('role','status');

 panel.append(status);

 const list=elt('div','lb-referral-list-v15');

 panel.append(list);

 let before=null;
 let busy=false;

 function paint(row){

  const card=refCard15(list);

  const code=elt(
   'strong','lb-stock',row.code
  );

  code.style.cssText=
   'display:block;font-size:21px;'+
   'white-space:pre-wrap;overflow-wrap:anywhere';

  card.append(
   code,
   elt('p','lb-msg',refState15(row))
  );

  if(row.assigned&&row.active){

   refButton15(
    card,'Kodu kopyala','⧉',
    async()=>{

     if(!refGuard15(panel,session))return;

     if(!navigator.clipboard?.writeText){
      throw Error(
       refT15('Kod seçilerek kopyalanabilir.')
      );
     }

     await navigator.clipboard.writeText(row.code);

     if(refGuard15(panel,session)){
      status.textContent=refT15('Kod kopyalandı');
     }

    }
   );

  }

  refCounters15(card,row.counts);

  refButton15(
   card,'Kullanım geçmişi','›',
   ()=>{

    if(!refGuard15(panel,session))return;

    return showReferralUsesV15(row,session);

   }
  );

 }

 const more=refButton15(
  panel,'Daha fazla kod','↓',
  ()=>load(false)
 );

 more.hidden=true;
 more.style.display='none';

 refButton15(
  panel,'Yenile','↻',
  ()=>load(true)
 );

 async function load(reset){

  if(busy||!refGuard15(panel,session))return;

  busy=true;

  if(reset){

   before=null;
   list.replaceChildren();

   more.hidden=true;
   more.style.display='none';

  }

  status.textContent=
   refT15('Referans bilgileri yükleniyor…');

  try{

   const params=new URLSearchParams({limit:'30'});

   if(before!==null){
    params.set('before',String(before));
   }

   const data=await refApi15(
    '?'+params.toString(),session
   );

   if(!refGuard15(panel,session))return;

   for(const row of data.items||[])paint(row);

   before=data.next_before??null;

   more.hidden=before===null;
   more.style.display=before===null?'none':'flex';

   status.textContent=list.children.length?
    '':
    refT15('Henüz özel referans kodunuz tanımlanmadı.');

  }catch(error){

   if(refGuard15(panel,session)){
    status.textContent=refError15(error);
   }

  }finally{
   busy=false;
  }

 }

 await load(true);
}


async function showReferralUsesV15(row,session){

 if(!session||session!==token())return;

 const panel=overlay(
  refT15('Referans Kullanım Geçmişi')
 );

 refTrack15(panel,session);

 refButton15(
  panel,'Kodlarıma dön','←',
  showAssignedReferralsV15
 );

 const heading=refCard15(panel);

 heading.append(
  elt('strong','lb-stock',row.code)
 );

 refCounters15(heading,row.counts);

 const filters=refCard15(panel);

 const search=elt('input','');

 search.type='search';
 search.maxLength=100;
 search.autocomplete='off';

 search.placeholder=refT15(
  'Kullanıcı adı veya ID ara'
 );

 search.setAttribute(
  'aria-label',search.placeholder
 );

 if(window.LidyaI18n?.bindText){

  window.LidyaI18n.bindText(
   search,'Kullanıcı adı veya ID ara',
   [],'placeholder'
  );

  window.LidyaI18n.bindText(
   search,'Kullanıcı adı veya ID ara',
   [],'aria-label'
  );

 }


 const period=elt('select','');

 period.setAttribute(
  'aria-label',refT15('Kullanım dönemi')
 );

 period.style.cssText=
  'width:100%;min-height:44px;margin:8px 0;'+
  'border:1px solid var(--ui-line,#ac894d);'+
  'border-radius:10px;padding:8px;'+
  'background:var(--ui-raised,#fff);'+
  'color:var(--ui-ink,#302314)';

 for(const [value,label] of [
  ['all','Tümü'],
  ['today','Bugün'],
  ['week','Haftalık'],
  ['month','Aylık']
 ]){

  const option=refLabel15('option','',label);

  option.value=value;

  period.append(option);
 }

 filters.append(search,period);

 const status=elt('p','lb-msg','');

 status.setAttribute('role','status');

 const list=elt('div','lb-referral-uses-v15');

 panel.append(status,list);

 let before=null;
 let revision=0;
 let busy=false;
 let query={
  q:'',
  period:'all'
 };

 function paint(person){

  const item=refCard15(list);

  item.append(
   elt('strong','',person.nickname||'—'),
   elt(
    'p','',
    refT15('Profil ID')+': '+person.public_id
   ),
   elt(
    'small','',
    refT15('Kullanım tarihi')+': '+
    refDate15(person.used_at)
   )
  );

 }

 const more=refButton15(
  panel,'Daha eski kullanımlar','↓',
  ()=>load(false)
 );

 more.hidden=true;
 more.style.display='none';

 async function load(reset){

  if(!refGuard15(panel,session))return;

  if(busy&&!reset)return;

  if(reset){

   revision++;
   before=null;
   list.replaceChildren();

   more.hidden=true;
   more.style.display='none';

   query={
    q:search.value.trim(),
    period:period.value
   };

  }

  const current=revision;

  busy=true;

  status.textContent=
   refT15('Kullanım geçmişi yükleniyor…');

  try{

   const params=new URLSearchParams({
    ...query,
    limit:'30'
   });

   if(before!==null){
    params.set('before',String(before));
   }

   const data=await refApi15(
    '/'+encodeURIComponent(row.id)+
    '/uses?'+params.toString(),
    session
   );

   if(
    !refGuard15(panel,session)||
    current!==revision
   )return;

   for(const person of data.items||[]){
    paint(person);
   }

   before=data.next_before??null;

   more.hidden=before===null;
   more.style.display=before===null?'none':'flex';

   status.textContent=list.children.length?
    '':
    refT15('Henüz kullanım kaydı yok.');

  }catch(error){

   if(
    refGuard15(panel,session)&&
    current===revision
   ){
    status.textContent=refError15(error);
   }

  }finally{

   if(current===revision)busy=false;

  }

 }

 refButton15(
  filters,'Ara / Yenile','⌕',
  ()=>load(true)
 );

 period.onchange=()=>load(true);

 search.onkeydown=e=>{

  if(e.key==='Enter'){

   e.preventDefault();

   load(true);

  }

 };

 await load(true);
}


// REFERRAL_STOCK_SUMMARY_V15

let refTrackedPanel15=null;

function refTrack15(panel,session){

 refTrackedPanel15={panel,session};

}

function refSessionCheck15(){

 const current=refTrackedPanel15;

 if(!current)return;

 if(!refGuard15(
  current.panel,current.session
 ))refTrackedPanel15=null;

}

window.addEventListener(
 'erischat:auth',refSessionCheck15
);

window.addEventListener(
 'storage',refSessionCheck15
);

async function mountAssignedReferralV15(panel){

 const session=token();

 if(!refGuard15(panel,session))return;

 refTrack15(panel,session);

 const wrap=elt(
  'section','lb-assigned-referral-v15'
 );

 wrap.style.cssText='margin:8px 0 16px';

 refButton15(
  wrap,'Özel Referans Kodlarım','🎟',
  ()=>{

   if(!refGuard15(panel,session))return;

   return showAssignedReferralsV15();

  }
 );

 const status=refLabel15(
  'p','lb-msg',
  'Referans bilgileri yükleniyor…'
 );

 status.setAttribute('role','status');

 const list=elt(
  'div','lb-referral-stock-summary-v15'
 );

 wrap.append(status,list);
 panel.append(wrap);

 try{

  const data=await refApi15(
   '?limit=5',session
  );

  if(!refGuard15(panel,session))return;

  const rows=data.items||[];

  if(!rows.length){

   status.replaceWith(refLabel15(
    'p','lb-msg',
    'Henüz özel referans kodunuz tanımlanmadı.'
   ));

   return;

  }

  status.remove();

  for(const row of rows){

   const card=refCard15(list);

   const code=elt(
    'strong','lb-stock',row.code
   );

   code.style.cssText=
    'display:block;font-size:19px;'+
    'white-space:pre-wrap;overflow-wrap:anywhere';

   card.append(
    code,
    elt('p','lb-msg',refState15(row))
   );

   refCounters15(card,row.counts);

   refButton15(
    card,'Kullanım geçmişi','›',
    ()=>{

     if(!refGuard15(panel,session))return;

     return showReferralUsesV15(
      row,session
     );

    }
   );

  }

 }catch(error){

  if(refGuard15(panel,session)){

   status.replaceWith(
    elt('p','lb-msg',refError15(error))
   );

  }

 }

}


async function openDealer(){const panel=overlay('Temsilci Sistemi'),summary=elt('p','','Stok yükleniyor…'),balance=elt('div','lb-stock','—');panel.append(summary,balance);try{const me=await api('/me');panel.querySelector('h2').textContent=roleTitle(me.kind)+' · Stok Yönetimi';summary.textContent=(globalThis.window?.LidyaI18n?.t?.("Yalnızca bayi stoğu · Kişisel Lidya bakiyenden bağımsız")??"Yalnızca bayi stoğu · Kişisel Lidya bakiyenden bağımsız");balance.textContent=amount(me.stock);if(me.kind==='support')mountBTReferencePanel(panel,balance).catch(console.error);if(me.kind==='dealer')mountLBReferencePanel(panel,balance).catch(console.error)
;if(me.kind==='dealer'||me.kind==='support')mountAssignedReferralV15(panel)
}catch(e){summary.textContent=e.message;return;}form(panel,'Kullanıcıya Lidya gönder',[['recipient_public_id','Alıcının profil ID’si'],['amount','Gönderilecek Lidya','number'],['evidence','Zorunlu Dekont (JPG, PNG, WEBP, PDF)','file']], 'Stoktan aktar',async v=>{if(!await confirmDealerTransfer({kind:'transfer',publicId:v.recipient_public_id,quantity:v.amount}))throw Error('İşlem iptal edildi');const r=await api('/transfer','POST',{...v,request_key:crypto.randomUUID()});return {...r,message:'Aktarıldı · İşlem '+r.transfer_id}});const historyButton=elt('button','lb-primary','📋 İşlem geçmişi');historyButton.type='button';historyButton.onclick=()=>window.LidyaDealerHistoryV10?.open({admin:false});panel.append(historyButton);
 const repsButton=elt('button','lb-primary lb-bt-open','🎧 Bayi Temsilcileri');
 repsButton.type='button';repsButton.onclick=openRepresentatives;
 panel.append(repsButton);
}
async function openRevoke(){
 const panel=overlay('Bayi / Temsilci Yetkisini Kaldır');
 panel.append(elt('p','','Bu işlem LB, Coin ve BT erişimini kapatır. Stok ve finansal kayıtlar denetim için saklanır.'));
 form(panel,'Yetki Kaldırma',[['public_id','Kullanıcı profil ID'],['confirm_public_id','Aynı profil ID ile onayla']],
  'Yetkiyi kaldır',async v=>{
   if(v.public_id!==v.confirm_public_id)throw Error('Profil ID alanları eşleşmiyor');
   if(!window.confirm('Bu hesabın tüm bayi/temsilci yetkileri kaldırılacak. Emin misiniz?'))throw Error('İptal edildi');
   const r=await api('/admin/revoke','POST',v);
   cache.clear();boot();return {...r,message:'Yetkiler kaldırıldı. Stok ve işlem geçmişi saklandı.'};
  });
}
async function openAdminLookup(){
 const panel=overlay('Lidya Bayisi Ara');
 panel.append(elt('p','','DA yönetimi · Bayi ID sorgulama, kalan stok ve işlem geçmişi. Kişisel Lidya bakiyesi bu ekranda gösterilmez.'));
 const f=elt('form'),label=elt('label','','Bayi profil ID'),id=elt('input');
 id.required=true;id.maxLength=64;id.placeholder=(globalThis.window?.LidyaI18n?.t?.("Bayi profil ID")??"Bayi profil ID");id.autocomplete='off';
 label.append(id);const submit=elt('button','lb-primary','Bayi sorgula');submit.type='submit';
 const revokeButton=elt('button','lb-primary','Yetki Al');
 revokeButton.type='button';
 revokeButton.disabled=true;
 revokeButton.style.cssText='margin-left:8px;';
 f.append(label,submit,revokeButton);panel.append(f);
 let selectedId='';

 revokeButton.onclick=async()=>{
  if(!selectedId)return;

  const target=selectedId;
  const typed=window.prompt(
   'Tüm bayi/temsilci yetkileri kaldırılacak.\nOnay için profil ID yazın:',
   ''
  );

  if(typed===null)return;
  if(typed.trim()!==target){
   window.alert((globalThis.window?.LidyaI18n?.t?.("Profil ID eşleşmiyor. İşlem iptal edildi.")??"Profil ID eşleşmiyor. İşlem iptal edildi."));
   return;
  }

  if(!window.confirm(
   'Bu hesabın BT/LB yetkisi ve yetkiye bağlı erişimleri kaldırılacak. '+
   'Finansal kayıtlar ve kalan stok korunacak. Devam edilsin mi?'
  ))return;

  revokeButton.disabled=true;
  submit.disabled=true;

  try{
   await api('/admin/revoke','POST',{
    public_id:target,
    confirm_public_id:target
   });
   selectedId='';
   cache.clear();
   boot();
   status.textContent=(globalThis.window?.LidyaI18n?.t?.("Yetkiler başarıyla kaldırıldı.")??"Yetkiler başarıyla kaldırıldı.");
   result.replaceChildren();
  }catch(e){
   status.textContent=e.message||'Yetki kaldırılamadı.';
   revokeButton.disabled=false;
  }finally{
   submit.disabled=false;
  }
 };
 const result=elt('section','lb-admin-result'),status=elt('p','lb-msg');status.setAttribute('role','status');panel.append(status,result);
 async function lookup(publicId){
   submit.disabled=true;selectedId='';revokeButton.disabled=true;status.textContent=(globalThis.window?.LidyaI18n?.t?.("Bayi aranıyor…")??"Bayi aranıyor…");result.replaceChildren();
   try{
     const d=await api('/admin/lookup?public_id='+encodeURIComponent(publicId));
     status.textContent=(globalThis.window?.LidyaI18n?.t?.("Bayi kaydı bulundu")??"Bayi kaydı bulundu");
     selectedId=d.public_id;
     revokeButton.disabled=!d.active;
     const title=elt('h3','',d.nickname+' · '+d.public_id);
     const flag=elt('p','',d.active?'LB · Aktif Bayi':'LB · Pasif Bayi');
     const label=elt('p','','Kalan bayi stoğu (kişisel Lidya değil)');
     const stock=elt('div','lb-stock',amount(d.stock));
     const totals=elt('p','','Toplam tahsis: '+amount(d.total_granted)+' · Gönderilen: '+amount(d.total_sent));
     result.append(title,flag,label,stock,totals);
      const historyButton=elt('button','lb-primary','📋 Tüm işlem geçmişini görüntüle');
      historyButton.type='button';historyButton.onclick=()=>window.LidyaDealerHistoryV10?.open({admin:true,publicId:d.public_id});
      result.append(historyButton);

     const representativeSection=elt('section','lb-admin-representatives');
     representativeSection.style.cssText='margin-top:15px;padding:12px;border:1px solid var(--ui-line,#ad946f);border-radius:12px';
     representativeSection.append(
      elt('h3','','Kayıtlı Bayi Temsilcileri')
     );
     const repStatus=elt('p','lb-msg','Temsilci bilgileri yükleniyor…');
     representativeSection.append(repStatus);
     result.append(representativeSection);
     try{
      const reps=await api(
       '/admin/registered-representatives'
      );
      const people=reps.items||[];
      repStatus.textContent=people.length
       ?people.length+' kayıtlı temsilci'
       :'Henüz kayıtlı bayi temsilcisi bulunmuyor.';
      for(const rep of people){
       const item=elt('div','lb-list-item');
       item.style.cssText='padding:10px 0;border-bottom:1px solid var(--ui-line,#ad946f)';
       const name=elt('strong','',rep.nickname||'Bayi Temsilcisi');
       const detail=elt('small','',
        'Profil ID: '+rep.public_id+
        ' · '+(rep.online?'Çevrimiçi':rep.active?'Çevrimdışı':'Pasif')
       );
       detail.style.cssText='display:block;margin-top:5px';
       item.append(name,detail);
       representativeSection.append(item);
      }
     }catch(repError){
      repStatus.textContent=repError.message||
       'Temsilci bilgileri alınamadı';
     }

    }catch(e){status.textContent=e.message||'Bayi bulunamadı'}
   finally{submit.disabled=false;}
 }
 f.onsubmit=e=>{e.preventDefault();if(id.value.trim())lookup(id.value.trim())};
 const auditButton=elt('button','lb-primary','♛ Bayi Denetim Merkezi');auditButton.type='button';auditButton.onclick=()=>{if(typeof window.LidyaDealerAuditV9?.open==='function')window.LidyaDealerAuditV9.open();else window.toast?.((globalThis.window?.LidyaI18n?.t?.("Denetim merkezi yüklenemedi. Sayfayı yenileyin.")??"Denetim merkezi yüklenemedi. Sayfayı yenileyin."))};panel.append(auditButton);
 const listButton=elt('button','','Kayıtlı bayileri listele');listButton.type='button';
 const list=elt('div','lb-admin-list');panel.append(listButton,list);
 listButton.onclick=async()=>{listButton.disabled=true;list.textContent=(globalThis.window?.LidyaI18n?.t?.("Liste yükleniyor…")??"Liste yükleniyor…");
  try{const d=await api('/admin/list?limit=100');list.replaceChildren();
   if(!d.items.length)list.textContent=(globalThis.window?.LidyaI18n?.t?.("Henüz bayi kaydı yok")??"Henüz bayi kaydı yok");
   for(const item of d.items){const b=elt('button','lb-list-item',item.public_id+' · '+(item.kind==='support'?'BT':item.kind==='dealer'?'LB':'Diğer')+' · '+item.nickname+' · '+(item.active?'Aktif':'Pasif')+' · '+amount(item.stock));b.type='button';b.onclick=()=>{id.value=item.public_id;lookup(item.public_id)};list.append(b)}
  }catch(e){list.textContent=e.message||'Liste alınamadı'}finally{listButton.disabled=false;}};
}
window.LidyaDealer={openAdmin,openDealer,openAdminLookup,openRevoke,openRepresentatives};
// Dealer button is mounted outside the admin mount because admin-live owns its contents.
let lastToken='',checkSerial=0;
function updateMyProfile(kind){
  const card=document.querySelector('#profile .profile.card.profile');
  if(!card)return;
  card.classList.remove('lbr-v2-coin','lbr-v2-support','lbr-v3-dealer','lbr-v3-support');
  document.documentElement.classList.toggle('lb-v4-cosmetic-locked',kind==='dealer'||kind==='support');
  if(kind==='dealer')card.classList.add('lbr-v3-dealer');
  if(kind==='support')card.classList.add('lbr-v3-support');
  const name=card.querySelector('.name');
  if(!name)return;
  let label=name.querySelector('[data-lbr-role-title]');
  if(!kind){label?.remove();return;}
  if(!label){label=elt('small','lbr-v2-title');label.setAttribute('data-lbr-role-title','');name.append(label);}
  label.textContent=roleTitle(kind);
}

async function boot(){
 const access=token(),mount=document.getElementById('adminMenuMount');
 if(!mount||!access){document.getElementById('lidya-dealer-menu')?.remove();updateMyProfile(null);return;}
 const serial=++checkSerial;
 try{
  const me=await api('/me');if(serial!==checkSerial||access!==token())return;
  let btn=document.getElementById('lidya-dealer-menu');
  if(!btn){btn=elt('button','homeMenuItem lidya-dealer-card');btn.id='lidya-dealer-menu';btn.type='button';btn.onclick=openDealer;mount.insertAdjacentElement('afterend',btn);}
  btn.classList.add('lbv4-card','lbv3-premium-card');btn.replaceChildren();
  const badge=elt('span','lbv4-mark'),img=elt('img');img.src=premiumAsset;img.alt='';badge.append(img);
  const copy=elt('span','lbv4-copy');copy.append(elt('strong','','Bayi Temsilcisi'),elt('small','','Stok ve kullanıcıya Lidya aktarımı'));
  btn.append(badge,copy,elt('span','lbv4-arrow','›'));
  btn.setAttribute('aria-label','Bayi Temsilcisi: stok ve Lidya aktarımı');btn.hidden=!me.dealer;
  updateMyProfile(me.kind);
  if(me.kind==='support'&&document.visibilityState==='visible'){
    api('/representatives/heartbeat','POST').catch(()=>{});
  }
 }catch{if(serial===checkSerial){document.getElementById('lidya-dealer-menu')?.remove();updateMyProfile(null);}}
}
function sync(){refSessionCheck15();const v=token();if(v!==lastToken){lastToken=v;boot();}}
window.addEventListener('erischat:auth',()=>{lastToken=token();boot()});window.addEventListener('pageshow',boot);window.addEventListener('online',boot);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')boot()});setInterval(()=>{if(document.visibilityState==='visible'&&token())boot()},20000);if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();setInterval(sync,5000);
// Public LB badge, independent of the SA/UA/FA/DA staff-identity rendering.
const cache=new Map();let pending=false;
async function badgeScan(){
 if(pending||!token())return;
 const nodes=[...document.querySelectorAll('[data-eris-role-user]')];
 const ids=[...new Set(nodes.map(n=>n.dataset.erisRoleUser).filter(Boolean))].slice(0,100);
 if(!ids.length)return;
 const unknown=ids.filter(id=>!cache.has(id)||cache.get(id).time<Date.now()-30000);
 if(unknown.length){pending=true;try{
   const r=await api('/badges?ids='+encodeURIComponent(unknown.join(',')));
   const dealers=new Set(r.dealers||[]);
   for(const id of unknown)cache.set(id,{kind:dealers.has(id)?(r.roles?.[id]||'dealer'):null,time:Date.now()});
 }catch{}finally{pending=false;}}
 for(const node of nodes){
   const kind=cache.get(node.dataset.erisRoleUser)?.kind;
   let badge=node.querySelector(':scope > .lb-dealer-badge');
   if(!kind){badge?.remove();continue;}
   if(!badge){badge=elt('span','lb-dealer-badge');node.prepend(badge);}
   const img=badge.querySelector('img')||elt('img');const inTop=!!node.closest('#profile .profile.card.profile .name');const asset=inTop?roleAsset(kind):badgeAsset;if(img.src!==asset)img.src=asset;
   img.alt=kind==='support'?'BT':'LB';
   img.onerror=()=>{badge.textContent=kind==='support'?'BT':'LB';};
   if(!img.isConnected)badge.replaceChildren(img);
   badge.title=roleTitle(kind);
 }
}
setInterval(badgeScan,4000);window.addEventListener('erischat:auth',()=>{cache.clear();updateMyProfile(null);badgeScan()});
})();
