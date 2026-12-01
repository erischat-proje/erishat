const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(html,handler){
 const dom=new JSDOM(html,{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,calls=[],toasts=[];
 w.ErisPlatform={getAccessToken:()=> 'test-session',api:async(path,opt)=>{calls.push([path,opt]);return handler(path,opt)}};
 w.ErisChatCosmetics={assetUrl:key=>'/'+key,load:async()=>{}};w.ErisAuth={user:{gender:'female'}};
 w.ErisVisualLayout={bubble(){},popup(){},portraits(){}};w.toast=x=>toasts.push(x);
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');await tick();
 return {w,d,calls,toasts,q:x=>d.querySelector(x),close:()=>dom.window.close()};
}
const mutations=c=>c.filter(([,o])=>o?.method==='POST');
test('shop purchase cancellation and rental preserve asset, price and raw product name across AZ/TR',async()=>{
 const items=[{type:'avatar',name:'Koleksiyonum',asset_key:'avatar-x',price:100,gender:'female'},{type:'frame',name:'Ücretsiz',asset_key:'frame-x',gender:'female',price:200}];
 const h=await setup('<section id="shop"></section>',async(p,o)=>{if(o?.method==='POST')return {};switch(p){case '/cosmetics':return {items,rental_prices:{frame:{1:200,3:600,6:1200,12:2400}}};case '/me/cosmetics':return [];case '/me':return {lidya:1000,gender:'female'};case '/wallpapers':return [];case '/me/vip/benefits/coupon':return {percent:10};default:throw Error(p)}});
 const {w,d,q,calls}=h;try{
 w.eval(read('shop-expansion-live.js'));await tick();q('.liveShopAction').click();await tick();assert.equal(q('.shop-buy-confirm h2').textContent,'Koleksiyonum');assert.equal(q('[data-cancel]').textContent,w.LidyaI18n.t('Vazgeç'));w.LidyaI18n.setLanguage('tr');assert.equal(q('.shop-buy-confirm h2').textContent,'Koleksiyonum');q('[data-cancel]').click();await tick();assert.equal(mutations(calls).length,0);
 q('[data-kind="frame"]').click();w.LidyaI18n.setLanguage('az');assert.equal(q('.liveShopName').textContent,'Ücretsiz');q('.liveShopAction').click();await tick();const rent=q('.shop-rent-options button');assert(rent.textContent.includes('180'));assert(rent.textContent.includes('İcarəyə götür'));w.LidyaI18n.setLanguage('tr');assert(rent.textContent.includes('Kirala'));rent.click();await tick();const m=mutations(calls);assert.equal(m.length,1);assert.equal(m[0][0],'/me/cosmetics/rent');assert.deepEqual(JSON.parse(m[0][1].body),{cosmetic_type:'frame',asset_key:'frame-x',months:1,expected_price:180});
 }finally{h.close()}
});
test('bubble and profile previews translate sample content but preserve catalog name and layout',async()=>{
 const h=await setup('<main></main>',async()=>{throw Error('unexpected request')});const {w,q,calls}=h;try{
 w.eval(read('shop-expansion-live.js'));await tick();w.ErisChatLiveShop.preview({type:'bubble',name:'Koleksiyonum',asset_key:'bubble-x'});assert.equal(q('#shop800preview strong').textContent,'Koleksiyonum');assert(q('.shop800-bubble').textContent.startsWith('Salam!'));q('.shop800-preview-controls button:last-child').click();assert(q('.shop800-bubble').textContent.includes('söhbət balonu'));w.LidyaI18n.setLanguage('tr');assert(q('.shop800-bubble').textContent.startsWith('Merhaba!'));assert(q('.shop800-bubble').textContent.length>300);q('#shop800preview header button').click();assert.equal(q('#shop800preview'),null);
 w.LidyaI18n.setLanguage('az');w.ErisChatLiveShop.preview({type:'profile',name:'Görünüm',asset_key:'profile-x'});assert.equal(q('#shop800preview header strong').textContent,'Görünüm');q('.shop800-profile-action').click();assert(q('.shop800-profile-caption').textContent.includes('Düymə'));w.LidyaI18n.setLanguage('tr');assert.equal(q('.shop800-profile-caption').textContent,'Buton çalışıyor · Profil görünümü önizlemesi');assert.equal(calls.length,0);
 }finally{h.close()}
});
test('inventory retains active category, raw name, expired lock and canonical equip payload',async()=>{
 const items=[{type:'frame',name:'Koleksiyonum',asset:'frame-x',equip_key:'frame-x',source:'shop',equipped:false},{type:'frame',name:'Süresi doldu',asset:'old',equip_key:'old',source:'rental',expired:true,expires_at:'2020-01-01T00:00:00Z'}];
 const h=await setup('<div id="collection"></div>',async(p,o)=>{if(p==='/me/appearance-inventory')return {items};if(p==='/me/cosmetics/apply')return {};throw Error(p)});const {w,q,calls}=h;try{
 w.eval(read('appearance-inventory.js'));await w.ErisAppearanceInventory.render(q('#collection'),()=>true,'frame');assert.equal(q('.appearance-heading h3').textContent,w.LidyaI18n.t('Koleksiyonum'));assert.equal(q('.appearance-item b').textContent,'Koleksiyonum');const cards=[...h.d.querySelectorAll('.appearance-item')];assert.equal(cards[1].querySelector('[data-apply]').disabled,true);assert.equal(cards[1].querySelector('b').textContent,'Süresi doldu');const tab=q('[data-category="frame"]');w.LidyaI18n.setLanguage('tr');assert.equal(tab.getAttribute('aria-pressed'),'true');assert.equal(q('.appearance-item'),cards[0]);cards[0].querySelector('[data-apply]').click();await tick();assert.equal(mutations(calls).length,1);assert.deepEqual(JSON.parse(mutations(calls)[0][1].body),{cosmetic_type:'frame',asset_key:'frame-x'});
 }finally{h.close()}
});
test('title tasks preserve raw rewards, backend descriptions and claim endpoint',async()=>{
 const item={id:'task-1',metric:'days',reward:{name:'Görev',asset_key:'title-1'},description:'Ödül alınıyor…',complete:true,claimed:false,progress:1,target:1};const h=await setup('<div id="tasks"></div>',async(p,o)=>{if(p==='/me/appearance-tasks')return {items:[item]};if(p==='/me/appearance-tasks/task-1/claim')return {};throw Error(p)});const {w,q,calls}=h;try{
 w.eval(read('appearance-tasks.js'));await w.ErisAppearanceTasks.render(q('#tasks'));assert.equal(q('.appearance-task-title b').textContent,'Görev');assert.equal(q('.appearance-task p').textContent,'Ödül alınıyor…');assert.equal(q('.appearance-task button').textContent,w.LidyaI18n.t('Ünvanı al'));w.LidyaI18n.setLanguage('tr');assert.equal(q('.appearance-task button').textContent,'Ünvanı al');w.LidyaI18n.setLanguage('az');q('.appearance-task button').click();await tick();assert.equal(mutations(calls).length,1);assert.equal(mutations(calls)[0][0],'/me/appearance-tasks/task-1/claim');assert.equal(q('.appearance-task button').disabled,true);assert.equal(q('.appearance-task-title b').textContent,'Görev');
 }finally{h.close()}
});
test('gift announcement preserves raw identities and gift name on language change',async()=>{
 const h=await setup('<div id="realRoomChat"></div>',async()=>[]);const {w,q}=h;try{
 w.fetch=async()=>({ok:true});w.eval(read('gift-live.js'));const socket=new w.EventTarget();socket.__erisRoomId='room';socket.readyState=0;w.__erisRoomSocket=socket;w.connectRoomGiftSocket('room');socket.dispatchEvent(new w.MessageEvent('message',{data:JSON.stringify({type:'gift_announcement',gift_name:'Hediye',sender_name:'Koleksiyonum',recipient_name:'Alıcı',total_price:100,unit_price:100})}));const row=q('#realRoomChat > div');assert(row);assert(row.textContent.includes('hədiyyə etdi'));assert(row.textContent.includes('Koleksiyonum'));assert(row.textContent.includes('Alıcı'));assert(row.textContent.includes('Hediye'));w.LidyaI18n.setLanguage('tr');assert(row.textContent.includes('kişisine Hediye verdi'));assert.equal(q('#realRoomChat > div'),row);
 }finally{h.close()}
});
