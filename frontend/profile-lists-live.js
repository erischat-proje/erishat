(() => {
  'use strict';
  const mounted=new Map();
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,()=>{for(const [root,entry] of mounted){if(entry.account!==token()){if(root.contains(entry.marker))root.replaceChildren();mounted.delete(root)}else if(!root.isConnected||!entry.valid())mounted.delete(root)}});
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const api=(p,o)=>window.ErisPlatform.api(p,o);
  const style=document.createElement('style');style.textContent=`.epl{min-width:0;color:var(--ui-ink)}.epl .epl-intro{color:var(--ui-muted);font-size:14px;line-height:1.6;margin:0 0 20px}.epl .epl-tools{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.epl button.epl-button{width:auto!important;height:auto!important;min-height:44px;max-width:100%;padding:10px 15px!important;border:1px solid var(--ui-line)!important;border-radius:13px!important;background:var(--ui-raised);color:var(--ui-gold);font:inherit;font-size:13px!important;white-space:normal!important;overflow-wrap:anywhere;cursor:pointer}.epl button[aria-pressed=true]{background:var(--ui-button)!important}.epl button:disabled{opacity:.55;cursor:wait}.epl button:focus-visible,.epl input:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px}.epl input.epl-search{box-sizing:border-box;width:100%;min-height:48px;border:1px solid var(--ui-line);border-radius:15px;background:var(--ui-panel);color:var(--ui-ink);padding:12px 15px;font:inherit;font-size:14px}.epl .epl-card{display:flex;gap:14px;align-items:center;padding:16px;border:1px solid var(--ui-line);border-radius:20px;background:linear-gradient(140deg,var(--ui-raised),var(--ui-raised));margin:12px 0;min-width:0}.epl .epl-copy{min-width:0;flex:1}.epl .epl-name{display:block;overflow-wrap:anywhere;line-height:1.5;font-size:16px}.epl .epl-meta{color:var(--ui-gold);font-size:12px;line-height:1.7;margin-top:5px;overflow-wrap:anywhere}.epl .epl-avatar{position:relative;flex:none;width:48px;height:48px;border-radius:50%;background:var(--ui-button);display:grid;place-items:center;color:var(--ui-gold)}.epl .epl-avatar>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%}.epl .epl-avatar.framed>img:not(.epl-frame){inset:15%;width:70%;height:70%}.epl .epl-avatar>img.epl-frame{object-fit:contain;border-radius:0;pointer-events:none}.epl .epl-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.epl .epl-room-icon{width:46px;height:46px;flex:none;display:grid;place-items:center;border:1px solid var(--ui-line);border-radius:16px;background:color-mix(in srgb, var(--ui-button) 8%, transparent);font-size:22px}.epl .epl-status{font-size:13px;color:var(--ui-gold);min-height:24px;line-height:1.6}.epl .epl-empty{padding:30px 18px;border:1px dashed var(--ui-line);border-radius:18px;text-align:center;color:var(--ui-ink);font-size:14px;line-height:1.7}.epl .epl-summary{font-size:13px;color:var(--ui-gold)}@media(max-width:360px){.epl .epl-card{padding:13px;gap:10px}.epl .epl-name{font-size:14px}.epl .epl-actions{gap:6px}}`;
  document.head.append(style);
  function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el}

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

  function button(text,action){const b=paint(node('button','epl-button'),text);b.type='button';b.onclick=action;return b}
  function asset(key){return key&&(window.ErisChatCosmetics?.assetUrl?.(key)||key)}
  async function render(root,type,valid=()=>true){
    if(type==='blocked'&&window.ErisPrivacyCenter)return window.ErisPrivacyCenter.blocked(root,valid);
    const account=token();let rows=[],filter='all',query='',version=0,loading=false,mutating=false,entering=false,lock='all',sort='default',shownLimit=20;
    const active=()=>root.isConnected&&valid()&&account===token();
    for(const [r,e] of mounted)if(!r.isConnected||!e.valid())mounted.delete(r);
    const entry={account,valid,marker:null};mounted.set(root,entry);
    root.classList.add('epl');root.replaceChildren();
    root.append(paint(node('p','epl-intro'),type==='blocked'?'Güvenli alanını yönet. Engeli kaldırmak için ilgili kişinin kartındaki düğmeyi kullan.':'Sahibi veya moderatörü olduğun odalar burada. Bir odaya girerek yönetim araçlarına ulaşabilirsin.'));
    entry.marker=root.querySelector('.epl-intro');
    const summary=node('p','epl-summary'),tools=node('div','epl-tools'),status=node('p','epl-status'),list=node('div');status.setAttribute('role','status');list.setAttribute('aria-live','polite');
    const search=node('input','epl-search');search.type='search';const searchKey=type==='blocked'?'Kullanıcı ara':'Oda adı veya ID ara';
paint(search,searchKey,[],'placeholder')
;
paint(search,searchKey,[],'aria-label');search.oninput=()=>{query=search.value.toLocaleLowerCase('tr-TR').trim();shownLimit=20;draw()};
    if(type==='rooms')for(const [key,label] of [['all','Tümü'],['owner','Sahibi olduklarım'],['moderator','Moderatörlük']]){const b=button(label,()=>{filter=key;shownLimit=20;tools.querySelectorAll('[data-filter]').forEach(x=>x.setAttribute('aria-pressed',String(x.dataset.filter===filter)));draw()});b.dataset.filter=key;b.setAttribute('aria-pressed',String(key===filter));tools.append(b)}
    if(type==='rooms')for(const [label,items,apply] of [['Oda erişimi',[['all','Açık ve kilitli'],['open','Açık odalar'],['locked','Kilitli odalar']],v=>lock=v],['Oda sırası',[['default','Mevcut sıra'],['name','Oda adına göre'],['members','Kişi sayısına göre']],v=>sort=v]]){const select=node('select');paint(select,label,[],'aria-label');select.style.cssText='max-width:100%;min-height:44px;padding:10px;border:1px solid var(--ui-line);border-radius:12px;background:var(--ui-raised);color:var(--ui-ink)';for(const [value,text] of items){const option=paint(node('option'),text);option.value=value;select.append(option)}select.onchange=()=>{apply(select.value);shownLimit=20;draw()};tools.append(select)}
    const refresh=button('Yenile',()=>load());tools.append(refresh);root.append(summary,search,tools,status,list);
    function draw(){
      if(!active())return;list.replaceChildren();paint(summary,type==='blocked'?'{0} engellenen kullanıcı':'{0} oda',[rows.length]);
      let shown=rows.filter(r=>(filter==='all'||r.role===filter)&&(type!=='rooms'||lock==='all'||Boolean(r.locked)===(lock==='locked'))&&([r.nickname,r.name,r.public_id].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR').includes(query)
      ||(type==='rooms'&&window.LidyaRoomUnicode?.matches(r.name,query))));
      if(type==='rooms'){if(sort==='name')shown.sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'tr'));if(sort==='members')shown.sort((a,b)=>Number(b.member_count||0)-Number(a.member_count||0));paint(summary,'{0} oda · {1} sahiplik · {2} moderatörlük · {3} eşleşme',[
      rows.length,
      rows.filter(r=>r.role==='owner').length,
      rows.filter(r=>r.role==='moderator').length,
      shown.length
    ]);}
      const matched=shown.length;if(type==='rooms')shown=shown.slice(0,shownLimit);
      if(!shown.length){list.append(paint(node('div','epl-empty'),query||filter!=='all'?'Bu aramada sonuç yok.':type==='blocked'?'Engellenen kullanıcı yok.':'Henüz sahibi veya moderatörü olduğun bir oda yok.'));return}
      for(const row of shown){const card=node('article','epl-card'),copy=node('div','epl-copy');
        if(type==='blocked'){
          const ava=node('div','epl-avatar',String(row.nickname||'K').slice(0,1).toLocaleUpperCase('tr-TR'));
          if(asset(row.avatar_asset)){const img=node('img');img.src=asset(row.avatar_asset);img.alt='';img.onerror=()=>img.remove();ava.append(img)}
          if(asset(row.frame_asset)){ava.classList.add('framed');const img=node('img','epl-frame');img.src=asset(row.frame_asset);img.alt='';ava.append(img)}
          const name=node('b','epl-name',row.nickname||'Kullanıcı');copy.append(name);const date=new Date(row.created_at);copy.append(node('div','epl-meta','Engellendi'+(Number.isNaN(date.getTime())?'':' · '+date.toLocaleDateString('tr-TR'))));
          const actions=node('div','epl-actions');const remove=button('Engeli kaldır',()=>{
            actions.replaceChildren();const cancel=button('Vazgeç',()=>{actions.replaceChildren(remove)});const confirm=button('Evet, engeli kaldır',async()=>{
              if(!active()||mutating)return;mutating=true;refresh.disabled=true;confirm.disabled=cancel.disabled=true;paint(status,'Engel kaldırılıyor…');
              try{await api('/users/'+encodeURIComponent(row.user_id)+'/block',{method:'DELETE'});if(!active())return;rows=rows.filter(x=>x.user_id!==row.user_id);window.dispatchEvent(new CustomEvent('erischat:user-block-changed',{detail:{userId:row.user_id,blocked:false}}));paint(status,'Engel kaldırıldı.');draw()}
              catch(e){if(active()){(e.message?raw(status,e.message):paint(status,'Engel kaldırılamadı. Tekrar dene.'));confirm.disabled=cancel.disabled=false}}finally{mutating=false;refresh.disabled=false}
            });actions.append(confirm,cancel);confirm.focus();
          });actions.append(remove);copy.append(actions);card.append(ava,copy);
        }else{
          const role=row.role==='owner'?'Oda sahibi':'Moderatör';const roomLabel=node('b','epl-name',row.name||'Oda');
          if(row.name)window.LidyaRoomUnicode?.mark(roomLabel);
          copy.append(roomLabel,paint(node('div','epl-meta'),
      row.locked?'{0} · {1} kişi · Kilitli':'{0} · {1} kişi',
      [()=>tr(role),Number(row.member_count||0).toLocaleString('tr-TR')]
    ));
          if(row.public_id)copy.append(node('div','epl-meta','ID: '+row.public_id));const actions=node('div','epl-actions');const enter=button('Odaya gir',async()=>{
            if(!active()||entering)return;if(typeof window.openRoom!=='function'){paint(status,'Oda sistemi hazır değil. Uygulamayı yeniden aç.');return}
            entering=true;root.querySelectorAll('[data-room-enter]').forEach(b=>b.disabled=true);paint(status,'Oda açılıyor…');try{window.ErisProfileHub?.close?.();await window.openRoom(row.id,row.name||'Oda')}catch(e){if(account===token()){if(active())(e.message?raw(status,e.message):paint(status,'Odaya girilemedi.'));else window.toast?.(e.message||'Odaya girilemedi.')}}finally{entering=false;if(active())root.querySelectorAll('[data-room-enter]').forEach(b=>b.disabled=false)}
          });enter.dataset.roomEnter='true';enter.disabled=entering;actions.append(enter);if(row.public_id)actions.append(button('ID kopyala',async()=>{if(!active())return;try{await navigator.clipboard.writeText(String(row.public_id));if(active())paint(status,'Oda ID’si kopyalandı.')}catch(e){if(active())paint(status,'Oda ID: {0}',[row.public_id])}}));copy.append(actions);card.append(node('div','epl-room-icon',row.locked?'🔒':'⌂'),copy);
        }list.append(card);
      }
      if(type==='rooms'&&matched>shownLimit)list.append(button('Daha fazla oda',()=>{shownLimit+=20;draw()}));
    }
    async function load(){
      if(loading||mutating||!active())return;loading=true;const current=++version;refresh.disabled=true;paint(status,'Yükleniyor…');list.replaceChildren();
      try{if(!account)throw Error('Bu liste için giriş yapmalısın.');const result=await api(type==='blocked'?'/me/blocks':'/rooms/me/rooms');if(!active()||current!==version)return;rows=Array.isArray(result)?result:(result?.rooms||result?.items||[]);if(type==='rooms')rows=[...new Map(rows.filter(r=>r&&r.id).map(r=>[r.id,r])).values()];shownLimit=20;raw(status,'');draw()}
      catch(e){if(active()&&current===version){rows=[];raw(summary,'');list.replaceChildren(paint(node('div','epl-empty'),type==='blocked'?'Engellenenler yüklenemedi. Yenile düğmesiyle tekrar dene.':'Odaların yüklenemedi. Yenile düğmesiyle tekrar dene.'));(e.message?raw(status,e.message):paint(status,'Bağlantını kontrol et.'))}}
      finally{if(current===version){loading=false;refresh.disabled=false}}
    }
    await load();return {refresh:load};
  }
  window.ErisProfileLists={blocked:(root,valid)=>render(root,'blocked',valid),rooms:(root,valid)=>render(root,'rooms',valid)};
})();
