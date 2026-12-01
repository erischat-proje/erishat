const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
const dom=new JSDOM('<main id="root"></main>',{
  url:'https://test.invalid',
  runScripts:'outside-only'
});

const w=dom.window,d=w.document;
const root=d.querySelector('#root');
const calls=[],opened=[];
let session='account-A';

w.ErisPlatform={
  getAccessToken:()=>session,
  getMessageRestriction:async()=>({
    enabled:false,gift_key:'Rose'
  }),
  messageGifts:async()=>[
    {gift_key:'Rose',unit_price:10}
  ],
  api:async(p,o)=>{
    calls.push({p,o});

    if(p==='/me/privacy')
      return {hide_notifications:false};

    if(p==='/me/profile-visitors')
      return [{
        user_id:'visitor-123',
        nickname:'Ayarlar',
        visited_at:'2026-12-01T08:00:00Z'
      }];

    if(p==='/me/security/sessions')
      return {
        items:[
          {
            id:'current',
            current:true,
            expires_at:'2027-01-01T08:00:00Z'
          },
          {
            id:'other',
            current:false,
            expires_at:'2027-01-01T08:00:00Z'
          }
        ],
        has_more:false
      };

    throw Error('Unexpected API: '+p);
  }
};

w.ErisAuth={user:{id:'me'}};
w.openUserProfile=id=>opened.push(id);

const tick=()=>new Promise(r=>setTimeout(r,20));

const button=text=>{
  const b=[...root.querySelectorAll('button')]
    .find(x=>x.textContent===text);
  assert.ok(b,text);
  return b;
};

try{

for(const file of [
  'lidya-i18n.js','settings-live.js'
]){
  w.eval(fs.readFileSync(
    'frontend/'+file,'utf8'
  ));
}

const lang=w.LidyaI18n;
lang.setLanguage('az');

await w.ErisSettings.render(root);
await tick();

button('Profilimə baxanlar').click();
await tick();

assert.ok(root.querySelector('.eps-visitor'));

console.log('PASS: AZ visitor screen');

assert.equal(
  root.querySelector('.eps-visitor b').textContent,
  'Ayarlar'
);

const before=calls.length;

lang.setLanguage('tr');
lang.setLanguage('az');

assert.equal(calls.length,before);

assert.equal(
  root.querySelector('.eps-visitor b').textContent,
  'Ayarlar'
);

console.log('PASS: Visitor identity preserved');

button('Profili aç').click();

assert.deepEqual(opened,['visitor-123']);

console.log('PASS: Exact visitor profile navigation');

await w.ErisSettings.render(root);
await tick();

button('Aktiv sessiyaları idarə et').click();
await tick();

assert.match(root.textContent,/Bu sessiya/);
assert.match(root.textContent,/Digər sessiya 1/);

console.log('PASS: AZ session labels');

assert.match(
  root.textContent,
  /Etibarlılıq müddətinin sonu/
);

console.log('PASS: Localized session expiry');

button('Bu sessiyanı bağla').click();

assert.ok(button('Bəli, bağla'));

lang.setLanguage('tr');

assert.ok(button('Evet, kapat'));

lang.setLanguage('az');

assert.ok(button('Bəli, bağla'));

console.log('PASS: Session confirmation survives language switch');

assert.equal(
  calls.filter(x=>x.o?.method==='DELETE').length,0
);

button('İmtina et').click();

assert.equal(
  calls.filter(x=>x.o?.method==='DELETE').length,0
);

console.log('PASS: No unauthorized session revocation');

session='account-B';

w.dispatchEvent(
  new w.CustomEvent('erischat:auth',{
    detail:{state:'ready',user:{id:'other-account'}}
  })
);

assert.equal(root.textContent,'');

console.log('PASS: Account switch purges session screen');

console.log('=== AZ SETTINGS TESTS 8/8 PASS ===');

}finally{
  dom.window.close();
}
})().catch(e=>{
  console.error(e);
  process.exit(1);
});
