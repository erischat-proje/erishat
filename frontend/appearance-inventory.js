(() => {
  'use strict';
 // V1410_BATCH_UI: bind system labels only; never translate catalog/user values.
 const uiTr=k=>window.LidyaI18n?.t(k)??k;
 const uiFmt=(k,a=[])=>window.LidyaI18n?.format(k,a)??uiTr(k).replace(/[{]([0-9]+)[}]/g,(_,i)=>{const v=a[Number(i)];return String((typeof v==='function'?v():v)??'')});
 const uiText=(n,k,a=[],attr='textContent')=>{if(!n)return;if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(n,k,a,attr);const v=uiFmt(k,a);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const uiRaw=(n,v,attr='textContent')=>{if(window.LidyaI18n?.rawText)return window.LidyaI18n.rawText(n,v,attr);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v)};
 const uiError=(n,e,k)=>e?.message?uiRaw(n,e.message):uiText(n,k);
 const uiApply=n=>window.LidyaI18n?.apply?.(n);
 const uiDate=v=>()=>new Date(v).toLocaleDateString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR',{timeZone:'Europe/Istanbul'});

  const labels={avatar:'Avatar',frame:'Çerçeve',wallpaper:'Duvar kağıdı',room_wallpaper:'Oda duvar kâğıdı',bubble:'Sohbet balonu',profile:'Profil görünümü',title:'Ünvan',entrance:'Oda girişi',ring:'Yüzük',relationship_status:'İlişki düzeyi ünvanı',
    nobility_badge:'Asalet Rozeti',
    nobility_banner:'Hediye Afişi',
    nobility_room_frame:'Oda Kartı Çerçevesi'};
  const api=(p,o)=>window.ErisPlatform.api(p,o);
  const renders=new WeakMap(),mounted=new Map(),pending=new Set();
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,()=>{for(const [root,entry] of mounted){if(entry.account!==token()){if(root.contains(entry.marker))root.replaceChildren();mounted.delete(root)}else if(!entry.valid())mounted.delete(root)}});
  const style=document.createElement('style');
  style.textContent=`
.eph-overlay .appearance-collection,.appearance-collection{min-width:0;max-width:760px;margin:auto;color:var(--ui-ink)}.appearance-collection .appearance-heading{margin-bottom:20px}.appearance-collection .appearance-heading small{font-size:10px;color:var(--ui-gold);font-weight:700;letter-spacing:1.6px}.appearance-collection .appearance-heading h3{margin:7px 0!important;font-size:24px!important}.appearance-collection .appearance-heading p{font-size:12px;color:var(--ui-gold);line-height:1.6;margin:0}
.eph-overlay .appearance-collection .appearance-tabs,.appearance-collection .appearance-tabs{display:flex!important;flex-wrap:wrap!important;gap:8px!important;overflow:visible!important;max-height:none!important;padding:0 0 20px!important;border:0!important;background:none!important}
.eph-overlay .appearance-collection .appearance-tabs button,.appearance-collection .appearance-tabs button{width:auto!important;min-width:0!important;min-height:42px!important;height:auto!important;padding:10px 12px!important;border:1px solid var(--ui-line)!important;border-radius:13px!important;background:color-mix(in srgb, var(--ui-raised) 2%, transparent)!important;color:var(--ui-gold)!important;font-size:11px!important;line-height:1.4!important;white-space:normal!important;box-shadow:none!important}.eph-overlay .appearance-collection .appearance-tabs button[aria-pressed=true],.appearance-collection .appearance-tabs button[aria-pressed=true]{background:color-mix(in srgb, var(--ui-button) 14%, transparent)!important;border-color:var(--ui-line)!important;color:var(--ui-ink)!important}
.eph-overlay .appearance-collection .appearance-grid,.appearance-collection .appearance-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:12px!important}
.eph-overlay .appearance-collection .appearance-item,.appearance-collection .appearance-item{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:9px!important;min-width:0!important;padding:12px!important;border:1px solid var(--ui-line)!important;border-radius:18px!important;background:var(--ui-raised)!important;box-sizing:border-box!important;overflow:hidden!important}.appearance-collection .appearance-item[data-equipped=true]{border-color:var(--ui-line)!important;background:linear-gradient(145deg,var(--ui-raised),var(--ui-raised))!important}.appearance-collection .appearance-preview{height:140px;position:relative;display:grid;place-items:center;border-radius:12px;background:radial-gradient(circle,color-mix(in srgb, var(--ui-button) 31%, transparent),transparent 70%),var(--ui-raised);overflow:hidden}.appearance-collection .appearance-preview img{width:100%!important;height:100%!important;max-height:100%!important;object-fit:contain!important;margin:0!important}.appearance-collection .appearance-item[data-type=avatar] .appearance-preview img{width:96px!important;height:96px!important;border-radius:50%;object-fit:cover!important}.appearance-collection .appearance-item[data-type=room_wallpaper] .appearance-preview img,.appearance-collection .appearance-item[data-type=wallpaper] .appearance-preview img{object-fit:cover!important}.appearance-collection .appearance-preview[data-missing=true]:after{content:'Önizleme yüklenemedi';font-size:11px;color:var(--ui-gold);text-align:center;padding:10px}.appearance-collection .appearance-item b{font-size:12px!important;line-height:1.5!important;overflow-wrap:anywhere;min-width:0}.appearance-collection .appearance-item small{font-size:10px!important;line-height:1.5;color:var(--ui-gold);overflow-wrap:anywhere}.appearance-collection .appearance-source{flex:1}
.eph-overlay .appearance-collection .appearance-item button,.appearance-collection .appearance-item button{width:100%!important;height:auto!important;min-height:42px!important;min-width:0!important;padding:10px 8px!important;font-size:11px!important;line-height:1.4!important;border-radius:12px!important;border:1px solid var(--ui-line)!important;background:color-mix(in srgb, var(--ui-button) 9%, transparent)!important;color:var(--ui-gold)!important;box-shadow:none!important;white-space:normal!important}.appearance-collection .appearance-item [data-apply]{background:linear-gradient(125deg,var(--ui-primary),var(--ui-danger-bg))!important;color:var(--ui-primary-ink)!important;border:0!important;font-weight:700}.appearance-collection .appearance-item button:disabled{opacity:.5}.appearance-collection .appearance-item[data-equipped=true] [data-apply]{opacity:1;background:color-mix(in srgb, var(--ui-primary) 15%, transparent)!important;color:var(--ui-primary-ink)!important}.appearance-collection .appearance-empty{grid-column:1/-1;text-align:center;padding:32px 18px;border:1px dashed var(--ui-line);border-radius:18px;color:var(--ui-gold);font-size:12px;line-height:1.7}.appearance-collection .appearance-empty b{display:block;color:var(--ui-ink);font-size:16px;margin-bottom:6px}.appearance-collection .appearance-state{padding:24px;color:var(--ui-gold);font-size:13px;line-height:1.7}.appearance-collection .appearance-inline-status{font-size:11px;color:var(--ui-gold);line-height:1.5;overflow-wrap:anywhere;min-height:0}.appearance-collection button:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px}@media(min-width:640px){.eph-overlay .appearance-collection .appearance-grid,.appearance-collection .appearance-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}}@media(max-width:360px){.eph-overlay .appearance-collection .appearance-item,.appearance-collection .appearance-item{padding:10px!important}.appearance-collection .appearance-preview{height:115px}.appearance-collection .appearance-item[data-type=avatar] .appearance-preview img{width:80px!important;height:80px!important}}
`;
  style.textContent+=`.eph-overlay .appearance-collection .appearance-item[data-type=ring] .appearance-preview,.appearance-collection .appearance-item[data-type=ring] .appearance-preview{height:auto!important;aspect-ratio:1/1;padding:12px;box-sizing:border-box}.eph-overlay .appearance-collection .appearance-item[data-type=ring] .appearance-preview img,.appearance-collection .appearance-item[data-type=ring] .appearance-preview img{width:100%!important;height:100%!important;max-width:100%!important;max-height:100%!important;object-fit:contain!important;object-position:center!important;min-height:0!important}`;
  style.textContent+=`html[lang=az] .appearance-collection .appearance-preview[data-missing=true]:after{content:'Öncədən baxış yüklənmədi'}`;
  document.head.append(style);

  // V4.7.4: Permanent premium wheel ownership.

  function welcomePermanent(item){
    return item.source==='welcome_wheel' &&
      item.permanent===true &&
      item.expires_at===null;
  }

  function welcomeTimeValid(item,now=Date.now()){
    if(item.expired)return false;

    if(welcomePermanent(item))return true;

    const expiry=Date.parse(item.expires_at);

    return Number.isFinite(expiry) && expiry>now;
  }

  function welcomeCanChange(item,now=Date.now()){
    return item.activation_enabled===true &&
      !item.locked &&
      item.compatible!==false &&
      welcomeTimeValid(item,now);
  }

  function welcomeSourceLabel(item){
    if(welcomePermanent(item))
      return uiTr('Premium Çark · Kalıcı ödül');

    const prefix=item.source==='welcome_wheel'
      ?'Hoş Geldin Çarkı'
      :'Hoş Geldin Paketi';

    const expiry=Date.parse(item.expires_at);

    if(item.expired)
      return uiFmt('{0} · Süresi doldu',[uiTr(prefix)]);

    if(!Number.isFinite(expiry))
      return uiFmt('{0} · Geçerlilik doğrulanamadı',[uiTr(prefix)]);

    return uiFmt('{0} · {1} tarihine kadar',[uiTr(prefix),new Date(expiry).toLocaleString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR')]);
  }

  function welcomeActionLabel(item){
    if(item.expired||!welcomeTimeValid(item))
      return 'Süresi doldu';

    if(item.compatible===false)
      return 'Kullanıma uygun değil';

    if(item.activation_enabled!==true||item.locked)
      return 'Kullanım henüz etkin değil';

    return item.equipped===true
      ?'Etkinliği kaldır'
      :'Kullan';
  }

  async function render(root,current=()=>true,initialCategory=null){
    const account=token(),marker=document.createElement('span');marker.hidden=true;const generation=(renders.get(root)||0)+1;renders.set(root,generation);const valid=()=>current()&&root.isConnected&&renders.get(root)===generation&&account===token()&&root.contains(marker);
    root.classList.add('appearance-collection');root.setAttribute('aria-busy','true');
    const catalogCategories=Object.keys(labels);root.replaceChildren(marker);for(const [r,e] of mounted)if(!e.valid())mounted.delete(r);mounted.set(root,{account,marker,valid});const loadingTabs=document.createElement('div');loadingTabs.className='appearance-tabs';for(const key of catalogCategories){const tab=document.createElement('button');tab.type='button';uiText(tab,labels[key]);tab.disabled=true;loadingTabs.append(tab)}const status=document.createElement('p');status.className='appearance-state';status.setAttribute('role','status');uiText(status,"Koleksiyon yükleniyor…");root.append(loadingTabs,status);let data;try{data=await api('/me/appearance-inventory')}catch(error){if(!valid())return;root.setAttribute('aria-busy','false');uiError(status,error,'Koleksiyon yüklenemedi.');const retry=document.createElement('button');retry.type='button';uiText(retry,"Tekrar dene");retry.onclick=()=>{if(valid())render(root,current,initialCategory)};root.append(retry);return}if(!valid())return;
    root.setAttribute('aria-busy','false');data.items=Array.isArray(data.items)?data.items:[];root.replaceChildren(marker);const title=document.createElement('header');title.className='appearance-heading';title.innerHTML='<small data-l10n="SANA AİT GÖRÜNÜMLER">SANA AİT GÖRÜNÜMLER</small><h3 data-l10n="Koleksiyonum">Koleksiyonum</h3><p>Kategorini seç, görünümü incele ve kullan. '+data.items.length+' görünüm koleksiyonunda.</p>';const tabs=document.createElement('div');tabs.className='appearance-tabs';uiText(tabs,'Koleksiyon kategorileri',[],'aria-label');const grid=document.createElement('div');grid.className='appearance-grid';root.append(title,tabs,grid);uiText(title.querySelector('p'),'Kategorini seç, görünümü incele ve kullan. {0} görünüm koleksiyonunda.',[data.items.length]);uiApply(title);
    const categories=[...new Set([...catalogCategories,...(data.categories||[])])];let category=categories.includes(initialCategory)?initialCategory:categories[0];let query='',state='all',order='default',limit=20;
    const controls=document.createElement('div');controls.className='appearance-tabs';const search=document.createElement('input');search.type='search';uiText(search,'Koleksiyonunda ara',[],'placeholder');uiText(search,'Koleksiyonunda ara',[],'aria-label');search.style.cssText='width:100%;box-sizing:border-box;min-height:44px;padding:12px;border:1px solid var(--ui-line);border-radius:12px;background:var(--ui-panel);color:var(--ui-ink)';search.oninput=()=>{query=search.value.trim().toLocaleLowerCase('tr-TR');limit=20;draw()};controls.append(search);
    for(const [label,options,change] of [['Görünüm durumu',[['all','Tümü'],['equipped','Kullanılıyor'],['available','Uygulanabilir'],['expired','Süresi dolan']],v=>state=v],['Koleksiyon sırası',[['default','Mevcut sıra'],['name','Ada göre']],v=>order=v]]){const select=document.createElement('select');uiText(select,label,[],'aria-label');select.style.cssText=search.style.cssText;for(const [value,text] of options){const option=document.createElement('option');option.value=value;uiText(option,text);select.append(option)}select.onchange=()=>{change(select.value);limit=20;draw()};controls.append(select)}
    const refresh=document.createElement('button');refresh.type='button';uiText(refresh,"Yenile");refresh.onclick=()=>{if(valid()&&!pending.has(account))render(root,current,category)};controls.append(refresh);const notice=document.createElement('p');notice.setAttribute('role','status');root.insertBefore(controls,tabs);root.insertBefore(notice,grid);
    const available=i=>(
      i.source==='welcome_package'||i.source==='welcome_wheel'
    )
      ?!i.equipped&&welcomeCanChange(i)
      :!i.locked&&!i.equipped&&i.compatible!==false&&!i.expired;
    async function mutate(path,payload){if(!valid()||pending.has(account))return;pending.add(account);draw();uiText(notice,"Görünüm uygulanıyor…");let success=false;try{await api(path,{method:'POST',body:JSON.stringify(payload)});success=true;if(account!==token())return;await window.ErisChatCosmetics?.load?.();if(account!==token())return;window.dispatchEvent(new Event('erischat:cosmetics-updated'));await window.ErisProfile?.refresh?.();
    if(account!==token())return;}catch(e){if(valid()){notice._uiError=success?{key:'Görünüm kaydedildi, önizleme yenilenemedi. Yenile düğmesini kullan.'}:e.message?{raw:e.message}:{key:'Görünüm uygulanamadı. Tekrar dene.'};}}finally{pending.delete(account);if(valid()){if(success)await render(root,current,category);else{const error=notice._uiError;draw();if(error){if(error.key)uiText(notice,error.key);else uiRaw(notice,error.raw);delete notice._uiError}}}}}
    function draw(){if(!valid())return;refresh.disabled=pending.has(account);grid.replaceChildren();const items=data.items.filter(i=>i.type===category&&String(i.name||labels[i.type]||'').toLocaleLowerCase('tr-TR').includes(query)&&(state==='all'||state==='equipped'&&i.equipped||state==='expired'&&i.expired||state==='available'&&available(i)));if(order==='name')items.sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'tr'));uiText(notice,'{0} eşleşme',[items.length]);tabs.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.category===category)));
      if(category==='profile'){const card=document.createElement('article');card.className='appearance-item';const name=document.createElement('b');uiText(name,"Varsayılan profil görünümü");const reset=document.createElement('button');reset.type='button';uiText(reset,"Varsayılana dön");reset.disabled=pending.has(account);reset.onclick=()=>mutate('/me/cosmetics/reset',{cosmetic_type:'profile'});card.append(name,reset);grid.append(card)}
      if(!items.length){const empty=document.createElement('p');empty.className='appearance-empty';empty.innerHTML='<b data-l10n="Koleksiyonunu büyüt">Koleksiyonunu büyüt</b>';const copy=document.createElement('span');uiText(copy,query||state!=='all'?'Bu arama ve filtrelerde görünüm bulunamadı.':'Bu kategoride henüz görünümün yok. Mağaza, VIP, asalet ve görev ödülleri burada görünür.');uiApply(empty);empty.append(copy);grid.append(empty);return;}
      for(const item of items.slice(0,limit)){const card=document.createElement('article');card.className='appearance-item';card.dataset.type=item.type;card.dataset.equipped=String(!!item.equipped);const visual=document.createElement('div');visual.className='appearance-preview';const image=document.createElement('img');image.src=window.ErisChatCosmetics.assetUrl(item.asset);const rewardNameKey=(item.source==='welcome_wheel'?window.LidyaI18n?.welcomeRewardKey?.(item.equip_key||item.asset_key,item.name):null)||[item.equip_key,item.asset_key,item.asset].map(asset=>(window.LidyaI18n?.shopTitleKey?.(asset,item.name)||window.LidyaI18n?.catalogNameKey?.(asset,item.name))).find(Boolean);if(rewardNameKey)uiText(image,'{0}',[()=>window.LidyaI18n?.catalogText?.(rewardNameKey)??uiTr(rewardNameKey)],'alt');else image.alt=item.name;image.loading='lazy';image.onerror=()=>{image.hidden=true;visual.dataset.missing='true'};visual.append(image);const name=document.createElement('b');if(item.level)uiText(name,'{0} · Seviye {1}',[()=>rewardNameKey?(window.LidyaI18n?.catalogText?.(rewardNameKey)??uiTr(rewardNameKey)):(item.name||uiTr(labels[item.type]||item.type)),item.level]);else if(rewardNameKey)uiText(name,'{0}',[()=>window.LidyaI18n?.catalogText?.(rewardNameKey)??uiTr(rewardNameKey)]);else if(item.name)uiRaw(name,item.name);else uiText(name,labels[item.type]||item.type);const source=document.createElement('small');source.className='appearance-source';uiText(source,{management:'Yönetim kimliği · Sabit ve özel',relationship:'İlişki ödülü',vip:'VIP ödülü',standard:'Standart',shop:'Mağazadan alındı',task:'Görev ödülü',rental:'Süreli kiralama',nobility:'Asalet ödülü'}[item.source]||'');const use=document.createElement('button');use.type='button';use.dataset.apply='';uiText(use,item.locked?'🔒 Yönetim kimliği':item.equipped?'✓ Kullanılıyor':item.compatible===false?'Yüzükle uyumsuz':'Uygula');use.disabled=!available(item)||pending.has(account);
        if(item.expired)uiText(use,"Süresi doldu");const feedback=document.createElement('div');feedback.className='appearance-inline-status';feedback.setAttribute('role','status');
        if(item.source==='rental'&&item.expires_at){uiText(source,'Kiralama bitişi: {0}',[uiDate(item.expires_at)]);}
        if(item.room_id){uiText(source,item.expired?'{0} · Süresi doldu':'{0} · {1} tarihine kadar',[item.room_name,uiDate(item.expires_at)]);if(item.expired)uiText(use,"Süresi doldu");}
        use.onclick=()=>{if(!valid()||!available(item)||pending.has(account))return;const relation=item.source==='relationship';const path=item.room_id?'/rooms/'+encodeURIComponent(item.room_id)+'/wallpaper/apply':item.entry_selection?'/me/vip/entrance/equip':item.type==='ring'?'/relationship/ring/equip':relation?'/relationship/rewards/equip':item.type==='wallpaper'?'/me/wallpaper/apply':'/me/cosmetics/apply';const payload=item.room_id?{asset_key:item.equip_key}:item.entry_selection?{asset_key:item.equip_key}:item.type==='ring'?{ring:item.equip_key}:relation?{kind:item.type,asset_key:item.equip_key}:{cosmetic_type:item.type,asset_key:item.equip_key};return mutate(path,payload)};

        if(item.source==='welcome_package'||item.source==='welcome_wheel'){
          card.dataset.welcomePackage='true';
          card.dataset.permanent=String(welcomePermanent(item));
          uiText(source,'{0}',[()=>welcomeSourceLabel(item)]);
          const active=item.equipped===true;

          const permitted=()=>valid()&&
            !pending.has(account)&&
            welcomeCanChange(item);

          uiText(use,welcomeActionLabel(item));
          use.disabled=!permitted();
          use.onclick=()=>{if(!permitted())return;return mutate('/welcome-packages/appearance/preference',{cosmetic_type:item.type,asset_key:item.equip_key,enabled:!active})};
        }

        if(item.source==='nobility'){
          card.dataset.nobility='true';

          const canChange =
            !item.locked &&
            !item.expired &&
            !pending.has(account);

          const active = item.equipped === true;

          const stateLabel=document.createElement('small');

          uiText(stateLabel,
            item.expired
              ? 'Asalet süresi doldu'
              : item.locked
                ? 'Asalet seviyen aktif değil'
                : active
                  ? '✓ Kullanılıyor'
                  : 'Etkin değil');

          if(active && canChange){
            stateLabel.style.fontWeight='700';
          }

          if(item.expires_at){
            const until=new Date(item.expires_at);

            if(Number.isFinite(until.getTime())){
              uiText(source,'Asalet ödülü · {0} tarihine kadar',[uiDate(until)]);
            }
          }

          uiText(use,
            item.expired
              ? 'Süresi doldu'
              : item.locked
                ? 'Kilitli'
                : active
                  ? 'Etkinliği kaldır'
                  : 'Kullan');

          use.disabled=!canChange;

          use.onclick=()=>{
            if(
              !valid() ||
              !canChange ||
              pending.has(account)
            )return;

            return mutate(
              '/nobility/collection/preference',
              {
                rank:item.nobility_rank,
                privilege:item.nobility_privilege,
                enabled:!active
              }
            );
          };

          card.append(
            visual,name,source,stateLabel
          );

          if(item.nobility_privilege==='entrance'){
            const preview=document.createElement('button');

            preview.type='button';
            uiText(preview,"Girişi izle");

            preview.onclick=()=>{
              if(!valid())return;

              window.LidyaNobilityEntrance?.play(
                item.nobility_rank,
                window.ErisAuth?.user?.nickname ||
                'LidyaChat'
              );
            };

            card.append(preview);
          }

          card.append(use,feedback);

          grid.append(card);
          continue;
        }

        const packageKey=String(
          item.equip_key||item.asset_key||item.asset||''
        );

        if(
          (item.type==='profile'&&
            /^welcome_(male|female)_(silver|gold)_profile_v1$/.test(packageKey))||
          (item.type==='entrance'&&
            /^welcome_(male|female)_(silver|gold)_entrance_v1$/.test(packageKey))
        ){
          const entrance=item.type==='entrance';
          if(entrance)card.dataset.entrance='true';

          const preview=document.createElement('button');
          preview.type='button';
          uiText(preview,entrance?'Girişi izle':'Profili önizle');

          preview.onclick=()=>{
            if(!valid())return;
            const ok=entrance
              ?window.ErisRoomEntrance?.previewWelcome(packageKey)
              :window.ErisChatVIP?.previewWelcomeProfile(packageKey);

            if(!ok)uiText(feedback,"Önizleme kullanılamıyor.");
          };

          card.append(visual,name,source,preview,use,feedback);
        }else if(
          (/^welcome_(male|female)_(bronze|silver|gold)_(frame|bubble|title)_v1$/.test(packageKey)||(item.source==='welcome_wheel'&&/^welcome_wheel_(male_(?:bronze|silver|gold|dragon|conqueror)|female_(?:bronze|silver|gold|phoenix|empress))_(frame|bubble|title)_v1$/.test(packageKey)))&&
          packageKey.endsWith('_'+item.type+'_v1')
        ){
          const preview=document.createElement('button');
          preview.type='button';
          uiText(preview,{
            frame:'Avatar üzerinde gör',
            bubble:'Balonu önizle',
            title:'Unvanı önizle'
          }[item.type]);
          preview.onclick=()=>{
            if(!valid())return;
            const shop=window.ErisChatLiveShop;
            if(typeof shop?.preview!=='function'){
              uiText(feedback,"Önizleme kullanılamıyor.");
              return;
            }
            shop.preview({
              type:item.type,
              name:item.name,
              asset_key:packageKey
            });
          };
          card.append(visual,name,source,preview,use,feedback);
        }else if(item.source==='welcome_wheel'&&
           item.type==='profile'&&
           welcomePermanent(item)){
          const preview=document.createElement('button');
          preview.type='button';
          uiText(preview,"Profili önizle");

          preview.onclick=()=>{
            if(!valid())return;

            if(!window.ErisChatVIP
              ?.previewWheelProfile(
                item.equip_key||item.asset_key
              ))
              uiText(feedback,"Profil önizlemesi kullanılamıyor.");
          };

          card.append(
            visual,name,source,preview,use,feedback
          );
        }else if(item.source==='welcome_wheel'&&
           item.type==='entrance'&&
           welcomePermanent(item)){
          card.dataset.entrance='true';

          const preview=document.createElement('button');
          preview.type='button';
          uiText(preview,"Girişi izle");

          preview.onclick=()=>{
            if(!valid())return;

            const played=window.ErisRoomEntrance
              ?.previewWheel(item.equip_key||item.asset_key);

            if(!played)
              uiText(feedback,"Giriş önizlemesi kullanılamıyor.");
          };

          card.append(
            visual,name,source,preview,use,feedback
          );
        }else if(item.entry_selection){card.dataset.entrance='true';if(rewardNameKey)uiText(name,'{0}',[()=> (item.level?'VIP '+item.level+' · ':'')+(window.LidyaI18n?.catalogText?.(rewardNameKey)??uiTr(rewardNameKey))]);else name.textContent=(item.level?'VIP '+item.level+' · ':'')+item.name;const preview=document.createElement('button');preview.type='button';uiText(preview,"Girişi izle");preview.onclick=()=>{if(valid())return item.source==='shop'?window.ErisRoomEntrance?.previewAsset(item.asset_key):window.ErisRoomEntrance?.preview(item.level,item.entry_style)};card.append(visual,name,source,preview,use,feedback)}else if(item.type==='bubble'||item.type==='profile'){const preview=document.createElement('button');preview.type='button';uiText(preview,item.type==='profile'?'Profili önizle':'Balonu önizle');preview.onclick=()=>{if(valid())window.ErisChatLiveShop?.preview?.({type:item.type,name:item.name,asset_key:item.asset_key||item.asset})};card.append(visual,name,source,preview,use,feedback)}else card.append(visual,name,source,use,feedback);grid.append(card);}if(items.length>limit){const more=document.createElement('button');more.type='button';uiText(more,"Daha fazla görünüm");more.onclick=()=>{if(valid()){limit+=20;draw()}};grid.append(more)}}
    for(const cat of categories){const b=document.createElement('button');b.type='button';b.dataset.category=cat;uiText(b,'{0} ({1})',[()=>uiTr(labels[cat]||cat),data.items.filter(i=>i.type===cat).length]);b.onclick=()=>{if(valid()){category=cat;limit=20;draw()}};tabs.append(b);}draw();
  }
  window.ErisAppearanceInventory={render};
})();

