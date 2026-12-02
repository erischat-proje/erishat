const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
function dom(){const d=new JSDOM('<body></body>',{url:'https://lidya.test/',runScripts:'outside-only'});d.window.eval(read('frontend/lidya-i18n.js'));return d;}
test('All 60 canonical ring names localize; mismatched IDs and raw data remain protected',()=>{
 const d=dom();try{const i=d.window.LidyaI18n;
 for(const [metal,tr,az] of [['copper','Bakır','Mis'],['silver','Gümüş','Gümüş'],['gold','Altın','Qızıl']])for(let n=1;n<=20;n++){
  const id=metal+'-'+n,name=tr+' Yüzük '+n;
  assert.equal(i.giftNameKey(id,name),name);i.setLanguage('az');assert.equal(i.catalogText(name),az+' Üzük '+n);i.setLanguage('tr');assert.equal(i.catalogText(name),name);
  assert.equal(i.giftNameKey(id,name+' <raw>'),null);assert.equal(i.giftNameKey(id, tr+' Yüzük '+(n+1)),null);
 }
 assert.equal(i.giftNameKey('gold-21','Altın Yüzük 21'),null);assert.equal(i.giftNameKey('gold-01','Altın Yüzük 1'),null);assert.equal(i.giftNameKey('gold-1','Bakır Yüzük 1'),null);
 assert.equal(i.giftNameKey('1','Zeytin Dalı'),'Zeytin Dalı');
 }finally{d.window.close()}
});
test('Room picker renders localized names, accessibility labels, search, summary and untouched send identity',async()=>{
 const d=dom();try{const w=d.window,i=w.LidyaI18n;const requests=[];
 w.ErisPlatform={getMe:async()=>({lidya:5000}),api:async(path,opts)=>{requests.push([path,opts]);if(path.endsWith('/members'))return [{user_id:'0001',nickname:'Altın Yüzük 1'}];return {items:[]};}};
 w.ErisRoomGift={catalog:async()=>[{id:1,gift_key:'1',name:'Zeytin Dalı',unit_price:1,image_url:'/gift.png'},{id:'gold-1',gift_key:'gold-1',name:'Altın Yüzük 1',unit_price:2800,image_url:'/ring.png'}]};
 w.eval(read('frontend/room-gift-ui-live.js'));i.setLanguage('az');w.openRoomGift('r1');await new Promise(r=>setTimeout(r,0));
 const p=w.document.getElementById('erischatGiftPanel');assert.equal(p.querySelector('.egp-name').textContent,'Zeytun Budağı');
 p.querySelector('[data-cat="rings"]').click();assert.equal(p.querySelector('.egp-name').textContent,'Qızıl Üzük 1');assert.equal(p.querySelector('.egp-gift img').alt,'Qızıl Üzük 1');assert(p.querySelector('[data-preview]').getAttribute('aria-label').includes('Qızıl Üzük 1'));
 p.querySelector('[data-gift="gold-1"]').click();assert(p.querySelector('[data-selected]').textContent.includes('Qızıl Üzük 1'));
 const search=p.querySelector('input[type=search]');search.value='Qızıl';search.dispatchEvent(new w.Event('input'));assert.equal(p.querySelector('.egp-name').textContent,'Qızıl Üzük 1');
 search.value='';search.dispatchEvent(new w.Event('input'));i.setLanguage('tr');assert.equal(p.querySelector('.egp-name').textContent,'Altın Yüzük 1');i.setLanguage('az');assert.equal(p.querySelector('.egp-name').textContent,'Qızıl Üzük 1');
 const recipient=p.querySelector('[data-rec="0001"]');assert.equal(recipient.textContent,'Altın Yüzük 1');recipient.click();p.querySelector('.egp-send').click();await new Promise(r=>setTimeout(r,0));
 const req=requests.find(([path,opts])=>path.endsWith('/gifts')&&opts?.method==='POST');assert(req);assert.deepEqual(JSON.parse(req[1].body),{target:'user',recipient_id:'0001',gift_key:'gold-1',quantity:1});
 }finally{d.window.close()}
});
