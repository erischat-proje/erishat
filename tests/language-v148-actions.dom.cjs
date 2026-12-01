const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
const read=name=>fs.readFileSync('frontend/'+name,'utf8');
async function setup(){
 const dom=new JSDOM('<section id="explore" class="show"><h1 class="title">Keşfet</h1><div class="tabs"></div><div id="rooms"></div><div id="people"></div><div id="followingRooms"></div></section>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document,calls=[],toasts=[];let session='first',handler=null,prefs={hidden:[{post_id:6}],muted:[{user_id:'author/1',nickname:'Kaydet'}],has_more:false,next_offset:20};
 const row={id:7,user_id:'author/1',nickname:'Kaydet',caption:'Daha az göster',created_at:'2026-11-22T12:00:00Z',like_count:0,comment_count:0};
 w.ErisSocialMedia={icon:()=>'<svg></svg>',bindDialog:()=>{},cancel:()=>{}};w.ErisExploreComments={attach:()=>{}};
 w.HTMLMediaElement.prototype.pause=function(){};w.toast=x=>toasts.push(x);w.URL.revokeObjectURL=()=>{};
 w.ErisPlatform={getAccessToken:()=>session,api:async(path,opt={})=>{
  const method=opt.method||'GET';calls.push({path,method});
  if(handler&&method!=='GET')return handler(path,opt);
  if(path.startsWith('/explore/feed'))return {items:[row],has_more:false,next_cursor:null};
  if(path.startsWith('/explore/preferences'))return prefs;
  return {};
 }};
 w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('social-feed-live.js'));await tick();
 return {w,d,calls,toasts,row,q:s=>d.querySelector(s),tr:k=>w.LidyaI18n.t(k),setHandler:fn=>handler=fn,setPrefs:x=>prefs=x,logout:()=>{session='';w.dispatchEvent(new w.Event('erischat:auth-state'));},close:()=>dom.window.close()};
}
test('AZ/TR feed actions preserve icons, action keys, duplicate guards and server state',async()=>{const h=await setup();try{
 const {w,q,calls,tr}=h;const save=q('[data-feed-action="save"]'),icon=save.querySelector('svg');
 assert.equal(save.textContent,tr('Kaydet'));assert.notEqual(save.textContent,'Kaydet');assert.equal(q('[data-feed-action="hide"]').textContent,tr('Daha az göster'));assert.equal(q('[data-feed-action="mute"]').textContent,tr('Yazarı sessize al'));
 assert.equal(q('.ec-social-author b').textContent,'Kaydet');assert.equal(q('.ec-social-caption').textContent,'Daha az göster');
 let finish;h.setHandler(()=>new Promise(r=>finish=r));save.click();save.click();assert.equal(calls.filter(x=>x.path.endsWith('/saved')).length,1);assert.equal(save.disabled,true);
 const n=calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(save.textContent,'Kaydet');assert.equal(save.querySelector('svg'),icon);assert.equal(calls.length,n);finish({});await tick();assert.equal(save.textContent,'Kaydedildi');assert.equal(save.getAttribute('aria-pressed'),'true');
 w.LidyaI18n.setLanguage('az');assert.equal(save.textContent,tr('Kaydedildi'));h.setHandler(async()=>{throw Error('Raw server error')});save.click();await tick();assert.equal(save.getAttribute('aria-pressed'),'true');assert.equal(save.disabled,false);assert.equal(h.toasts.at(-1),'Raw server error');
 h.setHandler(null);save.click();await tick();assert.equal(save.textContent,tr('Kaydet'));assert.equal(save.getAttribute('aria-pressed'),'false');assert.equal(calls.filter(x=>x.path.endsWith('/saved')).at(-1).method,'DELETE');
 q('[data-feed-action="hide"]').click();await tick();assert.equal(q('article'),null);assert.ok(calls.some(x=>x.path==='/explore/posts/7/hidden'&&x.method==='PUT'));
 await w.ErisSocialFeed.load();q('[data-feed-action="mute"]').click();await tick();assert.equal(q('article'),null);assert.ok(calls.some(x=>x.path==='/explore/authors/author%2F1/muted'&&x.method==='PUT'));assert.ok(!calls.some(x=>x.path.includes('follow')&&x.method==='DELETE'));
 }finally{h.close()}});
test('AZ/TR preference recovery retains raw identities and uses exact DELETE endpoints',async()=>{const h=await setup();try{
 const {w,q,calls,tr}=h;q('[data-preferences]').click();await tick();const modal=q('.ec-social-modal');assert.ok(modal);
 assert.equal(modal.querySelector('h2').textContent,tr('Akış tercihlerim'));const rows=modal.querySelectorAll('[data-rows] p');assert.equal(rows.length,2);assert.equal(rows[0].querySelector('span').textContent,w.LidyaI18n.format('Gizlenen gönderi #{0}',[6]));assert.equal(rows[1].querySelector('span').textContent,w.LidyaI18n.format('{0} · sessizde',['Kaydet']));
 const n=calls.length;w.LidyaI18n.setLanguage('tr');assert.equal(rows[1].querySelector('span').textContent,'Kaydet · sessizde');assert.equal(rows[0].querySelector('button').textContent,'Geri al');assert.equal(calls.length,n);
 w.LidyaI18n.setLanguage('az');rows[0].querySelector('button').click();await tick();assert.ok(calls.some(x=>x.path==='/explore/posts/6/hidden'&&x.method==='DELETE'));rows[1].querySelector('button').click();await tick();assert.ok(calls.some(x=>x.path==='/explore/authors/author%2F1/muted'&&x.method==='DELETE'));
 modal.querySelector('[data-close]').click();h.setPrefs({hidden:[],muted:[],has_more:false,next_offset:0});q('[data-preferences]').click();await tick();assert.equal(q('[data-rows]').textContent,tr('Gizlenen gönderi veya sessize alınan yazar yok.'));h.logout();assert.equal(q('.ec-social-modal'),null);
 }finally{h.close()}});
