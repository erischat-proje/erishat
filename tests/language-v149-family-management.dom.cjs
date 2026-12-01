const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(role,count){
 const dom=new JSDOM('<div id="shell"><div class="eh-family-hero"></div><div class="eh-family-actions"><button data-action="leave">Aileden ayrıl</button><button data-action="close">Aileyi kapat</button></div><div data-family-panel></div></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,shell=w.document.querySelector('#shell'),calls=[];let session='token',handler=async()=>({});const f={id:'f1',name:'Aileyi kapat',level:1,member_count:count,capacity:30,balance:0};
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{calls.push({path,...opt});if(path.includes('/feed?'))return {items:[],has_more:false};if(path==='/families/f1'&&!opt.method)return f;return handler(path,opt)}};
 w.ErisSocialFeed={renderFamilyRows:async()=>{},release:()=>{}};w.toast=()=>{};w.localStorage.setItem('eris_family_id','f1');
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('family-v2.js'));
 await w.ErisFamilyV2.enhance(shell,f,[],role,w.ErisPlatform.api,async()=>{});await tick();
 return {w,shell,calls,handler:f=>handler=f,session:t=>session=t,close:()=>{shell.querySelector('[data-family-feed]')?._familyDispose?.();dom.window.close()}};
}
test('AZ/TR owner leave guard and name confirmation preserve raw family name and DELETE contract',async()=>{
 const h=await setup('owner',3),{w,shell}=h;try{
 shell.querySelector('[data-action=leave]').click();await tick();let mask=shell.querySelector('.ef4-critical-mask');assert.ok(mask);assert.equal(mask.querySelector('form'),null);assert.match(mask.textContent,/Ailədən ayrılmadan əvvəl/);mask.querySelector('.ef3-donate-button').click();assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);
 shell.querySelector('[data-action=close]').click();await tick();mask=shell.querySelector('.ef4-critical-mask');const input=mask.querySelector('input'),submit=mask.querySelector('[type=submit]');assert.ok(input);assert.equal(submit.disabled,true);assert.equal(mask.querySelector('.ef4-critical-warning h3').textContent,'Aileyi kapat');input.value='Ailəni bağla';input.dispatchEvent(new w.Event('input'));assert.equal(submit.disabled,true);input.value='Aileyi kapat';input.dispatchEvent(new w.Event('input'));assert.equal(submit.disabled,false);
 const n=h.calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(input.value,'Aileyi kapat');assert.equal(submit.disabled,false);assert.equal(h.calls.length,n);w.LidyaI18n.setLanguage('az');assert.equal(submit.textContent,w.LidyaI18n.t('Aileyi kapat'));
 let resolve;h.handler(()=>new Promise(r=>resolve=r));const form=mask.querySelector('form');form.dispatchEvent(new w.Event('submit',{cancelable:true}));form.dispatchEvent(new w.Event('submit',{cancelable:true}));assert.equal(h.calls.filter(c=>c.method==='DELETE').length,1);assert.equal(h.calls.at(-1).path,'/families/f1');assert.equal(submit.textContent,w.LidyaI18n.t('İşleniyor…'));resolve({});await tick();assert.equal(w.localStorage.getItem('eris_family_id'),null);assert.match(mask.textContent,/Ailə bağlandı/);
 }finally{h.close()}
});
test('AZ member cannot close, cancellation and expired session do not send mutations; solo owner leave uses leave endpoint',async()=>{
 const h=await setup('member',2);try{h.shell.querySelector('[data-action=close]').click();assert.equal(h.shell.querySelector('.ef4-critical-mask'),null);h.shell.querySelector('[data-action=leave]').click();await tick();let mask=h.shell.querySelector('.ef4-critical-mask');assert.equal(mask.querySelector('input'),null);mask.querySelector('.ef3-donate-controls button').click();assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);h.shell.querySelector('[data-action=leave]').click();await tick();mask=h.shell.querySelector('.ef4-critical-mask');h.session('other');mask.querySelector('form').dispatchEvent(new h.w.Event('submit',{cancelable:true}));assert.equal(h.calls.filter(c=>c.method==='DELETE').length,0);}finally{h.close()}
 const owner=await setup('owner',1);try{owner.shell.querySelector('[data-action=leave]').click();await tick();const mask=owner.shell.querySelector('.ef4-critical-mask'),input=mask.querySelector('input');assert.ok(input);input.value='Aileyi kapat';input.dispatchEvent(new owner.w.Event('input'));mask.querySelector('form').dispatchEvent(new owner.w.Event('submit',{cancelable:true}));await tick();assert.equal(owner.calls.filter(c=>c.method==='DELETE').length,1);assert.equal(owner.calls.at(-1).path,'/families/f1/leave');}finally{owner.close()}
});
