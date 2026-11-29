'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const test=require('node:test');
const s=fs.readFileSync('frontend/welcome-wheel-live.js','utf8');
const start=s.indexOf('function homeWheelVisibility('),end=s.indexOf('function setupHomeWheel(',start);
assert(start>=0&&end>start);
const gate=vm.runInNewContext(s.slice(start,end)+'\nhomeWheelVisibility');
for(const [mode,hidden] of [['paid',false],['legacy',false],['off',true]]){
 test('home visibility '+mode,async()=>{const b={hidden:true};await gate(b,()=> 'a',()=>Promise.resolve(mode))();assert.equal(b.hidden,hidden)});
}
test('signed out no request',async()=>{const b={hidden:false};await gate(b,()=>'',()=>{throw Error('unexpected')})();assert(b.hidden)});
test('API failure closes card',async()=>{const b={hidden:false};await gate(b,()=> 'a',()=>Promise.reject(Error('network')))();assert(b.hidden)});
test('account switch discards late response',async()=>{let a='a',done;const b={hidden:true};const refresh=gate(b,()=>a,()=>a==='a'?new Promise(r=>done=r):Promise.resolve('off'));const old=refresh();await Promise.resolve();a='b';await refresh();done('paid');await old;assert(b.hidden)});
test('logout hides immediately',async()=>{let a='a';const b={hidden:true};const refresh=gate(b,()=>a,()=>Promise.resolve('paid'));await refresh();assert(!b.hidden);a='';const next=refresh();assert(b.hidden);await next});
test('same account request deduplicated',async()=>{let n=0;const b={hidden:true};const refresh=gate(b,()=> 'a',()=>{n++;return Promise.resolve('paid')});await Promise.all([refresh(),refresh()]);assert.equal(n,1)});
test('home entry placed in social area and independent of packages',()=>{const html=fs.readFileSync('frontend/erischat-main.html','utf8');const old=fs.readFileSync('frontend/welcome-packages-live.js','utf8');assert(html.indexOf('id="lidyaHomeWheel"')>html.indexOf('data-home-privacy="1"'));assert(html.indexOf('id="lidyaHomeWheel"')<html.indexOf('>Anonim işlemler</div>'));assert(!old.includes('LidyaWelcomeWheel?.mount(body)'));assert(s.includes('if(!button.hidden&&token())open()'))});
test('both themes have separate media and hidden rule',()=>{const css=fs.readFileSync('frontend/lidya-home-premium-v411.css','utf8');for(const t of ['light','dark'])for(const k of ['wheel','gift']){const name=t+'-'+k+'.webp';const img=fs.readFileSync('frontend/assets/lidya-home-premium/'+name);assert.equal(img.toString('ascii',0,4),'RIFF');assert.equal(img.toString('ascii',8,12),'WEBP');assert(css.includes(name))}assert(css.includes('#lidyaHomeWheel[hidden]'));assert(css.includes('#lidyaWelcomePackages small'))});
