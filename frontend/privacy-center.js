(()=>{'use strict';
const token=()=>window.ErisPlatform?.getAccessToken?.()||'';let active=null;
const labels={is_private:'Takipler için onay iste',hide_location:'Konumumu gizle',hide_fans:'Hayran listemi gizle',hide_received_gifts:'Aldığım hediyeleri gizle',hide_vip:'VIP bilgilerimi gizle',hide_vip_badge:'VIP rozetimi gizle',hide_vip_neon:'VIP neonumu gizle',hide_vip_entry:'VIP girişimi gizle',hide_vip_title:'VIP ünvanımı gizle',hide_notifications:'Bildirimlerimi gizle'};
const vip=['hide_vip_badge','hide_vip_neon','hide_vip_entry','hide_vip_title'];
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};

const tr=key=>window.LidyaI18n?.t(key)??key;
const paint=(node,key,args=[],attr='textContent')=>{
  if(window.LidyaI18n?.bindText){
    window.LidyaI18n.bindText(node,key,args,attr);
  }else{
    const value=key.replace(/[{]([0-9]+)[}]/g,(_,i)=>{
      const v=args[Number(i)];
      return String((typeof v==='function'?v():v)??'');
    });
    if(attr==='textContent')node.textContent=value;
    else node.setAttribute(attr,value);
  }
  return node;
};
const raw=(node,value)=>{
  if(window.LidyaI18n?.rawText)
    window.LidyaI18n.rawText(node,value);
  else node.textContent=value;
};

function reset(){active?.dispose();active=null;}
function canLeave(){return !active?.dirty()||confirm(tr('Kaydedilmemiş gizlilik değişikliklerin var. Kaydetmeden çıkılsın mı?'));}
function setup(body,valid){reset();const root=el('section');root.className='lpc';body.replaceChildren(root);const session=token();let alive=true;const current=()=>alive&&root.isConnected&&valid()&&session===token();active={session,dirty:()=>false,dispose:()=>{alive=false;root.replaceChildren();}};const api=async(p,o)=>{if(!current())throw Error('Oturum değişti');const result=await window.ErisPlatform.api(p,o);if(!current())throw Error('Oturum değişti');return result;};return{root,current,api,entry:active};}
function button(text,fn){const b=paint(el('button'),text);b.type='button';b.onclick=fn;return b;}
async function privacy(body,valid=()=>true){const {root,current,api,entry}=setup(body,valid);let base=null,draft=null,busy=false;root.append(paint(el('h3'),'Gizlilik seçimlerin'),paint(el('p'),'Seçimler önce taslak olur. Takip onayı mevcut takipçileri veya herkese açık gönderileri gizlemez; gönderi hedef kitlesini Gönderilerim’den yönet. VIP ana seçimi dört alt seçeneği birlikte değiştirir. Bildirimleri gizlemek eski kayıtları silmez.'));
const safetyHistory = el('details');
const safetyTitle = paint(
  el('summary'), 'İçerik incelemelerim'
);
const safetyList = el('div');
safetyHistory.append(safetyTitle, safetyList);
root.append(safetyHistory);

async function loadSafetyHistory(before=2147483647){
  safetyList.replaceChildren(
    paint(el('p'), 'Yükleniyor…')
  );

  try {
    const rows = await api(
      '/social-safety/mine?limit=20&before='+before
    );

    if(!current())return;

    safetyList.replaceChildren();

    if(!rows.length){
      safetyList.append(
        paint(el('p'), 'İnceleme kaydı yok.')
      );
    }

    const labels = {
      pending:'İnceleme bekliyor',
      appealed:'İtiraz gönderildi',
      dismissed:'İşlem gerekmiyor',
      closed:'Sonuçlandı'
    };

    for(const r of rows){
      const item = el('article');

      item.append(
        el('b', '#'+r.id),
        paint(el('p'),labels[r.status]||r.status),
        el('p',r.decision_note||'')
      );

      if(r.status==='pending'){
        const input = el('textarea');
        input.maxLength=500;
        paint(input,'İtiraz açıklaması',[],'placeholder');

        const send = button('İtiraz gönder',async()=>{
          if(send.disabled||!current())return;

          const explanation=input.value.trim();

          if(explanation.length<3)return;

          send.disabled=true;

          try{
            await api(
              '/social-safety/'+r.id+'/appeal',
              {
                method:'POST',
                body:JSON.stringify({explanation})
              }
            );

            if(current())await loadSafetyHistory();

          }catch(e){
            if(current())window.toast?.(e.message);
          }finally{
            send.disabled=false;
          }
        });

        item.append(input,send);
      }

      safetyList.append(item);
    }

    if(rows.length===20){
      safetyList.append(button(
        'Daha fazla göster',
        ()=>loadSafetyHistory(rows.at(-1).id)
      ));
    }

    safetyList.append(
      button('Yenile',()=>loadSafetyHistory())
    );

  }catch(e){
    if(current())safetyList.replaceChildren(
      el('p',e.message),
      button('Yeniden dene',()=>loadSafetyHistory())
    );
  }
}

safetyHistory.addEventListener('toggle',()=>{
  if(safetyHistory.open)loadSafetyHistory();
});

const fields=el('div'),status=el('p'),review=el('div'),tools=el('div');status.setAttribute('role','status');root.append(fields,status,review,tools);
const dirty=()=>current()&&base&&Object.keys(labels).some(k=>base[k]!==draft[k]);entry.dirty=dirty;
const sync=()=>{fields.querySelectorAll('button').forEach(b=>{const k=b.dataset.key;b.setAttribute('aria-checked',String(!!draft?.[k]));paint(b,draft?.[k]?'Açık':'Kapalı');b.disabled=busy||!base||vip.includes(k)&&draft.hide_vip;});preview.disabled=busy||!dirty();undo.disabled=busy||!dirty();reload.disabled=busy;};
for(const [k,label]of Object.entries(labels)){const line=el('div');line.className='lpc-row';line.append(paint(el('b'),label));const b=button('Kapalı',()=>{if(b.disabled)return;draft[k]=!draft[k];if(k==='hide_vip')vip.forEach(v=>draft[v]=draft[k]);review.replaceChildren();paint(status,'Taslak değişti; henüz kaydedilmedi.');sync();});b.dataset.key=k;b.setAttribute('role','switch');paint(b,label,[],'aria-label');line.append(b);fields.append(line);}
async function load(){if(busy||!current())return;if(dirty()&&!canLeave())return;busy=true;sync();try{base=await api('/privacy-center');draft={...base};review.replaceChildren();paint(status,'Güncel ayarların yüklendi.');}catch(e){if(current())raw(status,e.message);}finally{busy=false;if(current())sync();}}
const preview=button('Değişiklikleri gözden geçir',()=>{if(!dirty()||busy)return;const changes={},expected={};Object.keys(labels).filter(k=>base[k]!==draft[k]).forEach(k=>{changes[k]=draft[k];expected[k]=base[k];});if('hide_vip'in changes)vip.forEach(k=>{changes[k]=draft.hide_vip;expected[k]=base[k];});review.replaceChildren(paint(el('h4'),'Kaydedilecek değişiklikler'));const list=el('ul');Object.keys(changes).forEach(k=>list.append(paint(el('li'),'{0}: {1} → {2}',[
      ()=>tr(labels[k]),
      ()=>tr(expected[k]?'Açık':'Kapalı'),
      ()=>tr(changes[k]?'Açık':'Kapalı')
    ])));review.append(list);const save=button('Onayla ve kaydet',async()=>{if(busy||!current())return;busy=true;save.disabled=cancel.disabled=true;sync();try{const saved=await api('/privacy-center',{method:'PATCH',body:JSON.stringify({changes,expected})});base=saved;draft={...saved};review.replaceChildren();window.ErisNotifications?.apply?.(saved);window.dispatchEvent(new CustomEvent('erischat:privacy',{detail:saved}));paint(status,'Ayarların kaydedildi.');}catch(e){if(current()){raw(status,e.message);save.disabled=cancel.disabled=false;if(e.status===409){review.replaceChildren(button('Güncel ayarlarla karşılaştır',compare));}}}finally{busy=false;if(current())sync();}}),cancel=button('Vazgeç',()=>review.replaceChildren());review.append(save,cancel);});
async function compare(){if(busy||!current())return;busy=true;sync();try{const latest=await api('/privacy-center'),captured={...draft};review.replaceChildren(paint(el('h4'),'Sunucu ve taslak'));const choices={};for(const [k,label]of Object.entries(labels)){const line=el('label');line.append(
      paint(el('span'),'{0} · Sunucu: {1} · Taslak: {2}',[
        ()=>tr(label),
        ()=>tr(latest[k]?'Açık':'Kapalı'),
        ()=>tr(captured[k]?'Açık':'Kapalı')
      ])
    );const s=el('select');for(const [v,t]of [['server','Sunucudakini kullan'],['draft','Taslağı koru']]){const o=paint(el('option'),t);o.value=v;s.append(o);}s.value=latest[k]===base[k]?'draft':'server';s.dataset.choice=k;choices[k]=s;line.append(s);review.append(line);}review.append(button('Seçimleri taslağa aktar',()=>{if(busy||!current())return;const next={};Object.keys(labels).forEach(k=>next[k]=choices[k].value==='draft'?captured[k]:latest[k]);if(next.hide_vip||next.hide_vip!==latest.hide_vip)vip.forEach(k=>next[k]=next.hide_vip);base=latest;draft=next;review.replaceChildren();paint(status,'Seçimler taslağa aktarıldı; henüz kaydedilmedi.');sync();}));}catch(e){if(current())raw(status,e.message);}finally{busy=false;if(current())sync();}}
const undo=button('Değişiklikleri geri al',()=>{draft={...base};review.replaceChildren();sync();}),reload=button('Ayarları yenile',load);tools.append(preview,undo,reload);sync();await load();}
async function blocked(body,valid=()=>true){const {root,current,api}=setup(body,valid);let busy=false,cursor=null,more=false,revision=0,query='';const rows=new Map(),selected=new Map();root.append(paint(el('h3'),'Engellenenler'),paint(el('p'),'Engelleme birebir mesajları ve Keşfet görünürlüğünü sınırlar; ortak grup veya oda geçmişini silmez. Yeni birini engellemek için profilindeki Engelle düğmesini kullan.'));
const form=el('form'),search=el('input');search.type='search';search.maxLength=100;paint(search,'Engellenenlerde kullanıcı adı ara',[],'placeholder');
paint(search,'Engellenenlerde kullanıcı adı ara',[],'aria-label');const submit=paint(el('button'),'Ara / yenile');form.append(search,submit);const tools=el('div'),count=el('p'),status=el('p'),confirmation=el('div'),list=el('div');status.setAttribute('role','status');root.append(form,tools,count,status,confirmation,list);
const sync=()=>{root.querySelectorAll('button,input').forEach(b=>b.disabled=busy);paint(count,'{0} / 20 seçili',[selected.size]);remove.disabled=busy||!selected.size;list.querySelectorAll('input').forEach(b=>{b.checked=selected.has(+b.dataset.id);b.disabled=busy||selected.size>=20&&!b.checked;});next.hidden=!more;};
function review(items){if(busy||!current())return;confirmation.replaceChildren(paint(el('h4'),'{0} kişinin engeli kaldırılacak',[items.length]));const names=el('ul');items.forEach(r=>names.append(el('li',r.nickname)));confirmation.append(names,paint(el('p'),'Mevcut takip ve mesaj kısıtlama ayarların değişmez.'));const captured=items.map(r=>({id:r.id,created_at:r.created_at}));confirmation.append(button('Evet, engelleri kaldır',async()=>{if(busy||!current())return;busy=true;sync();try{const result=await api('/privacy-center/blocks/unblock',{method:'POST',body:JSON.stringify({items:captured,confirm:true})});for(const uid of result.user_ids)window.dispatchEvent(new CustomEvent('erischat:user-block-changed',{detail:{userId:uid,blocked:false}}));confirmation.replaceChildren();busy=false;await load(true);if(current())paint(status,'{0} engel kaldırıldı.',[result.count]);}catch(e){if(current())raw(status,e.message);}finally{busy=false;if(current())sync();}}),button('Vazgeç',()=>confirmation.replaceChildren()));}
async function load(resetList=true){if(busy||!current())return;const rev=++revision;busy=true;if(resetList){cursor=null;rows.clear();selected.clear();list.replaceChildren();confirmation.replaceChildren();}sync();paint(status,'Yükleniyor…');try{const params=new URLSearchParams({q:query,limit:'20'});if(cursor)params.set('cursor',cursor);const page=await api('/privacy-center/blocks?'+params);if(rev!==revision)return;for(const r of page.items){if(rows.has(r.id))continue;rows.set(r.id,r);const card=el('article'),label=el('label'),box=el('input');box.type='checkbox';box.dataset.id=r.id;paint(box,'{0} seç',[r.nickname],'aria-label');box.onchange=()=>{if(box.checked&&selected.size<20)selected.set(r.id,r);else selected.delete(r.id);sync();};label.append(box,paint(el('span'),'Seç'));card.append(label,el('h4',r.nickname),paint(el('p'),'Engellendi · {0}',[new Date(r.created_at).toLocaleDateString('tr-TR')]),button('Engeli kaldır',()=>review([r])));list.append(card);}cursor=page.next_cursor;more=page.has_more;if(rows.size)paint(status,'{0} kişi yüklendi.',[rows.size]);else paint(status,'Bu aramada engellenen kullanıcı yok.');}catch(e){if(current())paint(status,'{0} Ara / yenile ile tekrar dene.',[e.message]);}finally{busy=false;if(current())sync();}}
const select=button('Yüklenenlerden seç',()=>{for(const r of rows.values()){if(selected.size>=20)break;selected.set(r.id,r);}sync();}),clear=button('Seçimi temizle',()=>{selected.clear();sync();}),remove=button('Seçilen engelleri kaldır',()=>review([...selected.values()])),next=button('Daha fazla kullanıcı',()=>load(false));tools.append(select,clear,remove);root.append(next);form.onsubmit=e=>{e.preventDefault();query=search.value.trim();load(true);};await load();}
window.addEventListener('beforeunload',e=>{if(active?.dirty()){e.preventDefault();e.returnValue='';}});for(const name of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(name,()=>{if(active&&active.session!==token())reset();});window.ErisPrivacyCenter={privacy,blocked,canLeave,reset};})();
