/* Lidya management workspace. Existing specialist workflows stay authoritative. */
(()=>{'use strict';
const base=(window.ERISCHAT_API_BASE||window.ERIS_API||localStorage.getItem('erischat.apiBase')||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'').replace(/\/v1$/,'');
const token=()=>localStorage.getItem('erischat.accessToken.v1')||localStorage.getItem('erischat_access_token')||'';
const states=new WeakMap();
const AW_LABEL=Symbol('aw-system-label');
const awLabel=(key,args=[])=>({[AW_LABEL]:key,args});
const awLocale=()=>window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR';
const awFormat=(key,args=[])=>window.LidyaI18n?.format?.(key,args)??key.replace(/[{]([0-9]+)[}]/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
const awBind=(node,key,args=[])=>{if(window.LidyaI18n?.bindText)window.LidyaI18n.bindText(node,key,args);else node.textContent=awFormat(key,args);};
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined){if(text?.[AW_LABEL]!==undefined)awBind(n,text[AW_LABEL],text.args);else n.textContent=String(text);}return n;};
const normalize=s=>String(s||'').toLocaleLowerCase('tr-TR').replace(/ı/g,'i').normalize('NFKD').replace(/\p{M}/gu,'');
const roleName=r=>r||'Kullanıcı';
const date=v=>v?new Date(v).toLocaleString('tr-TR'):'—';
const statusName=s=>({pending:'Karar bekliyor',executed:'Uygulandı',rejected:'Reddedildi',cancelled:'Geri çekildi'})[s]||s;
function alive(s){return s.panel.isConnected&&s.access===token();}
async function request(s,path,method='GET',body){
 if(!alive(s))throw Error('Oturum değişti. Yönetim menüsünü yeniden açın.');
 const version=s.generation;const response=await fetch(base+path,{method,cache:'no-store',headers:{Authorization:'Bearer '+s.access,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!alive(s))throw Error('Oturum değişti. Yönetim menüsünü yeniden açın.');
 if(version!==s.generation)throw Error('Görünüm değişti; güncel ekranı kullanın.');
 const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(typeof data.detail==='string'?data.detail:response.status===422?'Form alanlarını kontrol edin.':'İşlem tamamlanamadı ('+response.status+').');return data;
}
function note(parent,text,error=false){const p=el('p',error?'aw-notice aw-error':'aw-notice',text);p.setAttribute('role',error?'alert':'status');parent.append(p);return p;}
function button(parent,title,run,cls=''){const b=el('button','aw-button '+cls,title);b.type='button';b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await run();}catch(e){if(parent.isConnected)note(parent,(window.LidyaI18n?.displayError?.(e.message)??e.message),true);}finally{b.disabled=false;}};parent.append(b);return b;}
function info(parent,key,value){const line=el('div','aw-pair');line.append(el('dt','',key),el('dd','',value??'—'));parent.append(line);}
function card(parent,title){const c=el('article','aw-card');if(title)c.append(el('h4','',title));parent.append(c);return c;}
function fields(parent,specs,send,submit){
 const f=el('form','aw-form'),inputs={};for(const spec of specs){const label=el('label','aw-field'),caption=el('span','',spec.title),i=el(spec.options?'select':spec.type==='textarea'?'textarea':'input');if(i.tagName==='INPUT')i.type=spec.type||'text';i.name=spec.name;i.required=spec.required!==false;
 if(spec.options)for(const [value,text] of Object.entries(spec.options)){const option=el('option','',text);option.value=value;i.append(option);}i.value=spec.value??'';
 for(const name of ['min','max','step'])if(spec[name]!==undefined)i[name]=spec[name];
 if(spec.maxLength)i.maxLength=spec.maxLength;if(spec.minLength)i.minLength=spec.minLength;if(spec.pattern)i.pattern=spec.pattern;if(spec.autocomplete)i.autocomplete=spec.autocomplete;
 inputs[spec.name]=i;label.append(caption,i);f.append(label);}
 const result=el('p','aw-result');result.setAttribute('role','status');const b=el('button','aw-button aw-primary',send);b.type='submit';f.append(b,result);parent.append(f);
 f.onsubmit=async e=>{e.preventDefault();if(b.disabled||!f.reportValidity())return;b.disabled=true;const processing=(window.LidyaI18n?.t?.('İşleniyor…')??'İşleniyor…');result.textContent=processing;try{await submit(Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value])),result);if(result.isConnected&&result.textContent===processing)result.textContent='Kaydedildi.';}catch(error){if(result.isConnected){result.textContent=(window.LidyaI18n?.displayError?.(error.message)??error.message);result.setAttribute('role','alert');}}finally{b.disabled=false;}};return {f,inputs,result};
}
function stage(s,title,description){s.generation++;s.body.replaceChildren();const nav=el('nav','aw-nav');button(nav,awLabel('← Yönetim menüsü'),s.back);s.body.append(nav,el('h3','aw-title',title));if(description)note(s.body,description);return s.generation;}

