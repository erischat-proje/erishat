/* Lidya management: casework, protective interventions and independent review. */
(() => {
'use strict';
const base=(window.ERISCHAT_API_BASE||window.ERIS_API||localStorage.getItem('erischat.apiBase')||'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'').replace(/\/v1$/,'');
const token=()=>localStorage.getItem('erischat.accessToken.v1')||localStorage.getItem('erischat_access_token')||'';
const titles={command:'Güvenlik Merkezi',cases:'Olay Dosyaları',emergency:'Acil Müdahale',finance:'Lidya Denetimi',fraud:'Dolandırıcılık İnceleme',audit:'Yönetici Denetimi',woocommerce:'WooCommerce Siparişleri',help:'Yetki Rehberi'};
const statuses={open:'Açık',investigating:'İnceleniyor',awaiting_decision:'Karar bekliyor',resolved:'Sonuçlandı',dismissed:'İşlem gerekmiyor',pending:'Karar bekliyor',approved:'Onaylandı',pending_review:'İnceleme bekliyor',reviewed:'Son onay bekliyor',executed:'Uygulandı',rejected:'Reddedildi',cancelled:'Geri çekildi',active:'Aktif',expired:'Süresi doldu',revoked:'Geri alındı',cleared:'Gösterge açıklandı',escalated:'Olay incelemesine aktarıldı'};
const categories={spam:'Spam',harassment:'Taciz / rahatsız etme',threat:'Tehdit',fraud:'Mali inceleme',account_safety:'Hesap güvenliği',room_abuse:'Oda ihlali',other:'Diğer'};
const signals={nonpositive_amount:'Geçersiz tutar',unknown_operation:'Bilinmeyen işlem',balance_delta_mismatch:'Bakiye farkı tutarsız',missing_evidence_reference:'Kanıt referansı eksik',repeated_pair_operations:'Tekrarlanan yönetici / hesap işlemleri'};
let root,main,me,previousFocus,controller,session=0,serial=0,access='',objectURLs=[];
const el=(tag,cls,text)=>{const x=document.createElement(tag);if(cls)x.className=cls;if(text!==undefined)x.textContent=String(text);return x;};
const money=value=>{try{return BigInt(String(value||0)).toLocaleString('tr-TR');}catch{return String(value??'—');}};
const date=value=>value?new Date(value).toLocaleString('tr-TR'):'—';
const label=value=>statuses[value]||categories[value]||signals[value]||value||'—';
const isFA=()=>['FA','DA'].includes(me?.role),isDA=()=>me?.role==='DA';
function close(){session++;serial++;controller?.abort();root?.remove();root=null;document.body.classList.remove('lm-command-open');objectURLs.forEach(URL.revokeObjectURL);objectURLs=[];previousFocus?.focus?.({preventScroll:true});}
function alive(id){return id===session&&root?.isConnected&&access===token();}
async function request(path,method='GET',body,blob=false){
 if(!access||access!==token())throw Error('Oturum değişti. Yönetim menüsünü yeniden açın.');
 const response=await fetch(base+path,{method,signal:controller?.signal,headers:{Authorization:'Bearer '+access,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:'no-store'});
 if(!response.ok){const d=await response.json().catch(()=>({}));throw Error(response.status===404&&(!d.detail||d.detail==='Not Found')?'Bu bölümün API güncellemesi henüz sunucuda kullanılamıyor.':typeof d.detail==='string'?d.detail:response.status===422?'Alanları ve dosya sınırlarını kontrol edin.':'İşlem tamamlanamadı ('+response.status+')');}
 return blob?response.blob():response.json();
}
const get=path=>request(path);
const post=(path,body)=>request(path,'POST',body);
function message(text,error=false,parent=main){const p=el('p',error?'lm-command-error':'lm-command-notice',text);p.setAttribute('role',error?'alert':'status');parent.append(p);return p;}
function btn(text,fn,parent,cls=''){const b=el('button',cls,text);b.type='button';b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){if(e.name!=='AbortError'&&root?.isConnected)message(e.message,true);}finally{b.disabled=false;}};parent?.append(b);return b;}
function row(parent){const r=el('div','lm-actions');parent.append(r);return r;}
function card(parent,title,text){const c=el('article','lm-command-card');if(title)c.append(el('h3','',title));if(text)c.append(el('p','',text));parent.append(c);return c;}
function info(parent,key,value){const p=el('p','lm-meta');p.append(el('strong','',key+': '),document.createTextNode(String(value??'—')));parent.append(p);}
function field(form,{name,title,type='text',value='',options,required=true,minLength,maxLength,min,max,accept,pattern}){
 const labelEl=el('label','lm-field');labelEl.append(el('span','',title));const input=el(options?'select':type==='textarea'?'textarea':'input');
 if(!options&&type!=='textarea')input.type=type;input.name=name;input.required=required;
 if(options)for(const [key,text] of Object.entries(options)){const option=el('option','',text);option.value=key;input.append(option);}
 if(type!=='file')input.value=value??'';
 for(const [attr,v] of Object.entries({minLength,maxLength,min,max,accept,pattern}))if(v!==undefined)input[attr]=v;
 if(type==='file')input.accept=accept||'image/png,image/jpeg,image/webp';
 labelEl.append(input);form.append(labelEl);return input;
}
function form(parent,title,fields,submitText,submit){
 const section=el('details','lm-command-card lm-form-section'),summary=el('summary','',title),f=el('form','lm-form');section.append(summary,f);parent.append(section);
 const controls={};fields.forEach(spec=>controls[spec.name]=field(f,spec));const result=el('p','lm-form-result');result.setAttribute('role','status');const send=el('button','lm-primary',submitText);send.type='submit';f.append(send,result);
 f.onsubmit=async e=>{e.preventDefault();if(send.disabled||!f.reportValidity())return;send.disabled=true;const id=session;result.textContent='Kaydediliyor…';try{const values=Object.fromEntries(Object.entries(controls).filter(([,x])=>x.type!=='file').map(([k,x])=>[k,x.value]));await submit(values,controls);if(alive(id)&&result.isConnected)result.textContent='Kaydedildi.';}catch(error){if(alive(id)){result.textContent=error.message;result.setAttribute('role','alert');}}finally{send.disabled=false;}};
 return {section,f,controls,result};
}
async function fileData(input,max=1500000){const file=input.files?.[0];if(!file)throw Error('Kanıt fotoğrafı seçin.');if(file.size>max)throw Error('Dosya boyut sınırı aşıldı.');if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('PNG, JPEG veya WebP fotoğraf seçin.');return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('Dosya okunamadı.'));r.readAsDataURL(file);});}
function reset(title){serial++;main.replaceChildren();if(title)main.append(el('h2','lm-view-title',title));}
async function proof(path,parent){const data=await request(path,'GET',undefined,true);const url=URL.createObjectURL(data);objectURLs.push(url);const image=el('img','lm-proof');image.alt='Yetkili kanıt önizlemesi';image.src=url;parent.append(image);}
async function socialSafetyQueue(before=2147483647){

  if(!isFA())return;

  const tr=key=>window.LidyaI18n?.t(key)??key;

  reset(tr('İçerik incelemeleri'));

  const id=session,version=serial;

  const rows=await get(
    '/v1/social-safety/admin/queue?limit=20&before='+before
  );

  if(!alive(id)||version!==serial)return;

  message(tr('Bu kayıtlar görsel kanıt içermez. Hesap cezası uygulanmaz.'));

  btn(tr('Geri'),()=>render('command'),main);
  btn(tr('Yenile'),()=>socialSafetyQueue(),main);

  if(!rows.length)message(tr('Bekleyen inceleme yok.'));

  for(const r of rows){
    const c=card(main,'İnceleme #'+r.id);

    info(c,tr('Kullanıcı'),r.user_id);
    info(c,tr('Kaynak'),r.surface==='story'?'Story':'Keşfet');
    info(c,tr('Durum'),r.status==='appealed'?tr('İtiraz'):tr('Bekliyor'));
    info(c,tr('Açıklama'),r.appeal||'—');

    const reason=el('textarea');
    reason.maxLength=500;
    reason.placeholder=tr('Karar gerekçesi');
    c.append(reason);

    for(const [decision,title] of [
      ['dismissed','İşlem gerekmiyor'],
      ['closed','İncelemeyi kapat']
    ]){
      btn(tr(title),async()=>{
        if(!alive(id)||version!==serial)return;

        const value=reason.value.trim();

        if(value.length<3)
          throw Error(tr('Karar gerekçesi gerekli.'));

        if(!confirm(tr(title)+'?'))return;

        await post(
          '/v1/social-safety/admin/'+r.id+'/decision',
          {decision,reason:value}
        );

        if(alive(id)&&version===serial)
          await socialSafetyQueue();

      },c);
    }
  }

  if(rows.length===20)
    btn(tr('Sonraki sayfa'),
      ()=>socialSafetyQueue(rows.at(-1).id),main);
}

