const {JSDOM}=require('jsdom');const fs=require('fs');const assert=require('node:assert/strict');
(async()=>{
const dom=new JSDOM('<html><body></body></html>',{url:'https://lidya.test',runScripts:'outside-only'});const w=dom.window,d=w.document,calls=[],toasts=[];
const data={is_owner:true,owner_vip_level:2,prices:{1:1,7:5,30:18},items:[{key:'free',name:'Standart',asset:'./free.png',free:true,price:0},{key:'rent',name:'Türkçe Tema',asset:'./rent.png',tier:'standard',price:100},{key:'vip',name:'VIP Tema',asset:'./vip.png',tier:'vip',vip_level:5},{key:'relationship',name:'Çift Teması',asset:'./couple.png',tier:'relationship'}]};const room={id:'room-1'};
w.toast=v=>toasts.push(v);w.ErisPlatform={async api(path,opt={}){calls.push([path,opt.method||'GET',opt.body?JSON.parse(opt.body):null]);return opt.method==='POST'?{asset_key:'rent',asset_path:'./rent.png',spent:500}:JSON.parse(JSON.stringify(data))}};
try{
for(const name of ['lidya-i18n.js','room-wallpaper-live.js'])w.eval(fs.readFileSync('frontend/'+name,'utf8'));
const tr=k=>w.LidyaI18n.t(k),lang=v=>w.LidyaI18n.setLanguage(v),q=s=>d.querySelector('#erisRoomWallpaperModal '+s),thumb=i=>d.querySelectorAll('.wallpaper-thumb')[i];
lang('az');await w.ErisChatRoomWallpaper.open('room-1',room);
assert.equal(q('header b').textContent,'🌌 Otağın divar kağızı');assert.equal(q('[data-buy]').textContent,tr('Standart temayı ücretsiz uygula'));assert.equal(q('[data-days]').style.display,'none');
thumb(1).click();const duration=q('[data-days]').querySelectorAll('button')[1];assert.equal(duration.textContent,'7 gün · 500 Lidya');duration.click();const selected=thumb(1),before=calls.length;
lang('tr');assert.equal(q('[data-buy]').textContent,'Satın al ve uygula');assert.equal(selected.getAttribute('aria-pressed'),'true');assert.equal(selected.querySelector('img').alt,'Türkçe Tema');assert.equal(calls.length,before);
lang('az');assert.equal(q('[data-preview-image]').alt,'Türkçe Tema · tam ölçüdə ön baxış');q('[data-preview]').click();const zoom=d.getElementById('erisRoomWallpaperZoom');assert(zoom);assert.equal(zoom.querySelector('button').getAttribute('aria-label'),tr('Önizlemeyi kapat'));lang('tr');assert.equal(zoom.querySelector('button').getAttribute('aria-label'),'Önizlemeyi kapat');zoom.querySelector('button').click();assert.equal(calls.length,before);
lang('az');await q('[data-buy]').onclick();assert.deepEqual(calls.at(-1),['/rooms/room-1/wallpaper','POST',{asset_key:'rent',days:7}]);assert.equal(room.wallpaper_asset,'rent');assert.equal(room.wallpaper_applied,true);assert.equal(toasts.at(-1),w.LidyaI18n.format('Oda duvar kâğıdı {0} gün için satın alındı ve uygulandı.',[7]));
console.log('PASS: Rental duration, price, preview and original purchase payload');
data.is_owner=false;await w.ErisChatRoomWallpaper.open('room-1',room);assert.equal(q('[data-buy]').disabled,true);thumb(2).click();assert(thumb(2).classList.contains('locked'));assert.equal(q('[data-owned-note]').textContent,w.LidyaI18n.format('VIP {0} seviyesine ulaştığında ücretsiz uygulanır.',[5]));assert.equal(q('[data-days]').style.display,'none');lang('tr');assert.equal(q('[data-buy]').disabled,true);assert(thumb(2).classList.contains('locked'));lang('az');thumb(3).click();assert.equal(q('[data-buy]').textContent,tr('İlişki ödülünü uygula'));assert.equal(q('[data-owned-note]').textContent,tr('Aktif ilişkiniz boyunca ücretsiz kullanabilirsiniz.'));assert.equal(q('[data-buy]').disabled,true);w.ErisChatRoomWallpaper.close();assert.equal(d.getElementById('erisRoomWallpaperModal'),null);
console.log('PASS: Owner restriction, VIP lock and relationship reward');
}finally{await Promise.resolve();dom.window.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