// id-sorgu-v2: DA-scoped directory, precise counts, and detailed account view.
function directory(s,options={}){
 const version=stage(s,options.staff?'Yönetici kadrosu':'Kullanıcı ve Sistem Denetim Merkezi','Veriler canlı veritabanından alınır. Aktif hesap, çevrimiçi anlamına gelmez.');
 if(!options.staff){
  const metrics=el('section','aw-grid');s.body.append(metrics);
  request(s,'/v1/admin/workspace/users/statistics').then(d=>{
   if(!alive(s)||version!==s.generation)return;
   metrics.replaceChildren();
   for(const [name,key] of [['Toplam kullanıcı','total_users'],['Aktif hesap','active_accounts'],['Pasif hesap','inactive_accounts'],['Bugün kayıt olan','registered_today'],['Son 30 gün kayıt','registered_last_30_days'],['VIP kullanıcı','vip_accounts'],['Yetkili hesap','staff_accounts']]){
    const c=card(metrics,name);c.append(el('strong','',Number(d[key]||0).toLocaleString('tr-TR')));
   }
   note(metrics,awLabel('Çevrimiçi kullanıcı bu istatistiklere dahil değildir; ayrı canlı bağlantı verisi gerekir.'));
  }).catch(e=>{if(alive(s)&&version===s.generation)note(metrics,awLabel("İstatistikler alınamadı: {0}",[e.message]),true);});
 }
 fields(s.body,[{name:'q',title:'Kullanıcı adı, profil ID veya sistem ID',value:options.q||'',required:false,maxLength:100},{name:'role',title:'Rol',value:options.role||(options.staff?'STAFF':''),required:false,options:{'':'Tümü',STAFF:'Tüm yetkililer',USER:'Standart kullanıcı',SA:'SA',UA:'UA',FA:'FA',DA:'DA'}},{name:'active',title:'Hesap durumu',value:options.active||'all',options:{all:'Tümü',active:'Aktif',inactive:'Pasif'}}],'Sorgula',v=>directory(s,{...v,staff:options.staff}));
 const summary=el('p','aw-notice','Sonuçlar yükleniyor…');s.body.append(summary);
 const list=el('div','aw-grid');s.body.append(list);
 const navigation=el('div','aw-actions');s.body.append(navigation);
 const more=button(navigation,awLabel('Sonraki 20 kullanıcı'),async()=>{if(!after)return;params.set('after',after);const d=await request(s,'/v1/admin/workspace/users?'+params);if(!alive(s)||s.generation!==version)return;paint(d.items);after=d.next_after;more.hidden=!after;loaded+=d.items.length;awBind(summary,'Eşleşen {0} kullanıcı · Gösterilen {1}',[()=>Number(d.total_matching||0).toLocaleString(awLocale()),loaded]);});
 more.hidden=true;let after=null,loaded=0;
 const params=new URLSearchParams({limit:'20',q:options.q||'',role:options.role||(options.staff?'STAFF':''),active:options.active||'all'});
 const paint=items=>{for(const p of items){const c=card(list,p.nickname),d=el('dl','aw-facts');info(d,awLabel('Profil ID'),p.public_id);info(d,awLabel('Rol'),roleName(p.role));info(d,awLabel('Hesap'),p.is_active?'Aktif':'Pasif');info(d,awLabel('Kayıt tarihi'),date(p.created_at));c.append(d);button(c,awLabel('Hesabı ayrıntılı incele'),()=>profile(s,p.id,options.staff?'roles':'lookup'));}};
 request(s,'/v1/admin/workspace/users?'+params).then(d=>{if(!alive(s)||s.generation!==version)return;paint(d.items);loaded=d.items.length;awBind(summary,'Eşleşen {0} kullanıcı · Gösterilen {1}',[()=>Number(d.total_matching||0).toLocaleString(awLocale()),loaded]);after=d.next_after;more.hidden=!after;if(!d.items.length)note(list,awLabel('Bu filtrelerde kullanıcı bulunamadı.'));}).catch(e=>{if(alive(s)&&version===s.generation)awBind(summary,'Sorgu hatası: {0}',[e.message]);});
 if(options.staff)button(s.body,awLabel('Rol talepleri ve kararlar'),()=>roleRequests(s));
}
async function profile(s,id,kind='lookup'){
 const version=stage(s,'Kullanıcı Hesap İncelemesi','Bu görünüm salt okunur; hassas bilgiler yalnızca DA oturumu içinde sorgulanır.');
 const person=await request(s,'/v1/admin/workspace/users/'+encodeURIComponent(id));if(!alive(s)||s.generation!==version)return;
 const sections=[
  ['Kimlik ve hesap',[['Kullanıcı adı',person.nickname],['Profil ID',person.public_id],['Sistem ID',person.id],['Doğrulanmış / kayıtlı e-posta',(person.emails||[]).join(', ')||'Kayıt yok'],['Rol',roleName(person.role)],['Hesap',person.is_active?'Aktif':'Pasif'],['Kayıt tarihi',date(person.created_at)],['Son profil güncellemesi',date(person.updated_at)],['Profil tamamlandı mı?',person.profile_completed?'Evet':'Hayır'],['Cinsiyet',person.gender||'Belirtilmedi'],['Biyografi',person.bio||'Yok'],['Koşulları kabul tarihi',date(person.terms_accepted_at)]]],
  ['Bakiye, VIP ve ödeme özeti',[['Lidya bakiyesi',person.balance],['Lidya Gem',person.gem_balance],['VIP seviyesi',person.vip_level],['Yükleme sipariş kaydı',person.orders],['Google Play makbuz kaydı',person.google_play_receipts],['Bayi transferi alınan',person.dealer_transfers_received],['Ödeme temsilcisi talebi',person.assisted_payment_requests]]],
  ['Oyun ve sosyal hesap',[['Kayıtlı oyun bahisleri',person.game_bets],['Oluşturulan odalar',person.owned_rooms],['Aile üyelik kaydı',person.family_memberships]]],
  ['Moderasyon ve güvenlik özeti',[['Aktif hesap/cihaz yaptırımı',person.active_account_bans],['Aktif sohbet yaptırımı',person.active_chat_bans],['Açık olay dosyası',person.open_cases]]]
 ];
 for(const [heading,entries] of sections){const c=card(s.body,heading),d=el('dl','aw-facts');for(const [k,v] of entries)info(d,k,v??'—');c.append(d);}
 const actions=el('div','aw-actions');s.body.append(actions);
 button(actions,awLabel('Profil ID kopyala'),async()=>{if(!navigator.clipboard?.writeText)throw Error('Tarayıcı panoya yazmayı desteklemiyor');await navigator.clipboard.writeText(person.public_id);note(actions,awLabel('Profil ID kopyalandı.'));});
 button(actions,awLabel('Lidya ve satın alım denetimi'),()=>window.LidyaManagementCenter.open('finance',{target:person.public_id}));
 button(actions,awLabel('Yetkili işlem geçmişi'),()=>window.LidyaManagementCenter.open('audit',{actor:person.public_id}));
 button(actions,awLabel('İlgili olay dosyaları'),()=>window.LidyaManagementCenter.open('cases',{q:person.public_id}));
 button(actions,awLabel('← Kullanıcı dizinine dön'),()=>directory(s,{staff:kind==='roles'}));
 idInsightsV3(s,person,version);
 if(person.can_request_role)button(actions,awLabel('Doğrudan yetki ver / kaldır'),()=>roleForm(s,person));
 if(kind==='deleteaccount')deleteForm(s,person);
 else if(kind==='roles'&&person.can_request_role)roleForm(s,person);
 else if(person.can_delete)button(actions,awLabel('Hesap silme ön kontrolü'),()=>profile(s,person.id,'deleteaccount'));
}
// id-sorgu-v3: read-only, DA-only additional account sections and paged records.
function insightsPairs(parent, rows){
 const dl=el('dl','aw-facts');
 for(const [label,value] of rows)info(dl,label,value??'Kayıtlı değil');
 parent.append(dl);
}
async function idInsightsV3(s,person,version){
 const host=el('section','aw-insights-v3');s.body.append(host);
 const loading=note(host,awLabel('Sosyal, VIP, güvenlik ve mali özet sorgulanıyor…'));
 try{
  const data=await request(s,'/v1/admin/workspace/users/'+encodeURIComponent(person.id)+'/insights');
  if(!alive(s)||s.generation!==version||!host.isConnected)return;
  loading.remove();
  const sections=[
   ['Sosyal hesap istatistikleri',[
    ['Takipçiler',data.social.followers],['Takip edilen',data.social.following],
    ['Paylaşım kaydı',data.social.posts_recorded],['Story kaydı',data.social.stories_recorded],
    ['Yorum kaydı',data.social.comments_recorded],['Profil ziyaretçi kaydı',data.social.profile_visit_records],
    ['Engellenen kullanıcı',data.social.blocked_users]
   ]],
   ['Oda ve aile bilgileri',[
    ['Sahip olunan oda',data.rooms.owned],['Oda üyelik kaydı',data.rooms.member_records],
    ['Takip edilen oda',data.rooms.followed_rooms],['Oda moderatörlüğü kaydı',data.rooms.moderator_records],
    ['Aileler',data.rooms.families.map(x=>x.name+' ('+x.role+')').join(' · ')||'Kayıtlı değil'],
    ['Son sahip olunan odalar',data.rooms.rooms.map(x=>x.name+' · '+x.public_id+(x.active?' · Aktif':' · Pasif')).join(' | ')||'Kayıtlı değil']
   ]],
   ['VIP ve geçmiş ödeme kayıtları',[
    ['VIP seviyesi',data.vip.level],['Kazanılmış VIP seviyesi',data.vip.earned_level],
    ['VIP döngüsü başlangıcı',date(data.vip.cycle_start)],['VIP döngüsü bitişi',date(data.vip.cycle_end)],
    ['VIP döngüsü kaydedilmiş alım',data.vip.cycle_purchased],
    ['Kayıtlı toplam VIP alımı',data.vip.total_purchased_recorded],
    ['Sipariş kaydı',data.finance.orders_recorded],['Google Play makbuz kaydı',data.finance.play_receipts_recorded],
    ['Temsilci yükleme talebi',data.finance.assisted_requests_recorded],
    ['Alınan bayi transferi',data.finance.dealer_transfers_received],
    ['Yönetici Lidya ekleme kaydı',data.finance.manual_credits_recorded],
    ['VIP makbuz kaydı',data.finance.vip_receipts_recorded],
    ['Referans kodu kullanımı',data.finance.referral_redemptions]
   ]],
   ['Oyun ve iletişim',[
    ['Bahis kaydı',data.games.bets_recorded],['Oyun sonucu kaydı',data.games.plays_recorded],
    ['Kayıtlı ses/görüntülü arama',data.communication.calls_recorded]
   ]],
   ['Güvenlik ve moderasyon geçmişi',[
    ['Hesap yasağı kayıtları',data.security.account_ban_records],
    ['Sohbet yasağı kayıtları',data.security.chat_ban_records],
    ['Oda yasağı kayıtları',data.security.room_ban_records],
    ['Alınan şikâyet kaydı',data.security.reports_received],
    ['Gönderilen şikâyet kaydı',data.security.reports_sent],
    ['Hedefe bağlı yönetici denetim kaydı',data.security.admin_audit_records]
   ]]
  ];
  for(const [title,rows] of sections){const c=card(host,title);insightsPairs(c,rows);}
  note(host,data.note);
  const actions=el('div','aw-actions');host.append(actions);
  for(const [key,title] of [
   ['social','Sosyal etkinlik geçmişi'],['rooms','Oda etkinliği geçmişi'],
   ['gifts','Hediye geçmişi'],['moderation','Yaptırım ve denetim geçmişi']
  ])button(actions,title,()=>openIdActivityV3(s,person,key));
  button(actions,awLabel('Oyun ve satın alım geçmişine git'),()=>{
   if(!window.LidyaManagementCenter?.open)throw Error('Mali denetim modülü yüklenemedi');
   return window.LidyaManagementCenter.open('finance',{target:person.public_id});
  });
 }catch(e){if(host.isConnected){loading.remove();note(host,awLabel("Ayrıntılı sorgu yüklenemedi: {0}",[e.message]),true);}}
}
async function openIdActivityV3(s,person,category){
 s.panel.querySelector('[data-id-activity-v3]')?.remove();
 const overlay=el('div','');overlay.dataset.idActivityV3='';
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483100;background:#000b;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box';
 const modal=el('section','aw-card');modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');
 const labels={social:'Sosyal etkinlik',rooms:'Oda geçmişi',gifts:'Hediye geçmişi',moderation:'Yaptırım ve denetim'};
 modal.setAttribute('aria-label',labels[category]||'Hesap geçmişi');
 modal.style.cssText='box-sizing:border-box;width:min(580px,100%);max-height:calc(100dvh - 30px);display:flex;flex-direction:column;gap:10px;background:var(--ui-panel,#261d17);color:var(--ui-ink,#f8e3b7);border:1px solid #b99353;border-radius:16px;padding:14px';
 const heading=el('div','aw-actions');const title=el('h3','',labels[category]+' · '+person.public_id);
 const closeBtn=el('button','aw-button','✕ Kapat');closeBtn.type='button';closeBtn.onclick=()=>overlay.remove();heading.append(title,closeBtn);
 const body=el('div','');body.style.cssText='overflow-y:auto;min-height:0;flex:1;overscroll-behavior:contain';
 const footer=el('div','aw-actions');const prev=el('button','aw-button','‹ Önceki');const next=el('button','aw-button','Sonraki ›');
 prev.type=next.type='button';const status=el('span','','Sayfa 1');footer.append(prev,status,next);modal.append(heading,body,footer);overlay.append(modal);s.panel.append(overlay);
 overlay.onclick=e=>{if(e.target===overlay)overlay.remove();};
 closeBtn.focus({preventScroll:true});let page=1,seq=0;
 async function load(wanted){
  const requestId=++seq;prev.disabled=next.disabled=true;body.replaceChildren(el('p','','Kayıtlar yükleniyor…'));
  try{
   const params=new URLSearchParams({category,page:String(wanted)});
   const data=await request(s,'/v1/admin/workspace/users/'+encodeURIComponent(person.id)+'/activity?'+params);
   if(!overlay.isConnected||requestId!==seq)return;
   page=data.page;body.replaceChildren();
   const total=el('p','',data.total+' kayıt');body.append(total);
   if(!data.items.length)body.append(el('p','','Kayıt bulunamadı.'));
   for(const entry of data.items){
    const c=card(body,entry.source+' · '+date(entry.created_at));
    insightsPairs(c,[['Ayrıntı',entry.detail],['Tutar (varsa)',entry.amount||'—'],['Kayıt ID',entry.id]]);
   }
   status.textContent='Sayfa '+data.page+' / '+data.total_pages;
   prev.disabled=!data.has_previous;next.disabled=!data.has_next;body.scrollTop=0;
  }catch(e){if(overlay.isConnected){body.replaceChildren();note(body,(window.LidyaI18n?.displayError?.(e.message)??e.message),true);status.textContent=(globalThis.window?.LidyaI18n?.t?.("Sorgu hatası")??"Sorgu hatası");}}
 }
 prev.onclick=()=>load(page-1);next.onclick=()=>load(page+1);
 await load(1);
}

function roleForm(s,p){
 s.body.querySelector('[data-role-proposal]')?.remove();
 const c=card(s.body,awLabel('DA · Doğrudan Yetki Yönetimi'));c.dataset.roleProposal='';
 note(c,'Hedef: '+p.nickname+' · '+p.public_id+' · Güncel rol: '+roleName(p.role)+' — DA tek işlemle yetki verir veya kaldırır. İkinci onay ve talep oluşturma yoktur. İşlem denetime kaydedilir.');
 fields(c,[{name:'role',title:'Atanacak rol',options:{'':'Yetkiyi kaldır / Standart kullanıcı',SA:'SA · Destek',UA:'UA · Talep',FA:'FA · Karar',DA:'DA · Sistem'},required:false,value:p.role||''}],
 'Yetkiyi doğrudan uygula',async v=>{
  const selected=v.role||null;
  if(selected===(p.role||null))throw Error('Seçilen rol mevcut rolle aynı.');
  const result=await request(s,'/v1/admin/workspace/users/'+encodeURIComponent(p.id)+'/direct-role','POST',{
   role:selected,confirm_public_id:p.public_id,expected_snapshot:p.role_snapshot
  });
  await profile(s,p.id,'roles');
  if(result.realtime_refresh_pending)note(s.body,awLabel('Yetki kaydedildi; kullanıcının oturumunu yenilemesi gerekebilir.'));
  else note(s.body,awLabel("Yetki doğrudan güncellendi. Yeni rol: {0}",[result.role||(()=>awFormat('Standart kullanıcı'))]));
 });
}
async function roleRequests(s,options={}){
 const version=stage(s,'Yetki değişikliği talepleri','DA rol kararlarını doğrudan uygulayabilir; tüm işlemler denetlenir. Sonuçlanan talepler tekrar uygulanmaz.');
 fields(s.body,[{name:'status',title:'Durum',value:options.status||'pending',options:{pending:'Karar bekliyor',executed:'Uygulandı',rejected:'Reddedildi',cancelled:'Geri çekildi',all:'Tümü'}}],'Filtrele',v=>roleRequests(s,v));
 const params=new URLSearchParams({status:options.status||'pending',limit:'20'}),data=await request(s,'/v1/admin/workspace/role-requests?'+params);if(!alive(s)||s.generation!==version)return;const list=el('div','aw-grid');s.body.append(list);
 const paint=items=>items.forEach(r=>{const c=card(list,'Yetki talebi #'+r.id+' · '+r.target_name),d=el('dl','aw-facts');for(const [k,v] of [['Profil ID',r.target_public_id],['Önceki rol',roleName(r.previous_role)],['Talep edilen',r.requested_role||'Yetki kaldırma'],['Durum',statusName(r.status)],['Talep sahibi',r.requester_public_id?(r.requester_name+' · '+r.requester_public_id):r.requester_id],['Gerekçe',r.reason],['Açılış',date(r.created_at)],['Karar veren',r.reviewer_public_id?(r.reviewer_name+' · '+r.reviewer_public_id):r.reviewer_id],['Karar gerekçesi',r.decision_note],['Karar zamanı',date(r.decided_at)]])info(d,k,v);c.append(d);
 if(r.can_decide||r.can_cancel)fields(c,[{name:'action',title:'Karar',options:r.can_decide?{'':'Karar seçin',approve:'Onayla ve uygula',reject:'Reddet'}:{cancel:'Talebi geri çek'}},{name:'note',title:'Gerekçeli karar',type:'textarea',minLength:20,maxLength:2000}],'Kararı kaydet',async v=>{const decided=await request(s,'/v1/admin/workspace/role-requests/'+r.id+'/decision','POST',v);await roleRequests(s,options);note(s.body,'Yetki talebi #'+r.id+': '+statusName(decided.status)+'.');if(decided.realtime_refresh_pending)note(s.body,awLabel('Yetki değişikliği kaydedildi. Canlı rozet/görünürlük güncellemesi gecikti; ilgili hesabın oturumunu yenileyin.'));});
 });paint(data.items);if(!data.items.length)note(list,awLabel('Bu durumda yetki talebi yok. Kadrodan bir hesap seçerek gerekçeli talep açabilirsiniz.'));let before=data.next_before;if(before)button(s.body,awLabel('Daha fazla talep'),async()=>{if(!before)return;params.set('before',before);const d=await request(s,'/v1/admin/workspace/role-requests?'+params);if(!alive(s)||s.generation!==version)return;paint(d.items);before=d.next_before;});button(s.body,awLabel('Kadroya ve rol talebine dön'),()=>directory(s,{staff:true}));
}
function deleteForm(s,p){
 const c=card(s.body,awLabel('Kalıcı hesap silme'));if(!p.can_delete){note(c,awLabel('Kendi hesabınız veya yönetici hesabı bu panelden silinemez.'),true);return;}
 note(c,awLabel('Bu işlem kalıcıdır. Hesapla ilişkili veriler mevcut güvenli silme kurallarına göre kaldırılır. Şema güvenli silmeye izin vermezse işlem geri alınır.'));
 fields(c,[{name:'confirm',title:'Profil ID değerini aynen yazın: '+p.public_id,maxLength:64},{name:'ack',title:'Kalıcı silme onayı',options:{'':'Seçin',delete:'Kalıcı silme işlemini onaylıyorum'}}],'Hesabı kalıcı sil',async(v,result)=>{if(v.confirm!==p.public_id)throw Error('Profil ID onayı eşleşmedi.');if(v.ack!=='delete')throw Error('Kalıcı silme onayı gerekli.');await request(s,'/v1/admin/account-deletion/'+encodeURIComponent(p.id),'DELETE');c.replaceChildren();note(c,awLabel('Hesap silme işlemi tamamlandı.'));button(c,awLabel('Kullanıcı dizinine dön'),()=>directory(s));});
}
async function ghost(s){stage(s,'Ghost Mode','Mevcut oturum görünürlüğünü açıkça seçin.');const me=await request(s,'/v1/admin/me');if(!alive(s))return;note(s.body,'Mevcut durum: '+(me.ghost_mode?'Açık':'Kapalı'));fields(s.body,[{name:'enabled',title:'İstenen durum',value:me.ghost_mode?'false':'true',options:{true:'Aç',false:'Kapat'}}],'Durumu uygula',async v=>{const d=await request(s,'/v1/admin/ghost-mode','PATCH',{enabled:v.enabled==='true'});note(s.body,'Ghost Mode '+(d.enabled?'açıldı.':'kapatıldı.'));});}

