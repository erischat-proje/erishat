(() => {
'use strict';
const base=(window.ERISCHAT_API_BASE||window.ERIS_API||localStorage.getItem('erischat.apiBase')||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'').replace(/\/v1$/,'')+'/v1/payment-assistance';
const token=()=>localStorage.getItem('erischat.accessToken.v1')||localStorage.getItem('erischat_access_token')||localStorage.getItem('token')||'';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>Number(n||0).toLocaleString('tr-TR');
const stamp=s=>s?new Date(s.endsWith('Z')||/[+-]\d\d:\d\d$/.test(s)?s:s+'Z').toLocaleString('tr-TR',{timeZone:'Europe/Istanbul',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
const key=()=>crypto.randomUUID();
const eventNames={requested:'Ödeme isteği oluşturuldu',accepted:'DA isteği üstlendi',ready:'Bağlantı penceresi kapatıldı',chat_opened:'Görüşme başladı',message_sent:'Mesaj / fotoğraf gönderildi',credited:'Lidya yüklemesi yapıldı',approved:'İşlem onaylandı',closed:'Görüşme iki taraftan kapatıldı',rejection_started:'Ret beyanı başlatıldı',rejected:'İşlem reddedildi',released:'İstek kuyruğa bırakıldı',recovered:'İstek başka DA tarafından devralındı',cancelled:'Kullanıcı isteği iptal etti',record_viewed:'Denetim kaydı görüntülendi'};
const names={pending:'DA kabulü bekleniyor',connecting:'Bağlantı onayları bekleniyor',chat:'Görüşme açık',rejecting:'Ret beyanı hazırlanıyor',finishing:'İşlem tamamlanıyor',approved:'Tamamlandı',rejected:'Reddedildi',cancelled:'İptal edildi'};
let account='',snapshot={is_da:false,own:[],assigned:[],unread:{},pending_count:0},busy=false,timer,lastPresence=0,overflow='',stack=[],notices=new Set(),previous=new Map(),drafts=new Map();
const live=c=>c.el.isConnected&&c.account===token();
async function api(path,method='GET',body){const t=token(),controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),body?.photo?45000:15000);try{const r=await fetch(base+path,{method,cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json',Authorization:'Bearer '+t},signal:controller.signal,...(body!==undefined?{body:JSON.stringify(body)}:{})});if(t!==token())throw Error('Hesap değişti.');const d=await r.json().catch(()=>({}));if(!r.ok){const e=Error(typeof d.detail==='string'?d.detail:Array.isArray(d.detail)?d.detail.map(x=>x.msg).join(' · '):d.detail?.message||'İşlem tamamlanamadı.');e.status=r.status;e.requestId=d.detail?.request_id;throw e}return d}catch(e){if(e instanceof TypeError)throw Error('Fotoğraf veya mesaj sunucuya iletilemedi. Bağlantınızı kontrol edip tekrar Gönder’e basın; seçiminiz korunuyor.');throw e}finally{clearTimeout(timeout)}}
function reset(){account=token();snapshot={is_da:false,own:[],assigned:[],unread:{},pending_count:0};previous.clear();notices.clear();drafts.clear();lastPresence=0;while(stack.length)close(stack[0]);document.querySelector('#paymentInboxMount')?.remove();document.querySelectorAll('.pa-toast,.pa-payment-alert').forEach(e=>e.remove());queueSeen=null;busy=false}
function close(c){const i=stack.indexOf(c);if(i<0)return;for(const view of stack.splice(i)){view.urls.forEach(URL.revokeObjectURL);
if(view.kind==='packages')window.LidyaAdmobReward?.restore();
view.el.remove()}if(!stack.length)document.body.style.overflow=overflow;c.focus?.isConnected&&c.focus.focus({preventScroll:true})}
function modal(title,small=false,mandatory=false){const el=document.createElement('div');el.className='pa-overlay';el.style.setProperty('z-index',String(95000+stack.length),'important');const id='pa-title-'+key();el.innerHTML=`<section class="pa-dialog ${small?'pa-small':''}" role="dialog" aria-modal="true" aria-labelledby="${id}"><header class="pa-head"><div><small>LİDYACHAT · LİDYA</small><h2 id="${id}">${esc(title)}</h2></div>${mandatory?'':'<button type="button" class="pa-close" aria-label="Kapat">×</button>'}</header><div class="pa-body"></div></section>`;
const c={el,body:el.querySelector('.pa-body'),account:token(),focus:document.activeElement,urls:[],kind:'',requestId:null,refresh:null};if(!stack.length){overflow=document.body.style.overflow;document.body.style.overflow='hidden'}stack.push(c);document.body.append(el);const x=el.querySelector('.pa-close');if(x)x.onclick=()=>close(c);el.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(x&&!x.disabled)x.click()}if(e.key==='Tab'){const fs=[...el.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href]')].filter(n=>n.getClientRects().length),first=fs[0],last=fs.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};(x||el.querySelector('section')).focus();return c}
function error(c,msg){if(!live(c))return;let el=c.body.querySelector('.pa-error');if(!el){el=document.createElement('p');el.className='pa-error';el.setAttribute('role','alert');c.body.append(el)}el.textContent=(window.LidyaI18n?.displayError?.(msg)??msg)}
function action(c,button,fn){button.onclick=async()=>{if(button.disabled)return;button.disabled=true;error(c,'');try{await fn()}catch(e){error(c,e.name==='AbortError'?'Bağlantı zaman aşımına uğradı. Tekrar deneyin.':e.message)}finally{if(live(c))button.disabled=button.hasAttribute('data-review')?button.textContent==='İnceleme onayınız kayıtlı':false}}}
const paTr=key=>window.LidyaI18n?.t?.(key)??key;
const paFmt=(key,args=[])=>window.LidyaI18n?.format?.(key,args)??key.replace(/[{]([0-9]+)[}]/g,(_,n)=>String(args[Number(n)]??''));
function toast(text){const el=document.createElement('aside');el.className='pa-toast';el.setAttribute('role','status');const b=document.createElement('button');b.textContent='×';b.setAttribute('aria-label','Bildirimi kapat');b.onclick=()=>el.remove();el.append(b,document.createTextNode(text));document.body.append(el);setTimeout(()=>el.remove(),9000)}
let queueSeen=null;
function queueStorageKey(){let hash=2166136261;for(const c of token()){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619)}return 'eris.payment-alerts.v1.'+(hash>>>0).toString(36)}
function queueNotice(data){
 let banner=document.querySelector('.pa-payment-alert');
 if(!data.is_da){banner?.remove();queueSeen=null;return}
 if(!queueSeen){try{queueSeen=new Set(JSON.parse(sessionStorage.getItem(queueStorageKey())||'[]'))}catch{queueSeen=new Set()}}
 const pending=data.pending_alerts||[],ids=new Set(pending.map(r=>r.id)),fresh=pending.filter(r=>!queueSeen.has(r.id));
 if(banner&&!pending.some(r=>banner._ids?.has(r.id))){banner.remove();banner=null}
 if(!fresh.length)return;
 for(const r of fresh)queueSeen.add(r.id);
 // Bound per-account session storage; currently pending requests remain marked.
 queueSeen=new Set([...queueSeen].slice(-1000));try{sessionStorage.setItem(queueStorageKey(),JSON.stringify([...queueSeen]))}catch{}
 if(!banner){banner=document.createElement('aside');banner.className='pa-payment-alert';banner.setAttribute('role','status');banner.setAttribute('aria-live','polite');banner.innerHTML='<div><b>Yeni bir ödeme talebi var</b><small></small></div><button type="button" data-payment-open>İstekleri aç</button><button type="button" data-payment-dismiss aria-label="Ödeme bildirimini kapat">×</button>';document.body.append(banner);banner.querySelector('[data-payment-dismiss]').onclick=()=>banner.remove();banner.querySelector('[data-payment-open]').onclick=()=>{banner.remove();openQueue(false)}}
 banner._ids=ids;banner.querySelector('small').textContent=num(data.pending_count)+' yükleme isteği DA kabulü bekliyor.';
}
function photoData(blob){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Fotoğraf okunamadı. Galeriden yeniden seçin.'));reader.readAsDataURL(blob)})}
async function preparePhoto(file,force=false){
 if(!file||!file.size)throw Error('Fotoğraf dosyası boş. Galeriden yeniden seçin.');
 if(file.size>20_000_000)throw Error('Seçilen fotoğraf en fazla 20 MB olabilir.');
 if(!/\.(jpe?g|png|webp)$/i.test(file.name)&&!/^image\/(jpeg|png|webp)$/.test(file.type))throw Error('JPEG, PNG veya WebP fotoğraf seçin.');
 // Preserve original bytes for ordinary receipts; the server safely normalizes them.
 // Avoid an unnecessary Android canvas/GPU round-trip which can lose pixels.
 if(!force&&file.size<=3_000_000)return photoData(file);
 const url=URL.createObjectURL(file),img=new Image();
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{img.src='';reject(Error('Fotoğraf okunamadı. Galeriden yeniden seçin.'))},12000);img.onload=()=>{clearTimeout(timer);resolve()};img.onerror=()=>{clearTimeout(timer);reject(Error('Fotoğraf okunamadı. Galeriden yeniden seçin.'))};img.src=url});
  if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>20_000_000)throw Error('Fotoğraf boyutları çok büyük. En fazla 20 megapiksel kullanın.');
  const ratio=Math.min(1,2048/img.naturalWidth,2048/img.naturalHeight),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('Fotoğraf hazırlanamadı. Tekrar deneyin.');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  let data='';for(const quality of [.92,.84,.74,.62]){data=canvas.toDataURL('image/jpeg',quality);if((data.length-data.indexOf(',')-1)*.75<=1_800_000)return data}
  throw Error('Fotoğraf küçültülemedi. Daha küçük bir fotoğraf seçin.');
 }finally{img.onload=img.onerror=null;URL.revokeObjectURL(url)}
}
function meta(row){return `<div class="pa-card"><b>İşlem: Ödeme İsteği</b><div class="pa-meta">Kullanıcı ID: ${esc(row.public_id)}\nİşlem tarihi: ${esc(stamp(row.created_at))}\nİşlem fiyatı: ${num(row.price_try)} TL\nLidya miktarı: ${num(row.total)} (bonus dahil)\nTemel: ${num(row.base)} · Bonus: ${num(row.bonus)}\nDurum: ${esc(names[row.status]||row.status)}${row.agent_public_id?'\nDA ID: '+esc(row.agent_public_id):''}</div>${row.reason?'<p>Ret nedeni: '+esc(row.reason)+'</p>':''}</div>`}
function messagesHint(row){const k='chat-'+row.id+'-'+row.agent_public_id;if(notices.has(k))return;notices.add(k);const c=modal('Mesaj kutunuzu kontrol edin',true);c.kind='hint';c.requestId=row.id;c.body.innerHTML='<p>Ödeme görüşmeniz hazır. Mesaj kutunuzu kontrol edin.</p><button type="button" data-messages>Mesaj kutusunu aç</button>';c.body.querySelector('[data-messages]').onclick=()=>{close(c);while(stack.length)close(stack[0]);window.showView?.('messages');window.ErisChatDM?.load?.();renderInbox()}}
function handshake(row){if(stack.some(c=>c.kind==='handshake'&&c.requestId===row.id))return;const c=modal(row.own?'Satın alım isteğiniz kabul edildi':'Müşteriye bağlanıyorsunuz',true);c.kind='handshake';c.requestId=row.id;c.body.innerHTML='<p>'+ (row.own?'Yönetim ekibi tarafından satın alım isteğiniz kabul edilmiştir. Yönetim ekibi ile iletişime geçiyorsunuz, lütfen bekleyiniz.':'Müşteriye bağlanıyorsunuz, lütfen bekleyiniz.')+'</p><p class="pa-note">Bu pencereyi sağ üstteki X ile kapatın. Görüşme iki taraf da pencereyi kapattığında başlayacak.</p>';action(c,c.el.querySelector('.pa-close'),async()=>{const fresh=await api('/requests/'+row.id+'/ready','POST',{});if(!live(c))return;close(c);if(fresh.status==='chat')messagesHint(fresh);else toast('Diğer tarafın bağlantı onayı bekleniyor.');await sync()})}
function thankYou(row){if(stack.some(c=>c.kind==='thanks'&&c.requestId===row.id))return;const c=modal('İşlem onaylandı',true);c.kind='thanks';c.requestId=row.id;c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Müşterimize destek olduğunuz için teşekkür ederiz.")??"Müşterimize destek olduğunuz için teşekkür ederiz.");action(c,c.el.querySelector('.pa-close'),async()=>{await api('/requests/'+row.id+'/finish','POST',{});if(!live(c))return;close(c);for(const v of [...stack])if(v.requestId===row.id&&v.kind==='chat')close(v);await sync()})}
function rejectReason(row){if(stack.some(c=>c.kind==='reason'&&c.requestId===row.id))return;for(const v of [...stack])if(v.kind==='chat'&&v.requestId===row.id)close(v);const c=modal('İşlem red beyanı',true,true);c.kind='reason';c.requestId=row.id;c.body.innerHTML='<form><label>İşlem reddinin nedenini açıklayınız<textarea name="reason" required minlength="3" maxlength="300" aria-describedby="paReasonCount"></textarea></label><small id="paReasonCount">0 / 300</small><p class="pa-note">Ret nedeni zorunludur. Beyan tamamlanmadan işlem kapanmaz.</p><button type="submit">Gönder</button></form>';const form=c.body.querySelector('form'),input=form.elements.reason;input.oninput=()=>c.body.querySelector('small').textContent=input.value.length+' / 300';form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('button');if(b.disabled)return;b.disabled=true;try{await api('/requests/'+row.id+'/reject','POST',{reason:input.value.trim()});if(!live(c))return;close(c);toast('Ret nedeni kaydedildi. Görüşme iki taraftan kapatıldı.');await sync()}catch(e){error(c,e.message);b.disabled=false}};input.focus()}
async function sync(){if(!token())return;if(account!==token())reset();if(busy)return;busy=true;const captured=token();try{const data=await api('/state');if(captured!==token())return;snapshot=data;queueNotice(data);const rows=[...data.own,...data.assigned];renderInbox();
for(const c of [...stack]){if(!live(c))continue;const row=rows.find(r=>r.id===c.requestId);if(c.kind==='chat'&&(!row||!['chat','finishing'].includes(row.status))){close(c);if(!row){api('/requests/'+c.requestId).then(r=>toast(r.status==='rejected'?'Ödeme isteği reddedildi: '+r.reason:'Ödeme görüşmesi kapatıldı.')).catch(()=>{})}}else {if(c.kind==='chat'&&row?.status==='finishing'){const f=c.body.querySelector('form');if(f)f.hidden=true;}if(c.refresh)await c.refresh()}}
for(const row of rows){const ack=row.own?row.customer_ack:row.agent_ack;if(row.status==='connecting'&&!ack)handshake(row);if(row.status==='chat'&&previous.get(row.id)!=='chat')messagesHint(row);if(!row.own&&row.status==='rejecting')rejectReason(row);if(!row.own&&row.status==='finishing')thankYou(row)}
previous=new Map(rows.map(r=>[r.id,r.status]));if(data.is_da&&Date.now()-lastPresence>20000&&!document.hidden){await api('/presence','POST',{});lastPresence=Date.now()}
}catch(e){if(e.status===401){reset()}else if(captured===token()){const c=stack.at(-1);if(c&&['chat','queue'].includes(c.kind))error(c,'Bağlantı kesildi. Kayıtlar korunuyor; yeniden bağlanınca güncellenecek.')}}finally{busy=false}}
function renderInbox(){document.querySelector('#paymentInboxMount')?.remove();return;/* DM inbox payment panel is retired; payment records and admin tools are preserved. */const root=document.querySelector('#messages');if(!root)return;let mount=root.querySelector('#paymentInboxMount');if(!mount){mount=document.createElement('section');mount.id='paymentInboxMount';mount.className='pa-inbox';const list=root.querySelector('.list');if(list)list.before(mount);else root.append(mount)}const rows=[...snapshot.own,...snapshot.assigned].filter(r=>['pending','connecting','chat','finishing'].includes(r.status));const signature=JSON.stringify(rows.map(r=>[r.id,r.status,r.customer_ack,r.agent_ack,r.credited,snapshot.unread[r.id]]))+snapshot.pending_count+snapshot.is_da;if(mount.dataset.revision===signature)return;mount.dataset.revision=signature;mount.hidden=!rows.length&&!snapshot.is_da;mount.replaceChildren();if(mount.hidden)return;const title=document.createElement('h3');title.textContent='Lidya ödeme görüşmeleri';mount.append(title);
for(const row of rows){const b=document.createElement('button');b.type='button';b.className='pa-inbox-item';b.dataset.paymentId=row.id;b.innerHTML='<b>'+(row.own?'Yönetim ekibi':'Müşteri ID '+esc(row.public_id))+'</b><small>'+num(row.price_try)+' TL · '+num(row.total)+' Lidya · '+esc(names[row.status])+(snapshot.unread[row.id]?' · '+snapshot.unread[row.id]+' yeni mesaj':'')+'</small>';b.onclick=()=>openRequest(row.id);mount.append(b)}if(snapshot.is_da){const b=document.createElement('button');b.type='button';b.textContent='Yükleme istekleri ('+snapshot.pending_count+')';b.onclick=()=>openQueue(false);mount.append(b)}}
async function openRequest(id){try{const row=await api('/requests/'+id);if(row.status==='connecting'&&!(row.own?row.customer_ack:row.agent_ack)){handshake(row);return}if(row.status==='chat'||row.status==='finishing'){await openChat(row);return}if(!row.own&&row.status==='rejecting'){rejectReason(row);return}const c=modal('Ödeme isteği',true);c.requestId=row.id;c.body.innerHTML=meta(row)+(row.status==='connecting'?'<p>Diğer tarafın pencereyi kapatması bekleniyor.</p>':'');if(row.status==='pending'&&row.own){const b=document.createElement('button');(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"İsteği iptal et",[],"textContent"):b.textContent="İsteği iptal et");c.body.append(b);action(c,b,async()=>{await api('/requests/'+id+'/cancel','POST',{});if(live(c))close(c);await sync()})}}catch(e){toast(e.message)}}
// WOOCOMMERCE_WEB_PREVIEW_V12
// Web-only, authenticated, read-only selection preflight. Never creates WC orders,
// DA assistance requests, payment intents, or wallet entries.
async function choose(p){
 const c=modal('Lidya Satın Al',true);
 c.kind='woocommerce-web-preview';
 c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Seçilen Coin paketi doğrulanıyor…")??"Seçilen Coin paketi doğrulanıyor…");
 // The Android Play build must never enter a third-party web checkout flow.
 if(typeof window.ErisChatAndroid?.queryPlayCatalog==='function'){
  c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Android uygulamasında satın alma yalnızca Google Play üzerinden sunulur. Ödeme şu anda kullanılamıyor.")??"Android uygulamasında satın alma yalnızca Google Play üzerinden sunulur. Ödeme şu anda kullanılamıyor.");
  return;
 }
 const access=token();
 if(!access){c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Paket seçebilmek için LidyaChat hesabınıza giriş yapın.")??"Paket seçebilmek için LidyaChat hesabınıza giriş yapın.");return;}
 try{
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),12000);
  let response;
  try{
   response=await fetch(base.replace(/\/payment-assistance$/,'')+'/woocommerce/web-checkout/prepare',{
    method:'POST',cache:'no-store',signal:controller.signal,
    headers:{Authorization:'Bearer '+access,Accept:'application/json','Content-Type':'application/json'},
    body:JSON.stringify({package_id:p.id})
   });
  }finally{clearTimeout(timeout)}
  if(!live(c)||access!==token())return;
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:'Paket bilgileri doğrulanamadı.');
  const item=data.selection;
  if(!item||item.package_id!==p.id||item.currency!=='TRY'||!Number.isInteger(item.price_try)||!Number.isInteger(item.amount))
   throw Error('Sunucudan geçerli paket bilgisi alınamadı.');
  if(data.order_created!==false||data.credited!==false||data.payment_available!==false)
   throw Error('Satın alma henüz kullanıma açılmadı.');
  // Build the modal from server-authoritative values, not caller-supplied prices.
  c.body.replaceChildren();
  const summary=document.createElement('div');summary.className='pa-card';
  const name=document.createElement('h3');name.textContent=num(item.amount)+' Lidya';
  const price=document.createElement('p');price.textContent=num(item.price_try)+' TL';
  const bonus=document.createElement('p');bonus.className='pa-note';bonus.textContent=num(item.base)+' temel + '+num(item.bonus)+' bonus';
  summary.append(name,price,bonus);c.body.append(summary);
  const note=document.createElement('p');note.className='pa-note';
  note.textContent='QNBpay ödeme altyapısı henüz aktif değil. Satın alma bu ekrandan açılacak; başka bir mağazaya geçmeniz gerekmeyecek. Şu anda ödeme alınmıyor ve Coin yüklenmiyor.';
  c.body.append(note);
  const actionButton=document.createElement('button');actionButton.type='button';actionButton.disabled=true;
  (globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(actionButton,"Ödemeye geç — Yakında",[],"textContent"):actionButton.textContent="Ödemeye geç — Yakında");actionButton.className='pa-primary';
  c.body.append(actionButton);
 }catch(e){
  if(!live(c))return;
  c.body.replaceChildren();
  error(c,e.name==='AbortError'?'Sunucu yanıt vermedi. Tekrar deneyin.':e.message);
 }
}

