const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=n=>fs.readFileSync('frontend/'+n,'utf8');
function withDOM(fn){
  const dom=new JSDOM('<button id="control"></button><p id="notice"></p>',{url:'https://lidyachat.com',runScripts:'outside-only'});
  try{const w=dom.window;w.eval(read('lidya-i18n.js'));fn(w,w.document.getElementById('control'),w.document.getElementById('notice'));}finally{dom.window.close();}
}
function slice(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i+1);assert(i>=0&&j>i);return s.slice(i,j);}
test('RTC state labels replace initial bindings in both languages',()=>withDOM((w,button)=>{
  const l=w.LidyaI18n;
  const label=w.eval(slice(read('room-rtc-live.js'),'function roomRtcTr(','function roomRtcToast(')+'\n;roomRtcLabel');
  for(const [initial,states] of [['Mikrofonu aç/kapat',['Mikrofon izni bekleniyor','Mikrofon açık — kapat','Mikrofon kapalı — aç']],['Oda sesini kapat',['Oda sesini aç','Oda sesini başlat','Oda sesini kapat']]]){
    l.setLanguage('tr');l.bindText(button,initial,[],'title');l.bindText(button,initial,[],'aria-label');
    for(const key of states){label(button,key);for(const lang of ['az','tr']){l.setLanguage(lang);assert.equal(button.title,l.t(key));assert.equal(button.getAttribute('aria-label'),l.t(key));if(lang==='az')assert.notEqual(button.title,key);}}
  }
}));
test('Room menu icon repaint preserves state labels and static controls rebind',()=>withDOM((w,button)=>{
  const l=w.LidyaI18n;const s=read('room-menu-polish.js');
  const h=w.eval(slice(s,'const art=','let queued=')+'\n;({paint,localizeStatic})');
  l.setLanguage('tr');l.bindText(button,'Odaya geri dön',[],'title');l.bindText(button,'Odaya geri dön',[],'aria-label');
  h.paint(button,'home','Odayı küçült',true);h.localizeStatic(button,'Odayı küçült');
  for(const lang of ['az','tr']){l.setLanguage(lang);assert.equal(button.title,l.t('Odayı küçült'));assert.equal(button.getAttribute('aria-label'),l.t('Odayı küçült'));assert.equal(button.querySelector('.erm-caption').textContent,l.t('Odayı küçült'));}
  button.setAttribute('aria-label','current state');button.title='current title';h.paint(button,'mic','fallback');assert.equal(button.title,'current title');assert.equal(button.getAttribute('aria-label'),'current state');
}));
test('Seat notices switch between static and formatted labels without losing raw values',()=>withDOM((w,button,notice)=>{
  const l=w.LidyaI18n;const label=w.eval(slice(read('seat-permission-live.js'),'const seatTr=','const api=')+'\n;seatText');
  l.setLanguage('tr');label(notice,'Koltuk İzni');label(notice,'{0} numaralı koltuk için mikrofon daveti aldınız.',[12]);
  for(const lang of ['az','tr']){l.setLanguage(lang);assert.equal(notice.textContent,l.format('{0} numaralı koltuk için mikrofon daveti aldınız.',[12]));}
  label(notice,'Kapat');l.setLanguage('az');assert.equal(notice.textContent,l.t('Kapat'));
  const raw='Sunucu: <b> {0} 1234567890';label(notice,raw);l.setLanguage('tr');assert.equal(notice.textContent,raw);l.setLanguage('az');assert.equal(notice.textContent,raw);assert.equal(notice.children.length,0);
  label(button,'{0} adlı kullanıcıyı davet et',['Kapat {0}'],'aria-label');assert.equal(button.getAttribute('aria-label'),l.format('{0} adlı kullanıcıyı davet et',['Kapat {0}']));label(button,'Kapat',[],'aria-label');l.setLanguage('tr');assert.equal(button.getAttribute('aria-label'),'Kapat');
  const html=read('erischat-main.html');for(const n of ['room-rtc-live','room-menu-polish','seat-permission-live'])assert(html.includes('./'+n+'.js?v=language-v1413a1'+(n==='room-rtc-live'?'-voice-v65-camera-v111final-camera-v116c':n==='room-menu-polish'?'-contribution-v12':'')+'"'));
}));