const desk='/v1/admin/operations-desk';
const phaseNames={pending:'Bekliyor',awaiting_ready:'Müşteri onayı bekleniyor',active:'Canlı görüşme',closed:'Kapandı',connecting:'Bağlantı onayı',chat:'Ödeme görüşmesi',rejecting:'Ret hazırlanıyor',finishing:'Sonuç hazırlanıyor',approved:'Onaylandı',rejected:'Reddedildi',cancelled:'İptal',draft:'Taslak',published:'Yayınlandı',discarded:'Kapatıldı',triage:'Ön değerlendirme',planned:'Planlandı',in_progress:'Çalışılıyor',completed:'Tamamlandı',declined:'Uygun bulunmadı',exhausted:'Kullanım sınırı doldu'};
const pname=v=>phaseNames[v]||v;
function launch(s,module,method,...args){if(!alive(s))throw Error('Oturum değişti.');if(typeof window[module]?.[method]!=='function')throw Error('İlgili araç yüklenemedi. Sayfayı yenileyin.');window.ErisAdmin.launchTool(()=>window[module][method](...args));}
function facts(parent,values){const d=el('dl','aw-facts');for(const [k,v] of values)info(d,k,v);parent.append(d);}
async function pageList(s,params){
 const version=stage(s,params.title,params.description);if(params.intro)params.intro();
 if(params.specs.length)fields(s.body,params.specs.map(f=>({...f,value:params.options[f.name]??f.value})), 'Filtrele',v=>params.reload(v));
 const list=el('div','aw-grid');s.body.append(list);const query=new URLSearchParams(params.options);let before=null;
 const load=async append=>{if(append){if(!before)return;query.set('before',before);}const data=await request(s,params.path+'?'+query);if(!alive(s)||s.generation!==version)return;if(!append)list.replaceChildren();const items=Array.isArray(data)?data:data.items;items.forEach(row=>params.paint(list,row));if(!items.length)note(list,awLabel('Bu filtrelerde kayıt yok.'));before=data.next_before||data.next;more.hidden=!before;};
 const more=button(s.body,awLabel('Daha fazla kayıt'),()=>load(true));more.hidden=true;await load(false);
}
async function sourcePanel(s,kind,id,back){
 const version=stage(s,'Kayıt takibi · '+({support:'Destek',payment:'Ödeme',referral:'Referans',feedback:'Geri bildirim',appeal:'İtiraz',ban:'Yaptırım'})[kind]+' #'+id,'İç notlar müşteriye gönderilmez. Olay dosyasına yalnız yazdığınız özet ve kaynak kimliği aktarılır.');button(s.body,awLabel('← Kayda dön'),back);
 const data=await request(s,desk+'/sources/'+kind+'/'+id);if(!alive(s)||s.generation!==version)return;
 if(data.case_id)button(s.body,awLabel('Bağlı olay dosyasını aç'),()=>window.LidyaManagementCenter.open('cases',{caseId:data.case_id}));
 const n=card(s.body,awLabel('İç inceleme notu')),key=crypto.randomUUID();fields(n,[{name:'note',title:'Not',type:'textarea',minLength:20,maxLength:2000}],'İç notu kaydet',async v=>{await request(s,desk+'/sources/'+kind+'/'+id+'/notes','POST',{...v,request_key:key});await sourcePanel(s,kind,id,back);});
 if(!data.case_id){const c=card(s.body,awLabel('Olay incelemesine aktar'));fields(c,[{name:'category',title:'Dosya kategorisi',options:{other:'Diğer',fraud:'Mali inceleme',account_safety:'Hesap güvenliği',harassment:'Taciz / rahatsızlık',room_abuse:'Oda ihlali'}},{name:'summary',title:'İnceleme özeti',type:'textarea',minLength:20,maxLength:3000}],'Bağlı olay dosyası aç',async v=>{const r=await request(s,desk+'/sources/'+kind+'/'+id+'/case','POST',v);await sourcePanel(s,kind,id,back);note(s.body,awLabel("Bağlı olay dosyası #{0} hazır.",[r.case_id]));});}
 const list=card(s.body,awLabel('İşlem geçmişi'));let before=data.next_before;
 const paint=rows=>rows.forEach(r=>{const c=card(list,r.actor_name+' · '+date(r.created_at));facts(c,[['İşlem',({internal_note:'İç inceleme notu',case_linked:'Olay dosyası bağı',feedback_ack:'Okuma onayı',feedback_updated:'İş takibi güncellemesi',code_created:'Kod oluşturuldu',code_cancelled:'Kod iptal edildi',code_state:'Kod aktiflik değişikliği',decision_approve:'Yaptırım onayı',decision_reject:'Yaptırım reddi',appeal_created:'İtiraz açıldı',appeal_approve:'İtiraz onayı',appeal_reject:'İtiraz reddi'})[r.action]||r.action]]);let text=r.note;try{const j=JSON.parse(text);text=[j.from&&('Önceki: '+pname(j.from)),j.to&&('Yeni: '+pname(j.to)),j.reason,j.explanation].filter(Boolean).join('\n');}catch{}c.append(el('p','aw-prose',text));});paint(data.items);
 if(before)button(list,awLabel('Önceki işlem kayıtları'),async()=>{if(!before)return;const page=await request(s,desk+'/sources/'+kind+'/'+id+'?before='+before);if(!alive(s)||s.generation!==version)return;paint(page.items);before=page.next_before;});
}
async function supportDesk(s,options={}){
 const opts={q:'',phase:'all',category:'',days:'30',...options};
 await pageList(s,{title:'Destek çalışma masası',description:'Yalnız size atanmış veya şu anda size teklif edilmiş görüşmeler. Kapalı kayıtlar da aynı görev kapsamına tabidir.',options:opts,path:desk+'/support',reload:v=>supportDesk(s,v),specs:[{name:'q',title:'Talep no / konu',required:false,maxLength:100},{name:'phase',title:'Görüşme aşaması',options:{all:'Tümü',pending:'Yeni teklif',awaiting_ready:'Müşteri onayı',active:'Canlı görüşme',closed:'Kapalı'}},{name:'category',title:'Kategori',required:false,options:{'':'Tümü',account:'Hesap',payment:'Ödeme',room:'Oda',safety:'Güvenlik',other:'Diğer'}},{name:'days',title:'Tarih',options:{7:'Son 7 gün',30:'Son 30 gün',90:'Son 90 gün',365:'Son 365 gün'}}],paint:(list,r)=>{const c=card(list,'Destek #'+r.id+' · '+r.subject);facts(c,[['Kategori',r.category],['Aşama',pname(r.phase)],['Yeni müşteri mesajı',r.unread],['Açılış',date(r.created_at)]]);button(c,r.phase==='closed'?'Görüşme geçmişini aç':'Görüşmeyi aç',()=>launch(s,'ErisSupport','openAssigned',r.id));button(c,awLabel('İç not ve olay incelemesi'),()=>sourcePanel(s,'support',r.id,()=>supportDesk(s,opts)));}});
}
async function referralDesk(s,options={}){
 const opts={q:'',state:'all',kind:'',...options};
 const created=async r=>{await referralDesk(s,{q:r.code,state:'all',kind:''});const result=card(s.body,awLabel('Kod oluşturuldu'));result.append(el('p','aw-code',r.code));button(result,awLabel('Kodu kopyala'),()=>navigator.clipboard.writeText(r.code));};
 await pageList(s,{title:'Referans kodu yönetimi',description:'Özel veya standart kod oluşturma, kullanım sınırı, ödül geçmişi ve gerekçeli durum yönetimi.',options:opts,path:desk+'/referrals',reload:v=>referralDesk(s,v),specs:[{name:'q',title:'Kod içinde ara',required:false},{name:'kind',title:'Kod türü',required:false,options:{'':'Tümü',USER:'USER',TANIDIK:'TANIDIK',CUSTOM:'Özel referans'}},{name:'state',title:'Durum',options:{all:'Tümü',active:'Aktif',exhausted:'Kullanım sınırı doldu',cancelled:'Pasif / iptal edildi'}}],intro:()=>{
  const custom=card(s.body,awLabel('Özel Referans Kodu Oluştur')),key=crypto.randomUUID();
  const form=fields(custom,[{name:'code',title:'Referans kodu (örn. SELÇUK58, 👑VIP)',autocomplete:'off'},{name:'reward',title:'Kişi başına Lidya ödülü',type:'number',min:1,max:1000000,step:1},{name:'max_uses',title:'En fazla kullanıcı',type:'number',min:1,max:100000,step:1,value:'1'},{name:'active',title:'Başlangıç durumu',value:'true',options:{true:'Hemen aktif et',false:'Pasif oluştur'}}],'Özel Kodu Oluştur',async v=>{
   const reward=Number(v.reward),max_uses=Number(v.max_uses),code=v.code.trim();
   if(!code||[...code].length>256)throw Error('Referans kodu 1–256 karakter olmalı.');
   if(!Number.isSafeInteger(reward)||reward<1||reward>1000000||!Number.isSafeInteger(max_uses)||max_uses<1||max_uses>100000||reward*max_uses>100000000)throw Error('Kod veya ödül bütçesi geçersiz. Toplam sınır 100.000.000 Lidya.');
   if(!window.confirm(awFormat('{0} oluşturulsun mu? Azami dağıtım: {1} Lidya',[code,(reward*max_uses).toLocaleString(awLocale())])))throw Error('İşlem iptal edildi.');
   const r=await request(s,desk+'/referrals','POST',{kind:'CUSTOM',code,reward,max_uses,active:v.active==='true',request_key:key});await created(r);
  });
  const budget=note(custom,awLabel('Azami dağıtım: 0 Lidya'));const update=()=>{awBind(budget,'Azami dağıtım: {0} Lidya',[()=>(Number(form.inputs.reward.value)*Number(form.inputs.max_uses.value)).toLocaleString(awLocale())]);};form.inputs.reward.addEventListener('input',update);form.inputs.max_uses.addEventListener('input',update);update();
  const c=card(s.body,awLabel('Standart kod oluştur')),legacyKey=crypto.randomUUID();fields(c,[{name:'kind',title:'Ödül türü',value:'USER',options:{USER:'USER · 2.500 Lidya',TANIDIK:'TANIDIK · 12.500 Lidya'}},{name:'max_uses',title:'En fazla kullanıcı',type:'number',min:1,max:100000,step:1,value:'1'}],'Kodu oluştur',async v=>{const r=await request(s,desk+'/referrals','POST',{kind:v.kind,max_uses:Number(v.max_uses),request_key:legacyKey});await created(r);});
 },paint:(list,r)=>{const c=card(list,r.code);facts(c,[['Tür',r.kind==='CUSTOM'?'Özel referans':r.kind],['Durum',r.state==='active'?'Aktif':r.state==='exhausted'?'Kullanım sınırı doldu':'Pasif / iptal edildi'],['Kişi başına ödül',r.reward==null?'Doğrulanamadı':Number(r.reward).toLocaleString('tr-TR')+' Lidya'],['Kullanım',r.uses+' / '+r.max_uses],['Kalan',Math.max(0,r.max_uses-r.uses)],['Gerçek dağıtılan ödül',r.total_awarded+' Lidya'],['Oluşturma',date(r.created_at)]]);button(c,awLabel('Kullanım ve ödül geçmişi'),()=>referralUses(s,r,opts));
   if(r.kind==='CUSTOM'){
    button(
      c,
      awLabel('Bayi / Bayi Temsilcisi Ata'),
      ()=>referralAssignmentV15(s,r,opts),
      'aw-referral-assignment-v15'
    );
   }
button(c,awLabel('İç not ve kayıt geçmişi'),()=>sourcePanel(s,'referral',r.id,()=>referralDesk(s,opts)));
  if(r.kind==='CUSTOM'&&r.state!=='exhausted'&&(r.state==='active'||r.reward!=null)){const key=crypto.randomUUID(),d=el('details'),activate=r.state!=='active',label=activate?'Kodu aktifleştir':'Kodu pasifleştir';d.append(el('summary','',label));c.append(d);fields(d,[{name:'note',title:'İşlem gerekçesi',type:'textarea',minLength:20,maxLength:2000}],label,async v=>{await request(s,desk+'/referrals/'+r.id+'/state','POST',{...v,active:activate,request_key:key});await referralDesk(s,opts);});}
  else if(r.kind!=='CUSTOM'&&r.state==='active'){const key=crypto.randomUUID(),d=el('details');d.append(el('summary','','Kodu gerekçeyle iptal et'));c.append(d);fields(d,[{name:'note',title:'İptal gerekçesi',type:'textarea',minLength:20,maxLength:2000}],'Kodu iptal et',async v=>{await request(s,desk+'/referrals/'+r.id+'/cancel','POST',{...v,request_key:key});await referralDesk(s,opts);});}
 }});
}

