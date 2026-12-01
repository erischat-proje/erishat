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
const calls=[];
let session='account-A';
let fail=false;

w.ErisPlatform={
  getAccessToken:()=>session,
  api:async(p,o)=>{
    calls.push({p,o});

    if(fail)throw Error('Fixture network error');

    if(p.startsWith('/notification-center?'))
      return {
        enabled:true,
        items:[
          {
            id:7,
            title:'Bildirimler',
            body:'<img src=x> Ayarlar',
            read:false,
            created_at:'2026-12-01T08:00:00Z'
          }
        ],
        counts:{total:1,unread:1},
        matched:1,
        matched_unread:1,
        snapshot:'snapshot-A',
        anchor:7,
        has_more:false,
        next_cursor:null
      };

    throw Error('Unexpected request: '+p);
  }
};

const tick=()=>new Promise(r=>setTimeout(r,20));
const q=s=>root.querySelector(s);

try{

for(const file of [
  'lidya-i18n.js','notification-center.js'
]){
  w.eval(fs.readFileSync(
    'frontend/'+file,'utf8'
  ));
}

const lang=w.LidyaI18n;

lang.setLanguage('az');

await w.ErisNotificationCenter.render(root);
await tick();

assert.match(
  root.textContent,
  /BİLDİRİŞ MƏRKƏZİ/
);

console.log('PASS: AZ notification center');

assert.equal(
  q('[data-counts]').textContent,
  '1 bildiriş · 1 oxunmamış'
);

console.log('PASS: Dynamic notification counters');

assert.equal(
  q('[data-query]').placeholder,
  'Başlıq və ya məzmun'
);

console.log('PASS: Localized search input');

assert.equal(
  q('.lnc-card h4').textContent,
  'Bildirimler'
);

assert.equal(
  q('.lnc-card p').textContent,
  '<img src=x> Ayarlar'
);

assert.equal(q('.lnc-card img'),null);

console.log('PASS: Original notification content and safe text');

q('[data-select="7"]').click();

assert.equal(
  q('[data-selected]').textContent,
  '1 / 50 seçilib'
);

const before=calls.length;

lang.setLanguage('tr');

assert.equal(
  q('[data-selected]').textContent,
  '1 / 50 seçili'
);

lang.setLanguage('az');

assert.equal(
  q('[data-select="7"]').checked,true
);

assert.equal(calls.length,before);

console.log('PASS: Selection survives language change');

q('[data-query]').value='Ayarlar';
q('[data-category]').value='gifts';

lang.setLanguage('tr');
lang.setLanguage('az');

assert.equal(q('[data-query]').value,'Ayarlar');
assert.equal(q('[data-category]').value,'gifts');

console.log('PASS: Search draft and category preserved');

q('[data-read-all]').click();

assert.ok(q('[data-accept]'));

assert.match(
  q('[data-confirm]').textContent,
  /1 oxunmamış bildiriş/
);

lang.setLanguage('tr');

assert.match(
  q('[data-confirm]').textContent,
  /1 okunmamış bildirim/
);

lang.setLanguage('az');

assert.ok(q('[data-accept]'));

console.log('PASS: Read-all confirmation localized');

assert.equal(
  calls.filter(x=>x.o?.method==='POST').length,0
);

q('[data-cancel]').click();

assert.equal(q('[data-accept]'),null);

assert.equal(
  calls.filter(x=>x.o?.method==='POST').length,0
);

console.log('PASS: No unauthorized notification write');

fail=true;

await w.ErisNotificationCenter.render(root);
await tick();

const retry=q('[data-status] button');

assert.ok(retry);

lang.setLanguage('tr');
lang.setLanguage('az');

assert.equal(q('[data-status] button'),retry);

assert.equal(
  retry.textContent,
  'Yenidən cəhd et'
);

console.log('PASS: Retry remains intact across language switch');

fail=false;
retry.click();
await tick();

assert.ok(q('.lnc-card'));

console.log('PASS: Retry restores notification list');

session='account-B';

w.dispatchEvent(
  new w.CustomEvent('erischat:auth',{
    detail:{state:'ready',user:{id:'account-B'}}
  })
);

assert.equal(root.textContent,'');

console.log('PASS: Account switch clears private notifications');

console.log('=== AZ NOTIFICATION TESTS 11/11 PASS ===');

}finally{
  w.ErisNotificationCenter?.clear();
  dom.window.close();
}
})().catch(e=>{
  console.error(e);
  process.exit(1);
});
