const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
async function setup(html,handler=async()=>{throw Error('unexpected request')}){
 const dom=new JSDOM(html,{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,calls=[];
 w.localStorage.setItem('erischat_access_token','test-token');
 w.fetch=async(path,o={})=>{const p=String(path).replace(/^.*\/v1(?=\/)/,'');calls.push([p,o]);return {ok:true,json:async()=>handler(p,o)}};
 w.ErisApiTransport={poll(){}};w.ErisChatCosmetics={assetUrl:k=>'/'+k};
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');await tick();
 return {w,d,calls,q:s=>d.querySelector(s),close:()=>dom.window.close()};
}
test('AZ/TR nobility ranks and all privilege labels preserve rank ids and selected detail',async()=>{
 const h=await setup('<button id="opener">Open</button>');const {w,q}=h;
 try{
  for(const n of ['nobility-catalog.js','nobility-details.js','nobility-live.js'])w.eval(read(n));
  const session={userId:'test',token:'test-token'};
  w.LidyaNobilityAPI={session:()=>session,sameSession:s=>s===session,load:async()=>({catalog:{enabled:false,ranks:[]},me:{rank:0,rank_name:'—',points:'0',enabled:false}})};
  w.LidyaNobility.open();await tick();
  assert.equal(q('[data-rank="0"]').textContent.trim(),w.LidyaI18n.t('Şövalye'));
  q('[data-rank="2"]').click();q('[data-privilege="gift_bonus"]').click();
  const panel=q('.ln-detail');assert(!panel.hidden);assert.equal(q('.ln-detail-title').textContent,w.LidyaI18n.t('Hediye İade Bonusu'));
  assert(q('.ln-detail-text').textContent.includes('20%'));
  assert(q('.ln-detail-text').textContent.includes('120%'));
  w.LidyaI18n.setLanguage('tr');assert.equal(q('.ln-detail'),panel);assert.equal(q('[data-rank="2"]').getAttribute('aria-selected'),'true');assert.equal(q('.ln-detail-title').textContent,'Hediye İade Bonusu');assert(q('.ln-detail-text').textContent.includes('%66'));
  assert(q('.ln-detail-text').textContent.includes('%20'));
  assert(q('.ln-detail-text').textContent.includes('%120'));
assert.equal(q('[data-nobility-action]').disabled,true);
  assert.deepEqual(Array.from(w.LidyaNobilityCatalog.ranks,x=>x.id),[1,2,3,4]);
  w.LidyaNobility.close();assert.equal(q('.ln-screen'),null);
 }finally{h.close()}
});
test('AZ/TR nobility banner preserves nickname and validation, without changing event scope',async()=>{
 const h=await setup('<main></main>');const {w,q}=h;
 try{
  w.LidyaNobilityAssets={resolve:()=>'/banner.png'};w.eval(read('nobility-banners.js'));
  const data={type:'nobility_banner',kind:'daily_banner',rank:3,id:'event-1',nickname:'Kapat',scope:'global'};
  assert.equal(w.LidyaNobilityBanners.validate({...data,scope:'room'}),false);assert.equal(w.LidyaNobilityBanners.show(data),true);assert.equal(w.LidyaNobilityBanners.show(data),false);
  const card=q('.lidya-nobility-live-banner');assert(card);assert.equal(q('.ln-duke-notice-name').textContent,'Kapat');assert.equal(q('.ln-duke-notice-title').textContent,w.LidyaI18n.t('DÜK'));
  w.LidyaI18n.setLanguage('tr');assert.equal(q('.lidya-nobility-live-banner'),card);assert.equal(q('.ln-duke-notice-title').textContent,'DÜK');assert.equal(q('.ln-duke-notice-name').textContent,'Kapat');
  w.LidyaNobilityBanners.clear();assert.equal(q('.lidya-nobility-live-banner'),null);
 }finally{h.close()}
});
test('VIP center switches AZ/TR without refetching, preserves locked reward and selected filter',async()=>{
 const membership={level:1,total_purchased:4000,seconds_remaining:86400,retention_target:200,cycle_purchased:100,retention_remaining:100,retention_met:false};
 const rewards=[{level:1,unlocked:true,claimed:false,complete:false,rewards:[]},{level:2,unlocked:false,claimed:false,rewards:[]}];
 const h=await setup('<main id="vip"></main>',async(p)=>p==='/me/vip'?membership:p==='/me/vip/rewards'?rewards:Promise.reject(Error(p)));const {w,q,calls}=h;
 try{
  w.eval(read('vip-rewards-live.js'));await w.ErisChatVIP.load(q('#vip'));await tick();
  const locked=q('.eris-vip-row[data-unlocked="false"] [data-claim]');assert(locked.disabled);assert.equal(locked.textContent,w.LidyaI18n.t('Kilitli'));
  q('[data-filter="locked"]').click();const n=calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(locked.textContent,'Kilitli');assert(locked.disabled);assert.equal(q('[data-filter="locked"]').getAttribute('aria-pressed'),'true');assert.equal(calls.length,n);assert(q('.eris-vip-cycle').textContent.includes('1 kademe'));
 }finally{h.close()}
});
test('VIP benefits keep server labels and reward art raw, preserve selection request and coupon value',async()=>{
 const d={level:1,levels:[{level:1,name:'Kapat',coupon_percent:5}],items:[{id:'coupon',level:1,category:'shop',name:'Kapat',help:'Kapat',unlocked:true,options:['enabled']}],selections:{},active:{},period_claimed:{},trials:[],coupon_percent:5,level_rewards:[{id:'vip-level-01',level:1,name:'Kapat',help:'Kapat',gender:'female',unlocked:true,equipped:false,slot:'level_cover',variants:{female:'f.png',male:'m.png'}}]};
 const h=await setup('<main id="vip"></main>',async(p,o)=>{if(p==='/me/vip/benefits')return d;if(p==='/me/vip/benefits/selection'&&o.method==='PUT'){d.active.coupon='enabled';return {ok:true}}throw Error(p)});const {w,q,calls}=h;
 try{
  w.eval(read('vip-privileges.js'));await w.ErisVIPPrivileges.mount(q('#vip'));await tick();
  const card=q('[data-benefit="coupon"]'),preview=q('[data-gender="female"]');assert(card&&preview);assert.equal(card.querySelector('h3').textContent,'Kapat');assert.equal(card.querySelector('p').textContent,'Kapat');assert(card.querySelector('.vp-note').textContent.includes('5'));const img=preview.querySelector('img');assert(img);w.LidyaI18n.setLanguage('tr');assert.equal(preview.querySelector('img'),img);assert(preview.textContent.includes('Kadın önizleme'));assert.equal(card.querySelector('h3').textContent,'Kapat');
  w.LidyaI18n.setLanguage('az');card.querySelector('.vp-options button').click();await tick();const changes=calls.filter(([,o])=>o.method==='PUT');assert.equal(changes.length,1);assert.deepEqual(JSON.parse(changes[0][1].body),{key:'coupon',value:'enabled'});
  w.ErisVIPPrivileges.help();await tick();assert(q('.vp-overlay').textContent.includes(w.LidyaI18n.t('VIP seviye sistemi')));
 }finally{h.close()}
});
