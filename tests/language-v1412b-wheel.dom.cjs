const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
function setup(){
 const dom=new JSDOM('<main></main>',{url:'https://lidyachat.com',runScripts:'outside-only'});
 const w=dom.window;
 w.ErisPlatform={getAccessToken:()=> 'test-account'};
 w.eval(read('lidya-i18n.js'));
 w.LidyaI18n.setLanguage('az');
 // Expose existing private functions only in this isolated test evaluation.
 const source=read('welcome-wheel-live.js');
 const end='window.LidyaWelcomeWheel={mount,open,admin};})();';
 assert(source.includes(end));
 w.eval(source.replace(end,'window.__wheelTest={W,wt,node,panel,button,paidSummary,paidLibraryNavigation,appendWheelControl,wheelSoundButton,createWheelSound};'+end));
 return {w,x:w.__wheelTest,main:w.document.querySelector('main'),close:()=>w.close()};
}
test('AZ/TR paid summary preserves raw server name, prices, progress and DOM identity',()=>{
 const h=setup();const {w,x,main}=h;
 try{
  const data={name:'Koleksiyon tamamlandı',owned_count:2,balance:8000,last_paid:2000,total_spent:3000,current_price:4000,next_price:8000,completed:false};
  const card=x.paidSummary(data);main.append(card);
  const progress=card.querySelector('progress');
  assert.equal(card.querySelector('h3').textContent,data.name);
  assert(card.textContent.includes(w.LidyaI18n.format('Çevirme ücreti: {0}',['4.000 Lidya'])));
  assert.notEqual(w.LidyaI18n.t('Çevirme ücreti: {0}'),'Çevirme ücreti: {0}');
  assert.equal(progress.value,2);
  w.LidyaI18n.setLanguage('tr');
  assert.equal(card.querySelector('progress'),progress);
  assert.equal(progress.value,2);
  assert(card.textContent.includes('Çevirme ücreti: 4.000 Lidya'));
  assert.equal(card.querySelector('h3').textContent,data.name);
 }finally{h.close()}
});
test('Language changes preserve selected tab, sound toggle and nested admin inputs',()=>{
 const h=setup();const {w,x,main}=h;
 try{
  const nav=x.paidLibraryNavigation('history');main.append(nav);
  const selected=nav.querySelector('[aria-current=page]');
  assert(selected.disabled);assert.equal(selected.textContent,w.LidyaI18n.t('Geçmişim'));
  const sound=x.wheelSoundButton(x.createWheelSound());main.append(sound);
  sound.click();assert.equal(sound.getAttribute('aria-pressed'),'true');
  const label=x.node('label',x.W('Yeni başlangıç ücretlerini onaylıyorum'));
  const input=w.document.createElement('input');input.type='checkbox';input.checked=true;
  x.appendWheelControl(label,input);main.append(label);
  w.LidyaI18n.setLanguage('tr');
  assert.equal(selected.textContent,'Geçmişim');assert(selected.disabled);
  assert.equal(sound.textContent,'Ses: Açık');assert.equal(sound.getAttribute('aria-pressed'),'true');
  assert.equal(label.querySelector('input'),input);assert(input.checked);
  w.LidyaI18n.setLanguage('az');
  assert.equal(label.querySelector('input'),input);assert(input.checked);
 }finally{h.close()}
});
test('Receipt warning and localized dialog retain raw values without stale binding',()=>{
 const h=setup();const {w,x,main}=h;
 try{
  const p=x.panel(x.W('Premium Koleksiyon Çarkı'));
  const root=p.body.parentElement;
  assert.equal(root.getAttribute('aria-label'),w.LidyaI18n.t('Premium Koleksiyon Çarkı'));
  const msg=x.node('p');p.body.append(msg);
  x.wt(msg,x.W('Kazanılan kalıcı ödül: {0} · Ödenen: {1}','Kapat','4.000 Lidya'));
  assert(msg.textContent.includes('Kapat'));assert(msg.textContent.includes('4.000 Lidya'));
  x.wt(msg,x.W('{0} · Bekleyen işlem korunuyor.','Kapat'));
  w.LidyaI18n.setLanguage('tr');assert.equal(msg.textContent,'Kapat · Bekleyen işlem korunuyor.');
  x.wt(msg,'Kapat');w.LidyaI18n.setLanguage('az');assert.equal(msg.textContent,'Kapat');
  assert.equal(root.getAttribute('aria-label'),w.LidyaI18n.t('Premium Koleksiyon Çarkı'));
  p.dismiss();assert(!root.isConnected);
 }finally{h.close()}
});
