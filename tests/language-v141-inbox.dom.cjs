const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{
const dom=new JSDOM(
  '<section id="messages">'+
  '<div class="title">Mesajlar</div>'+
  '<div class="list"></div></section>',
  {
    url:'https://test.invalid',
    runScripts:'outside-only'
  }
);

const w=dom.window,d=w.document;
const calls=[],errors=[];

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

w.localStorage.setItem('token','fixture');
w.ErisApiTransport={poll(){}};
w.toast=()=>{};

const rows=[
  {
    id:'c1',
    type:'dm',
    members:[
      {user_id:'peer1',nickname:'Ayarlar'}
    ],
    last_message:'Bildirimler',
    unread_count:3,
    pinned:true
  },
  {
    id:'c2',
    type:'group',
    name:'Gizlilik',
    members:[],
    unread_count:0
  }
];

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:'me'}),
  getAccessToken:()=> 'fixture',
  api:async(path,opts)=>{
    calls.push({path,opts});

    if(path.startsWith('/conversations?')){
      const url=new URL(path,'https://test.invalid');

      if(url.searchParams.get('folder')==='archive')
        return [];

      if(url.searchParams.get('view')==='unread')
        return rows.filter(r=>r.unread_count>0);

      return rows;
    }

    if(path==='/users/1234567890')
      return {
        id:'peer1',
        nickname:'Ayarlar',
        public_id:'1234567890'
      };

    throw Error('Unexpected API: '+path);
  }
};

const tick=()=>new Promise(r=>setTimeout(r,30));
const q=s=>d.querySelector(s);

try{

for(const file of [
  'lidya-i18n.js','dm-live.js'
]){
  w.eval(fs.readFileSync(
    'frontend/'+file,'utf8'
  ));
}

const lang=w.LidyaI18n;
lang.setLanguage('az');

await tick();
await w.ErisChatDM.load();
await tick();

assert.equal(
  q('[data-inbox-status]').textContent,
  '2 söhbət'
);

console.log('PASS: AZ inbox and counter');

assert.equal(
  q('[data-inbox-query]').placeholder,
  'Şəxs, qrup, ailə adı və ya istifadəçi ID-si'
);

console.log('PASS: Localized inbox search');

assert.equal(
  q('[data-conversation-id="c1"] b').textContent,
  'Ayarlar'
);

assert.equal(
  q('[data-conversation-id="c1"] small').textContent,
  'Bildirimler'
);

assert.equal(
  q('[data-conversation-id="c2"] b').textContent,
  'Gizlilik'
);

console.log('PASS: Original names and messages preserved');

assert.equal(
  q('[data-conversation-id="c2"] small').textContent,
  'Qrup söhbəti'
);

console.log('PASS: Localized group fallback');

assert.equal(
  q('.dm-unread').getAttribute('aria-label'),
  '3 oxunmamış mesaj'
);

assert.equal(
  q('.dm-list-pin').getAttribute('aria-label'),
  'Sabitlənmiş söhbət'
);

console.log('PASS: Unread and pinned accessibility');

q('[data-inbox-select]').click();

assert.equal(
  q('.dm-list-tools [data-count]').textContent,
  '1 söhbət seçildi'
);

console.log('PASS: Dynamic selection count');

const before=calls.length;

lang.setLanguage('tr');

assert.equal(
  q('.dm-list-tools [data-count]').textContent,
  '1 sohbet seçildi'
);

lang.setLanguage('az');

assert.ok(
  q('[data-conversation-id="c1"]')
    .classList.contains('dm-list-selected')
);

assert.equal(calls.length,before);

console.log('PASS: Selection survives language switching');

q('[data-inbox-view="unread"]').click();
await tick();

assert.equal(
  d.querySelectorAll('[data-conversation-id]').length,
  1
);

assert.equal(
  q('[data-inbox-view="unread"]')
    .getAttribute('aria-pressed'),
  'true'
);

console.log('PASS: Exact unread filter preserved');

const input=q('[data-dm-user-search]');
input.value='1234567890';

q('[data-dm-search-btn]').click();
await tick();

assert.equal(
  q('[data-dm-search-result] b').textContent,
  'Ayarlar'
);

assert.equal(
  q('[data-dm-search-result] small').textContent,
  'ID: 1234567890 • Profilə bax'
);

console.log('PASS: Exact user ID search');

const archive=[...d.querySelectorAll(
  '[data-dm-search] button'
)].find(b=>b.textContent==='Arxiv');

assert.ok(archive);

q('[data-inbox-view="all"]').click();
await tick();

archive.click();
await tick();

assert.match(
  q('.dm-list-state').textContent,
  /Arxivin boşdur/
);

console.log('PASS: Localized archive state');

assert.equal(
  calls.filter(c=>c.opts?.method).length,
  0
);

assert.deepEqual(errors,[]);

console.log('PASS: No unauthorized API writes or runtime errors');

console.log('=== AZ INBOX TESTS 11/11 PASS ===');

}finally{
  dom.window.close();
}
})().catch(e=>{
  console.error(e);
  process.exit(1);
});
