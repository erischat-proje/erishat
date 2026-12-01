const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
async function setup(){
 const dom=new JSDOM('<section id="shop"></section>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,calls=[];let failure=null;
 const items=Array.from({length:20},(_,i)=>({type:'avatar',gender:'female',name:'Tasarım '+i,asset_key:'avatar-'+i,price:100}));
 items.push({type:'frame',gender:'female',name:'Koleksiyonum',asset_key:'frame-1',price:100},{type:'avatar',gender:'male',name:'Erkek örneği',asset_key:'male-1',price:100});
 w.ErisPlatform={api:async(path,opt)=>{calls.push([path,opt]);if(failure)throw failure;switch(path){case '/cosmetics':return {items};case '/me/cosmetics':return [];case '/me':return {gender:'female',lidya:10000};case '/wallpapers':return [];case '/me/vip/benefits/coupon':return {};default:throw Error('unexpected '+path)}}};
 w.ErisChatCosmetics={assetUrl:key=>'/'+key};
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');await tick();w.eval(read('shop-expansion-live.js'));await tick();
 return {w,d,calls,fail:e=>failure=e,close:()=>dom.window.close()};
}
test('AZ/TR shop navigation preserves query, selected category, pagination, raw catalog and balance',async()=>{
 const h=await setup(),{w,d,calls}=h,q=s=>d.querySelector(s);try{
 assert.equal(q('.shop-hero h1').textContent,w.LidyaI18n.t('Lidya mağazası'));assert.equal(q('.shop-kicker').textContent,'SARDİS KOLLEKSİYASI');assert.equal(q('[data-gender="female"]').textContent,'Qadın kolleksiyası');assert.equal(q('[data-kind="frame"]').textContent,'Çərçivə');assert.equal(q('.shop-count').textContent,'20 dizayn · 1 / 2');assert.equal(q('.shop-tools input').placeholder,'Dizayn axtar…');
 q('.shop-pages button:last-child').click();assert.equal(q('.shop-count').textContent,'20 dizayn · 2 / 2');const card=q('.liveShopCard'),balance=q('[data-balance]').textContent,before=calls.length;
 w.LidyaI18n.setLanguage('tr');assert.equal(q('.shop-count').textContent,'20 tasarım · 2 / 2');assert.equal(q('.liveShopCard'),card);assert.equal(q('[data-balance]').textContent,balance);assert.equal(calls.length,before);
 w.LidyaI18n.setLanguage('az');q('[data-categories] [data-kind="frame"]').click();assert.equal(q('.liveShopName').textContent,'Koleksiyonum');const input=q('.shop-tools input');input.value='Koleksiyonum';input.dispatchEvent(new w.Event('input'));assert.equal(q('.shop-count').textContent,'1 dizayn · 1 / 1');w.LidyaI18n.setLanguage('tr');assert.equal(input.value,'Koleksiyonum');assert.equal(q('[data-categories] [data-kind="frame"]').getAttribute('aria-pressed'),'true');assert.equal(q('.liveShopName').textContent,'Koleksiyonum');assert.ok(calls.every(([,opt])=>!opt));
 }finally{h.close()}
});
test('shop empty and retry labels update without translating server errors or making purchases',async()=>{
 const h=await setup(),{w,d,calls}=h,q=s=>d.querySelector(s);try{
 const input=q('.shop-tools input');input.value='no match';input.dispatchEvent(new w.Event('input'));await tick();assert.equal(q('.shop-empty').textContent,'Bu seçimdə məhsul tapılmadı. Kateqoriyanı və ya axtarışı dəyiş.');w.LidyaI18n.setLanguage('tr');assert.equal(q('.shop-empty').textContent,'Bu seçimde ürün bulunamadı. Kategori veya aramayı değiştir.');h.fail(new Error('Mağaza yüklenemedi.'));await w.ErisChatLiveShop.render();w.LidyaI18n.setLanguage('az');assert.equal(q('.shop-note').textContent,'Mağaza yüklenemedi.');assert.equal(q('#shop > button').textContent,w.LidyaI18n.t('Tekrar dene'));h.fail(null);q('#shop > button').click();await tick();assert.equal(q('.shop-tools input').value,'no match');assert.ok(calls.every(([,opt])=>!opt));
 }finally{h.close()}
});
