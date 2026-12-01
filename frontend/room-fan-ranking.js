/* Personal supporters, ranked by received gifts across rooms and DMs. */
(() => {
  'use strict';
  const fanTr=key=>window.LidyaI18n?.t(key)??key;
  function fanText(node,key,args=[],attr='textContent'){
    if(!node)return;
    if(window.LidyaI18n?.bindText){window.LidyaI18n.bindText(node,key,args,attr);return;}
    const value=fanTr(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>{
      const arg=args[Number(i)];return String((typeof arg==='function'?arg():arg)??'');
    });
    if(attr==='textContent')node.textContent=value;else node.setAttribute(attr,value);
  }
  const fanNumber=value=>()=>Number(value||0).toLocaleString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR');
  const fanName=row=>()=>row.nickname||fanTr('Kullanıcı');
  let dismiss=null,openedAccount=null;
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,()=>{if(dismiss&&openedAccount!==token())dismiss()});
  const style=document.createElement('style');
  style.textContent=`
.personal-fan-overlay{position:fixed;inset:0;z-index:100110!important;background:var(--ui-overlay);color:var(--ui-ink);display:flex;justify-content:center;box-sizing:border-box;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
.personal-fan-panel{width:100%;max-width:720px;min-width:0;display:flex;flex-direction:column;overflow:hidden;background:radial-gradient(ellipse at top right,color-mix(in srgb, var(--ui-panel) 33%, transparent),transparent 55%),var(--ui-panel)}
.personal-fan-panel header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:24px 20px 18px;border-bottom:1px solid var(--ui-line)}
.personal-fan-panel header small{font-size:10px;letter-spacing:2px;color:var(--ui-gold);font-weight:700}.personal-fan-panel h2{margin:6px 0 0;font-size:26px;letter-spacing:-.6px}
.personal-fan-panel button{font:inherit;color:inherit;cursor:pointer}.personal-fan-close{flex:none;width:44px;height:44px;border:1px solid var(--ui-line);border-radius:15px;background:color-mix(in srgb, var(--ui-panel) 2%, transparent);font-size:26px!important}
.personal-fan-intro{margin:0;padding:18px 20px;color:var(--ui-gold);font-size:12px;line-height:1.7}.personal-fan-tabs{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:0 20px 18px}.personal-fan-tabs button{min-height:46px;border:1px solid var(--ui-line);border-radius:14px;background:color-mix(in srgb, var(--ui-raised) 2%, transparent);color:var(--ui-ink);font-size:13px;font-weight:700}.personal-fan-tabs button[aria-pressed=true]{color:var(--ui-ink);border-color:var(--ui-line);background:color-mix(in srgb, var(--ui-button) 14%, transparent)}
.personal-fan-list{overflow:auto;overscroll-behavior:contain;flex:1;min-height:0;padding:0 20px 24px}.personal-fan-meta{font-size:11px;color:var(--ui-gold);margin:0 0 12px}.personal-fan-row{display:grid;grid-template-columns:24px 48px minmax(0,1fr) 40px;gap:12px;align-items:center;padding:15px 12px;margin-bottom:10px;border:1px solid var(--ui-line);border-radius:19px;background:var(--ui-raised)}.personal-fan-row[data-rank="1"]{border-color:var(--ui-line);background:linear-gradient(120deg,color-mix(in srgb, var(--ui-button) 13%, transparent),var(--ui-raised))}.personal-fan-rank{text-align:center;color:var(--ui-gold);font-size:14px;font-weight:800}.personal-fan-row[data-rank="1"] .personal-fan-rank{color:var(--ui-gold)}
.personal-fan-person{min-width:0}.personal-fan-name{display:flex;align-items:center;gap:5px;max-width:100%;padding:0;border:0;background:transparent;text-align:left;font-size:14px!important;font-weight:700;overflow-wrap:anywhere;line-height:1.5}.personal-fan-name .personal-fan-nickname{min-width:0;overflow-wrap:anywhere}.personal-fan-details{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:6px}.personal-fan-amount{font-size:12px;color:var(--ui-gold);font-weight:600}.personal-fan-level{width:32px;height:28px;object-fit:contain}.personal-fan-avatar{position:relative;display:grid;place-items:center;width:48px;height:48px;border:0;padding:0;border-radius:50%;background:var(--ui-button);color:var(--ui-gold);font-size:18px!important;flex:none}.personal-fan-avatar>img:not(.personal-fan-frame){position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:50%}.personal-fan-frame{position:absolute;inset:-6px;width:60px;height:60px;object-fit:contain;pointer-events:none}
.personal-fan-state{display:grid;justify-items:center;gap:12px;text-align:center;padding:44px 20px;border:1px dashed var(--ui-line);border-radius:20px;color:var(--ui-gold);font-size:13px;line-height:1.6}.personal-fan-state b{color:var(--ui-ink);font-size:17px}.personal-fan-state button{min-height:44px;padding:10px 20px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-button) 10%, transparent);font-size:13px}.personal-gift-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.personal-gift-card{min-width:0;border:1px solid var(--ui-line);border-radius:17px;background:var(--ui-raised);padding:12px 8px;text-align:center}.personal-gift-card img{width:100%;height:90px;object-fit:contain}.personal-gift-card b{display:block;margin-top:8px;color:var(--ui-gold);font-size:13px}.personal-gift-card small{display:block;overflow-wrap:anywhere;font-size:10px;color:var(--ui-gold);margin-top:4px}.personal-fan-panel button:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px}
@media(max-width:360px){.personal-fan-panel header{padding:20px 16px}.personal-fan-panel h2{font-size:23px}.personal-fan-list{padding:0 16px 20px}.personal-fan-row{gap:9px;padding:14px 10px;grid-template-columns:20px 44px minmax(0,1fr) 36px}.personal-fan-avatar{width:44px;height:44px}.personal-fan-frame{width:56px;height:56px}.personal-gift-list{grid-template-columns:repeat(2,minmax(0,1fr))}}
`;
  style.textContent+=`.personal-fan-avatar.has-frame{background:transparent}.personal-fan-avatar.has-frame>img:not(.personal-fan-frame){inset:15%;width:70%;height:70%}.personal-fan-frame{inset:0;width:100%;height:100%}.personal-fan-gifts-button{width:40px;min-height:44px;padding:0;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-button) 7%, transparent);font-size:20px!important}.personal-fan-gift-heading{display:flex;align-items:center;gap:10px;margin:0 0 16px;min-width:0}.personal-fan-gift-heading button{min-height:44px;padding:8px 12px;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-raised) 3%, transparent);font-size:12px}.personal-fan-gift-heading b{min-width:0;overflow-wrap:anywhere;font-size:14px}@media(max-width:360px){.personal-fan-gifts-button{width:36px}}`;
  document.head.append(style);
  function open(userId){
    const id=String(userId||'');if(!id)return;const account=token();
    dismiss?.();openedAccount=account;
    const previous=document.activeElement,overlay=document.createElement('div');overlay.className='personal-fan-overlay';
    overlay.innerHTML='<section class="personal-fan-panel" role="dialog" aria-modal="true" aria-labelledby="personalFanTitle"><header><div><small data-l10n="LİDYACHAT · PROFİL">LİDYACHAT · PROFİL</small><h2 id="personalFanTitle" data-l10n="Hayran sıralaması">Hayran sıralaması</h2></div><button type="button" class="personal-fan-close" aria-label="Kapat" data-l10n-aria-label="Kapat">×</button></header><p class="personal-fan-intro" data-l10n="Oda ve özel mesajlarda alınan hediyelere göre tüm zamanların ilk 50 destekçisi. Tutarlar Lidya değeridir.">Oda ve özel mesajlarda alınan hediyelere göre tüm zamanların ilk 50 destekçisi. Tutarlar Lidya değeridir.</p><div class="personal-fan-tabs" role="group" aria-label="Hayran bölümleri" data-l10n-aria-label="Hayran bölümleri"><button type="button" data-tab="ranking" aria-pressed="true" data-l10n="Sıralama">Sıralama</button><button type="button" data-tab="gifts" aria-pressed="false" data-l10n="Hediyeler">Hediyeler</button></div><div class="personal-fan-list" aria-live="polite"></div></section>';
    document.body.append(overlay);window.LidyaI18n?.apply(overlay);
    const list=overlay.querySelector('.personal-fan-list');let generation=0,tab='ranking',sender=null,cached=[],loaded=false,busy=false;const active=()=>overlay.isConnected&&account===token();
    const tools=document.createElement('div');tools.style.cssText='display:flex;gap:8px;padding:0 20px 16px;flex-wrap:wrap';const search=document.createElement('input');search.type='search';fanText(search,'Destekçi ara',[],'placeholder');fanText(search,'Sıralamada veya hediyelerde ara',[],'aria-label');search.style.cssText='flex:1;min-width:0;min-height:44px;padding:10px;border:1px solid var(--ui-line);border-radius:12px;background:var(--ui-panel);color:var(--ui-ink);font:inherit';const refresh=document.createElement('button');refresh.type='button';fanText(refresh,'Yenile');refresh.style.cssText='min-height:44px;padding:10px;border:1px solid var(--ui-line);border-radius:12px;background:var(--ui-raised)';refresh.onclick=()=>{if(active()&&!busy)load()};search.oninput=()=>{if(active()&&loaded&&!busy)draw(cached,tab)};tools.append(search,refresh);list.before(tools);
    const close=()=>{generation++;overlay.remove();document.removeEventListener('keydown',key);if(dismiss===close)dismiss=null;if(previous?.isConnected)previous.focus()};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();close()}if(e.key==='Tab'){const buttons=[...overlay.querySelectorAll('button:not(:disabled),input:not(:disabled)')];const first=buttons[0],last=buttons.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}}};
    dismiss=close;document.addEventListener('keydown',key);overlay.querySelector('.personal-fan-close').onclick=close;overlay.querySelector('.personal-fan-close').focus();
    function state(title,detail,retry=false){list.replaceChildren();const box=document.createElement('div');box.className='personal-fan-state';const heading=document.createElement('b');fanText(heading,title);const copy=document.createElement('span');fanText(copy,detail);box.append(heading,copy);if(retry){const button=document.createElement('button');button.type='button';fanText(button,'Tekrar dene');button.onclick=load;box.append(button)}list.append(box)}
    function profile(row){if(!active())return;close();if(window.ErisFloatingProfile?.open)window.ErisFloatingProfile.open(row.user_id);else window.openUserProfile?.(row.user_id)}
    async function load(){
      if(!active())return;const current=++generation,section=tab;busy=true;loaded=false;refresh.disabled=true;fanText(search,section==='ranking'?'Destekçi ara':'Hediye ara',[],'placeholder');list.setAttribute('aria-busy','true');state('Yükleniyor…',section==='ranking'?'Destekçilerin hazırlanıyor.':'Alınan hediyeler hazırlanıyor.');
      try{
        const rows=await window.ErisPlatform.api('/users/'+encodeURIComponent(id)+(section==='ranking'?'/fan-leaderboard':'/received-gifts'+(sender?'?sender_id='+encodeURIComponent(sender.user_id):'')));
        if(!active()||current!==generation)return;
        if(!Array.isArray(rows))throw Error('Liste alınamadı.');
        cached=rows;loaded=true;draw(rows,section);
      }catch(e){if(active()&&current===generation)state('Liste yüklenemedi',e.message||'Bağlantını kontrol edip tekrar dene.',true)}finally{if(current===generation){busy=false;refresh.disabled=false;list.setAttribute('aria-busy','false')}}
    }
    function fanKnight(row){
      if(![1,2,3,4].includes(row?.nobility?.rank))return null;

      if(
        row.management_locked===true ||
        ['SA','UA','FA','DA'].includes(row.admin_role) ||
        window.ErisStaffIdentity?.isStaff(row) ||
        String(row.frame_asset||'').includes(
          '/role-icons/management-v1/'
        )
      )return null;

      return row.nobility;
    }

    function draw(allRows,section){if(!active())return;const query=search.value.trim().toLocaleLowerCase('tr-TR'),rows=allRows.filter(row=>String(section==='ranking'?row.nickname||'Kullanıcı':row.gift_key||'Hediye').toLocaleLowerCase('tr-TR').includes(query));
        if(!rows.length){state(query?'Aramada sonuç yok':section==='ranking'?'İlk destekçini bekliyor':'Henüz hediye yok',query?'Farklı bir adla tekrar ara.':'Alınan hediyeler ve destekçilerin burada görünecek.');if(sender)addSenderHeading();return}
        list.replaceChildren();
        if(sender)addSenderHeading();
        const meta=document.createElement('p');meta.className='personal-fan-meta';fanText(meta,section==='ranking'?'{0} eşleşme · {1} destekçi · tüm zamanlar':'{0} farklı hediye',[rows.length,allRows.length]);list.append(meta);
        if(section==='gifts'){
          const grid=document.createElement('div');grid.className='personal-gift-list';
          for(const row of rows){const card=document.createElement('div');card.className='personal-gift-card';const img=document.createElement('img');img.src=row.image_url||'';if(row.gift_key)img.alt=row.gift_key;else fanText(img,'Hediye',[],'alt');img.loading='lazy';const count=document.createElement('b');fanText(count,'× {0}',[fanNumber(row.count)]);const name=document.createElement('small');if(row.gift_key)name.textContent=row.gift_key;else fanText(name,'Hediye');card.append(img,count,name);grid.append(card)}list.append(grid);return;
        }
        for(const row of rows){
          const item=document.createElement('div');item.className='personal-fan-row';item.dataset.rank=String(row.rank);const rank=document.createElement('span');rank.className='personal-fan-rank';rank.textContent=row.rank;
          const avatar=document.createElement('button');avatar.type='button';avatar.className='personal-fan-avatar';fanText(avatar,'{0} profilini aç',[fanName(row)],'aria-label');avatar.textContent=String(row.nickname||'K').slice(0,1).toLocaleUpperCase('tr-TR');
          const royal=window.LidyaNobilityAppearance
            ?.royalPortrait?.(row,fanKnight(row));

          const avatarSource=royal?.avatar||row.avatar_asset;
          const asset=avatarSource&&(
            window.ErisChatCosmetics?.assetUrl?.(avatarSource)
            ||avatarSource
          );
          if(asset){const img=document.createElement('img');img.src=asset;img.alt='';img.onerror=()=>img.remove();avatar.append(img)}
          const knight=fanKnight(row);
          const appearance=window.LidyaNobilityAppearance;

          const knightFrame=knight
            ? appearance?.resolve(knight,'frame')
            : null;

          const frame=royal?.embedded?'':royal?.frame||knightFrame || (
            row.frame_asset &&
            (window.ErisChatCosmetics?.assetUrl?.(
              row.frame_asset
            ) || row.frame_asset)
          );

          avatar.classList.toggle(
            'lidya-fan-knight', Boolean(knightFrame)
          );

          if(frame){avatar.classList.add('has-frame');const img=document.createElement('img');img.src=frame;img.alt='';img.className='personal-fan-frame';avatar.append(img)}
          window.LidyaNobilityAppearance
            ?.watchKingExpiryFor?.(avatar,row.nobility,row.user_id,()=>{
                avatar.classList.remove(
                  'lidya-fan-knight','has-frame'
                );

                avatar.textContent=String(
                  row.nickname||'K'
                ).slice(0,1).toLocaleUpperCase('tr-TR');

                const asset=value=>value&&(
                  window.ErisChatCosmetics
                    ?.assetUrl?.(value)||value
                );

                const normalAvatar=asset(
                  row.avatar_asset
                );

                const normalFrame=asset(
                  row.frame_asset
                );

                if(normalAvatar){
                  const image=document.createElement('img');
                  image.src=normalAvatar;
                  image.alt='';
                  image.onerror=()=>image.remove();
                  avatar.append(image);
                }

                if(normalFrame){
                  avatar.classList.add('has-frame');

                  const frame=document.createElement('img');
                  frame.src=normalFrame;
                  frame.className='personal-fan-frame';
                  frame.alt='';
                  avatar.append(frame);
                }

                item.querySelectorAll(
                  '[data-nobility-badge]'
                ).forEach(node=>node.remove());
              }
            );

          const person=document.createElement('div');person.className='personal-fan-person';const name=document.createElement('button');name.type='button';name.className='personal-fan-name';const nick=document.createElement('span');nick.className='personal-fan-nickname';if(row.nickname)nick.textContent=row.nickname;else fanText(nick,'Kullanıcı');name.append(nick);window.ErisRoleBadges?.bind(nick,row);
          if(knight){
            appearance?.badge(name,knight);
          }

          const details=document.createElement('div');details.className='personal-fan-details';const badge=document.createElement('img');badge.className='personal-fan-level';const level=Math.max(1,Math.min(40,Number(row.fan_level)||1));badge.src='./fan-levels/LEVEL'+level+'.png';fanText(badge,'Hayran seviyesi {0}',[level],'alt');badge.onerror=()=>{const fallback=document.createElement('span');fanText(fallback,'Sv. {0}',[level]);fallback.style.cssText="font-size:10px;color:var(--ui-gold)";badge.replaceWith(fallback)};const amount=document.createElement('span');amount.className='personal-fan-amount';fanText(amount,row.gifts_hidden?'Hediyeler gizli':'{0} Lidya',row.gifts_hidden?[]:[fanNumber(row.total_lidya)]);badge.hidden=!!row.gifts_hidden;details.append(badge,amount);person.append(name,details);
          if(row.user_id){avatar.onclick=name.onclick=()=>profile(row)}else{avatar.disabled=name.disabled=true}
          const gifts=document.createElement('button');gifts.type='button';gifts.className='personal-fan-gifts-button';gifts.textContent='🪎';fanText(gifts,'{0} tarafından gönderilen hediyeleri gör',[fanName(row)],'aria-label');gifts.disabled=!row.user_id||!!row.gifts_hidden;gifts.onclick=()=>{if(!active()||!row.user_id||row.gifts_hidden)return;search.value='';sender=row;tab='gifts';overlay.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed','false'));load()};item.append(rank,avatar,person,gifts);list.append(item);
        }
    }
    function addSenderHeading(){const heading=document.createElement('div');heading.className='personal-fan-gift-heading';const back=document.createElement('button');back.type='button';fanText(back,'← Sıralama');back.onclick=()=>{if(active())overlay.querySelector('[data-tab=ranking]').click()};const name=document.createElement('b');fanText(name,'{0} · gönderdiği hediyeler',[fanName(sender)]);heading.append(back,name);list.prepend(heading)}
    overlay.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{if(!active())return;search.value='';sender=null;tab=button.dataset.tab;overlay.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));load()});load();
  }
  window.ErisPersonalFanRanking=open;
})();

