const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');const read=p=>fs.readFileSync('frontend/'+p,'utf8');
function dom(fn){const d=new JSDOM('<body></body>',{url:'https://lidya.test/',runScripts:'outside-only'});try{const w=d.window;w.eval(read('lidya-i18n.js'));return fn(w)}finally{d.window.close()}}
test('V22 admin static labels are distinct from raw names; counters update TR/AZ/TR',()=>dom(w=>{
 const s=read('admin-workspace.js'),a=s.indexOf('const AW_LABEL='),b=s.indexOf('const normalize=',a);assert(a>=0&&b>a);
 w.eval(s.slice(a,b)+';window.__v22={el,awLabel,awBind,awFormat};');
 const {el,awLabel,awBind,awFormat}=w.__v22,i=w.LidyaI18n;i.setLanguage('tr');
 const raw=el('p','','Hesabı ayrıntılı incele'),fixed=el('p','',awLabel('Hesabı ayrıntılı incele')),counter=el('p','');
 w.document.body.append(raw,fixed,counter);awBind(counter,'Eşleşen {0} kullanıcı · Gösterilen {1}',[123,20]);
 assert.equal(fixed.textContent,'Hesabı ayrıntılı incele');i.setLanguage('az');
 assert.equal(raw.textContent,'Hesabı ayrıntılı incele');assert.equal(fixed.textContent,'Hesabı ətraflı yoxla');assert.equal(counter.textContent,'Uyğun 123 istifadəçi · Göstərilən 20');
 assert.equal(awFormat('{0} oluşturulsun mu? Azami dağıtım: {1} Lidya',['0001',100]),'0001 yaradılsın? Maksimum paylama: 100 Lidya');
 i.setLanguage('tr');assert.equal(fixed.textContent,'Hesabı ayrıntılı incele');assert.equal(counter.textContent,'Eşleşen 123 kullanıcı · Gösterilen 20');
}));
test('V22 DM choice labels preserve raw text and clear bindings on reset',()=>dom(w=>{
 const i=w.LidyaI18n,n=w.document.createElement('p');w.document.body.append(n);i.setLanguage('az');i.bindText(n,'Seçilen: {0}',['<raw> Gönderildi 001']);
 assert.equal(n.textContent,'Seçilən: <raw> Gönderildi 001');assert.equal(n.querySelector('raw'),null);
 i.rawText(n,'');i.setLanguage('tr');assert.equal(n.textContent,'');
 const dm=read('dm-live.js');assert(dm.includes("dmPaint(counts,'{0} / {1} kişi okudu'"));assert(dm.includes("dmRaw(counts,'')"));assert(dm.includes("dmRaw(content.querySelector('[data-chosen]'),'')"));
}));

test('V22 edited modules require exact current cache versions',()=>{
 const html=read('erischat-main.html');
 const versions={
  'lidya-i18n.js':'language-v1412e-v1413a4-v1414final-v1415deep-followearn-v21-v2full-v21visual-v22final-v22audit-v22complete-catalogfinal-visualfinal-profile-v24-messages-v26-admin-v27-admob-v1552-discovery-v46-giftpayout-v21-social-safety-v212-camera-v111final-camera-v116c-camera-v119a-referral-v15',
  'admin-workspace.js':'welcome-recovery-v2315-v1414final-v21visual-v22final-v22audit-v22complete-gamedemo110a-okeyv210-referral-v15',
  'dm-live.js':'language-v145-v2full-v22final-v22complete-catalogfinal-messages-v26'
 };
 for(const [name,version] of Object.entries(versions)){
  assert(html.includes('src="./'+name+'?v='+version+'"'),name);
 }
});