function shortcuts(parent){const actions=row(parent);
if(isFA())btn(
  window.LidyaI18n?.t('İçerik incelemeleri')??'İçerik incelemeleri',
  ()=>socialSafetyQueue(),actions
);
btn('Destek talepleri',()=>legacy('tickets'),actions);if(isFA())btn('Yaptırım talepleri',()=>legacy('banrequests'),actions);}
async function legacy(key){close();await window.ErisAdmin?.openTool?.(key);}
async function render(kind,options={}){
 const id=session,version=++serial;main.replaceChildren(el('p','','Veriler yükleniyor…'));
 try{if(kind==='help'){help();return;}if(kind==='command')await command();else if(kind==='cases'){if(options.caseId)await caseDetail(options.caseId);else await cases(options);}else if(kind==='emergency')await emergency(options);else if(kind==='finance')await finance(options);else if(kind==='fraud')await fraud(options);else if(kind==='audit')await auditView(options);else if(kind==='woocommerce')await wooOrders(options);}
 catch(e){if(alive(id)&&version===serial&&e.name!=='AbortError'){main.replaceChildren();message(e.message,true);btn('Yeniden dene',()=>render(kind,options),main);}}
}
async function command(){
 const id=session;const overview=await get('/v1/admin/operations/overview');if(!alive(id))return;reset('Operasyon özeti');const grid=el('div','lm-command-stats');main.append(grid);
 for(const [title,value] of [['Açık dosya',overview.open_cases],['Bana atanan',overview.assigned_to_me],['Karar bekleyen',overview.counts?.awaiting_decision||0],['Aktif acil tedbir',overview.active_emergency]]){const c=card(grid,null);c.append(el('strong','',money(value)),el('span','',title));}
 const actions=row(main);btn('Yeni olay dosyası',()=>newCase(),actions);btn('Bana atanan dosyalar',()=>cases({mine:true}),actions);if(me.role!=='SA')btn('Acil müdahale',()=>render('emergency'),actions);shortcuts(main);
 main.append(el('h3','','Son olaylar'));const list=el('div');main.append(list);caseCards(overview.recent_cases||[],list);
 if(!overview.recent_cases?.length)message('Henüz dosya yok. Yeni olay dosyası açabilir veya destek taleplerini inceleyebilirsin.');
 if(window.LidyaManagementLive){const version=serial;window.LidyaManagementLive.attach({element:grid,controls:main,isAlive:()=>alive(id)&&version===serial,load:signal=>window.LidyaManagementLive.read('/v1/admin/operations/overview',access,signal),paint:fresh=>{grid.replaceChildren();for(const [title,value] of [['Açık dosya',fresh.open_cases],['Bana atanan',fresh.assigned_to_me],['Karar bekleyen',fresh.counts?.awaiting_decision||0],['Aktif acil tedbir',fresh.active_emergency]]){const c=card(grid,null);c.append(el('strong','',money(value)),el('span','',title))}list.replaceChildren();caseCards(fresh.recent_cases||[],list);},onDenied:()=>{grid.replaceChildren();list.replaceChildren()}})}

}
function caseCards(items,parent){for(const item of items){const c=card(parent,'Olay #'+item.id);c.append(el('p','',item.summary||''));info(c,'Durum',label(item.status));info(c,'Kategori',label(item.category));if(item.target_public_id)info(c,'Hedef',item.target_name+' · '+item.target_public_id);if(item.assigned_name)info(c,'Atanan',item.assigned_name);btn('Dosyayı incele',()=>caseDetail(item.id),c);}}
async function cases(options={}){
 const id=session;const params=new URLSearchParams({limit:'30'});if(options.status)params.set('status',options.status);if(options.category)params.set('category',options.category);if(options.q)params.set('q',options.q);if(options.mine)params.set('assigned_to_me','true');const items=await get('/v1/admin/cases?'+params);if(!alive(id))return;
 reset('Olay dosyaları');const actions=row(main);btn('Yeni dosya',()=>newCase(),actions);shortcuts(main);
 const filter=form(main,'Ara ve filtrele',[{name:'q',title:'Dosya no / kullanıcı ID / özet',required:false,value:options.q},{name:'status',title:'Durum',options:{'':'Tümü',...Object.fromEntries(['open','investigating','awaiting_decision','resolved','dismissed'].map(x=>[x,label(x)]))},required:false,value:options.status},{name:'category',title:'Kategori',options:{'':'Tümü',...categories},required:false,value:options.category},{name:'mine',title:'Görev kapsamı',options:{'':'Erişebildiğim tüm dosyalar',yes:'Bana atananlar'},value:options.mine?'yes':''}],'Filtrele',v=>cases({...v,mine:v.mine==='yes'}));
 const list=el('div','lm-list');main.append(list);caseCards(items,list);if(!items.length)message('Bu filtrelerde dosya yok.');let last=items.at(-1)?.id;
 if(items.length===30)btn('Daha fazla dosya',async()=>{params.set('before',last);const more=await get('/v1/admin/cases?'+params);caseCards(more,list);last=more.at(-1)?.id||last;if(!more.length)message('Başka kayıt yok.');},main);
}
function newCase(options={}){
 reset('Yeni olay dosyası');btn('Dosyalara dön',()=>cases(),main);
 const f=form(main,'Olay bilgileri',[{name:'category',title:'Kategori',options:categories,value:options.category||'other'},{name:'target_public_id',title:'Hedef kullanıcı ID (isteğe bağlı)',required:false,maxLength:64,value:options.target||''},{name:'summary',title:'Olay özeti',type:'textarea',minLength:12,maxLength:3000,value:options.summary||''}],'Dosya aç',async v=>{const item=await post('/v1/admin/cases',v);if(options.after)await options.after(item);else await caseDetail(item.id);});f.section.open=true;
}
async function caseDetail(cid){
 const id=session,data=await get('/v1/admin/cases/'+cid);if(!alive(id))return;const c=data.case,closed=['resolved','dismissed'].includes(c.status);reset('Olay #'+c.id);const actions=row(main);btn('Dosyalara dön',()=>cases(),actions);btn('Yenile',()=>caseDetail(cid),actions);
 const summary=card(main,label(c.category),c.summary);info(summary,'Durum',label(c.status));info(summary,'Hedef',c.target_public_id?(c.target_name+' · '+c.target_public_id):'Belirtilmedi');info(summary,'Açan',c.reporter_name);info(summary,'Atanan',c.assigned_name||'Atanmadı');info(summary,'Açılış',date(c.created_at));
 if(!closed){
  form(main,'İnceleme notu ekle',[{name:'note',title:'İnceleme notu',type:'textarea',minLength:10,maxLength:2000}],'Notu kaydet',async v=>{await post('/v1/admin/cases/'+cid+'/notes',v);await caseDetail(cid);});
  form(main,'Kanıt fotoğrafı ekle',[{name:'image',title:'Fotoğraf (en fazla 1,5 MB)',type:'file'},{name:'description',title:'Kanıt açıklaması',type:'textarea',minLength:10,maxLength:1000}],'Kanıtı kaydet',async(v,fields)=>{await post('/v1/admin/cases/'+cid+'/evidence-upload',{description:v.description,image:await fileData(fields.image)});await caseDetail(cid);});
  form(main,'Dahili kanıt kimliği ekle',[{name:'reference',title:'Kayıt / mesaj / işlem kimliği',maxLength:200,minLength:3},{name:'description',title:'Kanıt açıklaması',type:'textarea',minLength:10,maxLength:1000}],'Referansı kaydet',async v=>{await post('/v1/admin/cases/'+cid+'/evidence',v);await caseDetail(cid);});
  if(data.can_assign){const staff=await get('/v1/admin/cases/staff');if(!alive(id))return;form(main,'Görev ata',[{name:'assignee_id',title:'İnceleyen yetkili',required:false,options:{'':'Atamayı kaldır',...Object.fromEntries(staff.filter(p=>p.id!==c.target_user_id).map(p=>[p.id,p.name+' · '+p.role+' · '+p.public_id]))},value:c.assigned_id||''},{name:'note',title:'Atama nedeni',type:'textarea',minLength:10,maxLength:2000}],'Atamayı kaydet',async v=>{await post('/v1/admin/cases/'+cid+'/assign',{...v,assignee_id:v.assignee_id||null});await caseDetail(cid);});}
  if(me.role!=='SA'){const available={investigating:'İncelemeye al',awaiting_decision:'Bağımsız karara gönder',...(data.can_decide?{resolved:'Sonuçlandır',dismissed:'İşlem gerekmiyor kararı'}:{})};form(main,'Dosya durumu ve karar',[{name:'status',title:'Yeni durum',options:available},{name:'note',title:'Gerekçeli karar / açıklama',type:'textarea',minLength:10,maxLength:2000}],'Durumu kaydet',async v=>{await post('/v1/admin/cases/'+cid+'/status',{...v,expected_status:c.status});await caseDetail(cid);});if(!data.can_decide)message('Nihai karar, dosyayı açan/hedef/atanan inceleyenden farklı bir karar yetkilisi tarafından verilir.');}
  if(['UA','DA'].includes(me.role)&&c.target_public_id)form(main,'Kanıta bağlı yaptırım talebi',[{name:'kind',title:'Yaptırım türü',options:{account:'Hesap',chat:'Sohbet',device:'Cihaz'}},{name:'days',title:'Talep edilen süre',options:{1:'1 gün',3:'3 gün',7:'7 gün',30:'30 gün',indefinite:'Süresiz (karar incelemesi gerekir)'}},{name:'note',title:'Talep gerekçesi',type:'textarea',minLength:10,maxLength:1900}],'Bağımsız karara gönder',async v=>{await post('/v1/admin/cases/'+cid+'/sanction-request',{...v,days:v.days==='indefinite'?null:Number(v.days)});await caseDetail(cid);});
  if(me.role!=='SA'&&c.target_public_id)btn('Bu dosya için acil tedbir',()=>render('emergency',{caseId:cid,target:c.target_public_id}),main);
 }
 for(const linked of data.linked_sanctions||[]){const linkedCard=card(main,'Yaptırım talebi #'+linked.request_id);info(linkedCard,'Durum',label(linked.status));info(linkedCard,'Tür',linked.kind);info(linkedCard,'Süre',linked.days===null?'Süresiz':linked.days+' gün');if(linked.reviewer_name)info(linkedCard,'Karar veren',linked.reviewer_name);}
 if(isFA())btn('Yaptırım karar kuyruğunu aç',()=>legacy('banrequests'),main);
 main.append(el('h3','','Dosya geçmişi'));const history=el('div','lm-history');main.append(history);
 const paint=events=>events.forEach(e=>{const entry=card(history,e.actor_name+' · '+date(e.created_at));info(entry,'İşlem',({created:'Dosya açıldı',assigned:'Atama',note:'İnceleme notu',evidence_reference:'Kanıt referansı',evidence_uploaded:'Kanıt fotoğrafı',status_changed:'Durum / karar',emergency_chat:'Acil tedbir',emergency_revoked:'Tedbir geri alma',sanction_requested:'Yaptırım talebi',financial_signal:'Mali gösterge'})[e.event]||e.event);for(const [k,v] of Object.entries(e.details||{})){if(k==='url'||k==='sha256')continue;info(entry,({note:'Açıklama',reference:'Referans',description:'Kanıt açıklaması',from:'Önceki',to:'Yeni',request_id:'Talep no',operation_id:'İşlem no',duration_minutes:'Dakika'})[k]||k,typeof v==='object'?JSON.stringify(v):label(String(v)));}if(e.details?.url)btn('Kanıtı görüntüle',()=>proof(e.details.url,entry),entry);});paint(data.history);let before=data.next_before;
 if(before)btn('Önceki geçmiş kayıtları',async()=>{if(!before)return;const page=await get('/v1/admin/cases/'+cid+'?before='+before);paint(page.history);before=page.next_before;if(!before)message('Geçmişin sonuna ulaşıldı.');},main);
}
async function emergency(options={}){
 const id=session;const [casesData,history]=await Promise.all([get('/v1/admin/cases?limit=100'),get('/v1/admin/operations/emergency-chat?limit=30'+(options.active?'&active_only=true':''))]);if(!alive(id))return;reset('Acil koruyucu tedbir');message('Tedbir yalnız açık, hedefi eşleşen bir olay dosyasına bağlı uygulanır. En fazla 60 dakika; aynı kullanıcıya 24 saat içinde tekrarlanamaz. Kalıcı yaptırım için bağımsız karar talebi oluşturun.');
 const available=casesData.filter(c=>!['resolved','dismissed'].includes(c.status)&&c.target_public_id);const choose={manual:'Dosya numarasını kendim gireceğim',...Object.fromEntries(available.map(c=>[c.id,'#'+c.id+' · '+c.target_public_id+' · '+label(c.category)]))};
 const f=form(main,'Yeni acil sohbet kısıtlaması',[{name:'choice',title:'Erişilebilir dosyadan seç',options:choose,value:String(options.caseId||'manual')},{name:'case_id',title:'Olay dosyası no',type:'number',min:1,value:options.caseId||''},{name:'target_public_id',title:'Hedef kullanıcı ID',minLength:5,maxLength:64,value:options.target||''},{name:'minutes',title:'Süre',options:{5:'5 dakika',15:'15 dakika',30:'30 dakika',60:'60 dakika'}},{name:'reason',title:'Acil müdahale gerekçesi',type:'textarea',minLength:20,maxLength:1000}],'Tedbiri uygula',async v=>{await post('/v1/admin/operations/emergency-chat',{case_id:Number(v.case_id),target_public_id:v.target_public_id,minutes:Number(v.minutes),reason:v.reason});await emergency(options);message('Tedbir uygulandı; karar yetkililerine bildirim kaydedildi.');});
 f.controls.choice.onchange=()=>{const chosen=available.find(c=>String(c.id)===f.controls.choice.value);if(chosen){f.controls.case_id.value=chosen.id;f.controls.target_public_id.value=chosen.target_public_id;}};
 const actions=row(main);btn(options.active?'Tüm kayıtlar':'Yalnız aktif tedbirler',()=>emergency({...options,active:!options.active}),actions);btn('Yenile',()=>emergency(options),actions);
 const list=el('div');main.append(list);const paint=items=>items.forEach(r=>{const c=card(list,r.target_name+' · '+r.target_public_id);info(c,'Tedbir',label(r.state));info(c,'Olay',r.case_id);info(c,'Uygulayan',r.actor_name);info(c,'Bitiş',date(r.expires_at));info(c,'Gerekçe',r.reason);btn('Olay dosyasını aç',()=>caseDetail(r.case_id),c);if(r.active&&isFA()&&r.actor_id!==me.id)form(c,'Tedbiri geri al',[{name:'note',title:'Geri alma gerekçesi',type:'textarea',minLength:10,maxLength:2000}],'Bağımsız inceleme ile kaldır',async v=>{await post('/v1/admin/operations/emergency-chat/'+r.id+'/revoke',v);await emergency(options);});});paint(history.items);if(!history.items.length)message('Bu kapsamda tedbir kaydı yok.');let before=history.next_before;if(before)btn('Daha fazla tedbir',async()=>{if(!before)return;const d=await get('/v1/admin/operations/emergency-chat?limit=30&before='+before+(options.active?'&active_only=true':''));paint(d.items);before=d.next_before;},main);
}
async function finance(options={}){
 const id=session,params=new URLSearchParams({limit:'30'});if(options.status)params.set('status',options.status);if(options.target)params.set('target',options.target);const data=await get('/v1/admin/management/finance-requests?'+params);if(!alive(id))return;reset('Mali inceleme ve onay');message('Talep → DA onayı → bakiye aktarımı. DA kendi açtığı talebi de onaylayabilir; ön inceleme zorunlu değildir. Aynı talep tekrar onaylandığında bakiye ikinci kez artırılmaz.');
 const actions=row(main);if(isDA())btn('Mali kayıtlar / yüklemeler / VIP',()=>financialRecords(),actions);btn('Yenile',()=>finance(options),actions);if(isDA())liveFinance(main,options);
 const create=form(main,'Yeni mali düzeltme talebi',[{name:'target_public_id',title:'Hedef kullanıcı ID',minLength:5,maxLength:64},{name:'operation',title:'İşlem',options:{EKLEME:'Lidya ekleme','ÇIKARMA':'Lidya çıkarma'}},{name:'amount',title:'Lidya tutarı (tam sayı)',pattern:'[0-9]+',maxLength:19},{name:'reason',title:'Zorunlu gerekçe',type:'textarea',minLength:20,maxLength:2000},{name:'evidence',title:'Kanıt fotoğrafı (en fazla 3 MB)',type:'file'}],'DA onayına gönder',async(v,controls)=>{await post('/v1/admin/management/finance-requests',{...v,request_key:create.key,evidence:await fileData(controls.evidence,3000000)});await finance(options);message('Talep kaydedildi. Bakiye henüz değiştirilmedi.');});create.key=crypto.randomUUID();
 form(main,'Talep filtreleri',[{name:'target',title:'Hedef ID',required:false,value:options.target,maxLength:64},{name:'status',title:'Durum',required:false,value:options.status,options:{'':'Tümü',...Object.fromEntries(['pending_review','reviewed','executed','rejected','cancelled'].map(x=>[x,label(x)]))}}],'Filtrele',v=>finance(v));
 const list=el('div');main.append(list);const paint=items=>items.forEach(r=>{const c=card(list,'Mali talep #'+r.id,r.target_name+' · '+r.target_public_id);info(c,'İşlem',r.operation+' · '+money(r.amount)+' Lidya');info(c,'Durum',label(r.status));info(c,'Açan',r.requester_name);btn('Talep ve kanıtı incele',()=>financeDetail(r.id),c);});paint(data.items);if(!data.items.length)message('Filtreye uygun mali talep yok.');let before=data.next_before;if(before)btn('Daha fazla talep',async()=>{if(!before)return;params.set('before',before);const d=await get('/v1/admin/management/finance-requests?'+params);paint(d.items);before=d.next_before;},main);
}
async function financeDetail(rid){
 const id=session,r=await get('/v1/admin/management/finance-requests/'+rid);if(!alive(id))return;reset('Mali talep #'+rid);btn('Mali taleplere dön',()=>finance(),main);const c=card(main,r.target_name+' · '+r.target_public_id);for(const [k,v] of [['İşlem',r.operation+' · '+money(r.amount)+' Lidya'],['Durum',label(r.status)],['Gerekçe',r.reason],['Açan',r.requester_name],['İnceleyen',r.reviewer_name],['İnceleme notu',r.review_note],['Son onaylayan',r.approver_name],['Karar notu',r.decision_note],['İşlem kimliği',r.operation_id],['Oluşturulma',date(r.created_at)]])info(c,k,v);btn('Kanıtı görüntüle',()=>proof(r.evidence_url,c),c);
 if(r.can_review||r.can_execute)form(main,r.can_execute?'DA son kararı':'Bağımsız ön inceleme',[{name:'approve',title:'Karar',options:{yes:r.can_execute?'Onayla ve bakiyeye uygula':'Uygun — son onaya gönder',no:'Reddet'}},{name:'note',title:'Gerekçeli karar',type:'textarea',minLength:10,maxLength:2000}],r.can_execute?'Son kararı kaydet':'İncelemeyi kaydet',async v=>{await post('/v1/admin/management/finance-requests/'+rid+(r.can_execute?'/decision':'/review'),{approve:v.approve==='yes',note:v.note});await financeDetail(rid);});
 if(r.can_cancel)form(main,'Talebi geri çek',[{name:'note',title:'Geri çekme nedeni',type:'textarea',minLength:10,maxLength:2000}],'Talebi geri çek',async v=>{await post('/v1/admin/management/finance-requests/'+rid+'/cancel',v);await financeDetail(rid);});
}
function liveFinance(parent,options={}){
 const id=session,version=serial,container=el('section','lm-live-finance');parent.append(container);
 if(!window.LidyaManagementLive){message('Canlı veri modülü yüklenemedi. Sayfayı yenileyin.',true,container);return}
 const filters=el('form','lm-live-filters');const days=field(filters,{name:'days',title:'Dönem · İstanbul takvimi',options:{1:'Bugün',7:'Son 7 gün',30:'Son 30 gün',90:'Son 90 gün'},value:options.days||'7'});const target=field(filters,{name:'target',title:'Kullanıcı ID · boşsa tüm hesaplar',required:false,maxLength:64,value:options.target||''});const apply=el('button','','Uygula');apply.type='submit';filters.append(apply);container.append(filters);
 const dashboard=el('div','lm-live-dashboard');dashboard.dataset.financeData='';container.append(dashboard);
 const topupArea=el('div','lm-topup-area');container.append(topupArea);
 function showTopups(){
  topupArea.replaceChildren();
  lidyaHistoryMenuV2(topupArea,target.value.trim());
 }
 let query=new URLSearchParams({days:days.value,target:target.value.trim()});
 function paint(data){
  if(!data.wallets||!data.ledger||!data.manual||!data.coverage||!Array.isArray(data.orders)||!Array.isArray(data.recent_ledger))throw Error('Mali veri yanıtı eksik; önceki başarılı görünüm korunuyor.');
  dashboard.replaceChildren();const stats=el('div','lm-command-stats');dashboard.append(stats);
  const values=[['Mevcut cüzdan bakiyeleri · Lidya',data.wallets.total_lidya],['Kaydedilmiş giriş · Lidya',data.ledger.credits],['Kaydedilmiş çıkış · Lidya',data.ledger.debits],['Manuel ekleme · Lidya',data.manual.added],['Manuel çıkarma · Lidya',data.manual.removed],['Ledger kayıt sayısı',data.ledger.entry_count],['VIP seviyesi olan hesap',data.vip_accounts],['Aktif VIP dönemi',data.vip_active_cycles],['VIP dönem kontrolü bekleyen',data.vip_cycles_due],['Son bakiye uyuşmazlığı',data.coverage.latest_balance_mismatch],['Ledger kaydı olmayan hesap',data.coverage.accounts_without_ledger]];
  for(const [title,value] of values){const c=card(stats,null);c.append(el('strong','',money(value)),el('span','',title));}
  info(dashboard,'Dönem',date(data.period_start)+' → '+date(data.period_end));info(dashboard,'İlk / son ledger kaydı',date(data.ledger.first_recorded_at)+' / '+date(data.ledger.last_recorded_at));message(data.note,false,dashboard);
  const orders=card(dashboard,'Kayıtlı yükleme siparişleri');if(!data.orders.length)message('Bu dönemde sipariş kaydı yok.',false,orders);for(const o of data.orders)info(orders,label(o.status),money(o.count)+' sipariş · '+money(o.lidya)+' Lidya · '+money(o.recorded_try)+' TL kayıtlı tutar');
  const paid=card(dashboard,'Destekli yüklemeler ve VIP kaynakları');if(data.assisted_credited)info(paid,'Fiilen yüklenmiş destekli işlem',money(data.assisted_credited.count)+' kayıt · '+money(data.assisted_credited.lidya)+' Lidya · '+money(data.assisted_credited.recorded_try)+' TL kayıtlı tutar');if(data.vip_purchase_receipts)info(paid,'VIP satın alma makbuzu',money(data.vip_purchase_receipts.count)+' kayıt · '+money(data.vip_purchase_receipts.lidya)+' Lidya');if(data.finance_requests)info(paid,'Mali talepler','Güncel durum sayıları · tüm zamanlar');if(data.finance_requests)for(const [state,count] of Object.entries(data.finance_requests))info(paid,'Mali talep · '+label(state),money(count));
  const reconciliation=card(dashboard,'Bakiye kayıt kontrolü');info(reconciliation,'Kontrol edilen hesap',money(data.coverage.accounts_checked));info(reconciliation,'Tutarsız manuel işlem',money(data.manual.invalid_count));for(const r of data.coverage.exceptions)info(reconciliation,r.public_id,money(r.current_balance)+' mevcut / '+(r.last_recorded_balance===null?'Ledger kaydı yok':money(r.last_recorded_balance)+' son kayıt'));if(data.coverage.exceptions_truncated)message('İlk 20 kontrol bulgusu gösteriliyor; sayaçlar tüm kapsamı içerir.',false,reconciliation);
 }
 const live=window.LidyaManagementLive.attach({element:container,isAlive:()=>alive(id)&&version===serial,load:signal=>window.LidyaManagementLive.read('/v1/admin/finance-audit/live-snapshot?'+query,access,signal),paint,onDenied:()=>dashboard.replaceChildren()});
 filters.onsubmit=e=>{e.preventDefault();if(!filters.reportValidity())return;query=new URLSearchParams({days:days.value,target:target.value.trim()});live.reload();showTopups()};
 showTopups();
}

