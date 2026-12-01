const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setImmediate(r))};
async function setup(){
 const dom=new JSDOM('<div id="shell"><div class="eh-family-hero"></div><div class="eh-family-actions"></div><div data-family-panel></div></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,shell=w.document.querySelector('#shell'),calls=[];let session='token';let handler=async()=>({});
 const f={id:'f1',name:'Aile',level:1,member_count:2,capacity:30,balance:0};
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{calls.push({path,...opt});if(path.includes('/feed?'))return {items:[],has_more:false};return handler(path,opt)}};
 w.ErisSocialFeed={renderFamilyRows:async()=>{},release:()=>{}};w.localStorage.setItem('eris_family_id','f1');
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('family-v2.js'));
 await w.ErisFamilyV2.enhance(shell,f,[],'member',w.ErisPlatform.api,async()=>{});await tick();
 return {w,shell,calls,handler:f=>handler=f,session:t=>session=t,close:()=>{shell.querySelector('[data-family-feed]')?._familyDispose?.();dom.window.close()}};
}
test('AZ/TR rank and activity preserve names, filters, pages and dates',async()=>{
 const h=await setup(),{w,shell}=h;try{
 h.handler(async path=>path==='/families/discover?limit=50'?[{name:'Aile sıralaması <img>',level:2,balance:123}]:{today_total:1000,week_total:2000,month_total:3000,all_time_total:4000,donation_count:2,my_total:300,my_rank:1,top_contributors:[{nickname:'Katkı sıralaması',total:300}],recent:[{nickname:'Günlük',amount:100,created_at:'2026-11-29T12:00:00Z'}],has_more:true,total_pages:2});
 shell.querySelector('[data-ef2-tab=rank]').click();await tick();const rank=shell.querySelector('[data-ef2-page=rank]');assert.equal(rank.querySelector('h3').textContent,w.LidyaI18n.t('Aile sıralaması'));assert.equal(rank.querySelector('.ef2-rank span').textContent,'Aile sıralaması <img>');assert.equal(rank.querySelector('.ef2-rank img'),null);
 shell.querySelector('[data-ef2-tab=activity]').click();await tick();const activity=shell.querySelector('[data-ef2-page=activity]');assert.equal(activity.querySelector('.ef3-rank .ef3-person strong').textContent,'Katkı sıralaması');assert.equal(activity.querySelector('.ef3-history-row strong').textContent,'Günlük');
 const filters=()=>activity.querySelectorAll('.ef3-filters button');filters()[1].click();await tick();assert.ok(h.calls.at(-1).path.endsWith('period=weekly&page=1'));activity.querySelector('.ef3-pagination button:last-child').click();await tick();assert.ok(h.calls.at(-1).path.endsWith('period=weekly&page=2'));
 const n=h.calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(filters()[1].textContent,'Haftalık');assert.equal(filters()[1].getAttribute('aria-pressed'),'true');assert.equal(activity.querySelector('.ef3-pagination span').textContent,'2 / 2');assert.equal(activity.querySelector('.ef3-history-row small').textContent,new w.Date('2026-11-29T12:00:00Z').toLocaleString('tr-TR'));w.LidyaI18n.setLanguage('az');assert.equal(filters()[1].textContent,w.LidyaI18n.t('Haftalık'));assert.equal(activity.querySelector('.ef3-history-row small').textContent,new w.Date('2026-11-29T12:00:00Z').toLocaleString('az-AZ'));assert.equal(h.calls.length,n);assert.equal(rank.querySelector('.ef2-rank span').textContent,'Aile sıralaması <img>');
 }finally{h.close()}
});
test('rank response and contribution history from stale session are ignored',async()=>{
 const h=await setup(),{shell}=h;try{
 let resolveRank,resolveActivity;h.handler(path=>new Promise(r=>{if(path.includes('/discover?'))resolveRank=r;else resolveActivity=r}));
 shell.querySelector('[data-ef2-tab=rank]').click();shell.querySelector('[data-ef2-tab=activity]').click();await tick();assert.ok(resolveRank&&resolveActivity);h.session('other');resolveRank([{name:'private old family',level:1}]);resolveActivity({recent:[{nickname:'private old history',amount:1}]});await tick();assert.ok(!shell.textContent.includes('private old'));assert.equal(shell.querySelector('.ef2-rank'),null);assert.equal(shell.querySelector('.ef3-history-row'),null);
 }finally{h.close()}
});