// REFERRAL_ADMIN_ASSIGNMENT_V15

async function referralAssignmentV15(s,r,options){

 const version=stage(
  s,
  awLabel('Özel Referans Kodu Atama'),
  awLabel(
   'Kod ataması yalnızca aktif Lidya bayileri ve bayi temsilcilerine yapılabilir.'
  )
 );

 button(
  s.body,
  awLabel('← Kodlara dön'),
  ()=>referralDesk(s,options)
 );

 const endpoint=
  '/v1/admin/referrals/'+
  encodeURIComponent(r.id)+
  '/assignment';

 const current=card(
  s.body,
  awLabel('Mevcut referans ataması')
 );

 current.append(
  el('p','aw-code',r.code)
 );

 const loading=note(
  current,
  awLabel('Atama bilgileri yükleniyor…')
 );

 let data;

 try{
  data=await request(s,endpoint);
 }catch(error){
  if(alive(s)&&s.generation===version){
   loading.remove();
   note(current,error.message,true);
   button(
    current,
    awLabel('Tekrar dene'),
    ()=>referralAssignmentV15(s,r,options)
   );
  }
  return;
 }

 if(!alive(s)||s.generation!==version)return;

 loading.remove();

 const assigned=data.assignment;

 const expected=assigned?
  assigned.assignment_id:null;

 const accountKind=kind=>
  kind==='support'?
   awLabel('Bayi Temsilcisi (BT)'):
   awLabel('Lidya Bayisi (LB)');

 if(assigned){

  const details=el('dl','aw-facts');

  info(
   details,
   awLabel('Kullanıcı adı'),
   assigned.nickname
  );

  info(
   details,
   awLabel('Profil ID'),
   assigned.public_id
  );

  info(
   details,
   awLabel('Hesap türü'),
   accountKind(assigned.owner_kind)
  );

  info(
   details,
   awLabel('Atama tarihi'),
   new Date(assigned.assigned_at)
    .toLocaleString(awLocale(),{
      timeZone:'Europe/Istanbul'
    })
  );

  current.append(details);

 }else{
  note(
   current,
   awLabel('Bu kod henüz bir bayiye atanmadı.')
  );
 }

 const editor=card(
  s.body,
  awLabel('Yeni referans ataması')
 );

 const assignmentForm=fields(editor,[
  {
   name:'owner_kind',
   title:awLabel('Hesap türü'),
   value:assigned?.owner_kind||'dealer',
   options:{
    dealer:awLabel('Lidya Bayisi (LB)'),
    support:awLabel('Bayi Temsilcisi (BT)')
   }
  },
  {
   name:'public_id',
   title:awLabel('Atanacak kullanıcı profil ID'),
   value:assigned?.public_id||'',
   maxLength:64,
   autocomplete:'off'
  }
 ],awLabel('Atamayı kaydet'),async v=>{

  if(!alive(s)||s.generation!==version)return;

  const publicId=v.public_id.trim();

  if(!publicId){
   throw Error('Kullanıcı profil ID gerekli.');
  }

  if(!window.confirm(
   awFormat(
    '{0} kodu {1} profil ID hesabına atansın mı?',
    [r.code,publicId]
   )
  ))throw Error('İşlem iptal edildi.');

  await request(s,endpoint,'PUT',{
   public_id:publicId,
   owner_kind:v.owner_kind,
   expected_assignment_id:expected
  });

  if(!alive(s)||s.generation!==version)return;

  await referralAssignmentV15(s,r,options);

  if(alive(s)){
   note(
    s.body,
    awLabel('Referans kodu ataması kaydedildi.')
   );
  }

 });

 assignmentForm.f.classList.add(
  'aw-referral-form-v15'
 );

 assignmentForm.f
  .querySelector('button[type="submit"]')
  ?.setAttribute('data-ref-icon','✓');

 if(assigned){

  note(
   editor,
   awLabel(
    'Yeni sahibine yalnızca yeni atamadan sonraki kullanımlar yazılır.'
   )
  );

  button(
   editor,
   awLabel('Mevcut atamayı kaldır'),
   async()=>{

    if(!alive(s)||s.generation!==version)return;

    if(!window.confirm(
     awFormat(
      '{0} kodunun mevcut bayi ataması kaldırılsın mı?',
      [r.code]
     )
    ))return;

    await request(s,endpoint,'PUT',{
     public_id:null,
     owner_kind:null,
     expected_assignment_id:expected
    });

    if(!alive(s)||s.generation!==version)return;

    await referralAssignmentV15(s,r,options);

    if(alive(s)){
     note(
      s.body,
      awLabel('Referans kodu ataması kaldırıldı.')
     );
    }

   }
  );
 }

 button(
  s.body,
  awLabel('Yenile'),
  ()=>referralAssignmentV15(s,r,options)
 );
}

