const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync('frontend/'+name,'utf8');
const extract=(src,start,end)=>{const a=src.indexOf(start),b=src.indexOf(end,a);assert(a>=0&&b>a);return src.slice(a,b)};
const tick=()=>new Promise(r=>setImmediate(r));

test('AZ/TR discovery filters preserve user identity, location and API payloads',async()=>{
  const dom=new JSDOM('<div id="rooms"></div><div id="realRooms"></div><div id="followingRooms"></div><div id="people"></div>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});
  const w=dom.window,d=w.document;
  const calls=[],profiles=[],toasts=[];
  let session='account';
  let data={rooms:[],following:[],gender_filter:'any',people:[{user_id:'near',nickname:'Çevrim içi',distance_km:2.5},{user_id:'far',nickname:'Ali',distance_km:30}]};
  w.setInterval=()=>0;
  w.WebSocket=class{constructor(){this.readyState=0}close(){this.onclose?.()}send(){}};
  w.ErisSocialMedia={icon:()=>''};
  w.ErisPlatform={getAccessToken:()=>session,getRealtimeUrl:()=> 'wss://api.test',api:async(p,opt)=>{calls.push([p,opt?.method||'GET']);return p==='/discover/snapshot'?data:{}},setDiscovery:async p=>{calls.push(['gender',JSON.parse(JSON.stringify(p))]);data.gender_filter=p.gender_filter},setLocation:async p=>{calls.push(['location',JSON.parse(JSON.stringify(p))])}};
  w.openUserProfile=id=>profiles.push(id);w.toast=s=>toasts.push(s);
  let requestPosition;
  Object.defineProperty(w.navigator,'geolocation',{configurable:true,value:{getCurrentPosition(ok,bad,options){requestPosition={ok,bad,options}}}});
  try{
    w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.eval(read('discovery-live.js'));
    for(let i=0;i<6;i++)await tick();
    const root=d.querySelector('#people'),box=root.querySelector('[data-discovery-controls]'),gender=box.querySelector('select'),filters=box.querySelector('.ec-directory-tools'),search=filters.querySelector('input'),radius=filters.querySelector('select');
    assert.equal(gender.getAttribute('aria-label'),w.LidyaI18n.t('Cinsiyet tercihi'));
    assert.equal(search.placeholder,'Onlayn şəxs axtar');
    assert.equal(filters.querySelector('[data-people-result]').textContent,'2 onlayn şəxs');
    const near=root.querySelector('.ec-person-card');assert.equal(near.querySelector('b').textContent,'Çevrim içi');assert.match(near.querySelector('small').textContent,/^Onlayn • /);
    radius.value='5';radius.dispatchEvent(new w.Event('input'));assert.equal(root.querySelectorAll('.ec-person-card').length,1);
    search.value='Çevrim';search.dispatchEvent(new w.Event('input'));
    const before=calls.length;
    w.LidyaI18n.setLanguage('tr');assert.equal(radius.value,'5');assert.equal(search.value,'Çevrim');assert.equal(search.placeholder,'Çevrim içi kişi ara');assert.equal(calls.length,before);
    w.LidyaI18n.setLanguage('az');root.querySelector('.ec-person-card').click();assert.deepEqual(profiles,['near']);
    gender.value='female';await gender.onchange();assert.deepEqual(calls.find(x=>x[0]==='gender'),['gender',{gender_filter:'female'}]);assert.equal(gender.disabled,false);
    const location=box.querySelector('button');location.click();assert.equal(location.disabled,true);assert.equal(calls.filter(x=>x[0]==='location').length,0);requestPosition.bad();assert.equal(location.disabled,false);assert.equal(toasts.at(-1),'Yaxınlıqdakı şəxsləri görmək üçün məkan icazəsi lazımdır.');
    location.click();await requestPosition.ok({coords:{latitude:1.25,longitude:2.5}});assert.deepEqual(calls.find(x=>x[0]==='location'),['location',{latitude:1.25,longitude:2.5,city:'Yakınım'}]);
    session='';w.dispatchEvent(new w.Event('erischat:auth-state'));assert.equal(root.querySelectorAll('.ec-person-card').length,0);assert.equal(root.querySelector('[data-discovery-controls]'),null);
  }finally{dom.window.close()}
});

test('AZ/TR explore navigation preserves icons, tabs and active pane',()=>{
  const dom=new JSDOM('<section id="explore"><h1 class="title">Keşfet</h1><div class="tabs"><button class="tab">🔥 Odalar</button><button class="tab">👥 İnsanlar</button><button class="tab">☆ Takip ettiklerim</button></div><div id="rooms"></div><div id="people"></div><div id="followingRooms"></div><section data-ec-social></section></section>',{url:'https://lidya.test',runScripts:'outside-only'});
  const w=dom.window,d=w.document;
  try{
    w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');w.ErisSocialMedia={icon:()=>'<svg></svg>'};
    w.eval(`(()=>{${extract(read('social-feed-live.js'),'  function ensureExploreLayout(','  async function imageUrl(')};window.testLayout=ensureExploreLayout})()`);
    const view=d.querySelector('#explore'),root=view.querySelector('[data-ec-social]');w.testLayout(view,root);
    assert.equal(view.querySelector('[data-pane="feed"]').textContent,w.LidyaI18n.t('Akış'));assert.equal(view.querySelector('.ec-explore-intro').textContent,'Yeni insanlar. Gerçək söhbətlər. Sənin dünyan.');
    const social=view.querySelector('[data-pane="social"]');social.click();assert.equal(view.dataset.explorePane,'social');assert.equal(root.hidden,true);
    const tab=view.querySelector('.tabs .tab'),icon=tab.querySelector('svg');w.LidyaI18n.setLanguage('tr');assert.equal(tab.textContent,'Odalar');assert.equal(tab.querySelector('svg'),icon);assert.equal(social.getAttribute('aria-selected'),'true');assert.equal(view.dataset.explorePane,'social');
    w.LidyaI18n.setLanguage('az');assert.equal(tab.textContent,'Otaqlar');assert.equal(view.querySelector('[data-social-directory]').hidden,false);
  }finally{dom.window.close()}
});