function lidyaHistoryMenuV2(parent, publicId){
 const actions=row(parent);
 btn('🎮 Oyun Geçmişi',()=>openLidyaHistoryV2('games',publicId),actions);
 btn('🪙 Satın Alım Geçmişi',()=>openLidyaHistoryV2('purchases',publicId),actions);
 if(!publicId)message('Geçmişleri sorgulamak için kullanıcı ID girin.',false,parent);
}
async function openLidyaHistoryV2(kind,publicId){
 if(!publicId){message('Önce kullanıcı ID girip Uygula butonuna basın.',true);return;}
 const old=root?.querySelector('[data-lidya-history-v2]');old?.remove();
 const overlay=el('div','');overlay.dataset.lidyaHistoryV2='';
 overlay.style.cssText='position:fixed;inset:0;z-index:2147483000;background:#000a;display:flex;align-items:center;justify-content:center;padding:10px;box-sizing:border-box;';
 const dialog=el('section','');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');
 dialog.setAttribute('aria-label',kind==='games'?'Oyun Geçmişi':'Satın Alım Geçmişi');
 dialog.style.cssText='box-sizing:border-box;width:min(530px,100%);max-height:calc(100dvh - 24px);display:flex;flex-direction:column;border:1px solid #b99353;border-radius:18px;background:var(--ui-panel,#211b19);color:var(--ui-ink,#f9dfab);box-shadow:0 15px 55px #0008;padding:12px;';
 const top=el('div','');top.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;';
 const title=el('h3','',kind==='games'?'🎮 Oyun Geçmişi':'🪙 Satın Alım Geçmişi');title.style.cssText='margin:0;font-size:17px;';
 const closeButton=el('button','','✕');closeButton.type='button';closeButton.setAttribute('aria-label','Kapat');
 closeButton.onclick=()=>overlay.remove();top.append(title,closeButton);
 const body=el('div','');body.style.cssText='overflow-y:auto;min-height:0;flex:1;padding:8px 2px;overscroll-behavior:contain;';
 const footer=el('div','');footer.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;border-top:1px solid #b99353;padding-top:8px;';
 const prev=el('button','','‹ Önceki');const next=el('button','','Sonraki ›');
 prev.type=next.type='button';const progress=el('span','','Sayfa 1');progress.style.fontSize='12px';
 footer.append(prev,progress,next);dialog.append(top,body,footer);overlay.append(dialog);root.append(overlay);
 overlay.addEventListener('click',e=>{if(e.target===overlay)overlay.remove();});
 closeButton.focus({preventScroll:true});let page=1;let active=0;
 const load=async wanted=>{
  const serialReq=++active;prev.disabled=next.disabled=true;body.replaceChildren(el('p','','Kayıtlar yükleniyor…'));
  try{
   const query=new URLSearchParams({target:publicId,kind,page:String(wanted)});
   const data=await get('/v1/admin/finance-audit/user-history?'+query);
   if(!overlay.isConnected||serialReq!==active)return;
   page=data.page;body.replaceChildren();
   body.append(el('p','',data.nickname+' · '+data.public_id+' · '+data.total+' kayıt'));
   if(kind==='purchases')body.append(el('p','','Oyun kazançları burada gösterilmez. Ödeme talebi ve teslim edilmiş Lidya ayrıdır.'));
   if(!data.items.length)body.append(el('p','','Bu sayfada kayıt bulunamadı.'));
   for(const item of data.items){
    const c=card(body,(item.source||'İşlem')+' · '+date(item.created_at));
    if(kind==='purchases'){
     info(c,'Lidya',money(item.amount));
    }else{
     info(c,'Basılan Coin',
       item.stake===null?'Kayıtlı değil':
       money(item.stake)+' Lidya');

     info(c,'Toplam geri ödeme',
       item.payout===null?'Kayıtlı değil':
       money(item.payout)+' Lidya');

     const net=item.net===null?null:BigInt(item.net);
     info(c,'Net kâr / zarar',
       net===null?'Sonuç bekleniyor veya veri eksik':
       (net>0n?'+':'')+money(item.net)+' Lidya');

     const outcome={
      profit:'🟢 Kazanç',
      loss:'🔴 Kayıp',
      even:'⚪ Başa baş',
      pending:'⏳ Bekliyor',
      unknown:'Bilgi eksik'
     };
     info(c,'Oyun sonucu',
       outcome[item.outcome]||'Bilgi eksik');
    }
    info(c,'Durum',label(item.status));
    if(item.detail)info(c,'Ayrıntı',item.detail);
    info(c,'Kayıt',item.id);
   }
   progress.textContent='Sayfa '+data.page+' / '+data.total_pages;
   prev.disabled=!data.has_previous;next.disabled=!data.has_next;
   body.scrollTop=0;
  }catch(e){if(overlay.isConnected){body.replaceChildren();message(e.message,true,body);progress.textContent=(globalThis.window?.LidyaI18n?.t?.("Sorgu hatası")??"Sorgu hatası");}}
 };
 prev.onclick=()=>load(page-1);next.onclick=()=>load(page+1);
 await load(1);
}