// One consolidated Play checkout bridge; no billing action until server gates permit it.
const playApi=base.replace(/\/payment-assistance$/,'')+'/google-play';
const playInflight=new Set();
async function playFetch(path,options={}) {
 const t=token();if(!t)throw Error('Önce giriş yapın.');
 const res=await fetch(playApi+path,{...options,headers:{'Authorization':'Bearer '+t,
   'Content-Type':'application/json',...(options.headers||{})}});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'Google Play sunucusuna bağlanılamadı.');
 return data;
}
window.addEventListener('lidyachat:play-purchased',async e=>{
 const productId=e.detail?.productId,purchaseToken=e.detail?.purchaseToken;
 if(!/^lidya_0(?:0[1-9]|1[0-6])$/.test(productId||'')||typeof purchaseToken!=='string'||!purchaseToken)return;
 const key=productId+'|'+purchaseToken;if(playInflight.has(key))return;
 playInflight.add(key);
 try{
  const reply=await playFetch('/checkout-complete',{method:'POST',body:JSON.stringify({product_id:productId,purchase_token:purchaseToken})});
  toast(reply.already_credited?'Ödemeniz daha önce hesabınıza yüklenmiş.':'Google Play ödemeniz doğrulandı; Lidya hesabınıza yüklendi.');
  if(reply.consumption==='retry_required')toast(paTr("Satın alma işleniyor. Uygulamayı yeniden açarak durumu güncelleyin."));
  window.dispatchEvent(new Event('lidyachat:balance-refresh'));
 }catch(err){toast(paFmt('Google Play teslimatı beklemede: {0} Tekrar deneyin.',[err.message||paTr('Bağlantı hatası')]));}
 finally{playInflight.delete(key)}
});
window.addEventListener('lidyachat:play-payment-status',e=>{
 if(e.detail?.state==='pending')toast(paTr("Google Play ödemesi bekliyor. Tamamlanınca Lidya yüklenir."));
 if(e.detail?.state==='purchase_failed'||e.detail?.state==='launch_failed')toast(paTr("Google Play işlemi tamamlanamadı."));
});
async function attachPlayCheckout(modalInstance,productId){
 const bridge=window.ErisChatAndroid;
 if(typeof bridge?.startPlayPurchase!=='function')return;
 try{
  const config=await playFetch('/checkout-status');
  if(!live(modalInstance)||!config.enabled)return;
  const note=modalInstance.body.querySelector('.pa-note');
  if(note)note.textContent=config.mode==='test'?'Yalnızca Google Play lisans test ödemeleri kabul edilir. Gerçek ücret tahsil edilmemelidir. Lidya, test makbuzu doğrulandıktan sonra yüklenir.':'Ödeme yalnızca Google Play onay ekranından başlatılır. Lidya, sunucu doğrulaması sonrası yüklenir.';
  const button=document.createElement('button');button.type='button';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(button,"Google Play ile satın al",[],"textContent"):button.textContent="Google Play ile satın al");
  const tip=document.createElement('p');tip.className='pa-note';tip.textContent=config.mode==='test'?'TEST MODU: Google Play onay ekranında test kartı / test satın alımı yazmıyorsa işlemi iptal edin.':'Ödeme tutarını Google Play onay ekranından kontrol edin.';
  modalInstance.body.append(tip,button);
  button.onclick=()=>{button.disabled=true;try{bridge.startPlayPurchase(productId,config.account_hash)}catch(e){button.disabled=false;toast(paTr("Google Play açılamadı."))}};
  bridge.recoverPlayPurchases?.();
 }catch(e){/* Checkout is intentionally unavailable when disabled or misconfigured. */}
}

