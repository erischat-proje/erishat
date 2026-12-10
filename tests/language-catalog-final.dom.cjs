const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
const versions={"lidya-i18n.js":"language-v1412e-v1413a4-v1414final-v1415deep-followearn-v21-v2full-v21visual-v22final-v22audit-v22complete-catalogfinal-visualfinal-profile-v24-messages-v26-admin-v27-admob-v1552-discovery-v46-giftpayout-v21-social-safety-v212-camera-v111final-camera-v116c-camera-v119a-referral-v15","appearance-tasks.js":"tasks-center-20261024-v21visual-catalogfinal","appearance-inventory.js":"language-v1412e-v21visual-catalogfinal","shop-expansion-live.js":"language-v1412e-v21visual-catalogfinal-admob-v1552-admob-v151-shop-recovery-v21-shopgift-v175","dm-live.js":"language-v145-v2full-v22final-v22complete-catalogfinal-messages-v26","gift-live.js":"knight-banner-v1193-catalogfinal"};
function dom(fn){const d=new JSDOM('<body><p id="n"></p></body>',{url:'https://lidya.test/',runScripts:'outside-only'});try{d.window.eval(read('frontend/lidya-i18n.js'));return fn(d.window)}finally{d.window.close()}}
test('Catalog final: exact pair matching distinguishes legacy and current products',()=>dom(w=>{
 const i=w.LidyaI18n,asset='shop-expansion/avatar-female-01.png';
 const a='Sardis Aslanı · Portre 01 · Kadın',b='Yörünge · Buz · Kadın';
 for(const k of [a,b])assert.equal(i.catalogNameKey(asset,k),k);
 assert.equal(i.catalogNameKey(asset,'Kullanıcı <raw>'),null);
 assert.equal(i.catalogNameKey('https://evil.test/'+asset,a),null);
 assert.equal(i.catalogNameKey('shop-expansion/avatar-female-02.png',a),null);
 assert.equal(i.catalogNameKey('shop-lydia/avatar-female-01.webp',a),a);
 assert.equal(i.catalogNameKey('wallpaper_expansion_01','Sardis Aslanı · Bakır'),'Sardis Aslanı · Bakır');
 const n=w.document.getElementById('n');
 i.setLanguage('tr');i.bindText(n,'{0}',[()=>i.catalogText(a)]);assert.equal(n.textContent,a);
 i.setLanguage('az');assert.equal(n.textContent,'Sardis Aslanı · Portre 01 · Qadın');
 assert.equal(i.catalogText(b),'Orbit · Buz · Qadın');
 i.setLanguage('tr');assert.equal(n.textContent,a);
}));
test('Catalog final: 200 gifts use stable keys; mismatched gift and ring names remain raw',()=>dom(w=>{
 const i=w.LidyaI18n,rows=JSON.parse(read('backend/app/gift_catalog.json'));
 assert.equal(rows.length,200);i.setLanguage('az');
 for(const r of rows){assert.equal(i.giftNameKey(r.gift_key,r.name),r.name);assert.equal(typeof i.catalogText(r.name),'string');assert(i.catalogText(r.name).length);}
 assert.equal(i.giftNameKey('1','Kil Çanak'),null);
 assert.equal(i.giftNameKey('01','Zeytin Dalı'),null);
 assert.equal(i.giftNameKey('gold-1','Zeytin Dalı'),null);
 assert.equal(i.catalogText('Zeytin Dalı'),'Zeytun Budağı');
 i.setLanguage('tr');assert.equal(i.catalogText('Zeytin Dalı'),'Zeytin Dalı');
}));
test('Catalog final: exact cache versions and canonical purchase/send paths',()=>{
 const html=read('frontend/erischat-main.html');
 for(const [n,v] of Object.entries(versions))assert(html.includes('src="./'+n+'?v='+v+'"'),n);
 assert(read('frontend/dm-live.js').includes('api().sendMessageGift(conversation,g.gift_key,count)'));
 assert(read('frontend/appearance-inventory.js').includes('cosmetic_type:item.type,asset_key:item.equip_key'));
});