async function referralUses(s,r,options){
 const version=stage(s,r.code+' · Kullanım geçmişi','Tutarlar yalnız gerçekleşmiş kod kullanımlarından gelir.');button(s.body,awLabel('← Kodlara dön'),()=>referralDesk(s,options));const list=el('div','aw-grid');s.body.append(list);let before=null;
 const load=async()=>{const d=await request(s,desk+'/referrals/'+r.id+'/uses'+(before?'?before='+before:''));if(!alive(s)||s.generation!==version)return;d.items.forEach(x=>facts(card(list,x.name),[['Profil ID',x.public_id],['Ödül',x.amount+' Lidya'],['Tarih',date(x.created_at)]]));if(!d.items.length)note(list,awLabel('Henüz kullanım kaydı yok.'));before=d.next_before;more.hidden=!before;};const more=button(s.body,awLabel('Daha eski kullanımlar'),load);more.hidden=true;await load();
}
async function feedbackDesk(s,options={}){
 const opts={q:'',status:'all',mine:'false',...options};
 await pageList(s,{title:'Geri bildirim iş takibi',description:'Önce öneriyi mevcut okuma akışında inceleyin; ardından sorumlu, durum, iç not ve olay bağlantısını yönetin.',options:opts,path:desk+'/feedback',reload:v=>feedbackDesk(s,v),specs:[{name:'q',title:'Öneri no / kullanıcı profil ID',required:false,maxLength:100},{name:'status',title:'Takip durumu',options:{all:'Tümü',triage:'Ön değerlendirme',planned:'Planlandı',in_progress:'Çalışılıyor',completed:'Tamamlandı',declined:'Uygun bulunmadı'}},{name:'mine',title:'Görev kapsamı',options:{false:'Tüm kayıtlar',true:'Bana atananlar'}}],paint:(list,r)=>{const c=card(list,awLabel("Öneri #{0}",[r.id]));facts(c,[['Okuma',r.read?'Okundu':'Okunmadı'],['Takip',pname(r.status)],['Sorumlu',r.assignee_id||'Atanmadı'],['Tarih',date(r.created_at)]]);button(c,awLabel('Öneriyi oku'),()=>launch(s,'ErisSuggestions','openReview',r.id));if(r.can_manage)button(c,awLabel('İş takibini yönet'),()=>feedbackEdit(s,r,opts));else note(c,awLabel('Bu hesapla okuma onayını tamamladıktan sonra listeyi yenileyin.'));}});
 button(s.body,awLabel('Okuma sonrası listeyi yenile'),()=>feedbackDesk(s,opts));
}
async function feedbackEdit(s,r,options){
 const version=stage(s,awLabel("Öneri #{0} · İş takibi",[r.id]),'Durum müşterinin öneri geçmişinde görünür. İç gerekçe ve notlar müşteriye gönderilmez.');button(s.body,awLabel('← Geri bildirimlere dön'),()=>feedbackDesk(s,options));const staff=await request(s,'/v1/admin/cases/staff');if(!alive(s)||s.generation!==version)return;
 fields(s.body,[{name:'status',title:'Yeni takip durumu',value:r.status,options:{triage:'Ön değerlendirme',planned:'Planlandı',in_progress:'Çalışılıyor',completed:'Tamamlandı',declined:'Uygun bulunmadı'}},{name:'assignee_id',title:'Takip sorumlusu',required:false,value:r.assignee_id||'',options:{'':'Atanmamış',...Object.fromEntries(staff.filter(x=>x.role==='DA').map(x=>[x.id,x.name+' · '+x.public_id]))}},{name:'note',title:'İç gerekçe',type:'textarea',minLength:20,maxLength:2000}],'Takibi güncelle',async v=>{await request(s,desk+'/feedback/'+r.id+'/workflow','POST',{...v,assignee_id:v.assignee_id||null,revision:r.revision});await feedbackDesk(s,options);note(s.body,awLabel("Öneri #{0} iş takibi güncellendi.",[r.id]));});button(s.body,awLabel('İç not, geçmiş ve olay bağlantısı'),()=>sourcePanel(s,'feedback',r.id,()=>feedbackDesk(s,options)));
}
async function paymentDesk(s,options={}){
 const opts={q:'',status:'all',assignment:'all',days:'30',records:'false',...options};
 await pageList(s,{title:'Yükleme istekleri çalışma masası',description:'Kuyruk, görev ve kayıt filtreleri. Kabul, görüşme, dekont ve yükleme mevcut ödeme güvenlik akışında yapılır.',options:opts,path:'/v1/payment-assistance/admin/requests',reload:v=>paymentDesk(s,v),specs:[{name:'q',title:'Profil ID / istek ID / banka referansı',required:false,maxLength:100},{name:'records',title:'Kayıt kapsamı',options:{false:'Açık kuyruk',true:'Tüm kayıtlar'}},{name:'status',title:'Aşama',options:{all:'Tümü',pending:'Bekliyor',connecting:'Bağlantı onayı',chat:'Görüşme',rejecting:'Ret hazırlanıyor',finishing:'Sonuç hazırlanıyor',approved:'Onaylandı',rejected:'Reddedildi',cancelled:'İptal'}},{name:'assignment',title:'Görev',options:{all:'Tümü',mine:'Bana atananlar',unassigned:'Atanmamış'}},{name:'days',title:'Tarih',options:{7:'Son 7 gün',30:'Son 30 gün',90:'Son 90 gün',365:'Son 365 gün'}}],paint:(list,r)=>{const c=card(list,r.public_id+' · '+r.nickname);facts(c,[['İstek ID',r.id],['Aşama',pname(r.status)],['Paket',r.price_try+' TL · '+r.total+' Lidya'],['Yükleme',r.credited?'Tamamlandı':'Henüz yapılmadı'],['Görevli profil ID',r.agent_public_id||'Atanmamış'],['Açılış',date(r.created_at)]]);
 if(r.status==='pending'&&!r.own)button(c,awLabel('İsteği kabul et'),async()=>{await request(s,'/v1/payment-assistance/requests/'+r.id+'/accept','POST',{});launch(s,'ErisPaymentAssistance','openRequest',r.id);});
 if(r.assigned_to===s.me.id||r.own)button(c,awLabel('Görüşmeye dön'),()=>launch(s,'ErisPaymentAssistance','openRequest',r.id));
 if(['approved','rejected','cancelled'].includes(r.status))button(c,awLabel('Kaydı ve kanıtı incele'),()=>launch(s,'ErisPaymentAssistance','openRecord',r.id));
 if(!r.assigned_to||r.assigned_to===s.me.id||['approved','rejected','cancelled'].includes(r.status))button(c,awLabel('İç not ve olay incelemesi'),()=>sourcePanel(s,'payment',r.id,()=>paymentDesk(s,opts)));}});
 button(s.body,awLabel('Mevcut görev devralma ve kayıt araçları'),()=>launch(s,'ErisPaymentAssistance','openQueue'));
}
async function announcementDesk(s,options={}){
 const opts={status:'draft',...options};
 await pageList(s,{title:'Duyuru yayın masası',description:'Taslağı kaydedin, kayıtlı sürümü önizleyin ve açık yayın onayı verin. Taslak kaydı kullanıcıya duyuru göndermez.',options:opts,path:desk+'/announcement-drafts',reload:v=>announcementDesk(s,v),specs:[{name:'status',title:'Taslak geçmişim',options:{draft:'Taslaklar',published:'Yayınlananlar',discarded:'Kapatılanlar',all:'Tümü'}}],intro:()=>{button(s.body,awLabel('Aktif duyuruları yönet'),()=>activeAnnouncements(s));const c=card(s.body,awLabel('Yeni duyuru taslağı')),key=crypto.randomUUID();const f=fields(c,[{name:'message',title:'Duyuru metni',type:'textarea',minLength:3,maxLength:4000}],'Taslağı oluştur',async v=>draftEditor(s,await request(s,desk+'/announcement-drafts','POST',{...v,request_key:key})));const counter=note(c,awLabel('0 / 4000'));f.inputs.message.oninput=()=>counter.textContent=f.inputs.message.value.length+' / 4000';},paint:(list,r)=>{const c=card(list,'Taslak #'+r.id+' · '+pname(r.status));c.append(el('p','aw-prose',r.message.slice(0,180)));facts(c,[['Sürüm',r.revision],['Güncelleme',date(r.updated_at)]]);button(c,awLabel('Taslağı ve yayın kaydını aç'),()=>draftEditor(s,r));}});
}
function draftEditor(s,r){
 stage(s,'Duyuru taslağı #'+r.id,'Taslak yalnız hazırlayan yetkiliye aittir. Kayıtlı sürüm üzerinde işlem yapılır.');button(s.body,awLabel('← Yayın masasına dön'),()=>announcementDesk(s));facts(s.body,[['Durum',pname(r.status)],['Sürüm',r.revision],['Yayınlayan profil ID',r.author_public_id],['Yayın kaydı',r.announcement_id||'Yayınlanmadı veya yayın kaydı kaldırıldı']]);
 if(r.status==='draft'){fields(s.body,[{name:'message',title:'Duyuru metni',type:'textarea',value:r.message,minLength:3,maxLength:4000}],'Taslağı kaydet',async v=>draftEditor(s,await request(s,desk+'/announcement-drafts/'+r.id,'PUT',{...v,revision:r.revision})));button(s.body,awLabel('Kaydedilen sürümü önizle'),()=>draftPreview(s,r));button(s.body,awLabel('Taslağı yayına almadan kapat'),async()=>draftEditor(s,await request(s,desk+'/announcement-drafts/'+r.id+'/discard','POST',{revision:r.revision})));}
 else card(s.body,awLabel('Kayıtlı duyuru metni')).append(el('p','aw-prose',r.message));
}
function draftPreview(s,r){
 stage(s,'Duyuru önizlemesi','Aşağıdaki kayıtlı sürüm tüm kullanıcılara yayınlanacaktır. Düzenlediyseniz önce taslağı kaydedin.');button(s.body,awLabel('← Düzenlemeye dön'),()=>draftEditor(s,r));const c=card(s.body,awLabel('LidyaChat Yönetim'));c.append(el('p','aw-prose',r.message));note(c,awLabel("Yayınlayan yönetici ID: {0}",[r.author_public_id]));fields(s.body,[{name:'confirm',title:'Yayın onayı',options:{'':'Seçin',publish:'Bu kayıtlı metni tüm kullanıcılara yayınla'}}],'Duyuruyu yayınla',async v=>{if(v.confirm!=='publish')throw Error('Açık yayın onayı gerekli.');const data=await request(s,desk+'/announcement-drafts/'+r.id+'/publish','POST',{revision:r.revision});window.dispatchEvent(new CustomEvent('lidyachat:announcements-changed'));draftEditor(s,data);note(s.body,awLabel('Duyuru yayınlandı. Tekrarlanan yayın isteği yeni duyuru oluşturmaz.'));});
}
async function activeAnnouncements(s){
 await pageList(s,{title:'Aktif duyurular',description:'Yayından kaldırılan duyuru kullanıcı listesinden çıkar; yönetim gerekçesi ve yayın kaydı saklanır.',options:{limit:'20'},path:'/v1/admin/announcements',reload:()=>activeAnnouncements(s),specs:[],paint:(list,r)=>{const c=card(list,'Duyuru #'+r.id);c.append(el('p','aw-prose',r.message));facts(c,[['Yayınlayan profil ID',r.admin_public_id],['Yayın zamanı',date(r.created_at)]]);const key=crypto.randomUUID();fields(c,[{name:'note',title:'Yayından kaldırma gerekçesi',type:'textarea',minLength:20,maxLength:2000}],'Duyuruyu yayından kaldır',async v=>{await request(s,desk+'/announcements/'+r.id+'/withdraw','POST',{...v,request_key:key});window.dispatchEvent(new CustomEvent('lidyachat:announcements-changed'));await activeAnnouncements(s);});}});button(s.body,awLabel('← Yayın masası'),()=>announcementDesk(s));
}
async function appealDesk(s,options={}){
 const opts={q:'',status:'pending',...options};await pageList(s,{title:'İtiraz inceleme masası',description:'İlk karar, itiraz gerekçesi ve fotoğraf kanıtları birlikte değerlendirilir. İlk kararı veren yetkili itirazı sonuçlandıramaz.',options:opts,path:desk+'/appeals',reload:v=>appealDesk(s,v),specs:[{name:'q',title:'İtiraz no / hedef profil ID / gerekçe',required:false,maxLength:100},{name:'status',title:'Durum',options:{pending:'Karar bekliyor',approved:'Onaylandı',rejected:'Reddedildi',all:'Tümü'}}],paint:(list,r)=>{const c=card(list,awLabel("İtiraz #{0}",[r.id]));facts(c,[['İlk talep',r.request_id],['Tür',r.kind],['Durum',pname(r.status)],['İtiraz gerekçesi',r.reason],['Tarih',date(r.created_at)]]);button(c,awLabel('İlk karar ve kanıtı incele'),()=>appealDetail(s,r.id,opts));}});
}
async function appealDetail(s,id,options){
 const version=stage(s,awLabel("İtiraz #{0}",[id]),'İlk gerekçe, ek kanıt ve bağımsız karar.');button(s.body,awLabel('← İtirazlara dön'),()=>appealDesk(s,options));const r=await request(s,desk+'/appeals/'+id);if(!alive(s)||s.generation!==version)return;
 facts(s.body,[['İlk talep',r.request_id],['Hedef profil ID',r.target_public_id],['Oda',r.room_public_id?(r.room_name+' · '+r.room_public_id):'—'],['Yaptırım türü',r.kind],['Süre',r.days===null?'Süresiz':r.days+' gün'],['Talep sahibi profil ID',r.requester_public_id||r.requester_id],['İlk karar yetkilisi profil ID',r.first_reviewer_public_id||r.first_reviewer_id],['İlk talep gerekçesi',r.original_reason],['İlk ret kararı gerekçesi',r.first_decision_note||'Eski kayıtta gerekçe bulunmuyor'],['İtiraz gerekçesi',r.reason],['Ek açıklama',r.explanation],['Durum',pname(r.status)]]);
 const proof=card(s.body,awLabel('İtiraz fotoğrafları'));for(const url of r.images){if(!/^data:image\/(png|jpeg|webp);base64,/.test(url))continue;const img=el('img','aw-proof');img.src=url;img.alt='İtiraz kanıtı';proof.append(img);}
 if(r.can_decide)fields(s.body,[{name:'action',title:'Bağımsız karar',options:{'':'Karar seçin',approve:'İtirazı onayla',reject:'İtirazı reddet'}},{name:'note',title:'Karar gerekçesi',type:'textarea',minLength:20,maxLength:2000}],'İtiraz kararını kaydet',async v=>{await request(s,'/v1/admin/ban-workflow/appeals/'+id+'/decision','POST',v);await appealDesk(s,options);note(s.body,awLabel("İtiraz #{0} kararı kaydedildi.",[id]));});else note(s.body,r.status==='pending'?'Bu itirazı bağımsız farklı bir yetkili sonuçlandırmalıdır.':'İtiraz sonuçlanmış.');button(s.body,awLabel('İç not ve olay bağlantısı'),()=>sourcePanel(s,'appeal',id,()=>appealDetail(s,id,options)));
}