// Checkout is added only when server confirms all explicit gates.

function inspectPlayPackage(p){
 const bridge=window.ErisChatAndroid;
 const id=Number(p?.id);
 if(!bridge||typeof bridge.queryPlayCatalog!=='function'||!Number.isInteger(id)||id<1||id>16)return;
 const productId='lidya_'+String(id).padStart(3,'0');
 const c=modal('Google Play ürün kontrolü',true);
 c.kind='play-catalog-preview';
 c.body.innerHTML='<div class="pa-card"><b>'+num(p.total)+' Lidya</b><p>'+num(p.base)+' temel + '+num(p.bonus)+' bonus</p><p data-regional-price>Google Play fiyatı sorgulanıyor…</p></div><p role="status" data-play-status>Google Play ürün bilgisi kontrol ediliyor…</p><p class="pa-note">Satın alma yalnızca sunucu hesabınıza izin verirse açılır. Testte Google Play onay ekranındaki ödeme yöntemini kontrol edin.</p>';
 const node=c.body.querySelector('[data-play-status]');
 let timer=null;
 const finish=()=>{window.removeEventListener('lidyachat:play-catalog',onResult);if(timer!==null){clearTimeout(timer);timer=null}};
 const onResult=e=>{
   if(e?.detail?.productId!==productId)return;
   finish();
   if(!live(c))return;
   const state=e.detail.state;
   const regional=c.body.querySelector('[data-regional-price]');
   if(regional){
     const formatted=e.detail.formattedPrice;
     regional.textContent=state==='available'
       &&typeof formatted==='string'
       &&formatted.length>0&&formatted.length<=80
       ?formatted:'Kesin fiyat Google Play ekranında gösterilir.';
   }
   node.textContent=state==='available'?'Ürün Google Play tarafından bulundu. Satın alma açık ise aşağıdaki Google Play butonunu kullanın.':
     state==='not_available'?'Ürün Google Play hesabınız veya bölgeniz için henüz kullanılabilir değil.':
     'Google Play ürün bilgisi okunamadı ('+String(state||'bilinmeyen hata')+').';
 };
 window.addEventListener('lidyachat:play-catalog',onResult);
 timer=setTimeout(()=>{finish();if(live(c))node.textContent=(globalThis.window?.LidyaI18n?.t?.("Google Play yanıt vermedi. Uygulamanın Play Store üzerinden kurulup kurulmadığını kontrol edin.")??"Google Play yanıt vermedi. Uygulamanın Play Store üzerinden kurulup kurulmadığını kontrol edin.")},15000);
 attachPlayCheckout(c,productId);
 try{bridge.queryPlayCatalog(productId)}catch(_){finish();if(live(c))node.textContent=(globalThis.window?.LidyaI18n?.t?.("Google Play ürün sorgusu başlatılamadı.")??"Google Play ürün sorgusu başlatılamadı.")}
}
async function openPackages(){window.ErisPurchases?.close?.();const c=modal('Lidya Yükleme');c.kind='packages';c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Paketler yükleniyor…")??"Paketler yükleniyor…");try{const catalog=await api('/catalog');if(!live(c))return;c.body.innerHTML='<p>'+(typeof window.ErisChatAndroid?.queryPlayCatalog==='function'?'Google Play ürünlerini kontrol edin. Satın alma, sunucu hesabınıza yetki veriyorsa açılır. Son fiyat Google Play ekranında gösterilir.':'Bir paket seçerek DA destekli ödeme isteği oluşturun. Paket bonusu toplam Lidya miktarına dahildir.')+'</p><div data-legacy></div><div class="pa-packages lp-packages"></div>';
const adHost=document.createElement('div');
adHost.className='pa-admob-topup';
c.body.prepend(adHost);
window.LidyaAdmobReward?.attachTo(adHost);
for(const old of catalog.legacy_pending||[]){const card=document.createElement('article');card.className='pa-card';const p=document.createElement('p');p.textContent='Önceki sistemden açık ödeme kaydı: '+num(old.price_try)+' TL. Ödeme yaptıysanız DA ile görüşürken bu kaydı belirtin. Yeni bir talep açmak için eski kaydı iptal edebilirsiniz.';const b=document.createElement('button');b.type='button';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"Eski kaydı iptal et",[],"textContent"):b.textContent="Eski kaydı iptal et");card.append(p,b);c.body.querySelector('[data-legacy]').append(card);action(c,b,async()=>{await api('/legacy/'+old.id+'/cancel','POST',{});if(live(c))card.remove()})}for(const p of catalog.packages){const b=document.createElement('button');b.className='lp-package';b.innerHTML='<b>'+num(p.total)+' Lidya</b><small>'+num(p.base)+' temel + '+num(p.bonus)+' bonus</small><strong>'+(typeof window.ErisChatAndroid?.queryPlayCatalog==='function'?'Google Play fiyatı':num(p.price_try)+' TL')+'</strong>';b.onclick=()=>typeof window.ErisChatAndroid?.queryPlayCatalog==='function'?inspectPlayPackage(p):choose(p);c.body.querySelector('.pa-packages').append(b)}}catch(e){error(c,e.message)}}
async function openQueue(records=false){if(records)return openRecordsIndex(false);window.ErisPurchases?.close?.();const c=modal(records?'Ödeme kayıtları':'Yükleme istekleri');c.kind='queue';c.body.innerHTML='<div data-list></div><button type="button" data-more hidden>'+ (records?'Daha eski kayıtlar':'Daha fazla istek')+'</button>';
 if(snapshot.is_da){

  const reviewButton=document.createElement('button');reviewButton.type='button';
  reviewButton.textContent='Google Play iade ve Asalet senkronizasyonu';
  const reviewArea=document.createElement('div');reviewArea.className='pa-note';reviewArea.setAttribute('role','status');
  c.body.prepend(reviewArea);c.body.prepend(reviewButton);
  reviewButton.onclick=async()=>{
   if(reviewButton.disabled)return;
   if(!window.confirm(
    'Google Play iadeleri senkronize edilecek. '+
    'Doğrulanmış iadelerde Asalet puanları geri alınabilir, '+
    'rütbe ve üyelik süresi değişebilir. '+
    'Lidya bakiyesi değişmez. Devam edilsin mi?'
   ))return;
   reviewButton.disabled=true;reviewArea.textContent=(globalThis.window?.LidyaI18n?.t?.("İadeler ve Asalet kayıtları eşitleniyor…")??"İadeler ve Asalet kayıtları eşitleniyor…");
   try{
    const synced=await playFetch('/refund-cases/sync',{method:'POST',body:'{}'});
    const data=await playFetch('/refund-cases');
    if(!live(c))return;
    reviewArea.replaceChildren();
    const summary=document.createElement('p');
    const count=synced.nobility_refunded;
    const refundInfo=Number.isSafeInteger(count)&&count>=0
     ? ' Asalet iadesi uygulanan satın alım: '+count+'.'
     : ' Asalet iade sonucu sunucu tarafından bildirilmedi.';
    summary.textContent='İade dosyaları: '+
     data.items.length+' gösteriliyor, '+
     synced.created+' yeni.'+refundInfo+
     ' Lidya bakiyesi değişmedi.';
    reviewArea.append(summary);
    if(synced.truncated){const warning=document.createElement('p');warning.textContent=(globalThis.window?.LidyaI18n?.t?.("Dikkat: Google sorgu sonuçları eksik olabilir. Tüm iadeler taranmamış olabilir.")??"Dikkat: Google sorgu sonuçları eksik olabilir. Tüm iadeler taranmamış olabilir.");reviewArea.append(warning)}
    for(const entry of data.items){
     const card=document.createElement('div');card.className='pa-card';
     const info=document.createElement('p');
     info.textContent='Dosya #'+entry.case_id+' · Makbuz #'+entry.receipt_id+' · '+entry.product_id+' · '+entry.status;
     card.append(info);
     const financeButton=document.createElement('button');financeButton.type='button';financeButton.textContent='Finansal incele (salt okunur)';
     const financeArea=document.createElement('div');financeArea.className='pa-note';
     financeButton.onclick=async()=>{
      financeButton.disabled=true;financeArea.textContent='Finansal bilgiler okunuyor…';
      try{const r=await playFetch('/refund-cases/'+entry.case_id+'/financial-review');if(!live(c))return;
       financeArea.replaceChildren();const header=document.createElement('p');
       header.textContent='Kullanıcı '+r.public_id+' · Mevcut bakiye '+r.current_balance+' · Paket '+r.package_lidya+' Lidya · '+r.purchase_status;
       financeArea.append(header);
       const warning=document.createElement('p');warning.textContent=r.notice;financeArea.append(warning);
       const credit=document.createElement('p');credit.textContent='Son kayıtlarda satın alma kredisi: '+(r.purchase_credit_visible_in_recent_ledger?'Görüldü':'Bulunamadı (geçmiş sınırlı olabilir)');financeArea.append(credit);
       for(const move of r.ledger){const line=document.createElement('p');line.textContent=(move.created_at||'')+' · '+move.operation+' · '+(move.delta>=0?'+':'')+move.delta+' · Son bakiye '+move.balance_after;financeArea.append(line)}
      }catch(e){if(live(c))financeArea.textContent='İnceleme açılamadı: '+e.message}
      finally{financeButton.disabled=false}
     };
     card.append(financeButton,financeArea);
     if(entry.status==='pending'){
      const btn=document.createElement('button');btn.type='button';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(btn,"İncelendi olarak işaretle",[],"textContent"):btn.textContent="İncelendi olarak işaretle");
      btn.onclick=async()=>{
       const note=window.prompt('DA inceleme notu (en az 8 karakter)');
       if(note===null)return;
       if(note.trim().length<8){toast(paTr("En az 8 karakter açıklama gerekli."));return}
       btn.disabled=true;
       try{await playFetch('/refund-cases/'+entry.case_id+'/review',{method:'POST',body:JSON.stringify({status:'reviewed',note:note.trim()})});
        btn.remove();info.textContent+=' · incelendi';toast(paTr("İnceleme kaydedildi. Bu işlem Lidya veya Asalet bakiyesini değiştirmedi."))}
       catch(e){btn.disabled=false;toast(paFmt("İnceleme kaydedilemedi: {0}",[e.message]))}
      };
      card.append(btn);
     }else if(entry.review_note){const note=document.createElement('p');note.textContent='DA notu: '+entry.review_note;card.append(note)}
     reviewArea.append(card);
    }
   }catch(e){if(live(c))reviewArea.textContent=paFmt("İade dosyaları açılamadı: {0}",[e.message])}
   finally{reviewButton.disabled=false}
  };

  const refundButton=document.createElement('button');refundButton.type='button';
  refundButton.textContent='Google Play iade denetimi (salt okunur)';
  const refundStatus=document.createElement('div');refundStatus.setAttribute('role','status');refundStatus.className='pa-note';
  c.body.prepend(refundStatus);c.body.prepend(refundButton);
  refundButton.onclick=async()=>{
   refundButton.disabled=true;refundStatus.textContent=(globalThis.window?.LidyaI18n?.t?.("Son 30 günlük iade kayıtları sorgulanıyor…")??"Son 30 günlük iade kayıtları sorgulanıyor…");
   try{
    const r=await playFetch('/refund-audit');
    if(!live(c))return;
    refundStatus.replaceChildren();
    const intro=document.createElement('p');intro.textContent='İade denetimi: '+r.google_voided_count+' Google kaydı, '+r.matched_count+' eşleşen, '+r.unmatched_count+' eşleşmeyen. Bu sorgu salt okunurdur. Lidya ve Asalet puanları değiştirilmez.';
    refundStatus.append(intro);
    if(r.truncated){const warn=document.createElement('p');warn.textContent=paTr("UYARI: Kayıt sayısı sorgu sınırına ulaştı; rapor eksik olabilir.");refundStatus.append(warn)}
    for(const item of (r.items||[])){
      const entry=document.createElement('p');
      entry.textContent='Makbuz #'+item.receipt_id+' · Kullanıcı '+item.user_id+' · '+item.product_id+' · '+item.lidya+' Lidya · '+(item.test_purchase?'TEST':'GERÇEK')+' · Elle inceleme gerekli';
      refundStatus.append(entry);
    }
   }catch(e){if(live(c))refundStatus.textContent=paFmt("İade denetimi başarısız: {0}",[e.message])}
   finally{refundButton.disabled=false}
  };
  const b=document.createElement('button');b.type='button';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"Google Play API bağlantısını kontrol et",[],"textContent"):b.textContent="Google Play API bağlantısını kontrol et");
  const status=document.createElement('p');status.setAttribute('role','status');status.className='pa-note';
  c.body.prepend(status);c.body.prepend(b);
  b.onclick=async()=>{b.disabled=true;status.textContent=(globalThis.window?.LidyaI18n?.t?.("Bağlantı kontrol ediliyor…")??"Bağlantı kontrol ediliyor…");
   try{const r=await playFetch('/connection-check');const messages={connected:'Google Play API bağlantısı başarılı.',credentials_missing:'JSON değişkeni eksik.',credentials_invalid:'JSON anahtarı geçersiz veya iptal edilmiş.',permission_denied:'Play Console API izni eksik veya anahtar geçersiz.',app_not_found:'Uygulama Google Play API üzerinde bulunamadı.',connection_failed:'Bağlantı kurulamadı.',upstream_failure:'Google Play API yanıt vermedi.',bad_response:'Beklenmeyen Google yanıtı.'};status.textContent=messages[r.code]||'Kontrol edilemedi.'}
   catch(e){status.textContent='Kontrol başarısız: '+e.message}finally{b.disabled=false}
  }
 }

 let next=null,loading=false,firstRevision='';async function load(append=false){if(loading||!live(c))return;loading=true;try{const data=await api('/admin/requests?records='+records+(append&&next?'&before='+encodeURIComponent(next):''));if(!live(c))return;const signature=JSON.stringify(data.items);if(!append&&signature===firstRevision)return;if(!append){firstRevision=signature;c.body.querySelector('[data-list]').replaceChildren()}next=data.next;c.body.querySelector('[data-more]').hidden=!next;const list=c.body.querySelector('[data-list]');if(!data.items.length&&!append)list.textContent=(globalThis.window?.LidyaI18n?.t?.("Kayıt bulunamadı.")??"Kayıt bulunamadı.");for(const r of data.items){const card=document.createElement('article');card.innerHTML=meta(r);const buttons=document.createElement('div');buttons.className='pa-row';card.append(buttons);const add=(text,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=text;buttons.append(b);action(c,b,fn)};if(records)add('Kaydı ve konuşmayı incele',()=>openRecord(r.id));else if(r.status==='pending'&&!r.own)add('Kabul et',async()=>{const row=await api('/requests/'+r.id+'/accept','POST',{});if(live(c))handshake(row);await sync()});else if(r.assigned_to&&snapshot.assigned.some(x=>x.id===r.id)){add('Görüşmeye dön',()=>openRequest(r.id));if(r.status==='chat')add(r.credited?'Yükleme tamamlandı':'Lidya yüklemesi',()=>openCredit(r))}else if(r.recoverable&&!r.own)add('Görevi devral',()=>reasonAction(r,'recover','Görevi devralma açıklaması'));list.append(card)}}catch(e){error(c,e.message)}finally{loading=false}}c.body.querySelector('[data-more]').onclick=()=>load(true);c.refresh=records?null:()=>load(false);await load()}
