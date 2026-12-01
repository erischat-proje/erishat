(() => {
  'use strict';
  if(window.ErisProfileWorkspace)return;
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const tr=key=>window.LidyaI18n?.t(key)??key;
  const bindings=new WeakMap();

  function format(key,args=[]){
    return tr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>{
      const value=args[Number(i)];
      return String(typeof value==='function'
        ?value():value===null?tr('Boş'):value??'');
    });
  }

  function paint(node,key,args=[],attr=null){
    if(!node)return;
    bindings.set(node,{key,args,attr});
    node.setAttribute('data-lpw-ui','1');
    const value=format(key,args);
    if(attr){
      if(node.getAttribute(attr)!==value)
        node.setAttribute(attr,value);
    }else if(node.textContent!==value||node.children.length){
      node.textContent=value;
    }
  }

  function raw(node,value){
    bindings.delete(node);
    node.removeAttribute('data-lpw-ui');
    node.textContent=value;
  }

  function repaint(){
    document.querySelectorAll('[data-lpw-ui]').forEach(node=>{
      const binding=bindings.get(node);
      if(binding)paint(node,binding.key,binding.args,binding.attr);
    });
  }

  window.addEventListener('lidyachat:language-change',repaint);
  window.addEventListener('languagechange',repaint);

  const contexts=new WeakMap();let active=null;
  const labels={first_name:'Ad',last_name:'Soyad',bio:'Hakkımda'};
  function reset(){active=null;}
  function canLeave(){return !active?.dirty?.()||window.confirm(tr('Kaydedilmemiş profil değişikliklerin var. Kaydetmeden çıkılsın mı?'));}
  window.addEventListener('beforeunload',event=>{if(active?.dirty?.()){event.preventDefault();event.returnValue='';}});
  function state(root,isCurrent) {
    const session=token();const valid=()=>root.isConnected&&isCurrent()&&session===token();
    const api=async(path,options={})=>{if(!valid())throw Error('Oturum değişti.');const data=await window.ErisPlatform.api(path,options);if(!valid())throw Error('Oturum değişti.');return data;};
    return {valid,api};
  }
  function publish(me,updated,valid) {
    if(!valid())return;const current=window.ErisAuth?.user;
    if(current?.id&&String(current.id)!==String(updated.id))return;
    const full={...me,...current,...updated};if(window.ErisAuth)window.ErisAuth.user=full;
    if(window.ErisChatCosmetics?.state&&(!window.ErisChatCosmetics.state.user?.id||String(window.ErisChatCosmetics.state.user.id)===String(updated.id)))window.ErisChatCosmetics.state.user=full;
    window.ErisProfile?.render?.(full);window.dispatchEvent(new CustomEvent('erischat:profile',{detail:full}));
  }
  async function info(body,me,isCurrent) {
    reset();const root=document.createElement('section');root.className='lpw lpw-info';root.innerHTML='<p role="status" data-l10n="Profil bilgileri yükleniyor…">Profil bilgileri yükleniyor…</p>';body.replaceChildren(root);
    const {valid,api}=state(root,isCurrent);let profile;
    try{profile=(await api('/profile-workspace')).profile;}catch(e){if(valid()){root.textContent=e.message;const retry=document.createElement('button');retry.type='button';paint(retry,'Yeniden dene');retry.onclick=()=>info(body,me,isCurrent);root.append(retry);}return;}
    if(!valid())return;
    root.innerHTML=`<header class="lpw-summary"><div><span class="lpw-kicker" data-l10n="PROFİL BİLGİLERİN">PROFİL BİLGİLERİN</span><h3 data-profile-name></h3><span data-profile-id></span><small data-profile-age style="display:block;margin-top:6px"></small></div><button type="button" data-copy-id data-l10n="ID’yi kopyala">ID’yi kopyala</button></header><form data-info-form><div class="lpw-names"><label><span data-l10n="Ad">Ad</span> <small data-l10n="İsteğe bağlı">İsteğe bağlı</small><input data-field="first_name" maxlength="64" autocomplete="given-name"></label><label><span data-l10n="Soyad">Soyad</span> <small data-l10n="İsteğe bağlı">İsteğe bağlı</small><input data-field="last_name" maxlength="64" autocomplete="family-name"></label></div><label><span data-l10n="Hakkımda">Hakkımda</span><textarea data-field="bio" maxlength="300" rows="4" placeholder="Kendinden bahset…" data-l10n-placeholder="Kendinden bahset…"></textarea></label><div class="lpw-count" data-bio-count></div><div class="lpw-preview"><strong data-l10n="Biyografi önizlemesi">Biyografi önizlemesi</strong><p data-bio-preview></p></div><p data-info-status role="status" aria-live="polite"></p><div data-conflict></div><div class="lpw-actions"><button type="submit" data-save-info data-l10n="Değişiklikleri kaydet">Değişiklikleri kaydet</button><button type="button" data-reset-info data-l10n="Değişiklikleri geri al">Değişiklikleri geri al</button></div></form>`;
    const q=s=>root.querySelector(s),inputs={};for(const key of Object.keys(labels))inputs[key]=q('[data-field="'+key+'"]');
    let base={first_name:profile.first_name,last_name:profile.last_name,bio:profile.bio},saving=false,renaming=false,currentName=profile.nickname;
    const values=()=>Object.fromEntries(Object.entries(inputs).map(([k,e])=>[k,e.value.replace(/\r\n?/g,'\n').trim()]));
    const dirty=()=>valid()&&Object.entries(values()).some(([k,v])=>v!==(base[k]||'').trim());
    active={dirty};
    const refresh=()=>{q('[data-bio-count]').textContent=inputs.bio.value.length+' / 300';if(inputs.bio.value.trim())raw(q('[data-bio-preview]'),inputs.bio.value.trim());else paint(q('[data-bio-preview]'),'Biyografin burada görünecek.');q('[data-save-info]').disabled=saving||!dirty()||profile.management_locked;q('[data-reset-info]').disabled=saving||!dirty();};
    function applyHeader(next){profile={...profile,...next};if(profile.nickname)raw(q('[data-profile-name]'),profile.nickname);else paint(q('[data-profile-name]'),'Profilim');paint(q('[data-profile-id]'),'Kullanıcı ID · {0}',[profile.public_id||'—']);q('[data-copy-id]').disabled=!profile.public_id;if(Number.isInteger(profile.age))paint(q('[data-profile-age]'),'{0} yaş',[profile.age]);else paint(q('[data-profile-age]'),'Yaş bilgisi eklenmemiş');}
    applyHeader(profile);for(const key of Object.keys(inputs))inputs[key].value=base[key]||'';
    q('[data-copy-id]').onclick=async()=>{try{if(!navigator.clipboard?.writeText)throw Error(format('ID’yi seçerek kopyalayabilirsin: {0}',[profile.public_id]));await navigator.clipboard.writeText(String(profile.public_id));if(valid())paint(q('[data-info-status]'),'Kullanıcı ID kopyalandı.');}catch(e){if(valid())raw(q('[data-info-status]'),e.message);}};
    q('[data-info-form]').oninput=()=>{raw(q('[data-info-status]'),'');refresh();};q('[data-reset-info]').onclick=()=>{for(const key of Object.keys(inputs))inputs[key].value=base[key]||'';q('[data-conflict]').replaceChildren();paint(q('[data-info-status]'),'Değişiklikler geri alındı.');refresh();};
    async function compare() {
      const button=q('[data-compare]');button.disabled=true;
      try{const latest=(await api('/profile-workspace')).profile,draft=values(),box=q('[data-conflict]');
        box.innerHTML='<section class="lpw-conflict"><h4 data-l10n="Güncel bilgilerle karşılaştır">Güncel bilgilerle karşılaştır</h4><p data-l10n="Her alan için hangi değeri kullanacağını seç. Bu adım kaydetmez.">Her alan için hangi değeri kullanacağını seç. Bu adım kaydetmez.</p><div data-comparison></div><button type="button" data-apply-comparison data-l10n="Seçimleri forma aktar">Seçimleri forma aktar</button></section>';
        for(const key of Object.keys(labels)){const line=document.createElement('label');line.innerHTML='<strong data-l10n="'+labels[key]+'">'+labels[key]+'</strong><small data-server></small><small data-draft></small><select data-choice="'+key+'"><option value="server" data-l10n="Sunucudakini kullan">Sunucudakini kullan</option><option value="draft" data-l10n="Yazdığımı koru">Yazdığımı koru</option></select>';paint(line.querySelector('[data-server]'),'Sunucu: {0}',[latest[key]||null]);paint(line.querySelector('[data-draft]'),'Taslak: {0}',[draft[key]||null]);if(latest[key]===base[key])line.querySelector('select').value='draft';box.querySelector('[data-comparison]').append(line);}
        box.querySelector('[data-apply-comparison]').onclick=()=>{if(!valid())return;for(const key of Object.keys(inputs))inputs[key].value=box.querySelector('[data-choice="'+key+'"]').value==='draft'?draft[key]:latest[key]||'';base={first_name:latest.first_name,last_name:latest.last_name,bio:latest.bio};applyHeader(latest);box.replaceChildren();paint(q('[data-info-status]'),'Seçimler forma aktarıldı. Kaydetmeden önce kontrol et.');refresh();};
      }catch(e){if(valid()){raw(q('[data-info-status]'),e.message);button.disabled=false;}}
    }
    q('[data-info-form]').onsubmit=async event=>{
      event.preventDefault();if(saving||!valid()||!dirty()||profile.management_locked)return;const sent=values(),changes={},expected={};for(const key of Object.keys(sent))if(sent[key]!==(base[key]||'').trim()){changes[key]=sent[key];expected[key]=base[key]||'';}
      saving=true;refresh();paint(q('[data-info-status]'),'Kaydediliyor…');
      try{const updated=await api('/profile-workspace/info',{method:'PATCH',body:JSON.stringify({changes,expected})});
        for(const key of Object.keys(changes)){if(inputs[key].value.replace(/\r\n?/g,'\n').trim()===sent[key])inputs[key].value=updated[key]||'';base[key]=updated[key]||'';}
        applyHeader(updated);publish(me,updated,valid);q('[data-conflict]').replaceChildren();paint(q('[data-info-status]'),'Profil bilgilerin kaydedildi.');
      }catch(e){if(valid()){raw(q('[data-info-status]'),e.message);if(e.status===409){q('[data-conflict]').innerHTML='<button type="button" data-compare data-l10n="Güncel bilgilerle karşılaştır">Güncel bilgilerle karşılaştır</button>';q('[data-compare]').onclick=compare;}}}
      finally{saving=false;if(valid())refresh();}
    };
    if(profile.management_locked){for(const el of q('[data-info-form]').querySelectorAll('input,textarea,button'))el.disabled=true;paint(q('[data-info-status]'),'Yönetim profili bu ekrandan düzenlenemez.');refresh();return;}
    const rename=document.createElement('form');rename.className='lpw-rename';rename.innerHTML='<h3 data-l10n="Kullanıcı adını değiştir">Kullanıcı adını değiştir</h3><p><span data-l10n="Kullanıcı adı değişikliği">Kullanıcı adı değişikliği</span> <strong>150 Lidya</strong>. <span data-l10n="Ad, soyad ve biyografi kaydı ücretsizdir.">Ad, soyad ve biyografi kaydı ücretsizdir.</span></p><label><span data-l10n="Yeni kullanıcı adı">Yeni kullanıcı adı</span><input data-nickname maxlength="32" required autocomplete="nickname"></label><label class="lpw-check"><input type="checkbox" data-consent><span data-l10n="Değişiklik için 150 Lidya ödemeyi onaylıyorum.">Değişiklik için 150 Lidya ödemeyi onaylıyorum.</span></label><button type="submit" data-rename data-l10n="Kullanıcı adını değiştir · 150 Lidya">Kullanıcı adını değiştir · 150 Lidya</button><p data-rename-status role="status" aria-live="polite"></p>';root.append(rename);
    const name=rename.querySelector('[data-nickname]'),consent=rename.querySelector('[data-consent]'),renameButton=rename.querySelector('[data-rename]'),status=rename.querySelector('[data-rename-status]');name.value=currentName;
    const renameReady=()=>renameButton.disabled=renaming||!consent.checked||!name.value.trim()||name.value.trim()===currentName;rename.oninput=()=>{raw(status,'');renameReady();};renameReady();
    rename.onsubmit=async event=>{event.preventDefault();if(renaming||renameButton.disabled||!valid()||!rename.reportValidity())return;const requested=name.value.trim();renaming=true;renameReady();paint(status,'Kullanıcı adı değiştiriliyor…');
      try{const updated=await api('/me/nickname',{method:'POST',body:JSON.stringify({nickname:requested})});currentName=updated.nickname;applyHeader(updated);if(name.value.trim()===requested)name.value=currentName;consent.checked=false;publish(me,updated,valid);paint(status,'Kullanıcı adın güncellendi. Güncel bakiyen: {0} Lidya.',[updated.lidya??'—']);}
      catch(e){if(valid())raw(status,e.message);}finally{renaming=false;if(valid())renameReady();}
    };
    refresh();
  }
  async function posts(body,me,isCurrent) {
    reset();const root=document.createElement('section');root.className='lpw lpw-posts eph-my-posts';root.innerHTML='<header class="lpw-summary"><div><span class="lpw-kicker" data-l10n="PAYLAŞIM YÖNETİMİ">PAYLAŞIM YÖNETİMİ</span><h3 data-l10n="Gönderilerim">Gönderilerim</h3><p data-post-counts></p></div><button type="button" data-create data-l10n="＋ Yeni gönderi">＋ Yeni gönderi</button></header><form class="lpw-filters" data-post-search><input type="search" data-post-query maxlength="100" placeholder="Gönderilerimde ara" data-l10n-placeholder="Gönderilerimde ara" aria-label="Gönderilerimde ara" data-l10n-aria-label="Gönderilerimde ara"><select data-post-scope aria-label="Görünürlük" data-l10n-aria-label="Görünürlük"><option value="all" data-l10n="Tüm gönderilerim">Tüm gönderilerim</option><option value="public" data-l10n="Herkese açık">Herkese açık</option><option value="followers" data-l10n="Takipçilere açık">Takipçilere açık</option><option value="hidden" data-l10n="Profilden gizli">Profilden gizli</option></select><select data-post-media aria-label="Medya türü" data-l10n-aria-label="Medya türü"><option value="all" data-l10n="Tüm türler">Tüm türler</option><option value="text" data-l10n="Yazı">Yazı</option><option value="image" data-l10n="Fotoğraf">Fotoğraf</option><option value="video" data-l10n="Video">Video</option></select><select data-post-order aria-label="Gönderi sırası" data-l10n-aria-label="Gönderi sırası"><option value="newest" data-l10n="En yeni">En yeni</option><option value="oldest" data-l10n="En eski">En eski</option></select><button type="submit" data-l10n="Ara / yenile">Ara / yenile</button></form><div class="lpw-bulk"><span data-selected-count>0 / 20 seçili</span><button type="button" data-select-visible data-l10n="Yüklenenlerden seç">Yüklenenlerden seç</button><button type="button" data-clear-selected data-l10n="Seçimi temizle">Seçimi temizle</button><select data-bulk-action aria-label="Toplu işlem" data-l10n-aria-label="Toplu işlem"><option value="hide" data-l10n="Profilden gizle">Profilden gizle</option><option value="show" data-l10n="Gizlemeyi kaldır">Gizlemeyi kaldır</option><option value="public" data-l10n="Herkese açık yap">Herkese açık yap</option><option value="followers" data-l10n="Takipçilere açık yap">Takipçilere açık yap</option><option value="delete" data-l10n="Kalıcı sil">Kalıcı sil</option></select><button type="button" data-bulk-preview data-l10n="İşlemi gözden geçir">İşlemi gözden geçir</button></div><p data-post-status role="status" aria-live="polite"></p><div data-bulk-confirm></div><div data-posts-list class="eph-posts-list"></div><button type="button" data-post-more hidden data-l10n="Daha fazla gönderi">Daha fazla gönderi</button>';
    body.replaceChildren(root);const {valid,api}=state(root,isCurrent),q=s=>root.querySelector(s),list=q('[data-posts-list]');let revision=0,loading=false,busy=false,confirming=false,cursor=null,more=false,filters={scope:'all',media:'all',q:'',order:'newest'};const seen=new Set(),selected=new Map(),rows=new Map();
    const status=q('[data-post-status]'),names={hide:'Profilden gizle',show:'Gizlemeyi kaldır',public:'Herkese açık yap',followers:'Takipçilere açık yap',delete:'Kalıcı sil'};
    const sync=()=>{paint(q('[data-selected-count]'),'{0} / 20 seçili',[selected.size]);for(const el of root.querySelectorAll('button,input,select')){if(el.closest('[data-bulk-confirm]'))continue;if(el.closest('[data-posts-list]')&&!el.matches('[data-select-post]'))continue;el.disabled=busy||confirming||loading;}
      q('[data-bulk-preview]').disabled=busy||confirming||loading||!selected.size;q('[data-clear-selected]').disabled=busy||confirming||!selected.size;q('[data-post-more]').hidden=!more;q('[data-post-more]').disabled=loading||busy||confirming;
      for(const box of list.querySelectorAll('[data-select-post]')){box.checked=selected.has(Number(box.dataset.selectPost));box.disabled=busy||confirming||loading||selected.size>=20&&!box.checked;}};
    const showCounts=data=>{paint(q('[data-post-counts]'),'{0} gönderi · {1} görünür · {2} gizli',[data.total,data.visible,data.hidden]);};
    const summary=async()=>{try{const data=await api('/profile-workspace');showCounts(data.posts);}catch(e){if(valid())raw(status,e.message);}};
    function decorate() {
      for(const card of list.querySelectorAll(':scope>.ec-social-post')){
        const row=rows.get(Number(card.dataset.postId));if(!row||card.querySelector('[data-select-post]'))continue;
        const label=document.createElement('label');label.className='lpw-select';const box=document.createElement('input');box.type='checkbox';box.dataset.selectPost=row.id;paint(box,'Gönderi #{0} seç',[row.id],'aria-label');const copy=document.createElement('span');paint(copy,'Seç · #{0}',[row.id]);label.append(box,copy);card.prepend(label);
        box.onchange=()=>{if(box.checked){if(selected.size>=20){box.checked=false;paint(status,'Bir işlemde en fazla 20 gönderi seçebilirsin.');}else selected.set(row.id,{id:row.id,updated_at:row.updated_at});}else selected.delete(row.id);sync();};
      }sync();
    }
    async function load(resetList=true) {
      if(!valid()||busy||confirming||loading&&!resetList)return;const r=resetList?++revision:revision;loading=true;paint(status,'Gönderiler yükleniyor…');
      if(resetList){cursor=null;more=false;seen.clear();selected.clear();rows.clear();window.ErisSocialFeed?.release?.(list);list.replaceChildren();}
      sync();list.setAttribute('aria-busy','true');const params=new URLSearchParams({...filters,limit:'20'});if(cursor)params.set('cursor',cursor);
      try{const page=await api('/profile-workspace/posts?'+params);if(r!==revision)return;const fresh=page.items.filter(row=>!seen.has(row.id));fresh.forEach(row=>{seen.add(row.id);rows.set(row.id,row);});
        await window.ErisSocialFeed.renderMineRows(list,fresh,!resetList);if(!valid()||r!==revision)return;cursor=page.next_cursor;more=page.has_more;decorate();if(rows.size)paint(status,'Yüklenen gönderi: {0}',[rows.size]);else paint(status,'Bu filtrelerde gönderi yok.');
      }catch(e){if(valid()&&r===revision){raw(status,e.message);const retry=document.createElement('button');retry.type='button';paint(retry,'Yeniden dene');retry.onclick=()=>load(resetList);status.append(retry);}}
      finally{if(valid()&&r===revision){loading=false;list.setAttribute('aria-busy','false');sync();}}
    }
    contexts.set(list,()=>{if(valid())return Promise.all([load(true),summary()]);});
    q('[data-create]').onclick=()=>{window.ErisProfileHub.close();window.ErisSocialFeed?.compose?.();};
    q('[data-post-search]').onsubmit=e=>{e.preventDefault();if(busy||confirming)return;filters={q:q('[data-post-query]').value.trim(),scope:q('[data-post-scope]').value,media:q('[data-post-media]').value,order:q('[data-post-order]').value};load(true);};
    q('[data-post-more]').onclick=()=>load(false);q('[data-clear-selected]').onclick=()=>{selected.clear();sync();};
    q('[data-select-visible]').onclick=()=>{for(const row of rows.values()){if(selected.size>=20)break;selected.set(row.id,{id:row.id,updated_at:row.updated_at});}sync();};
    q('[data-bulk-preview]').onclick=()=>{
      if(!selected.size||busy||confirming||loading||!valid())return;const action=q('[data-bulk-action]').value,items=[...selected.values()];confirming=true;
      const box=q('[data-bulk-confirm]');box.innerHTML='<section class="lpw-confirm" role="region" aria-label="Toplu işlem onayı" data-l10n-aria-label="Toplu işlem onayı"><h4></h4><p data-bulk-explanation></p><ul></ul><label class="lpw-check" data-delete-consent hidden><input type="checkbox" data-confirm-delete><span data-l10n="Seçtiğim gönderilerin ve yorumlarının kalıcı olarak silinmesini onaylıyorum.">Seçtiğim gönderilerin ve yorumlarının kalıcı olarak silinmesini onaylıyorum.</span></label><div class="lpw-actions"><button type="button" data-confirm-action data-l10n="Onayla ve uygula">Onayla ve uygula</button><button type="button" data-cancel-action data-l10n="Vazgeç">Vazgeç</button></div></section>';
      paint(box.querySelector('h4'),'{0} gönderi · {1}',[items.length,()=>tr(names[action])]);paint(box.querySelector('[data-bulk-explanation]'),action==='delete'?'Bu işlem geri alınamaz. Gönderilerin yorumları ve beğenileri de silinir.':'İşlem yalnızca seçtiğin gönderilere uygulanır. Gizlemeyi kaldırmak mevcut hedef kitleyi değiştirmez.');
      for(const item of items){const li=document.createElement('li');const caption=rows.get(item.id)?.caption;if(caption)raw(li,'#'+item.id+' · '+String(caption).slice(0,80));else paint(li,'#{0} · Medya gönderisi',[item.id]);box.querySelector('ul').append(li);}
      const confirm=box.querySelector('[data-confirm-action]'),check=box.querySelector('[data-confirm-delete]');box.querySelector('[data-delete-consent]').hidden=action!=='delete';confirm.disabled=action==='delete';check.onchange=()=>confirm.disabled=!check.checked;
      box.querySelector('[data-cancel-action]').onclick=()=>{if(busy)return;confirming=false;box.replaceChildren();sync();};
      confirm.onclick=async()=>{if(busy||confirm.disabled||!valid())return;busy=true;confirm.disabled=true;box.querySelector('[data-cancel-action]').disabled=true;check.disabled=true;sync();paint(status,'İşlem uygulanıyor…');
        try{const result=await api('/profile-workspace/posts/action',{method:'POST',body:JSON.stringify({action,items,confirm_delete:action==='delete'})});showCounts(result.counts);box.replaceChildren();selected.clear();confirming=false;busy=false;await load(true);if(valid())paint(status,'{0} gönderi için işlem tamamlandı.',[result.count]);}
        catch(e){if(valid()){raw(status,e.message);confirm.disabled=false;box.querySelector('[data-cancel-action]').disabled=false;check.disabled=false;}}
        finally{busy=false;if(valid())sync();}
      };sync();box.querySelector('[data-cancel-action]').focus();
    };
    await Promise.all([load(true),summary()]);
  }
  window.ErisProfileWorkspace={info,posts,reset,canLeave,hasPosts:list=>contexts.has(list),reloadPosts:list=>contexts.get(list)?.()};
})();
