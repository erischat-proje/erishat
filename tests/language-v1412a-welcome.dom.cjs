const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const {JSDOM}=require('jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
test('Welcome catalogue keeps selection and asset keys during AZ/TR switch',()=>{
 const dom=new JSDOM('<main></main>',{url:'https://lidyachat.com',runScripts:'outside-only'});const w=dom.window;try{
  w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('welcome-catalog-preview-v11.js'));
  const shell=w.LidyaWelcomeCatalogPreview.render(w.document.querySelector('main'));
  assert.equal(shell.getAttribute('aria-label'),w.LidyaI18n.t('Hoş geldin paket kataloğu'));
  const tabs=shell.querySelectorAll('.lwp-preview-tab');tabs[1].click();
  assert.equal(tabs[1].textContent,w.LidyaI18n.t('Kadın koleksiyonu'));assert.notEqual(tabs[1].textContent,'Kadın koleksiyonu');
  const card=shell.querySelector('.lwp-card');const img=card.querySelector('img');const src=img.getAttribute('src');const tier=card.dataset.tier;const price=card.querySelector('.lwp-price').textContent;
  assert.equal(shell.querySelectorAll('.lwp-card').length,3);
  w.LidyaI18n.setLanguage('tr');assert.equal(tabs[1].textContent,'Kadın koleksiyonu');assert.equal(tabs[1].getAttribute('aria-pressed'),'true');assert.equal(shell.querySelector('.lwp-card'),card);assert.equal(img.getAttribute('src'),src);assert.equal(card.dataset.tier,tier);assert.equal(card.querySelector('.lwp-price').textContent,price);
 }finally{w.close()}
});
test('Payment warning translations keep nonfinal payment warning',()=>{
 const dom=new JSDOM('',{url:'https://lidyachat.com',runScripts:'outside-only'});const w=dom.window;try{w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');for(const k of ['Ödeme durumu kontrol ediliyor. Tekrar ödeme yapmayın.','Ödeme kesinleşene kadar tekrar ödeme yapmayın.','Google Play mevcut satın alma listesinde paket bulunamadı. Bu sonuç ödeme iptalini kanıtlamaz.'])assert.notEqual(w.LidyaI18n.t(k),k);w.LidyaI18n.setLanguage('tr');assert.equal(w.LidyaI18n.t('Ödeme kesinleşene kadar tekrar ödeme yapmayın.'),'Ödeme kesinleşene kadar tekrar ödeme yapmayın.');}finally{w.close()}
});