async function reasonAction(row,route,title){const c=modal(title,true);c.body.innerHTML='<form><label>Açıklama<textarea name="reason" required minlength="3" maxlength="300"></textarea></label><button type="submit">Gönder</button></form>';const f=c.body.querySelector('form');f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button');b.disabled=true;try{const fresh=await api('/requests/'+row.id+'/'+route,'POST',{reason:f.elements.reason.value.trim()});if(!live(c))return;close(c);if(route==='recover'&&fresh.status==='connecting')handshake(fresh);await sync()}catch(e){error(c,e.message);b.disabled=false}}}
async function loadPhoto(c,row,messageId,archive=false){
 const t=token(),url=base+(archive?'/admin/records/':'/requests/')+row.id+'/photos/'+messageId;
 const r=await fetch(url,{headers:{Authorization:'Bearer '+t},cache:'no-store'});
 if(!r.ok){const d=await r.json().catch(()=>({}));throw Error(typeof d.detail==='string'?d.detail:'Fotoğraf alınamadı. Tekrar deneyin.')}
 const blob=await r.blob();if(!blob.size||!blob.type.startsWith('image/'))throw Error('Fotoğraf yanıtı geçersiz. Asıl dekontu yeniden gönderin.');
 const data=await photoData(blob);if(!live(c)||token()!==t)return;
 // FileReader data URL avoids WebView blob URL rendering/lifetime differences.
 const n=modal('Dekont fotoğrafı');n.kind='photo';n.body.innerHTML='<p class="pa-photo-loading" role="status">Fotoğraf yükleniyor…</p><div class="pa-photo-stage"><img class="pa-photo pa-receipt-image" hidden alt="Dekont fotoğrafı"></div><p class="pa-note">Görselde yazı veya işlem bilgisi yoksa asıl dekontu yeniden gönderin.</p>';
 const image=n.body.querySelector('img');
 image.onload=()=>{if(!live(n))return;if(!image.naturalWidth||!image.naturalHeight){image.onerror();return}image.hidden=false;n.body.querySelector('.pa-photo-loading').remove();};
 image.onerror=()=>{if(!live(n))return;image.hidden=true;error(n,'Fotoğraf görüntülenemedi. Pencereyi kapatıp tekrar açın veya asıl dekontu yeniden gönderin.');n.body.querySelector('.pa-photo-loading')?.remove()};
 image.src=data;
}

function messageNode(c,row,m,archive){const box=document.createElement('article');box.className='pa-message'+((row.own?'customer':'agent')===m.sender_side?' own':'');const who=document.createElement('small');who.textContent=(m.sender_side==='customer'?'Kullanıcı':'DA')+' · ID '+m.sender_public_id+' · '+stamp(m.created_at);const text=document.createElement('div');text.textContent=m.message;box.append(who,text);if(m.has_photo){const b=document.createElement('button');b.type='button';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"Dekont / fotoğrafı aç",[],"textContent"):b.textContent="Dekont / fotoğrafı aç");action(c,b,()=>loadPhoto(c,row,m.id,archive));box.append(b)}return box}
async function openChat(row){for(const c of stack)if(c.kind==='chat'&&c.requestId===row.id){c.el.querySelector('textarea')?.focus();return}const c=modal(row.own?'Yönetim ekibi · Ödeme görüşmesi':'Kullanıcı ID: '+row.public_id);c.kind='chat';c.requestId=row.id;c.body.innerHTML=(!row.own?'<div class="pa-row"><button type="button" data-approve>İşlem onaylandı</button><button type="button" data-reject>İşlem reddedildi</button></div><div class="pa-row"><button type="button" data-credit>Lidya yüklemesi</button><button type="button" data-release>Kuyruğa bırak</button></div>':'')+'<div class="pa-note">'+num(row.price_try)+' TL · '+num(row.total)+' Lidya (bonus dahil)</div><div class="pa-chat-log" role="log" aria-live="polite"></div><form class="pa-chat-form"><label>Mesaj<textarea name="message" maxlength="2000" placeholder="Mesajınızı yazın"></textarea></label><label>Dekont / fotoğraf (otomatik küçültülür)<input name="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><div class="pa-selected-photo" hidden><b>Seçilen fotoğrafın önizlemesi</b><img alt="Gönderilecek dekont" class="pa-selected-image"><small>Doğru dekontun göründüğünü kontrol edin.</small></div><small class="pa-photo-status" role="status"></small><button type="submit">Gönder</button></form>';
if(!row.own){c.body.querySelector('input[type=file]')?.closest('label')?.remove();c.body.querySelector('.pa-selected-photo')?.remove();c.body.querySelector('.pa-photo-status')?.remove();}
let after=0,loading=false;const f=c.body.querySelector('form'),draft=drafts.get(row.id)||{text:'',requestKey:key()};f.elements.message.value=draft.text;const change=()=>{draft.text=f.elements.message.value;draft.requestKey=key();drafts.set(row.id,draft)};f.elements.message.oninput=change;let preparedFile=null,preparedData='';if(f.elements.photo)f.elements.photo.onchange=()=>{change();preparedFile=null;preparedData='';const status=f.querySelector('.pa-photo-status'),preview=f.querySelector('.pa-selected-photo'),img=preview.querySelector('img'),file=f.elements.photo?.files?.[0];if(status)status.textContent=file?'Fotoğraf seçildi. Önizlemeyi kontrol edin.':'';preview.hidden=!file;if(file){const url=URL.createObjectURL(file);c.urls.push(url);img.onload=()=>{if(live(c))preview.hidden=false};img.onerror=()=>{if(live(c)){preview.hidden=true;error(c,'Seçilen fotoğrafın önizlemesi okunamadı. Asıl dekontu yeniden seçin.')}};img.src=url}else img.removeAttribute('src');};
async function update(){if(loading||!live(c))return;loading=true;try{let next;do{const data=await api('/requests/'+row.id+'/messages?after='+after);if(!live(c))return;const log=c.body.querySelector('.pa-chat-log'),body=c.body,near=body.scrollHeight-body.scrollTop-body.clientHeight<150;for(const m of data.items){log.append(messageNode(c,row,m,false));after=m.id}next=data.next;if(near&&data.items.length)body.scrollTop=body.scrollHeight}while(next);if(after&&!document.hidden)await api('/requests/'+row.id+'/read','POST',{message_id:after})}catch(e){if(e.status===409||e.status===403){close(c);await sync()}else error(c,e.message)}finally{loading=false}}c.refresh=update;
f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector('button');if(b.disabled)return;b.disabled=true;error(c,'');const file=f.elements.photo?.files?.[0],text=f.elements.message.value.trim(),requestKey=draft.requestKey,status=f.querySelector('.pa-photo-status');f.elements.message.disabled=true;if(f.elements.photo)f.elements.photo.disabled=true;try{let photo='';if(file){if(status)status.textContent=(globalThis.window?.LidyaI18n?.t?.("Fotoğraf hazırlanıyor…")??"Fotoğraf hazırlanıyor…");if(preparedFile!==file){preparedData=await preparePhoto(file);preparedFile=file}photo=preparedData;if(status)status.textContent=(globalThis.window?.LidyaI18n?.t?.("Fotoğraf gönderiliyor…")??"Fotoğraf gönderiliyor…")}if(!live(c))return;const payload={message:text,photo,request_key:requestKey};try{await api('/requests/'+row.id+'/messages','POST',payload)}catch(e){if(file&&e.status===422&&e.message.includes('Geçerli JPEG')){preparedData=await preparePhoto(file,true);preparedFile=file;payload.photo=preparedData;await api('/requests/'+row.id+'/messages','POST',payload)}else throw e}if(!live(c))return;f.reset();if(f.querySelector('.pa-selected-photo'))f.querySelector('.pa-selected-photo').hidden=true;preparedFile=null;preparedData='';draft.text='';draft.requestKey=key();drafts.delete(row.id);if(status)status.textContent=file?'Fotoğraf gönderildi.':'';await update()}catch(e){error(c,e.name==='AbortError'?'Gönderim zaman aşımına uğradı. Tekrar Gönder’e basın; aynı mesaj iki kez kaydedilmez.':e.message);if(status)status.textContent=file?'Fotoğraf seçiminiz korunuyor. Tekrar deneyebilirsiniz.':''}finally{if(live(c)){b.disabled=false;f.elements.message.disabled=false;if(f.elements.photo)f.elements.photo.disabled=false}}};