async function financialRecords(options={}){
 const id=session,kind=options.kind||'manual';const params=new URLSearchParams({limit:'30'});if(options.target)params.set('target',options.target);const data=await get('/v1/admin/finance-audit/'+({manual:'manual-operations',orders:'orders',vip:'vip'}[kind])+'?'+params);if(!alive(id))return;reset('Mali kayıtlar');btn('İnceleme ve onay talepleri',()=>finance(),main);
 liveFinance(main,options);
 const tabs=row(main);for(const [key,title] of [['manual','Manuel işlemler'],['orders','Yükleme siparişleri'],['vip','VIP hesaplar']])btn(title,()=>financialRecords({...options,kind:key}),tabs);
 form(main,'Kullanıcıya göre filtrele',[{name:'target',title:'Kullanıcı ID',required:false,value:options.target,maxLength:64}],'Filtrele',v=>financialRecords({...v,kind}));const list=el('div');main.append(list);
 const paint=items=>items.forEach(r=>{const c=card(list,r.target_name||r.nickname||r.target_public_id||r.public_id||r.id);if(kind==='manual'){info(c,'İşlem',r.operation+' · '+money(r.amount));info(c,'Kullanıcı',r.target_public_id);info(c,'Önce / sonra',money(r.before)+' → '+money(r.after));info(c,'Tutar kontrolü',r.balanced?'Tutarlı':'İnceleme gerekli');info(c,'Zaman',date(r.created_at));btn('İşlem ayrıntısı',()=>operationDetail(r.id),c);}else if(kind==='orders'){info(c,'Sipariş',r.id);info(c,'Kullanıcı',r.public_id);info(c,'Durum',r.status);info(c,'Lidya',money(r.total));info(c,'Oluşturulma',date(r.created_at));info(c,'Karar zamanı',date(r.decided_at));}else{info(c,'Kullanıcı',r.public_id);info(c,'VIP',r.level);info(c,'Güncelleme',date(r.updated_at));}});paint(data.items||[]);if(!data.items?.length)message('Bu filtrede kayıt yok.');let cursor=data.next_cursor;if(cursor)btn('Daha fazla kayıt',async()=>{if(!cursor)return;params.set('before',cursor);const d=await get('/v1/admin/finance-audit/'+({manual:'manual-operations',orders:'orders',vip:'vip'}[kind])+'?'+params);paint(d.items);cursor=d.next_cursor;},main);
}
async function operationDetail(oid,back){const id=session,r=await get('/v1/admin/finance-audit/manual-operations/'+encodeURIComponent(oid));if(!alive(id))return;reset('Mali işlem ayrıntısı');btn('Geri',back||(()=>financialRecords()),main);const c=card(main,r.id);for(const [k,v] of [['Hedef',r.target_public_id],['İşlem',r.operation],['Tutar',money(r.amount)],['Önce',money(r.before)],['Sonra',money(r.after)],['Yönetici',r.admin_name],['Zaman',date(r.created_at)],['Tutar kontrolü',r.balanced?'Tutarlı':'İnceleme gerekli']])info(c,k,v);if(r.evidence_url)btn('İşlem kanıtı',()=>proof(r.evidence_url,c),c);}
async function fraud(options={}){
 const id=session,[report,reviews]=await Promise.all([get('/v1/admin/fraud-review/signals?limit=200'),get('/v1/admin/management/signal-reviews')]);if(!alive(id))return;reset('Mali gösterge incelemesi');message('Göstergeler inceleme içindir; otomatik suçlama veya yaptırım uygulanmaz. Son 7 günlük en fazla 200 manuel işlem örneği.');info(main,'İncelenen kayıt',report.scanned);if(report.truncated||report.findings_truncated)message('Sonuçlar örneklemle sınırlı.');
 form(main,'Gösterge filtreleri',[{name:'type',title:'Tür',required:false,options:{'':'Tümü',...signals},value:options.type},{name:'state',title:'İnceleme durumu',required:false,options:{'':'Tümü',new:'İncelenmemiş',investigating:'İnceleniyor',cleared:'Gösterge açıklandı',escalated:'Olay incelemesinde'},value:options.state}],'Filtrele',v=>fraud(v));let shown=0;
 for(const f of report.findings){const review=reviews.find(r=>r.operation_id===f.operation_id&&r.signal_type===f.type);if(options.type&&options.type!==f.type||options.state&&(options.state==='new'?!!review:review?.status!==options.state))continue;shown++;const c=card(main,label(f.type));info(c,'İşlem',f.operation_id);info(c,'Kullanıcı',f.target_public_id||f.target_user_id);info(c,'İnceleme',review?label(review.status):'İncelenmemiş');if(review)info(c,'Son not',review.note);if(f.operation_id)btn('Göstergeyi incele',()=>signalDetail(f,review?.case_id),c);}
 if(!shown)message('Bu filtrede inceleme göstergesi yok.');
}
async function signalDetail(f,caseId){const id=session,operation=await get('/v1/admin/finance-audit/manual-operations/'+encodeURIComponent(f.operation_id));if(!alive(id))return;reset(label(f.type));btn('Göstergelere dön',()=>fraud(),main);const c=card(main,'İşlem '+operation.id);info(c,'Hedef',operation.target_public_id);info(c,'Tutar',money(operation.amount));btn('İşlem ve kanıt ayrıntısı',()=>operationDetail(f.operation_id,()=>signalDetail(f,caseId)),c);
 btn('Bu gösterge için olay dosyası aç',()=>newCase({category:'fraud',target:operation.target_public_id,summary:'Mali işlem '+operation.id+' için '+label(f.type)+' göstergesi incelenecek.',after:created=>signalDetail(f,created.id)}),main);
 const review=form(main,'İnceleme sonucunu kaydet',[{name:'status',title:'Durum',options:{investigating:'İncelemeye al',cleared:'Gösterge açıklandı / işlem gerekmiyor',escalated:'Olay dosyasına aktar'}},{name:'case_id',title:'İlişkili olay dosyası no',type:'number',min:1,required:false,value:caseId||''},{name:'note',title:'İnceleme gerekçesi',type:'textarea',minLength:10,maxLength:2000}],'İncelemeyi kaydet',async v=>{await post('/v1/admin/management/signal-reviews',{...v,operation_id:f.operation_id,signal_type:f.type,case_id:v.case_id?Number(v.case_id):null});await fraud();});review.section.open=true;
}
function recordFields(parent,value,depth=0){
 const names={actor_role:'İşlem anındaki rol',case_id:'Dosya no',finance_request_id:'Mali talep no',request_id:'Talep no',operation_id:'İşlem no',public_id:'Profil ID',previous_role:'Önceki rol',requested_role:'Talep edilen rol',reason:'Gerekçe',note:'Açıklama',decision_note:'Karar gerekçesi',approved:'Onay',amount:'Tutar',operation:'İşlem',from:'Önceki',to:'Yeni',target_id:'Hedef',target_public_id:'Hedef profil ID'};
 if(value===null||typeof value!=='object'){parent.append(el('p','',value===true?'Evet':value===false?'Hayır':String(value??'—')));return;}
 for(const [key,v] of Object.entries(value).slice(0,50)){const item=el('div','lm-record-field');item.append(el('strong','',(names[key]||key)+': '));if(v!==null&&typeof v==='object'&&depth<3)recordFields(item,v,depth+1);else item.append(document.createTextNode(typeof v==='object'?'Ek ayrıntı':v===true?'Evet':v===false?'Hayır':String(v??'—')));parent.append(item);}
}
function csvCell(value){let s=String(value??'');if(/^[\s]*[=+@\-]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
async function auditView(options={}){
 const id=session,params=new URLSearchParams({limit:'30',days:options.days||'30',source:options.source||'audit'});for(const key of ['role','actor','action'])if(options[key])params.set(key,options[key]);const data=await get('/v1/admin/management/audit?'+params);if(!alive(id))return;reset('Yetkili işlem denetimi');message('Filtreler kaydedilmiş denetim kayıtlarında çalışır. Eski kayıtlarda işlem anındaki unvan bulunmayabilir.');
 form(main,'Denetim filtreleri',[{name:'source',title:'Kayıt kaynağı',options:{audit:'Genel işlem denetimi',fa_legacy:'Eski FA işlem kayıtları'},value:options.source||'audit'},{name:'role',title:'İşlem anındaki rol',required:false,options:{'':'Tümü',SA:'SA',UA:'UA',FA:'FA',DA:'DA'},value:options.role},{name:'actor',title:'Yetkili kullanıcı ID',required:false,maxLength:64,value:options.actor},{name:'action',title:'İşlem türü içinde ara',required:false,maxLength:64,value:options.action},{name:'days',title:'Zaman aralığı',options:{1:'Son 24 saat',7:'Son 7 gün',30:'Son 30 gün',90:'Son 90 gün',365:'Son 365 gün'},value:options.days||'30'}],'Filtrele',v=>auditView({...v,role:v.source==='fa_legacy'?'FA':v.role}));const rows=[],list=el('div');main.append(list);
 const paint=items=>items.forEach(r=>{rows.push(r);const c=card(list,r.action,r.actor_name+' · '+(r.actor_public_id||''));info(c,'Zaman',date(r.created_at));info(c,'Rol',r.role||'Eski kayıtta yok');info(c,'Hedef',r.target_id);const details=el('details');details.append(el('summary','','Kayıt ayrıntısı'));recordFields(details,r.details);c.append(details);});paint(data.items);if(!data.items.length)message('Bu filtrelerde denetim kaydı yok.');
 btn('Görüntülenen kayıtları CSV indir',()=>{const header=['Kayıt','Zaman','Yetkili ID','Rol','İşlem','Hedef'];const lines=[header,...rows.map(r=>[r.id,r.created_at,r.actor_public_id,r.role,r.action,r.target_id])].map(r=>r.map(csvCell).join(';'));const url=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));objectURLs.push(url);const a=el('a');a.href=url;a.download='lidya-yonetim-denetimi.csv';a.click();},main);let before=data.next_before;if(before)btn('Daha fazla denetim kaydı',async()=>{if(!before)return;params.set('before',before);const d=await get('/v1/admin/management/audit?'+params);paint(d.items);before=d.next_before;},main);
}
/* WooCommerce V10 - DA only read-only panel. Host management-center provides request/get/btn/card helpers. */
async function wooOrders(options={}){
 if(!isDA())throw Error('DA yetkisi gerekli.');
 const id=session,offset=Number.isInteger(options.offset)&&options.offset>=0?options.offset:0;
 const state=['','reserved','uncertain','created','disabled'].includes(options.state||'')?options.state||'':'';
 const params=new URLSearchParams({limit:'20',offset:String(offset)});
 if(state)params.set('state',state);
 const data=await get('/v1/admin/woocommerce/orders?'+params);
 if(!alive(id))return;
 reset('WooCommerce • Sipariş Denetimi');
 message('Salt okunur kontrol. WooCommerce kaydı ödeme kanıtı değildir. Sipariş tekrarı, tahsilat ve Coin teslimatı bu panelden yapılmaz.');
 const toolbar=row(main);
 const select=el('select','lm-woo-filter');select.setAttribute('aria-label','Sipariş durumu');
 for(const [value,title] of [['','Tüm durumlar'],['reserved','Rezervasyon'],['uncertain','Belirsiz'],['created','Oluşturuldu'],['disabled','Devre dışı']]){
  const option=el('option','',title);option.value=value;select.append(option);
 }
 select.value=state;toolbar.append(select);
 btn('Filtrele',()=>wooOrders({state:select.value,offset:0}),toolbar);
 btn('Yenile',()=>wooOrders({state,offset}),toolbar);
 const items=Array.isArray(data.items)?data.items:[];
 const summary=el('p','lm-woo-page-label','Gösterilen kayıtlar: '+items.length+' · Başlangıç: '+(offset+1));main.append(summary);
 const list=el('div','lm-list lm-woo-list');main.append(list);
 if(!items.length)message('Bu sayfada sipariş kaydı bulunamadı. Önceki sayfaya dönebilirsiniz.');
 for(const item of items){
  const c=card(list,'Sipariş • '+String(item.order_ref||'—'));
  const badge=el('span','lm-woo-state',({reserved:'Rezervasyon',uncertain:'Belirsiz',created:'Oluşturuldu',disabled:'Devre dışı'})[item.local_state]||'Bilinmiyor');
  badge.dataset.state=String(item.local_state||'unknown');c.append(badge);
  info(c,'LidyaChat kullanıcı ID',item.user_id);
  info(c,'Paket numarası',item.package_id);
  info(c,'WooCommerce sipariş ID',item.woocommerce_order_id||'Henüz doğrulanmadı');
  info(c,'Kayıt tarihi',date(item.created_at));
  info(c,'Ödeme doğrulandı mı?',item.payment_verified?'Evet':'Hayır / doğrulanmadı');
  info(c,'Coin teslim edildi mi?',item.coin_delivery_verified?'Evet':'Hayır / doğrulanmadı');
  if(typeof item.order_ref==='string'&&/^[0-9a-f-]{36}$/.test(item.order_ref))
   btn('WooCommerce ile karşılaştır',()=>wooOrderAudit(item.order_ref,{state,offset}),c,'lm-primary');
 }
 const pager=row(main);
 if(offset>0)btn('← Önceki 20 kayıt',()=>wooOrders({state,offset:Math.max(0,offset-20)}),pager);
 if(items.length===20&&offset<10000)btn('Sonraki 20 kayıt →',()=>wooOrders({state,offset:offset+20}),pager);
}
async function wooOrderAudit(ref,options={}){
 if(!isDA())throw Error('DA yetkisi gerekli.');
 const id=session;
 const data=await get('/v1/admin/woocommerce/orders/'+encodeURIComponent(ref)+'/audit');
 if(!alive(id))return;
 reset('WooCommerce • Sipariş Karşılaştırması');
 const actions=row(main);
 btn('← Sipariş listesi',()=>wooOrders(options),actions);
 btn('Yeniden denetle',()=>wooOrderAudit(ref,options),actions);
 const verdict=({MATCHED:'Eşleşiyor',NOT_FOUND:'Bulunamadı',INCONCLUSIVE:'Kesin değil',CONFLICT:'Uyuşmazlık'})[data.verdict]||'Bilinmiyor';
 const c=card(main,'Denetim sonucu • '+verdict);
 const status=el('span','lm-woo-verdict',verdict);status.dataset.verdict=String(data.verdict||'unknown');c.append(status);
 for(const [label,value] of [['Sipariş referansı',data.order_ref],['Kullanıcı ID',data.user_id],['Coin paket numarası',data.package_id],['Yerel durum',data.local_state],['Yerel WC sipariş ID',data.local_woocommerce_order_id],['Eşleşen WC sipariş ID',data.matching_woocommerce_order_id],['Taranan sayfa',data.pages_scanned]])info(c,label,value??'—');
 message('Güvenlik kararı: Yeni siparişi otomatik oluşturma veya tekrar gönderme yasaktır.');
 message('Ödeme doğrulanmadı; bu ekran Coin yükleme yetkisi vermez.');
 if(data.verdict!=='MATCHED')message('Bu sonuç manuel inceleme gerektirir. Özellikle sonuçsuz tarama, siparişin oluşmadığını kesin kanıtlamaz.',true);
}

