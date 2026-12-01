const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(handler){
 const dom=new JSDOM('<div id="shell"><div class="eh-family-hero"></div><div class="eh-family-actions"></div><div data-family-panel></div></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,shell=w.document.querySelector('#shell'),calls=[],composes=[];let token='session-one';
 w.ErisPlatform={getAccessToken:()=>token,api:async(path,opt)=>{calls.push(path);return handler(path,opt)}};
 w.ErisSocialFeed={release:()=>{},renderFamilyRows:async(container,rows,append)=>{if(!append)container.replaceChildren();for(const post of rows){const article=w.document.createElement('article');article.dataset.id=post.id;article.textContent=post.caption;container.append(article)}},compose:(...args)=>composes.push(args)};
 w.localStorage.setItem('eris_family_id','family-1');
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('family-v2.js'));
 await w.ErisFamilyV2.enhance(shell,{id:'family-1',name:'Aile',level:1,member_count:2,capacity:30,balance:0},[],'member',w.ErisPlatform.api,async()=>{});await tick();
 return {w,shell,calls,composes,logout:()=>{token='session-two';w.dispatchEvent(new w.Event('erischat:auth-state'))},close:()=>{shell.querySelector('[data-family-feed]')?._familyDispose?.();dom.window.close()}};
}
test('family feed AZ/TR retains cards, cursor, raw captions, retry and family composer scope',async()=>{
 let n=0;const h=await setup(async path=>{assert.ok(path.startsWith('/families/family-1/feed?'));n++;if(n===1)return {items:[{id:1,caption:'Aile gönderileri'}],next_cursor:'cursor +1',has_more:true};if(n===2)throw Error('offline');if(n===3)return {items:[{id:1,caption:'duplicate'},{id:2,caption:'Tekrar dene'}],has_more:false};return {items:[],has_more:false}});
 const {w,shell,calls,composes}=h,q=s=>shell.querySelector(s);try{
 assert.equal(q('.ef4-feed-header h3').textContent,'Ailə paylaşımları');assert.equal(q('[data-family-refresh]').getAttribute('aria-label'),w.LidyaI18n.t('Akışı yenile'));const article=q('[data-family-feed] article');assert.equal(article.textContent,'Aile gönderileri');
 const before=calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(q('.ef4-feed-header h3').textContent,'Aile gönderileri');assert.equal(q('[data-family-feed] article'),article);w.LidyaI18n.setLanguage('az');assert.equal(calls.length,before);
 q('[data-family-more]').click();await tick();assert.equal(q('[data-family-more]').textContent,w.LidyaI18n.t('Tekrar dene'));assert.equal(q('[data-family-feed] article'),article);assert.equal(new URL(calls.at(-1),'https://lidya.test').searchParams.get('cursor'),'cursor +1');
 q('[data-family-more]').click();await tick();assert.equal(shell.querySelectorAll('[data-family-feed] article').length,2);assert.equal(q('[data-family-feed] article:last-child').textContent,'Tekrar dene');assert.equal(q('[data-family-more]').hidden,true);
 q('[data-family-compose]').click();assert.equal(composes.length,1);assert.equal(composes[0][3],'family-1');await composes[0][2]();await tick();assert.equal(q('[data-family-feed]').textContent,'Hələ ailə paylaşımı yoxdur.');w.LidyaI18n.setLanguage('tr');assert.equal(q('[data-family-feed]').textContent,'Henüz aile gönderisi bulunmuyor.');
 }finally{h.close()}
});
test('family feed loading and stale session do not expose old private rows',async()=>{
 let resolve;const h=await setup(()=>new Promise(r=>{resolve=r}));const {w,shell}=h;try{
 assert.equal(shell.querySelector('[data-family-feed]').textContent,'Ailə paylaşımları yüklənir…');w.LidyaI18n.setLanguage('tr');assert.equal(shell.querySelector('[data-family-feed]').textContent,'Aile gönderileri yükleniyor…');const compose=shell.querySelector('[data-family-compose]');h.logout();compose.click();assert.equal(h.composes.length,0);resolve({items:[{id:1,caption:'private previous account'}],has_more:false});await tick();assert.ok(!shell.textContent.includes('private previous account'));assert.equal(shell.querySelector('article'),null);assert.equal(shell.textContent,'Aile bilgileri için yeniden giriş yap.');
 }finally{h.close()}
});