if(!row.own){action(c,c.body.querySelector('[data-approve]'),async()=>{const fresh=await api('/requests/'+row.id+'/approve','POST',{});if(live(c))thankYou(fresh);await sync()});action(c,c.body.querySelector('[data-reject]'),async()=>{const fresh=await api('/requests/'+row.id+'/begin-rejection','POST',{});if(live(c))close(c);rejectReason(fresh);await sync()});c.body.querySelector('[data-credit]').onclick=()=>openCredit(row);c.body.querySelector('[data-release]').onclick=()=>reasonAction(row,'release','Kuyruğa bırakma açıklaması')}
if(row.status==='finishing'){f.hidden=true;if(!row.own)thankYou(row)}await update()}
async function openCredit(row){
 const c=modal('Talebe bağlı Lidya yüklemesi');c.kind='credit';c.requestId=row.id;
 c.body.innerHTML=meta(row)+'<p class="pa-note">Müşterinin bu görüşmeye gönderdiği son dekont kanıt olarak otomatik eklenir. Bankadan ödeme tutarını ve referansını doğrulayın.</p><div class="pa-note" data-evidence-status role="status">Müşteri dekontu kontrol ediliyor…</div><button type="button" data-evidence-open hidden>Otomatik eklenen dekontu gör</button><form><label>Banka / sağlayıcı işlem referansı<input name="reference" required minlength="6" maxlength="100"></label><label class="pa-check"><input name="verified" type="checkbox" required>Ödeme tutarını ve işlem referansını bankadan/sağlayıcıdan doğruladım.</label><button type="submit" disabled>'+num(row.total)+' Lidya yükle</button></form>';
 const f=c.body.querySelector('form'),submit=f.querySelector('button'),view=c.body.querySelector('[data-evidence-open]');let photoId=null,loading=false,submitting=false,credited=false;
 async function evidence(){if(loading||submitting||credited||!live(c))return;loading=true;try{const data=await api('/requests/'+row.id+'/credit-evidence');if(!live(c)||submitting)return;photoId=data.photo_message_id;credited=data.credited;c.body.querySelector('[data-evidence-status]').textContent=credited?'Bu talebe bağlı yükleme tamamlanmış.':photoId?'Müşteri dekontu kanıt olarak otomatik eklendi. · '+stamp(data.created_at):'Müşterinin dekont göndermesi bekleniyor. Dekont geldiğinde kanıt otomatik eklenecek.';view.hidden=!photoId;submit.disabled=!photoId||credited;error(c,'')}catch(e){error(c,e.message);submit.disabled=true}finally{loading=false}}
 action(c,view,()=>loadPhoto(c,row,photoId));c.refresh=evidence;await evidence();
 f.onsubmit=async e=>{e.preventDefault();if(submitting||!photoId||credited)return;submitting=true;submit.disabled=true;const selectedPhoto=photoId;try{const fresh=await api('/requests/'+row.id+'/credit','POST',{photo_message_id:selectedPhoto,transaction_reference:f.elements.reference.value.trim(),verified:f.elements.verified.checked});if(!live(c))return;credited=true;c.refresh=null;c.body.innerHTML=meta(fresh)+'<p>Yükleme tamamlandı. Müşteri dekontu kanıta otomatik eklendi. Görüşmeye dönüp “İşlem onaylandı” ile talebi kapatabilirsiniz.</p>';window.ErisProfile?.refresh?.();await sync()}catch(e){error(c,e.message);if(live(c))submit.disabled=!photoId}finally{submitting=false}};
}