async function welcomePremium(s, options={}){
 const opts={
   status:'all',
   public_id:'',
   before:null,
   ...options
 };

 const version=stage(
   s,
   'Hoş Geldin Premium',
   'DA · Satış ve ödeme denetimi'
 );

 const root=el('section','welcome-admin');
 s.body.append(root);

 let stopped=false;
 const valid=()=>!stopped&&alive(s)&&
   root.isConnected&&
   s.generation===version&&
   states.get(s.panel)===s;

 const path='/v1/admin/welcome-packages';

 // WELCOME_ADMIN_SESSION_GUARD
 const authEvents=[
   'erischat:auth',
   'erischat:auth-state',
   'erischat:auth-ready',
   'erischat:auth-state-changed',
   'storage'
 ];

 let sessionTimer;
 let roleTimer;
 let checking=false;

 function stopGuard(){
   if(stopped)return;

   stopped=true;
   window.clearInterval(sessionTimer);
   window.clearInterval(roleTimer);

   for(const event of authEvents){
     window.removeEventListener(event,sessionCheck);
   }

   document.removeEventListener(
     'visibilitychange',sessionCheck
   );
 }

 function redact(){
   stopGuard();

   if(root.isConnected){
     root.replaceChildren();

     note(
       root,
       'Finansal erişim sona erdi. Yönetim menüsünü yeniden açın.',
       true
     );
   }
 }

 function checkAccount(){
   if(!root.isConnected ||
      states.get(s.panel)!==s ||
      s.generation!==version){
     stopGuard();
     return false;
   }

   if(!s.access || !alive(s)){
     redact();
     return false;
   }

   return !stopped;
 }

 async function checkRole(){
   if(!checkAccount()||checking)return;

   checking=true;

   try{
     const current=await request(s,'/v1/admin/me');

     if(!checkAccount())return;

     if(current.role!=='DA' || current.id!==s.me.id){
       redact();
     }

   }catch(error){
     if(checkAccount())redact();
   }finally{
     checking=false;
   }
 }

 function sessionCheck(){
   if(checkAccount())checkRole();
 }

 sessionTimer=window.setInterval(checkAccount,1000);
 roleTimer=window.setInterval(checkRole,10000);

 for(const event of authEvents){
   window.addEventListener(event,sessionCheck);
 }

 document.addEventListener(
   'visibilitychange',sessionCheck
 );


 const money=v=>
   (Number(v||0)/100).toLocaleString(
     'tr-TR',{
       style:'currency',
       currency:'TRY'
     }
   );

 const number=v=>
   Number(v||0).toLocaleString('tr-TR');

 const names={
   all:'Tüm ödemeler',
   pending:'Teslimat bekliyor',
   delivered:'Teslim edildi',
   review:'İnceleme gerekiyor',
   refunded:'İade kaydı var'
 };

 const tiers={
   bronze:'Bronz Premium',
   silver:'Gümüş Premium',
   gold:'Altın Premium'
 };

 const reasons={
   duplicate_paid_package:'Mükerrer ödeme',
   collection_changed:'Koleksiyon değişikliği',
   payment_requires_review:'Ödeme incelemesi'
 };

 const hero=el(
   'header','welcome-admin-hero'
 );

 hero.append(
   el('small','','LIDYACHAT · DA'),
   el('h3','','Hoş Geldin Paketleri'),
   el('p','','Satış, teslimat ve iade denetimi')
 );

 root.append(hero);

 // V11 catalogue is public, read-only data, independent of payment requests.
 const preview=card(root,awLabel('Paket içerikleri ve görselleri'));
 const previewDetails=el('details','lwp-admin-preview-details');
 const previewSummary=el('summary','','Bronz · Gümüş · Altın — 6 koleksiyon / 22 görsel');
 previewDetails.append(previewSummary);preview.append(previewDetails);
 if(window.LidyaWelcomeCatalogPreview)window.LidyaWelcomeCatalogPreview.render(previewDetails);
 else note(previewDetails,awLabel('Katalog yüklenemedi. Sayfayı yenileyin.'),true);
 previewDetails.open=true;

 const loading=note(
   root,'Güvenli kayıtlar yükleniyor…'
 );

 try{

   const params=new URLSearchParams({
     status:opts.status,
     limit:'20'
   });

   if(opts.public_id)
     params.set('public_id',opts.public_id);

   if(opts.before)
     params.set('before',String(opts.before));

   const [summary,data]=await Promise.all([
     request(s,path+'/overview'),
     request(s,path+'/payments?'+params)
   ]);

   if(!valid())return;

   loading.remove();
    const sales=card(root,awLabel('Paket Satış Yönetimi'));
    try{
      const cfg=await request(s,path+'/sales-settings');
      if(!valid())return;
      const inputs={};
      for(const [key,label] of Object.entries({
        enabled:'Ana satış anahtarı',
        bronze:'Bronz Paket',
        silver:'Gümüş Paket',
        gold:'Altın Paket'
      })){
        const row=el('label','welcome-sales-row');
        const input=el('input');
        input.type='checkbox';
        input.checked=cfg[key]===true;
        input.disabled=!cfg.control_enabled;
        inputs[key]=input;
        row.append(input,el('span','',label));
        sales.append(row);
      }
      const mode=el('select','welcome-sales-mode');
      for(const [key,label] of [
        ['pilot','Pilot satış'],
        ['general','Genel satış']
      ]){
        const option=el('option','',label);
        option.value=key;
        option.disabled=key==='general'&&!cfg.general_supported&&cfg.mode!=='general';
        mode.append(option);
      }
      mode.value=cfg.mode;
      mode.disabled=!cfg.control_enabled;
      sales.append(el('p','','Satış modu'),mode);
      const save=el('button','','Ayarları Kaydet');
      save.type='button';
      save.disabled=!cfg.control_enabled;
      const msg=el('p','','');
      sales.append(save,msg);
      save.onclick=async()=>{
        if(!valid()||save.disabled)return;
        if(!confirm(awFormat('Satış ayarları kaydedilsin mi?')))return;
        save.disabled=true;
        try{
          const payload={revision:cfg.revision,mode:mode.value};
          for(const [key,input] of Object.entries(inputs))
            payload[key]=input.checked;
          await request(s,path+'/sales-settings','PUT',payload);
          if(valid())await welcomePremium(s,opts);
        }catch(e){
          if(valid())msg.textContent=(window.LidyaI18n?.displayError?.(e.message,'Ayarlar kaydedilemedi')??(e.message||'Ayarlar kaydedilemedi'));
        }finally{
          if(valid())save.disabled=!cfg.control_enabled;
        }
      };
    }catch(e){
      if(!valid())return;
      sales.append(el('p','','Satış ayarları yüklenemedi.'));
    }
    const system=card(root,awLabel('Paket Sistem Durumu'));
    const flags={
      prepare:'Ödeme hazırlığı',
      launch:'Ödeme başlatma izni',
      delivery:'Ödül teslimatı',
      recovery:'Ödeme kurtarma',
      order_recovery:'Sipariş numarasıyla kurtarma',
      cancel_resolution:'Doğrulanmış iptal çözümleme',
      pilot_test:'Pilot test modu',
      general_ready:'Genel satış altyapısı',
      appearance:'Kozmetik sistemi',
      paid_appearance:'Ücretli kozmetik kullanımı'
    };
    for(const [key,label] of Object.entries(flags)){
      const value=summary.system_status?.[key];
      system.append(el('p','',
        label+' — '+(value===true?'🟢 Açık':
        value===false?'🔴 Kapalı':'⚪ Bilinmiyor')));
    }


   const grid=el(
     'div','welcome-admin-grid'
   );

   for(const key of [
     'delivered','pending','review','refunded'
   ]){

     const item=summary.states[key];

     const tile=el(
       'article','welcome-admin-tile'
     );

     tile.dataset.state=key;

     tile.append(
       el('small','',names[key]),
       el('strong','',number(item.count)),
       el('span','','Katalog: '+money(
         item.catalog_value_kurus
       )),
       el('span','','Teslimat: '+number(
         item.historically_delivered_lidya
       )+' Lidya')
     );

     button(tile,awLabel('Kayıtları göster'),()=>{
       if(valid())return welcomePremium(s,{
         ...opts,status:key,before:null
       });
     });

     grid.append(tile);
   }

   root.append(grid);

   note(root,
     awLabel('Tutarlar katalog değeridir; gerçek net gelir değildir.')
   );

   note(root,
     'Hazırlanmış satın alma kayıtları: '+
     number(summary.prepared_intents)
   );

   const filter=card(root,awLabel('Ödeme sorgula'));

   fields(filter,[
     {
       name:'public_id',
       title:'Kullanıcı profil ID',
       value:opts.public_id,
       required:false,
       maxLength:32
     },
     {
       name:'status',
       title:'Ödeme durumu',
       value:opts.status,
       options:names
     }
   ],'Sorgula',v=>{
     if(!valid())return;

     return welcomePremium(s,{
       public_id:v.public_id.trim(),
       status:v.status
     });
   });

   const actions=el('div','aw-actions');

   button(actions,awLabel('Yenile'),()=>{
     if(valid())return welcomePremium(s,opts);
   });

   button(actions,awLabel('Filtreleri temizle'),()=>{
     if(valid())return welcomePremium(s);
   });

   root.append(actions);

   const unresolved=card(
     root,'Belirsiz ödeme izinleri'
   );

   unresolved.classList.add(
     'welcome-unresolved-authorizations'
   );

   note(
     unresolved,
     'Makbuzu henüz ulaşmamış ödeme izinleri. Bu kayıtlar tahsilat kanıtı değildir.'
   );

   const queue=el('div','welcome-unresolved-list');
   let queueVersion=0;

   async function loadUnresolved(before=null){

     if(!valid())return;

     const current=++queueVersion;

     queue.replaceChildren();

     note(queue,awLabel('Kayıtlar yükleniyor…'));

     try{

       const params=new URLSearchParams({
         limit:'20'
       });

       if(opts.public_id)
         params.set('public_id',opts.public_id);

       if(before)
         params.set('before',String(before));

       const data=await request(
         s,
         path+'/unresolved-authorizations?'+params
       );

       if(!valid()||current!==queueVersion)return;

       if(data.read_only!==true||
          data.wallet_changed!==false||
          !Array.isArray(data.items))
         throw Error('Invalid payment status');

       queue.replaceChildren();

       if(!data.items.length){

         note(
           queue,
           'Bekleyen ödeme izni bulunamadı.'
         );
       }

       for(const item of data.items){

         const entry=card(
           queue,
           tiers[item.tier]||'Premium paket'
         );

         info(entry,awLabel('Profil ID'),item.public_id);

         info(entry,awLabel('Ürün kodu'),item.product_id);

         const evidenceLabels={

           missing_payment_evidence:
             'Ödeme veya iptal kanıtı yok',

           unmatched_cancellation_evidence:
             'İptal kanıtı var, eşleştirme gerekiyor',

           receipt_link_missing:
             'Makbuz var, paket bağlantısı eksik',

           not_required:
             'Ödeme çözümlemesi gerekmiyor'
         };

         info(
           entry,
           'Ödeme kanıtı',
           Object.hasOwn(
             evidenceLabels,
             item.reconciliation
           )
             ?evidenceLabels[item.reconciliation]
             :'Kanıt durumu bilinmiyor'
         );

         const stageLabels={
           reserved:'Rezerve edildi',
           committed:'Başlatma izni onaylandı',
           legacy_unknown:'Eski kayıt',
           invalid:'Tutarsız kayıt'
         };

         info(
           entry,
           'İşlem aşaması',
           Object.hasOwn(
             stageLabels,
             item.authorization_stage
           )
             ?stageLabels[item.authorization_stage]
             :'Bilinmiyor'
         );

         info(
           entry,
           'Katalog fiyatı',
           money(item.catalog_price_kurus)
         );

         info(
           entry,
           'Durum',
           item.status==='authorization_reserved'
             ?'Ödeme izni oluşturuldu'
             :'Ödeme durumu belirsiz'
         );

         info(
           entry,
           'İzin oluşturulma',
           date(item.created_at)
         );

         info(
           entry,
           'İzin bitişi',
           date(item.expires_at)
         );

         note(
           entry,
           'Yeniden satın alma engelli. Kesin ödeme incelemesi gerekiyor.'
         );

         if(item.authorization_stage==='committed'&&
            item.status==='payment_unknown'&&
            typeof item.retry_review_key==='string'&&
            /^[a-f0-9]{64}$/.test(item.retry_review_key)){

           button(
             entry,
             'İnceleme sonrası yeniden satın almaya aç',
             async()=>{

               if(!valid()||
                  current!==queueVersion||
                  !entry.isConnected)return;

               if(!window.confirm(
                 'Google Play siparişlerini ve kullanıcının ödeme durumunu kontrol ettiniz mi?'
               ))return;

               if(!window.confirm(
                 'Tahsilat olmadığı kesin olarak doğrulanmadı. Mükerrer tahsilat riskini kabul ediyor musunuz?'
               ))return;

               if(!valid()||
                  current!==queueVersion||
                  !entry.isConnected)return;

               const result=await request(
                 s,
                 path+'/reviewed-retry',
                 'POST',
                 {
                   public_id:item.public_id,
                   tier:item.tier,
                   review_key:item.retry_review_key,
                   google_console_reviewed:true,
                   duplicate_charge_risk_accepted:true
                 }
               );

               if(!valid()||
                  current!==queueVersion)return;

               if(result.status!=='reviewed_retry_released'||
                  result.repurchase_unlocked!==true||
                  result.google_live_verified!==false||
                  result.credited!==false||
                  result.wallet_changed!==false||
                  result.automatic_reissue!==false)
                 throw Error('İşlem sonucu doğrulanamadı.');

               await loadUnresolved();

               if(valid()){
                 note(
                   unresolved,
                   'Yeniden deneme izni verildi. Otomatik ödeme başlatılmadı.'
                 );
               }
             },
             'aw-danger'
           );
         }

       }

       if(data.has_more&&data.next_before){

         button(
           queue,
           'Sonraki 20 ödeme izni',
           ()=>loadUnresolved(data.next_before)
         );
       }

       if(before){

         button(
           queue,
           'İlk ödeme izinlerine dön',
           ()=>loadUnresolved()
         );
       }

     }catch(error){

       if(valid()&&current===queueVersion)
         redact();
     }
   }

   button(
     unresolved,
     'Belirsiz ödemeleri göster',
     ()=>loadUnresolved()
   );

   unresolved.append(queue);

   const orderRecovery=card(
     root,'Google Play Ödeme Kurtarma'
   );

   orderRecovery.classList.add(
     'welcome-order-recovery'
   );

   note(
     orderRecovery,
     'Google Play sipariş numarasıyla ödeme doğrulanır. Kullanıcı hesabı otomatik eşleştirilir.'
   );

   if(summary.system_status?.order_recovery!==true){

     note(
       orderRecovery,
       'Sipariş kurtarma şu anda kapalı.'
     );

   }else{

     const releaseOption=el('input');

     releaseOption.type='checkbox';
     releaseOption.checked=false;
     releaseOption.disabled=
       summary.system_status?.cancel_resolution!==true;

     const recoveryForm=fields(
       orderRecovery,
       [{
         name:'order_id',
         title:'Google Play sipariş numarası',
         minLength:24,
         maxLength:32,
         pattern:'GPA[.][0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}',
         autocomplete:'off'
       }],
       'Ödemeyi doğrula ve kurtar',
       async(values,result)=>{

         if(!valid())return;

         const orderId=values.order_id.trim();

         if(!/^GPA[.][0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{5}$/.test(orderId)){
           result.textContent=(globalThis.window?.LidyaI18n?.t?.("Geçersiz sipariş numarası.")??"Geçersiz sipariş numarası.");
           return;
         }

         const release=
           !releaseOption.disabled&&
           releaseOption.checked===true;

         const confirmation=release
           ?'Google iptali ve ödeme girişimi eşleşirse satın alma kilidi kaldırılacak. Onaylıyor musunuz?'
           :'Google Play ödemesi doğrulanacak. Eksik paket varsa teslim edilebilir. Onaylıyor musunuz?';

         if(!window.confirm(confirmation)){
           result.textContent=(globalThis.window?.LidyaI18n?.t?.("İşlem iptal edildi.")??"İşlem iptal edildi.");
           return;
         }

         try{

           const data=await request(
             s,
             path+'/recover-order',
             'POST',
             release
               ?{order_id:orderId,release_cancellation:true}
               :{order_id:orderId}
           );

           if(!valid()||!result.isConnected)return;

           if(data.google_order_matched!==true||
              data.automatic_reissue!==false||
              typeof data.repurchase_unlocked!=='boolean'||
              (data.repurchase_unlocked===true&&
                (!release||
                 data.status!=='google_cancelled'||
                 data.credited!==false||
                 data.already_credited!==false)))
             throw Error('Invalid recovery response');

           if(data.status==='delivered'&&
              data.credited===true){

             result.textContent=
               (globalThis.window?.LidyaI18n?.t?.("Ödeme doğrulandı ve paket teslim edildi.")??"Ödeme doğrulandı ve paket teslim edildi.");

           }else if(data.status==='delivered'&&
                    data.already_credited===true){

             result.textContent=
               (globalThis.window?.LidyaI18n?.t?.("Bu paket daha önce teslim edilmiş.")??"Bu paket daha önce teslim edilmiş.");

           }else if(data.status==='google_pending'){

             result.textContent=
               (globalThis.window?.LidyaI18n?.t?.("Google Play ödemesi bekliyor.")??"Google Play ödemesi bekliyor.");

           }else if(data.status==='google_cancelled'){

             result.textContent=
               data.repurchase_unlocked===true
                 ?'İptal doğrulandı. Eşleşen ödeme kilidi kaldırıldı.'
                 :'İptal doğrulandı. Ödeme kilidi korunuyor.';

           }else{

             result.textContent=
               (globalThis.window?.LidyaI18n?.t?.("Ödeme inceleme gerektiriyor.")??"Ödeme inceleme gerektiriyor.");
           }

         }catch(_){

           if(valid()&&result.isConnected)
             result.textContent=
               (globalThis.window?.LidyaI18n?.t?.("Kurtarma tamamlanamadı. Ödeme kayıtlarını kontrol edin.")??"Kurtarma tamamlanamadı. Ödeme kayıtlarını kontrol edin.");
         }
       }
     );

     const releaseLabel=el('label','aw-field');

     releaseLabel.append(
       releaseOption,
       el('span','','Doğrulanmış ödeme iptalinde kilidi kaldır')
     );

     recoveryForm.f.insertBefore(
       releaseLabel,
       recoveryForm.f.querySelector('button[type="submit"]')
     );

     note(
       orderRecovery,
       releaseOption.disabled
         ?'İptal çözümleme özelliği şu anda kapalı.'
         :'Yalnızca Google iptali ve ödeme girişimi eşleşirse kilit kaldırılır.'
     );

     button(
       orderRecovery,
       'Ödeme listesini yenile',
       ()=>valid()&&welcomePremium(s,opts)
     );
   }



   const list=el(
     'section','welcome-admin-list'
   );

   list.append(
     el('h3','','Ödeme kayıtları')
   );

   root.append(list);

   if(!data.items.length){
     note(
       list,
       'Bu filtreye uygun ödeme kaydı bulunamadı.'
     );
   }

   for(const item of data.items){

     const c=card(
       list,
       (tiers[item.tier]||item.tier)+
       ' · #'+item.receipt_id
     );

     c.dataset.tier=item.tier;

     c.append(
       el(
         'span',
         'welcome-admin-status',
         names[item.status]||item.status
       )
     );

     info(c,awLabel('Profil ID'),item.public_id);

     info(c,awLabel('Koleksiyon'),
       item.collection==='male'?'Erkek':'Kadın'
     );

     info(c,awLabel('Katalog fiyatı'),
       money(item.catalog_price_kurus)
     );

     info(c,awLabel('Teslim edilen Lidya'),
       number(item.delivered_lidya)
     );

     const details=el(
       'details','welcome-admin-detail'
     );

     details.append(
       el('summary','','Ödeme ayrıntıları')
     );

     info(details,awLabel('Ürün kodu'),item.product_id);

     info(details,awLabel('Paket içeriği'),
       number(item.package_lidya)+' Lidya'
     );

     info(details,awLabel('Kozmetik süresi'),
       item.duration_days+' gün'
     );

     info(details,awLabel('Kayıt tarihi'),
       date(item.created_at)
     );

     if(item.review_reason){
       info(details,awLabel('İnceleme nedeni'),
         reasons[item.review_reason]||
         'Özel inceleme gerekli'
       );
     }

     if(item.refund_case_id){

       info(details,awLabel('İade dosyası'),
         '#'+item.refund_case_id
       );

       info(details,awLabel('İade incelemesi'),
         item.refund_case_status
       );

       button(
         details,
         'Finansal incelemeyi aç',
         async()=>{

           if(!valid())return;

           let report;

           try{
             report=await request(
             s,
             '/v1/google-play/refund-cases/'+
             encodeURIComponent(item.refund_case_id)+
             '/financial-review'
             );
           }catch(error){
             if(checkAccount())redact();
             return;
           }

           if(!valid())return;

           details.querySelector(
             '.welcome-refund-report'
           )?.remove();

           const result=el(
             'section',
             'welcome-refund-report'
           );

           info(
             result,
             'Paket Lidya tutarı',
             number(report.package_lidya)
           );

           info(
             result,
             'Güncel hesap bakiyesi',
             number(report.current_balance)
           );

           note(result,
             awLabel('Güncel bakiye, iade edilen paketten kalan tutar değildir.')
           );

           details.append(result);
         }
       );
     }


     button(details,awLabel('Kozmetik haklarını incele'),async()=>{
       if(!valid())return;

       let report;

       try{
         report=await request(
           s,
           path+'/payments/'+
           encodeURIComponent(item.receipt_id)+
           '/cosmetics'
         );
       }catch(error){
         if(checkAccount())redact();
         return;
       }

       if(!valid())return;

       details.querySelector(
         '.welcome-cosmetic-report'
       )?.remove();

       const section=el(
         'section','welcome-cosmetic-report'
       );

       const statusNames={
         valid:'Hak süresi geçerli',
         expired:'Süresi doldu',
         refunded:'İade edildi',
         pending:'Teslimat bekliyor',
         review:'İnceleme gerekiyor',
         missing:'Hak kaydı eksik',
         account_inactive:'Hesap pasif',
         collection_changed:'Koleksiyon uyuşmuyor'
       };

       section.append(
         el('h4','','Paket kozmetikleri')
       );

       for(const reward of report.items){
         const tile=card(section,reward.name);

         info(tile,awLabel('Durum'),
           statusNames[reward.status]||
           'Bilinmeyen durum'
         );

         info(tile,awLabel('Hak süresi'),
           reward.duration_days+' gün'
         );

         info(tile,awLabel('Bitiş tarihi'),
           reward.expires_at
             ?date(reward.expires_at)
             :'Teslimat kaydı yok'
         );

         info(tile,awLabel('Kozmetik kodu'),
           reward.asset_key
         );
       }

       note(section,
         awLabel('Hak denetimi salt okunurdur. Kullanım aktivasyonu ayrı değerlendirilir.')
       );

       details.append(section);
     });

     c.append(details);
   }

   if(data.has_more&&data.next_before){
     button(root,awLabel('Sonraki 20 kayıt'),()=>{
       if(valid())return welcomePremium(s,{
         ...opts,before:data.next_before
       });
     });
   }

   if(opts.before){
     button(root,awLabel('İlk sayfaya dön'),()=>{
       if(valid())return welcomePremium(s,{
         ...opts,before:null
       });
     });
   }

 }catch(error){

   if(!valid())return;

   root.replaceChildren(hero,preview);

   note(
     root,
     'Kayıtlar görüntülenemedi: '+error.message,
     true
   );

   button(root,awLabel('Tekrar dene'),()=>{
     if(valid())return welcomePremium(s,opts);
   });
 }
}

async function gameDemoCenter(s){

 const version=stage(
   s,
   'Oyun Geliştirme Merkezi',
   'DA özel demo ortamı. Gerçek bakiye ve ödül kullanılmaz.'
 );

 const root=el('section','aw-game-demo');
 s.body.append(root);

 const valid=()=>alive(s)&&
   s.generation===version&&root.isConnected;

 // DEMO_SECURITY_V110A

 const requestDemo=async(path,method='GET',body)=>{

   if(s.access!==token()){
     throw Object.assign(
       Error('Oturum değişti.'),{status:401}
     );
   }

   if(!valid()&&method!=='DELETE'){
     throw Object.assign(
       Error('Demo ekranı kapalı.'),{status:403}
     );
   }

   if(!/^[/]v1[/]admin[/]game-demo(?:[/]catalog|[/]sessions(?:[/][a-f0-9]{32}(?:[/](?:action|bots))?)?)$/.test(path)){
     throw Error('Geçersiz demo API yolu.');
   }

   const response=await fetch(base+path,{
     method,
     cache:'no-store',
     headers:{
       Authorization:'Bearer '+s.access,
       ...(body?{'Content-Type':'application/json'}:{})
     },
     ...(body?{body:JSON.stringify(body)}:{})
   });

   const data=await response.json().catch(()=>({}));

   if(!response.ok){
     throw Object.assign(
       Error(
         typeof data.detail==='string'
         ?data.detail:'Demo işlemi başarısız.'
       ),
       {status:response.status}
     );
   }

   return data;
 };

 const catalog=await requestDemo(
   '/v1/admin/game-demo/catalog'
 );

 if(!valid())return;

 if(!catalog.demo||catalog.real_currency!==false){
   throw Error('Demo güvenlik doğrulaması başarısız.');
 }

 if(!window.LidyaGameDemoBridge){
   throw Error('Demo modülü yüklenemedi.');
 }

 let mounted=null;
 let busy=false;

 const controls=el('div','aw-game-demo-controls');
 const screen=el('div','aw-game-demo-screen');

 root.append(controls,screen);
 screen.hidden=true;

 const gameNames={
   okey101:'101 Okey',
   uno:'UNO',
   ludo:'Ludo'
 };

 function optionField(parent,title,values){
   const label=el('label','aw-field');
   const select=el('select','aw-select');

   label.append(el('span','',title),select);

   for(const [value,text] of values){
     const option=el('option','',text);
     option.value=value;
     select.append(option);
   }

   parent.append(label);
   return select;
 }

 const game=optionField(
   controls,'Oyun seç',
   [
     ['okey101','101 Okey'],
     ['uno','UNO'],
     ['ludo','Ludo']
   ].filter(([key])=>catalog.games.includes(key))
 );

 const mode=optionField(
   controls,'Oyun modu',
   [['solo','Tekli'],['paired','Eşli']]
 );

 const okeySettings=el('div','aw-game-demo-settings');

 const hands=optionField(
   okeySettings,'El sayısı',
   [['1','1 el'],['3','3 el'],['5','5 el'],['7','7 el']]
 );

 hands.value='3';

 const progressive=optionField(
   okeySettings,'Katlama',
   [['false','Katlamasız'],['true','Katlamalı']]
 );

 const penalties=optionField(
   okeySettings,'Ceza sistemi',
   [['true','Cezalı'],['false','Cezasız']]
 );

 controls.append(okeySettings);

 const unoSettings=el('div','aw-game-demo-settings');

 const victory=optionField(
   unoSettings,'Maç tipi',
   [['quick','Hızlı oyun'],['points','500 puan']]
 );

 controls.append(unoSettings);

 // DEMO_SCENARIO_SELECTOR_V19

 const scenario=optionField(
   controls,'Test senaryosu',[]
 );

 const scenarios={
   okey101:[
     ['normal','Normal oyun'],
     ['okey_finish','Aç ve bitir'],
     ['okey_open','Seri açma'],
     ['okey_pairs','Çift açma'],
     ['okey_process','Otomatik taş işleme'],
     ['okey_replace','Okey değiştirme'],
     ['okey_pair_process','Çift açan taş işleme']
   ],
   uno:[
     ['normal','Normal oyun'],
     ['uno_finish','Son kart'],
     ['uno_draw4','+4 itirazı']
   ],
   ludo:[
     ['normal','Normal oyun'],
     ['ludo_finish','Son piyon'],
     ['ludo_capture','Rakip piyon kırma']
   ]
 };

 function updateSettings(){
   scenario.replaceChildren();

   for(const [value,text] of scenarios[game.value]){
     const option=el('option','',text);
     option.value=value;
     scenario.append(option);
   }

   okeySettings.hidden=game.value!=='okey101';
   unoSettings.hidden=game.value!=='uno';
 }

 game.onchange=updateSettings;
 updateSettings();

 note(controls,'1 DA + 3 bot • Test bakiyesi: 0');

 const actions=el('div','aw-actions');
 controls.append(actions);

 const lockControls=locked=>{
   controls.querySelectorAll('select').forEach(
     node=>node.disabled=locked
   );
 };

 async function stop(){
   if(mounted){
     const old=mounted;
     mounted=null;
     await old.dispose();
   }

   screen.replaceChildren();
   screen.hidden=true;
 }

 const start=button(
   actions,'Demo başlat',
   async()=>{

     if(busy||!valid())return;

     busy=true;
     lockControls(true);

     try{
       await stop();

       if(!valid())return;

       screen.hidden=false;

       mounted=await window.LidyaGameDemoBridge.mountGame(
         screen,
         requestDemo,
         {
           game:game.value,
           scenario:scenario.value,
           mode:mode.value,
           hand_count:Number(hands.value),
           progressive:progressive.value==='true',
           penalties:penalties.value==='true',
           victory:victory.value,
           onDenied:()=>{
             if(!valid())return;

             screen.hidden=true;
             start.textContent='Demo başlat';

             note(
               controls,
               'Demo erişimi veya oturumu sona erdi.',
               true
             );
           }
         },
         valid
       );

       if(!valid()){
         await stop();
         return;
       }

       if(!mounted){
         screen.hidden=true;
         throw Error('Demo başlatılamadı.');
       }

       start.textContent='Demoyu yeniden başlat';

     }catch(error){
       await stop();
       throw error;

     }finally{
       busy=false;
       lockControls(false);
     }
   },
   'aw-primary'
 );

 button(actions,'Demoyu kapat',async()=>{
   if(busy)return;

   busy=true;
   start.disabled=true;

   try{
     await stop();
     start.textContent='Demo başlat';

   }finally{
     busy=false;
     start.disabled=false;
   }
 });
}

async function open(key,me,p){
 if(!['game-demo','welcome-premium','tickets','referrals','announcement','gaps','payments','banappeals','lookup','roles','deleteaccount','ghost','saactions','uaactions','faactions','daactions'].includes(key))return false;
 if(key==='tickets'?!['SA','UA','FA','DA'].includes(me.role):['announcement','banappeals'].includes(key)?!['FA','DA'].includes(me.role):me.role!=='DA')throw Error('Bu araca erişim yetkiniz yok.');const body=p.querySelector('#eaBody'),s={panel:p,body,me,access:token(),generation:0,back:()=>window.ErisAdmin.open()};states.set(p,s);
 if(key.endsWith('actions')){await window.LidyaManagementCenter.open('audit',{role:key.slice(0,2).toUpperCase()});return true;}
 if(key==='tickets')await supportDesk(s);
 else if(key==='referrals')await referralDesk(s);
 else if(key==='announcement')await announcementDesk(s);
 else if(key==='gaps')await feedbackDesk(s);
 else if(key==='game-demo')await gameDemoCenter(s);
 else if(key==='welcome-premium')await welcomePremium(s);
 else if(key==='payments')await paymentDesk(s);
 else if(key==='banappeals')await appealDesk(s);
 else if(key==='roles'){directory(s);}
 else if(key==='ghost')await ghost(s);
 else if(key==='deleteaccount'){stage(s,'Hesap silme · Hedef doğrulama','Kalıcı işlemden önce profil kimliğini ve hesap durumunu doğrulayın.');fields(body,[{name:'id',title:'Kullanıcı ID veya profil ID',maxLength:64}],'Hesabı sorgula',v=>profile(s,v.id,'deleteaccount'));}
 else directory(s);return true;
}
function menu(body,me,p){
 const s={body,me,panel:p,access:token(),generation:0,back:()=>window.ErisAdmin.open()};states.set(p,s);
 const toolbar=el('section','aw-menu-tools');toolbar.setAttribute('aria-label','Yönetim araçlarını bul');const search=el('input','aw-search');search.type='search';search.placeholder=(globalThis.window?.LidyaI18n?.t?.("Araç, görev veya işlem ara…")??"Araç, görev veya işlem ara…");search.setAttribute('aria-label','Yönetim araçlarında ara');const category=el('select','aw-select');category.setAttribute('aria-label','Görev alanı');const all=el('option','','Tüm görev alanları');all.value='';category.append(all);const status=el('p','aw-result','Araç bilgileri yükleniyor…');status.setAttribute('role','status');const switches=el('div','aw-actions');let onlyFavorites=false,showDescriptions=false;const fav=button(switches,awLabel('Yalnız favoriler'),()=>{onlyFavorites=!onlyFavorites;fav.setAttribute('aria-pressed',String(onlyFavorites));filter();});fav.setAttribute('aria-pressed','false');const details=button(switches,awLabel('Görev açıklamalarını göster'),()=>{showDescriptions=!showDescriptions;details.setAttribute('aria-pressed',String(showDescriptions));details.textContent=showDescriptions?'Görev açıklamalarını gizle':'Görev açıklamalarını göster';filter();});details.setAttribute('aria-pressed','false');toolbar.append(search,category,switches,status);body.querySelector('.ea-profile')?.after(toolbar);
 let cards=[],favoriteKeys=new Set();const storageKey='lidya.admin.favorites.v1.'+me.id;
 try{const saved=JSON.parse(localStorage.getItem(storageKey)||'[]');if(Array.isArray(saved))favoriteKeys=new Set(saved.filter(x=>typeof x==='string'));}catch{}
 function filter(){let visible=0;const q=normalize(search.value);for(const item of cards){const shown=(!q||normalize([item.tool.title,item.tool.description,item.tool.flow].join(' ')).includes(q))&&(!category.value||item.tool.section===category.value)&&(!onlyFavorites||favoriteKeys.has(item.tool.key));item.wrap.hidden=!shown;item.description.hidden=!showDescriptions;if(shown)visible++;}for(const grid of body.querySelectorAll('.eris-admin-grid')){const has=[...grid.children].some(e=>!e.hidden);grid.hidden=!has;const heading=grid.previousElementSibling;if(heading?.classList.contains('ea-section'))heading.hidden=!has;}status.textContent=visible+' / '+cards.length+' araç'+(!visible?' · Arama veya filtreyi değiştirin.':'');}
 search.oninput=filter;category.onchange=filter;
 const load=async()=>{const data=await request(s,'/v1/admin/workspace');if(!alive(s)||!toolbar.isConnected)return;const tools=new Map(data.tools.map(t=>[t.key,t]));
 for(const b of body.querySelectorAll('[data-a]')){const tool=tools.get(b.dataset.a);if(!tool){b.hidden=true;continue;}const wrap=el('article','aw-tool');wrap.dataset.toolKey=tool.key;b.before(wrap);wrap.append(b);b.setAttribute('aria-label',tool.title+' · '+tool.description);b.title=tool.description;
 const footer=el('div','aw-tool-footer'),star=button(footer,favoriteKeys.has(tool.key)?'★':'☆',()=>{if(favoriteKeys.has(tool.key))favoriteKeys.delete(tool.key);else favoriteKeys.add(tool.key);try{localStorage.setItem(storageKey,JSON.stringify([...favoriteKeys]));}catch{note(toolbar,awLabel('Favori tercihi bu cihazda kaydedilemedi.'),true);}star.textContent=favoriteKeys.has(tool.key)?'★':'☆';star.setAttribute('aria-pressed',String(favoriteKeys.has(tool.key)));filter();});star.classList.add('aw-star');star.setAttribute('aria-label',tool.title+' favori');star.setAttribute('aria-pressed',String(favoriteKeys.has(tool.key)));
 const count=el('span','aw-count');count.dataset.countKey=tool.key;count.hidden=!Object.hasOwn(data.counts,tool.key);if(!count.hidden)count.textContent=String(data.counts[tool.key])+' bekleyen / açık';footer.append(count);const description=el('div','aw-tool-description');description.append(el('p','',tool.description),el('p','aw-flow',tool.flow));description.hidden=true;wrap.append(footer,description);cards.push({wrap,tool,description});}
 if(window.LidyaManagementLive){window.LidyaManagementLive.attach({element:toolbar,isAlive:()=>alive(s),load:signal=>window.LidyaManagementLive.read('/v1/admin/workspace',s.access,signal),paint:fresh=>{if(fresh.role!==me.role)throw Object.assign(Error('Yetki değişti.'),{status:403});for(const count of body.querySelectorAll('[data-count-key]')){const key=count.dataset.countKey;count.hidden=!Object.hasOwn(fresh.counts,key);if(!count.hidden)count.textContent=String(fresh.counts[key])+' bekleyen / açık';}const allowed=new Set(fresh.tools.map(t=>t.key));cards.forEach(c=>{if(!allowed.has(c.tool.key))c.wrap.remove()});},onDenied:()=>body.querySelectorAll('.eris-admin-grid').forEach(g=>g.remove())});}
 for(const value of [...new Set(data.tools.map(t=>t.section))]){const o=el('option','',value);o.value=value;category.append(o);}filter();};
 load().catch(e=>{if(!toolbar.isConnected)return;status.textContent=awFormat('Araç bilgileri alınamadı: {0}',[e.message]);button(toolbar,awLabel('Bilgileri yeniden yükle'),()=>{if(cards.length)return;return load();});});
}
function error(p,text){const body=p.querySelector('#eaBody');if(!body)return;body.querySelector('.aw-launch-error')?.remove();const n=note(body,text,true);n.classList.add('aw-launch-error');n.scrollIntoView?.({block:'nearest'});}
window.ErisAdminWorkspace={menu,open,error};
})();
