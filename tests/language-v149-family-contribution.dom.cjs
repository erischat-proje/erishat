const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(role,count){
 const dom=new JSDOM('<div id="shell"><div class="eh-family-hero"></div><div class="eh-family-actions"><button data-action="donate">Aileye destek</button></div><div data-family-panel></div></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,shell=w.document.querySelector('#shell'),calls=[];let session='token',handler=async()=>({});const f={id:'f1',name:'Aileyi kapat',level:1,member_count:count,capacity:30,balance:0};
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{calls.push({path,...opt});if(path==='/me')return {lidya:5000};if(path.includes('/feed?'))return {items:[],has_more:false};if(path==='/families/f1'&&!opt.method)return f;return handler(path,opt)}};
 w.ErisSocialFeed={renderFamilyRows:async()=>{},release:()=>{}};w.toast=()=>{};w.localStorage.setItem('eris_family_id','f1');
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('family-v2.js'));
 await w.ErisFamilyV2.enhance(shell,f,[],role,w.ErisPlatform.api,async()=>{});await tick();
 return {w,shell,calls,handler:f=>handler=f,session:t=>session=t,close:()=>{shell.querySelector('[data-family-feed]')?._familyDispose?.();dom.window.close()}};
}
test('AZ/TR contribution and level labels preserve amounts and limits; duplicate submit prevented',async()=>{
 const h=await setup('member',2),{w,shell}=h;try{
 const level=shell.querySelector('[data-ef2-page=levels]');assert.equal(level.querySelectorAll('.ef2-level').length,12);assert.equal(level.querySelector('.ef2-level b').textContent,w.LidyaI18n.format('Seviye {0}',[1]));
 shell.querySelector('[data-action=donate]').click();await tick();const mask=shell.querySelector('.ef3-donate-mask'),input=mask.querySelector('input'),approve=mask.querySelector('.ef3-approve');assert.ok(mask);assert.equal(input.max,'10000000');assert.equal(input.value,'1000');assert.equal(approve.disabled,false);
 input.value='6000';input.dispatchEvent(new w.Event('input'));assert.equal(approve.disabled,true);input.value='1.5';input.dispatchEvent(new w.Event('input'));assert.equal(approve.disabled,true);mask.querySelector('[data-amount="100"]').click();assert.equal(input.value,'100');assert.equal(approve.disabled,false);
 w.LidyaI18n.setLanguage('tr');assert.equal(approve.textContent,'Katkıyı onayla');assert.equal(input.value,'100');w.LidyaI18n.setLanguage('az');assert.equal(approve.textContent,w.LidyaI18n.t('Katkıyı onayla'));
 let resolve;h.handler((path)=>path.endsWith('/donate')?new Promise(r=>resolve=r):Promise.resolve({}));approve.click();approve.click();const calls=h.calls.filter(c=>c.method==='POST');assert.equal(calls.length,1);assert.equal(calls[0].path,'/families/f1/donate');assert.deepEqual(JSON.parse(calls[0].body),{amount:100});resolve({});await tick();assert.equal(shell.querySelector('.ef3-donate-mask'),null);
 }finally{h.close()}
});
test('uncertain donation stays disabled across language and input changes; stale session cannot submit',async()=>{
 const h=await setup('member',2),{w,shell}=h;try{
 h.handler(async()=>{throw Error('network uncertain')});shell.querySelector('[data-action=donate]').click();await tick();let mask=shell.querySelector('.ef3-donate-mask'),approve=mask.querySelector('.ef3-approve'),input=mask.querySelector('input');approve.click();await tick();assert.equal(approve.disabled,true);assert.equal(approve.textContent,w.LidyaI18n.t('Tekrar işlem yapmadan kontrol et'));w.LidyaI18n.setLanguage('tr');assert.equal(approve.textContent,'Tekrar işlem yapmadan kontrol et');input.value='100';input.dispatchEvent(new w.Event('input'));assert.equal(approve.disabled,true);approve.click();assert.equal(h.calls.filter(c=>c.method==='POST').length,1);mask.querySelector('.ef3-donate-controls button').click();shell.querySelector('[data-action=donate]').click();await tick();mask=shell.querySelector('.ef3-donate-mask');h.session('other');mask.querySelector('.ef3-approve').click();assert.equal(h.calls.filter(c=>c.method==='POST').length,1);
 }finally{h.close()}
});