function transactionLabel(row){return 'İşlem #'+(/^[0-9]+$/.test(String(row.transaction_number))?String(row.transaction_number).padStart(6,'0'):String(row.transaction_number).toUpperCase())}
async function openHistoryDetail(id){
 const c=modal('Lidya geçmişi · İşlem');c.kind='history-detail';c.requestId=id;c.el.classList.add('pa-records-window');c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("İşlem yükleniyor…")??"İşlem yükleniyor…");try{const row=await api('/history/'+id);if(!live(c))return;c.el.querySelector('h2').textContent=transactionLabel(row);c.body.innerHTML=meta(row)+'<p class="pa-note">'+(row.credited?'Bu paketin bonus dahil Lidya yüklemesi tamamlanmıştır.':'Bu kayda bağlı Lidya yüklemesi yapılmamıştır.')+'</p>';if(['pending','connecting','chat','finishing'].includes(row.status)){const b=document.createElement('button');(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"Ödeme isteğine / görüşmeye git",[],"textContent"):b.textContent="Ödeme isteğine / görüşmeye git");b.onclick=()=>openRequest(row.id);c.body.append(b)}}catch(e){error(c,e.message)}
}
async function openHistory(){
 const c=modal('Lidya geçmişi');c.kind='customer-history';c.el.classList.add('pa-records-window');let page=1,loading=false,queued=null;
 c.body.innerHTML='<p class="pa-note">Ödeme istekleriniz ve Lidya yükleme sonuçları burada saklanır.</p><p data-history-summary role="status"></p><div class="pa-record-buttons"></div><nav class="pa-record-pages" aria-label="Lidya geçmişi sayfaları"><button type="button" data-history-next>Sonraki sayfa</button><span data-history-page></span><button type="button" data-history-prev>Önceki sayfa</button></nav>';
 async function load(target=page){if(!live(c))return;if(loading){if(target!==page)queued=target;return}loading=true;try{const d=await api('/history?page='+target);if(!live(c))return;page=d.page;c.body.querySelector('[data-history-summary]').textContent=num(d.total)+' işlem · Her sayfada 20 kayıt';c.body.querySelector('[data-history-page]').textContent='Sayfa '+page+' / '+d.pages;c.body.querySelector('[data-history-next]').disabled=page>=d.pages;c.body.querySelector('[data-history-prev]').disabled=page<=1;const list=c.body.querySelector('.pa-record-buttons');list.replaceChildren();if(!d.items.length)list.textContent=(globalThis.window?.LidyaI18n?.t?.("Henüz Lidya ödeme geçmişiniz yok.")??"Henüz Lidya ödeme geçmişiniz yok.");for(const row of d.items){const b=document.createElement('button');b.type='button';b.className='pa-record-button';b.dataset.historyId=row.id;const title=document.createElement('b'),sub=document.createElement('small');title.textContent=transactionLabel(row)+' · '+num(row.price_try)+' TL';sub.textContent=stamp(row.created_at)+' · '+num(row.total)+' Lidya · '+names[row.status];b.append(title,sub);b.onclick=()=>openHistoryDetail(row.id);list.append(b)}}catch(e){error(c,e.message)}finally{loading=false;if(queued!==null&&live(c)){const n=queued;queued=null;load(n)}}}
 c.body.querySelector('[data-history-next]').onclick=()=>load(page+1);c.body.querySelector('[data-history-prev]').onclick=()=>load(page-1);c.refresh=()=>load(page);await load();
}
async function openRecordsIndex(archive=false){
 const c=modal(archive?'DA log arşivi':'Ödeme kayıtları');c.kind='records-index';c.el.classList.add('pa-records-window');let page=1,loading=false,queuedPage=null;
 c.body.innerHTML='<div class="pa-record-toolbar"><button type="button" data-switch-archive></button><p class="pa-record-summary" role="status"></p></div><div class="pa-record-buttons"></div><nav class="pa-record-pages" aria-label="Ödeme kayıt sayfaları"><button type="button" data-prev>Önceki</button><span data-page></span><button type="button" data-next>Sonraki</button></nav>';
 c.body.querySelector('[data-switch-archive]').textContent=archive?'İnceleme bekleyen kayıtlara dön':'DA log arşivi';
 c.body.querySelector('[data-switch-archive]').onclick=()=>{close(c);openRecordsIndex(!archive)};
 async function load(target=page){if(!live(c))return;if(loading){if(target!==page)queuedPage=target;return}loading=true;try{const data=await api('/admin/records?page='+target+'&archive='+archive);if(!live(c))return;page=data.page;c.body.querySelector('.pa-record-summary').textContent=num(data.total)+' işlem · Her sayfada 20 kayıt'+(archive?' · Tüm kayıtlar kalıcı olarak saklanır.':' · Tüm aktif DA’lar inceleme onayı verdiğinde buradan kaldırılır.');c.body.querySelector('[data-page]').textContent='Sayfa '+page+' / '+data.pages;const prev=c.body.querySelector('[data-prev]'),next=c.body.querySelector('[data-next]');prev.disabled=page<=1;next.disabled=page>=data.pages;const list=c.body.querySelector('.pa-record-buttons');list.replaceChildren();if(!data.items.length)list.textContent=archive?'Henüz ödeme kaydı yok.':'İnceleme bekleyen ödeme kaydı yok.';for(const row of data.items){const b=document.createElement('button');b.type='button';b.className='pa-record-button';b.dataset.recordId=row.id;const title=document.createElement('b'),small=document.createElement('small');title.textContent=transactionLabel(row)+' · '+num(row.price_try)+' TL';small.textContent=stamp(row.created_at)+' · ID '+row.public_id+' · '+names[row.status]+' · '+(row.review_archived?'DA loglarında saklanıyor':num(row.reviewed_count)+' / '+num(row.required_count)+' DA inceledi'+(row.reviewed?' · Sizin onayınız kayıtlı':''));b.append(title,small);b.onclick=()=>openRecord(row.id);list.append(b)}}catch(e){error(c,e.message)}finally{loading=false;if(queuedPage!==null&&live(c)){const next=queuedPage;queuedPage=null;load(next)}}}
 c.body.querySelector('[data-prev]').onclick=()=>load(page-1);c.body.querySelector('[data-next]').onclick=()=>load(page+1);c.refresh=()=>load(page);await load();
}
async function openRecord(id){
 const c=modal('Ödeme kaydı');c.kind='record';c.requestId=id;c.el.classList.add('pa-records-window');c.body.textContent=(globalThis.window?.LidyaI18n?.t?.("Kayıt yükleniyor…")??"Kayıt yükleniyor…");
 try{let row=await api('/admin/records/'+id);if(!live(c))return;c.el.querySelector('h2').textContent=transactionLabel(row);c.body.innerHTML=meta(row)+'<h3>Yükleme kaydı</h3><div class="pa-note" data-operation></div><h3>Konuşma ve dekontlar</h3><div class="pa-chat-log"></div><button type="button" data-messages-more>Daha fazla mesaj</button><section class="pa-record-review"><p role="status" data-review-state></p><button type="button" data-review>Okudum, onayladım</button></section>';
 const op=row.operation;c.body.querySelector('[data-operation]').textContent=op?'İşlemi yapan: '+op.admin_name+' ('+op.admin_role+')\nTarih: '+stamp(op.created_at)+'\nYüklenen Lidya: '+num(op.amount)+'\nÖnceki bakiye: '+num(op.before)+'\nSonraki bakiye: '+num(op.after)+(row.transaction_reference?'\nÖdeme referansı: '+row.transaction_reference:''):'Bu isteğe bağlı Lidya yüklemesi yok.';
 function reviewState(){const text=c.body.querySelector('[data-review-state]'),b=c.body.querySelector('[data-review]');text.textContent=row.review_archived?'Tüm DA incelemeleri tamamlandı. Kayıt DA log arşivinde korunuyor.':num(row.reviewed_count)+' / '+num(row.required_count)+' aktif DA inceleme onayı verdi.'+(row.reviewed?' Sizin onayınız kayıtlı.':'')+(!row.can_review?' Devam eden işlem tamamlandıktan sonra onay verebilirsiniz.':'');b.disabled=row.reviewed||!row.can_review;b.textContent=row.reviewed?'İnceleme onayınız kayıtlı':'Okudum, onayladım'}reviewState();
 action(c,c.body.querySelector('[data-review]'),async()=>{row=await api('/admin/records/'+id+'/review','POST',{});if(!live(c))return;reviewState();if(row.review_archived){close(c);toast('Tüm DA’lar inceledi. Kayıt DA log arşivinde saklanıyor.')}for(const view of [...stack])if(view.kind==='records-index'&&view.refresh)await view.refresh()});
 let messageAfter=0;const messages=async()=>{const d=await api('/admin/records/'+id+'/messages?after='+messageAfter);if(!live(c))return;for(const m of d.items){c.body.querySelector('.pa-chat-log').append(messageNode(c,row,m,true));messageAfter=m.id}c.body.querySelector('[data-messages-more]').hidden=!d.next};action(c,c.body.querySelector('[data-messages-more]'),messages);await messages();
 }catch(e){error(c,e.message)}
}

function install(){if(window.ErisPurchases){window.ErisPurchases.open=openPackages;window.ErisPurchases.openAdmin=()=>openQueue(false)}}
async function tick(){clearTimeout(timer);if(account!==token())reset();install();if(token()&&!document.hidden)await sync();timer=setTimeout(tick,5000)}
window.ErisPaymentAssistance={open:openPackages,openHistory,choose,openRecord,openQueue:()=>openQueue(false),openRecords:()=>openQueue(true),openRequest,openCredit,renderInbox,sync};
window.addEventListener('erischat:auth',()=>{reset();tick()});document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',tick,{once:true});else tick();
})();





