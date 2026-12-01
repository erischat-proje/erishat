const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=name=>fs.readFileSync('frontend/'+name,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
const extract=(s,a,b)=>{let i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)};
function setup(){
 const dom=new JSDOM('<div id="shell"></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,shell=d.querySelector('#shell');let session='session',handler=async()=>({});const calls=[],toasts=[];
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{calls.push({path,...opt});return handler(path,opt)}};w.toast=x=>toasts.push(x);
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');const s=read('feature-hub-live.js');
 w.eval(`(()=>{const api=(...args)=>window.ErisPlatform.api(...args);${extract(s,'  const btn=','  async function rooms(')}${extract(s,'  const familyDiscoverToken=','  async function family(panel){')}${extract(s,'  async function renderFamilyDiscover(','  async function discover(panel){')}window.testCreate=renderFamilyCreate;window.testDiscover=renderFamilyDiscover;})()`);
 return {dom,w,d,shell,calls,toasts,setHandler:f=>handler=f,session:x=>session=x};
}
test('AZ family creation preserves draft and request; duplicate and stale response protection',async()=>{
 const h=setup();const {w,shell}=h;try{
 let finish,refresh=0;h.setHandler(()=>new Promise(r=>finish=r));w.testCreate(shell,async()=>{refresh++});
 const form=shell.querySelector('form'),input=form.querySelector('input'),b=form.querySelector('button');assert.equal(input.placeholder,w.LidyaI18n.t('Aile adı'));assert.notEqual(b.textContent,'＋ Oluştur');input.value='Aile <özel>';
 const submit=()=>form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
 w.LidyaI18n.setLanguage('tr');assert.equal(input.value,'Aile <özel>');assert.equal(b.textContent,'＋ Oluştur');submit();submit();assert.equal(h.calls.length,1);assert.equal(h.calls[0].path,'/families');assert.equal(h.calls[0].method,'POST');assert.deepEqual(JSON.parse(h.calls[0].body),{name:'Aile <özel>'});
 w.LidyaI18n.setLanguage('az');assert.equal(shell.querySelector('#ehFamilyError').textContent,'Ailə yaradılır…');assert(b.disabled);finish({id:'f-new'});await tick();assert.equal(w.localStorage.getItem('eris_family_id'),'f-new');assert.equal(refresh,1);
 submit();h.session('new-session');finish({id:'stale'});await tick();assert.equal(w.localStorage.getItem('eris_family_id'),'f-new');assert.equal(refresh,1);
 }finally{h.dom.window.close()}
});
test('AZ family discover preserves member guard, raw names, application states and retry',async()=>{
 const h=setup();const {w,shell}=h;try{
 const rows=[{id:'f/1',name:'Aile keşfet',owner_name:'Kurucu',level:2,member_count:3,capacity:40,rank:4},{id:'f2',name:'Başvurun bekliyor',owner_name:'Ali',level:1,member_count:1,capacity:30,rank:5,application_status:'pending'},{id:'f3',name:'Reddet',owner_name:'Kullanıcı',level:1,member_count:1,capacity:30,rank:6,application_status:'rejected'}];
 let finish,fail=false;h.setHandler((p)=>p.includes('discover?')?rows:new Promise((resolve,reject)=>{finish=()=>fail?reject(Error('offline')):resolve({ok:true})}));
 await w.testDiscover(shell,true);assert.equal(h.calls.length,0);assert.equal(shell.querySelector('[data-family-discover]'),null);
 await w.testDiscover(shell,false);const cards=shell.querySelectorAll('article'),b=cards[0].querySelector('button');assert.equal(cards.length,3);assert.equal(cards[0].querySelector('b').textContent,'Aile keşfet');assert.equal(cards[0].querySelector('[data-family-discover-owner]').textContent,'Yaradıcı · Kurucu');assert.equal(cards[0].querySelector('[data-family-discover-meta]').textContent,'Səviyyə 2 · 3/40 üzv · #4 yer');assert(cards[1].querySelector('button').disabled);assert(!cards[2].querySelector('button').disabled);
 fail=true;b.click();b.click();assert.equal(h.calls.length,2);assert.equal(h.calls[1].path,'/families/f%2F1/applications');assert.deepEqual(JSON.parse(h.calls[1].body),{message:''});w.LidyaI18n.setLanguage('tr');assert.equal(b.textContent,'Başvuru gönderiliyor…');finish();await tick();assert.equal(b.textContent,'＋ Başvur');assert(!b.disabled);
 fail=false;b.click();w.LidyaI18n.setLanguage('az');finish();await tick();assert.equal(b.textContent,'Müraciətin göndərildi');assert(b.disabled);assert.equal(cards[0].querySelector('b').textContent,'Aile keşfet');assert.equal(h.calls.length,3);
 }finally{h.dom.window.close()}
});
