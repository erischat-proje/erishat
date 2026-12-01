const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const read=name=>fs.readFileSync('frontend/'+name,'utf8');
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
const extract=(source,start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert(a>=0&&b>a);return source.slice(a,b)};
function setup(){const dom=new JSDOM('<!doctype html><body><div id="shell"></div></body>',{url:'https://lidya.test',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;w.eval(read('lidya-i18n.js'));w.LidyaI18n.setLanguage('az');return {dom,w,d:w.document,shell:w.document.querySelector('#shell')}}
test('AZ/TR family hero keeps name, ID, progress and controls unchanged',async()=>{
 const {dom,w,shell}=setup();try{
 const src=read('feature-hub-live.js');
 const helpers=extract(src,'  const roomHubTr=','  async function rooms(');
 const localize=extract(src,'  function localizeFamilyHome(','  async function family(');
 const markup=extract(src,'      shell.innerHTML=\'<div class="eh-family-hero"><div class="eh-family-head"><div class="eh-family-crest" data-family-crest>♛</div><div style="min-width:0">','      localizeFamilyHome(shell');
 w.eval(`(()=>{${helpers}${localize} const esc=v=>String(v).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));window.hero=(shell,f,viewerRole)=>{const level=f.level,next=f.next_level_required,left=next-f.balance,pct=37,authorities=[{}],isManager=viewerRole==='owner',people='';${markup}localizeFamilyHome(shell,f,level,next,left,authorities);};})()`);
 const f={name:'Aile <özel>',id:'family-123',level:2,rank:3,member_count:7,capacity:40,balance:5555,next_level_required:100000};w.hero(shell,f,'owner');
 assert.equal(shell.querySelector('.eh-family-head b').textContent,f.name);assert.equal(shell.querySelector('[data-family-id-label]').textContent,'AİLƏ ID · family-123');assert.equal(shell.querySelector('[data-family-level-label]').textContent,'Səviyyə 2 · 7 / 40 üzv');
 const button=shell.querySelector('[data-action=family-avatar]');assert.match(button.textContent,/Ailə şəklini/);let clicked=0;button.onclick=()=>clicked++;
 w.LidyaI18n.setLanguage('tr');assert.equal(button.textContent,'🖼 Aile görselini değiştir');assert.equal(shell.querySelector('[data-family-level-label]').textContent,'Seviye 2 · 7 / 40 üye');assert.equal(shell.querySelector('.eh-family-progress i').style.width,'37%');button.click();assert.equal(clicked,1);assert.equal(shell.querySelector('.eh-family-head b').textContent,f.name);
 w.hero(shell,f,'member');assert.equal(shell.querySelector('[data-action=family-avatar]'),null);assert.equal(shell.querySelector('[data-action=manage]'),null);assert.equal(shell.querySelector('[data-family-discover]'),null);
 }finally{dom.window.close()}
});
test('AZ/TR family V2 tabs, stats and operation cards retain state and icons',async()=>{
 const {dom,w,d,shell}=setup();try{
 shell.innerHTML='<div class="eh-family-hero"><b>Aile</b></div><div class="eh-family-actions"><button data-action="chat">Aile sohbeti</button></div><div class="eh-family-section-title">Aile yetkilileri</div><div class="eh-family-member-strip"></div><div data-family-panel></div>';
 const calls=[];w.ErisPlatform={getAccessToken:()=> 'session',api:async path=>{calls.push(path);return {items:[],has_more:false}}};w.ErisSocialFeed={renderFamilyRows:async()=>{},release:()=>{}};
 w.eval(read('family-v2.js'));await w.ErisFamilyV2.enhance(shell,{id:'f1',name:'Aile',level:2,rank:5,member_count:3,capacity:40,balance:1234},[],'member',w.ErisPlatform.api);await tick();
 assert.equal(shell.querySelector('.ef2-intro h2').textContent,'Ailə mərkəzim');assert.equal(shell.querySelector('.ef2-stats small').textContent,'AİLƏ SƏVİYYƏSİ');const tab=shell.querySelector('[data-ef2-tab=manage]');tab.click();assert.equal(tab.textContent,'Əməliyyatlar');assert.equal(tab.getAttribute('aria-selected'),'true');const chat=shell.querySelector('[data-action=chat]'),svg=chat.querySelector('svg');assert(svg);assert.equal(chat.querySelector('strong').textContent,'Ailə söhbəti');const n=calls.length;
 w.LidyaI18n.setLanguage('tr');assert.equal(tab.textContent,'İşlemler');assert.equal(tab.getAttribute('aria-selected'),'true');assert.equal(chat.querySelector('svg'),svg);assert.equal(chat.querySelector('strong').textContent,'Aile sohbeti');assert.equal(shell.querySelector('.ef2-intro h2').textContent,'Aile merkezim');assert.equal(calls.length,n);assert.equal(shell.querySelector('[data-family-discover]'),null);
 shell.querySelector('[data-family-feed]')._familyDispose?.();
 }finally{dom.window.close()}
});