function help(){reset('Yetki rehberi');for(const [title,text] of [['SA · Destek ve kanıt','Kendine atanan destek taleplerini yanıtlar. Olay dosyası açar, erişebildiği dosyaya açıklama ve kanıt ekler. Yaptırım kararı vermez. Yetki dışı işlemleri UA veya FA incelemesine iletir.'],['UA · İnceleme ve talep','Erişebildiği olay dosyalarını inceler ve kanıta bağlı yaptırım talebi oluşturur. Açık dosyaya bağlı en fazla 60 dakika acil sohbet kısıtlaması uygulayabilir; aynı kullanıcıya 24 saat içinde tekrarlayamaz. Kalıcı yaptırım için bağımsız karar gerekir.'],['FA · Bağımsız karar','Olayları ve yaptırım taleplerini inceler. Dosyaları yetkililere atar. Kendi açtığı, hedefi olduğu veya incelemek üzere kendisine atanmış dosyaya nihai karar veremez. İtirazı önceki kararı verenden farklı bir yetkili inceler. Mali talepte bağımsız ön inceleme yapabilir; bu inceleme tek başına bakiyeyi değiştirmez.'],['Kayıt ve süreler','İşlemler gerekçeleriyle kaydedilir. Kapalı olay dosyaları değiştirilemez. Acil kısıtlamalar belirtilen bitişte sona erer. Yetki veya süre sınırını aşan durumlar karar incelemesine gönderilir.']])card(main,title,text);}
async function open(kind,options={}){
 if(!titles[kind])throw Error('Bilinmeyen yönetim bölümü');close();access=token();controller=new AbortController();previousFocus=document.activeElement;root=el('section','lm-command-overlay');root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label',titles[kind]);const page=el('div','lm-command-page'),head=el('header','lm-command-head'),heading=el('div');heading.append(el('div','lm-command-kicker','LİDYA • YÖNETİM'),el('h1','',titles[kind]));const controls=row(head);btn('?',()=>render('help'),controls).setAttribute('aria-label','Yetki rehberi');const dismiss=btn('×',close,controls);dismiss.setAttribute('data-close','');dismiss.setAttribute('aria-label','Kapat');head.prepend(heading);main=el('main','lm-command-content');main.setAttribute('aria-live','polite');main.append(el('p','','Yetki doğrulanıyor…'));page.append(head,main);root.append(page);document.body.append(root);document.body.classList.add('lm-command-open');dismiss.focus();root.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const items=[...root.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),summary,a[href]')].filter(x=>x.getClientRects().length);if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus();}}});const id=session;
 try{me=await get('/v1/admin/me');if(alive(id))await render(kind,options);}catch(e){if(alive(id)&&e.name!=='AbortError')message(e.message,true);}
}
window.LidyaManagementCenter={open,close,help:()=>open('help')};
})();
