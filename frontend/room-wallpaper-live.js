(function(){
  'use strict';
  const wallTr=key=>window.LidyaI18n?.t(key)??key;
  function wallFormat(key,args=[]){return window.LidyaI18n?.format(key,args)??wallTr(key).replace(/{([0-9]+)}/g,(_,i)=>{const arg=args[Number(i)];return String((typeof arg==='function'?arg():arg)??'')});}
  function wallText(node,key,args=[],attr='textContent'){
    if(!node)return;
    if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(node,key,args,attr);
    const value=wallFormat(key,args);if(attr==='textContent')node.textContent=value;else node.setAttribute(attr,value);
  }
  const wallLocale=()=>window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR';
  const wallNumber=value=>()=>Number(value||0).toLocaleString(wallLocale());
  const wallDate=value=>()=>new Date(value).toLocaleDateString(wallLocale());
  async function open(roomId,room){
    const api=window.ErisPlatform?.api;
    if(!api)return window.toast?.(wallTr('Oda duvar kâğıdı servisi hazır değil.'));
    document.getElementById('erisRoomWallpaperModal')?.remove();
    const modal=document.createElement('div');
    modal.id='erisRoomWallpaperModal';
    modal.style.setProperty('z-index','40060','important');modal.style.setProperty('pointer-events','auto','important');
    modal.style.cssText="position:fixed;inset:0;z-index:12000;background:var(--ui-overlay);backdrop-filter:blur(12px);display:grid;place-items:center;padding:12px;color:var(--ui-ink)";
    modal.innerHTML="<style>#erisRoomWallpaperModal .wallpaper-preview{display:grid;place-items:center;width:100%;height:min(55vh,480px);min-height:260px;margin:10px 0;padding:6px;box-sizing:border-box;border-radius:14px;background:var(--ui-raised);border:1px solid var(--ui-line);overflow:hidden;cursor:zoom-in}#erisRoomWallpaperModal .wallpaper-preview img{display:block;width:100%;height:100%;object-fit:contain}#erisRoomWallpaperZoom{position:fixed;inset:0;z-index:12001;display:grid;place-items:center;padding:12px;background:color-mix(in srgb, var(--ui-panel) 96%, transparent)}#erisRoomWallpaperZoom img{display:block;width:100%;height:100%;object-fit:contain}#erisRoomWallpaperZoom button{position:absolute;top:max(16px,env(safe-area-inset-top));right:16px;z-index:1;width:44px;height:44px;border:1px solid var(--ui-line);border-radius:50%;background:var(--ui-raised);color:var(--ui-ink);font-size:24px}#erisRoomWallpaperModal [data-wallpaper-toggle][hidden]{display:none}#erisRoomWallpaperModal .wallpaper-thumbnails{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;max-height:210px;overflow:auto}#erisRoomWallpaperModal .wallpaper-thumb{position:relative;min-height:96px;padding:0;border:1px solid var(--ui-line);border-radius:11px;background:var(--ui-panel);color:var(--ui-ink);overflow:hidden}#erisRoomWallpaperModal .wallpaper-thumb[aria-pressed=true]{border:2px solid var(--ui-line)}#erisRoomWallpaperModal .wallpaper-thumb img{width:100%;height:96px;object-fit:cover}#erisRoomWallpaperModal .wallpaper-thumb.locked img{opacity:.1}#erisRoomWallpaperModal .wallpaper-lock{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;font-weight:800}#erisRoomWallpaperModal .wallpaper-lock[data-price]{inset:auto 0 0;background:color-mix(in srgb, var(--ui-panel) 80%, transparent);padding:5px;font-size:11px}#erisRoomWallpaperModal .wallpaper-lock img{width:12px;height:12px;object-fit:contain;opacity:1;vertical-align:middle}</style><section style=\"width:min(560px,100%);max-height:94dvh;overflow:auto;border:1px solid var(--ui-line);border-radius:22px;background:var(--ui-panel);padding:16px;box-sizing:border-box\"><header style=\"display:flex;justify-content:space-between;align-items:center\"><div><b data-l10n=\"🌌 Oda duvar kâğıdı\">🌌 Oda duvar kâğıdı</b><small style=\"display:block;color:var(--ui-ink);margin-top:4px\">Standart ücretsiz · VIP tasarımları seviyene göre açılır</small></div><button data-close class=\"close\" aria-label=\"Kapat\" data-l10n-aria-label=\"Kapat\">×</button></header><div data-current style=\"margin:12px 0;color:var(--ui-ink);font-size:12px\"></div><div data-thumbnails role=\"group\" aria-label=\"Duvar kâğıdı seçimi\" data-l10n-aria-label=\"Duvar kâğıdı seçimi\" class=\"wallpaper-thumbnails\"></div><button type=\"button\" data-preview class=\"wallpaper-preview\" aria-label=\"Seçili duvar kâğıdını tam ekran görüntüle\" data-l10n-aria-label=\"Seçili duvar kâğıdını tam ekran görüntüle\"><img data-preview-image alt=\"Seçili oda duvar kâğıdı tam boy önizleme\"></button><div data-owned-note style=\"font-size:11px;color:var(--ui-ink);margin:4px 0 10px\"></div><button type=\"button\" data-wallpaper-toggle hidden style=\"width:100%;height:42px;margin:0 0 10px;border:1px solid var(--ui-line);border-radius:12px;background:color-mix(in srgb, var(--ui-panel) 4%, transparent);color:var(--ui-ink);font-weight:700\"></button><div style=\"font-size:12px;color:var(--ui-ink);margin-bottom:7px\" data-l10n=\"Satın alma süresi\">Satın alma süresi</div><div data-days style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:7px\"></div><button data-buy class=\"primary\" style=\"width:100%;height:46px;margin-top:10px\">Satın al ve uygula</button><div data-error style=\"color:var(--ui-danger);font-size:12px;margin-top:8px\"></div></section>";
    document.body.append(modal);window.LidyaI18n?.apply(modal);
    wallText(modal.querySelector('header small'),'Standart ücretsiz · VIP tasarımları seviyene göre açılır');
    wallText(modal.querySelector('[data-buy]'),'Satın al ve uygula');
    modal.querySelector('[data-close]').onclick=()=>modal.remove();
    modal.onclick=e=>{if(e.target===modal)modal.remove()};
    try{
      const data=await api('/rooms/'+encodeURIComponent(roomId)+'/wallpaper');
      const thumbs=modal.querySelector('[data-thumbnails]');
      let selectedKey=null;
      const select={get value(){return selectedKey},set value(value){selectedKey=value;drawThumbs()}};
      const preview=modal.querySelector('[data-preview-image]');
      const priceMap=data.prices||{1:1,7:5,30:18};
      const assetUrl=key=>window.ErisChatCosmetics?.assetUrl?.(key)||key;
      let ownedKey=data.asset_key||null;
      const leased=key=>data.rentals?.[key]&&new Date(data.rentals[key]).getTime()>Date.now();
      let isApplied=!!data.applied;
      let days=1;
      const items=data.items||[];
      selectedKey=ownedKey||items[0]?.key||null;
      function drawThumbs(){thumbs.replaceChildren();items.forEach(item=>{
        const owned=item.free || item.unlocked || item.key===ownedKey || leased(item.key) || (item.tier==='vip'&&Number(data.owner_vip_level||0)>=Number(item.vip_level));
        const button=document.createElement('button');button.type='button';button.className='wallpaper-thumb'+(!owned&&item.tier==='vip'?' locked':'');button.setAttribute('aria-pressed',String(item.key===selectedKey));wallText(button,'{0} · {1}',[item.name||item.key,()=>wallTr(owned?'kullanılabilir':item.tier==='vip'?'kilitli':'kiralanabilir')],'aria-label');
        const image=document.createElement('img');image.src=assetUrl(item.asset);image.alt=item.name||item.key;image.loading='lazy';image.decoding='async';button.append(image);
        if(!owned){const label=document.createElement('span');label.className='wallpaper-lock';const price=item.tier==='vip'?'VIP '+item.vip_level:Number(item.price||0).toLocaleString('tr-TR')+' <img src="./lidya-coin.png" alt="Lidya">';if(item.tier!=='vip')label.dataset.price='true';label.innerHTML=(item.tier==='vip'?'🔒':'')+'<small>'+price+'</small>';button.append(label)}
        button.onclick=()=>{selectedKey=item.key;drawThumbs();draw()};thumbs.append(button)})}
      drawThumbs();
      const toggle=modal.querySelector('[data-wallpaper-toggle]');
      const draw=()=>{
        const item=(data.items||[]).find(x=>x.key===select.value);
        preview.src=item?assetUrl(item.asset):'';
        wallText(preview,item?'{0} · tam boy önizleme':'Duvar kâğıdı önizlemesi',item?[item.name||item.key]:[],'alt');
        const canApply=(!!ownedKey&&select.value===ownedKey)||leased(select.value);
        toggle.hidden=!canApply;
        wallText(toggle,isApplied&&select.value===ownedKey?'LidyaChat standart duvar kâğıdına dön':'Duvar kâğıdımı uygula');
        const relationshipReward=item?.tier==='relationship';const vipReward=item?.tier==='vip'||relationshipReward||item?.free;
        wallText(modal.querySelector('header small'),relationshipReward?'İlişki seviyesinde kazanılan duvar kağıdı':item?.free?'Ücretsiz cinsiyete özel standart tema':vipReward?'VIP seviyesine bağlı ücretsiz ödül':'Standart temalar süreli kullanım için satılır');
        const note=modal.querySelector('[data-owned-note]');
        if(relationshipReward)wallText(note,'Aktif ilişkiniz boyunca ücretsiz kullanabilirsiniz.');
        else if(item?.free)wallText(note,'Herkese açık ücretsiz standart görünüm.');
        else if(vipReward)wallText(note,'VIP {0} seviyesine ulaştığında ücretsiz uygulanır.',[item.vip_level]);
        else if((ownedKey===select.value&&data.paid_until)||leased(select.value))wallText(note,'Satın alınan tema {0} tarihine kadar tekrar uygulanabilir.',[wallDate(data.rentals?.[select.value]||data.paid_until)]);
        else wallText(note,'Bu temayı 1, 7 veya 30 günlüğüne kiralayabilirsin.');
        modal.querySelector('[data-days]').previousElementSibling.style.display=vipReward?'none':'';
        modal.querySelector('[data-days]').style.display=vipReward?'none':'grid';
        modal.querySelector('[data-days]')?.querySelectorAll('button').forEach((b,i)=>wallText(b,'{0} gün · {1} Lidya',[[1,7,30][i],wallNumber(Number(item?.price||0)*Number(priceMap[[1,7,30][i]]))]));
        wallText(modal.querySelector('[data-buy]'),relationshipReward?'İlişki ödülünü uygula':item?.free?'Standart temayı ücretsiz uygula':vipReward?'VIP ödülünü ücretsiz uygula':ownedKey&&select.value===ownedKey?'Süreyi uzat ve uygula':'Satın al ve uygula');
      };
      draw();
      modal.querySelector('[data-preview]').onclick=()=>{
        if(!preview.src)return;
        const zoom=document.createElement('div');zoom.id='erisRoomWallpaperZoom';
        zoom.innerHTML='<button type="button" aria-label="Önizlemeyi kapat">×</button><img alt="Tam ekran oda duvar kâğıdı">';
        zoom.querySelector('img').src=preview.src;zoom.querySelector('button').onclick=()=>zoom.remove();zoom.onclick=e=>{if(e.target===zoom)zoom.remove()};document.body.append(zoom);wallText(zoom.querySelector('button'),'Önizlemeyi kapat',[],'aria-label');wallText(zoom.querySelector('button'),'Önizlemeyi kapat',[],'title');wallText(zoom.querySelector('img'),'Tam ekran oda duvar kâğıdı',[],'alt');
      };
      const current=modal.querySelector('[data-current]');
      if(ownedKey)wallText(current,data.paid_until?'Seçili tema: {0} · {1} tarihine kadar':'Seçili tema: {0}',[()=>items.find(x=>x.key===ownedKey)?.name||wallTr('Oda teması'),wallDate(data.paid_until)]);else wallText(current,'LidyaChat standart duvar kâğıdı etkin.');
      const dayBox=modal.querySelector('[data-days]');
      [1,7,30].forEach(d=>{const b=document.createElement('button');b.type='button';wallText(b,'{0} gün · {1} Lidya',[d,wallNumber(Number((data.items||[]).find(x=>x.key===select.value)?.price||0)*Number(priceMap[d]))]);b.style.cssText="padding:11px 5px;border:1px solid var(--ui-line);border-radius:10px;background:color-mix(in srgb, var(--ui-panel) 3%, transparent);color:var(--ui-ink);font-size:11px";b.onclick=()=>{days=d;dayBox.querySelectorAll('button').forEach(x=>x.style.borderColor="var(--ui-line)");b.style.borderColor="var(--ui-gold)"};if(d===1)b.style.borderColor="var(--ui-gold)";dayBox.append(b)});
      toggle.onclick=async()=>{
        toggle.disabled=true;
        try{
          if(isApplied&&select.value===ownedKey){await window.ErisRoom.resetWallpaper(roomId);isApplied=false;window.__erisActiveRoomWallpaper=data.default_asset;room.wallpaper_asset=null;room.wallpaper_asset_path=data.default_asset;room.wallpaper_applied=false;window.toast?.(wallTr('LidyaChat standart duvar kâğıdı etkinleştirildi.'))}
          else{const result=await api('/rooms/'+encodeURIComponent(roomId)+'/wallpaper/apply',{method:'POST',body:leased(select.value)?JSON.stringify({asset_key:select.value}):undefined});isApplied=true;ownedKey=result.asset_key;data.paid_until=result.paid_until;window.__erisActiveRoomWallpaper=result.asset_path;room.wallpaper_asset=result.asset_key;room.wallpaper_asset_path=result.asset_path;room.wallpaper_applied=true;window.toast?.(wallTr('Duvar kâğıdı yeniden uygulandı.'))}
          draw();window.dispatchEvent(new Event('erischat:cosmetics-updated'));
        }catch(e){wallText(modal.querySelector('[data-error]'),e.message||'Oda teması değiştirilemedi.')}
        finally{toggle.disabled=false}
      };
      modal.querySelector('[data-buy]').disabled=!data.is_owner;
      modal.querySelector('[data-buy]').onclick=async()=>{
        const buy=modal.querySelector('[data-buy]');buy.disabled=true;
        const status=modal.querySelector('[data-error]');wallText(status,'');
        try{
          const result=await api('/rooms/'+encodeURIComponent(roomId)+'/wallpaper',{method:'POST',body:JSON.stringify({asset_key:select.value,days})});
          window.__erisActiveRoomWallpaper=result.asset_path;room.wallpaper_asset=result.asset_key;room.wallpaper_asset_path=result.asset_path;room.wallpaper_applied=true;
          window.dispatchEvent(new Event('erischat:cosmetics-updated'));window.toast?.(result.spent?wallFormat('Oda duvar kâğıdı {0} gün için satın alındı ve uygulandı.',[days]):wallTr('VIP oda duvar kâğıdı uygulandı.'));modal.remove();
        }catch(e){wallText(status,e.message||'Satın alma başarısız.')}finally{if(buy.isConnected)buy.disabled=!data.is_owner}
      };
    }catch(e){wallText(modal.querySelector('[data-error]'),e.message||'Duvar kâğıtları alınamadı.')}
  }
  function close(){
    document.getElementById('erisRoomWallpaperZoom')?.remove();
    document.getElementById('erisRoomWallpaperModal')?.remove();
  }
  window.ErisChatRoomWallpaper={open,close};
})();
