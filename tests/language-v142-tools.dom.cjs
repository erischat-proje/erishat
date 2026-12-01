const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{

const dom=new JSDOM(
  '<html><head></head><body>'+
  '<div id="messages">'+
  '<div class="title">Mesajlar</div>'+
  '<div class="list"></div></div>'+
  '<div id="chat">'+
  '<div class="chatHead"><div class="ava"></div>'+
  '<div class="grow"><b>Sohbet</b><small></small></div>'+
  '<button class="close">×</button></div>'+
  '<div class="chatBody"></div>'+
  '<div class="compose"><input id="chatInput">'+
  '<button class="primary">Gönder</button>'+
  '</div></div></body></html>',
  {url:'https://test.invalid',runScripts:'outside-only'}
);

const w=dom.window,d=w.document;
const calls=[],errors=[];
const now=new Date().toISOString();

w.localStorage.setItem('token','fixture');
w.ErisApiTransport={poll(){}};
w.toast=()=>{};

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

const c={
  id:'dm',
  type:'dm',
  name:'Ayarlar',
  members:[{user_id:'peer',nickname:'Ayarlar'}]
};

const msg=(id,sender,text,extra={})=>({
  id,
  conversation_id:'dm',
  sender_id:sender,
  sender_nickname:sender==='peer'?'Ayarlar':'Ben',
  text,
  created_at:now,
  ...extra
});

const messages=[
  msg(10,'peer','Gizlilik <img src=x>'),
  msg(11,'me','Bildirimler')
];

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:'me'}),
  getAccessToken:()=> 'fixture',
  messages:async()=>messages,

  messageHistory:async()=>({
    messages,
    has_more:true,
    next_before:10
  }),

  sendMessage:async(id,text,reply)=>{
    calls.push(['send',id,text,reply]);
    const m=msg(12,'me',text);
    messages.push(m);
    return m;
  },

  editMessage:async(id,mid,text,expected)=>{
    calls.push(['edit',id,mid,text,expected]);
    return msg(mid,'me',text,{edited_at:now});
  },

  searchMessages:async(id,text,before)=>{
    calls.push(['search',id,text,before]);
    return {messages:[messages[0]],has_more:false};
  },

  api:async(path,opts)=>{
    calls.push([path,opts]);

    if(path.startsWith('/conversations?'))
      return [c];

    if(path.startsWith('/message-search?'))
      return {
        items:[{conversation:c,message:messages[0]}],
        has_more:false
      };

    if(path==='/conversations/dm/pins')
      return {items:[],can_manage:true};

    return {};
  }
};

const q=s=>d.querySelector(s);
const tick=()=>new Promise(r=>setTimeout(r,40));
const input=()=>q('#chatInput');
const send=()=>q('.compose .primary');

const select=id=>{
  q('[data-clear-selected]')?.click();

  q('.bubble[data-message-id="'+id+'"]')
    .dispatchEvent(
      new w.MouseEvent('contextmenu',{
        bubbles:true,cancelable:true
      })
    );
};

const modal=()=>q('.dm-vault-modal');

try{

for(const file of ['lidya-i18n.js','dm-live.js']){
  w.eval(fs.readFileSync('frontend/'+file,'utf8'));
}

const lang=w.LidyaI18n;
lang.setLanguage('az');

await tick();
await w.ErisChatDM.load();
await w.ErisChatDM.open('dm','Ayarlar','A','peer');
await tick();

assert.equal(send().textContent,'Göndər');

assert.equal(
  q('[data-older-messages]').textContent,
  'Köhnə mesajları yüklə'
);

assert.equal(
  q('[data-pinned-messages]').textContent,
  'Sabitlənənlər'
);

console.log('PASS: AZ composer and workbench');

select(10);

assert.equal(
  q('[data-selected-count]').textContent,
  '1 seçildi'
);

assert.equal(
  q('[data-reply-selected]').getAttribute('aria-label'),
  'Cavab ver'
);

console.log('PASS: Selection and accessible actions');

q('[data-reply-selected]').click();

assert.equal(
  q('[data-mode-label]').textContent,
  'Ayarlar adlı istifadəçiyə cavab'
);

assert.equal(
  q('[data-mode-text]').textContent,
  'Gizlilik <img src=x>'
);

assert.equal(q('[data-mode-text] img'),null);

input().value='Bildirimler';

const before=calls.length;

lang.setLanguage('tr');

assert.equal(send().textContent,'Gönder');

lang.setLanguage('az');

assert.equal(send().textContent,'Göndər');
assert.equal(input().value,'Bildirimler');
assert.equal(calls.length,before);

console.log('PASS: Reply identity and draft preservation');

send().click();
await tick();

assert.deepEqual(
  calls.find(c=>c[0]==='send'),
  ['send','dm','Bildirimler',10]
);

console.log('PASS: Original reply payload');

input().value='Orijinal taslak';

select(11);
q('[data-edit-selected]').click();

assert.equal(send().textContent,'Yadda saxla');
assert.equal(input().value,'Bildirimler');

lang.setLanguage('tr');
assert.equal(send().textContent,'Kaydet');

lang.setLanguage('az');
assert.equal(send().textContent,'Yadda saxla');

input().value='Gizlilik';

send().click();
await tick();

assert.deepEqual(
  calls.find(c=>c[0]==='edit'),
  ['edit','dm',11,'Gizlilik','Bildirimler']
);

assert.equal(input().value,'Orijinal taslak');

assert.equal(
  q('[data-message-id="11"] .dm-edited').textContent,
  'redaktə edildi'
);

console.log('PASS: Edit payload, label and draft restoration');

select(12);

q('[data-delete-selected]').click();

assert.equal(
  modal().querySelector('h3').textContent,
  'Mesajları necə silmək istəyirsiniz?'
);

assert.equal(
  modal().querySelector('[data-me]').textContent,
  'Özüm üçün'
);

assert.equal(
  modal().querySelector('[data-everyone]').textContent,
  'Hər iki tərəf üçün'
);

modal().querySelector('[data-me]').click();
await tick();

assert.equal(
  modal().querySelector('h3').textContent,
  'Əməliyyat təsdiqi'
);

lang.setLanguage('tr');
lang.setLanguage('az');

modal().querySelector('[data-cancel]').click();

await tick();

assert.equal(
  calls.filter(c=>String(c[0]).endsWith('/delete')).length,
  0
);

assert.ok(q('[data-message-id="12"]'));

console.log('PASS: Localized deletion confirmation and cancellation');

q('[data-clear-selected]').click();
q('[data-search-messages]').click();

const panel=q('[data-dm-search-panel]');
const form=panel.querySelector('form');

assert.equal(
  panel.querySelector('h3').textContent,
  'Söhbətdə axtar'
);

form.elements.q.value='Gizlilik';

form.dispatchEvent(
  new w.Event('submit',{cancelable:true})
);

await tick();

assert.equal(
  q('.dm-search-result span').textContent,
  'Gizlilik <img src=x>'
);

assert.equal(panel.querySelector('img'),null);

assert.deepEqual(
  calls.find(c=>c[0]==='search'),
  ['search','dm','Gizlilik',null]
);

console.log('PASS: Original conversation search query and result');

panel.querySelector('[data-close]').click();

q('[data-open-global-search]').click();

const global=q('[data-global-search]');

assert.equal(
  global.querySelector('h3').textContent,
  'Bütün mesajlarda axtar'
);

q('[data-global-query]').value='Gizlilik';

q('[data-global-form]').dispatchEvent(
  new w.Event('submit',{cancelable:true})
);

await tick();

assert.equal(
  global.querySelector('[data-status]').textContent,
  '1 nəticə göstərilir.'
);

assert.equal(
  global.querySelector('.dm-star-card b').textContent,
  'Ayarlar'
);

assert.equal(
  global.querySelector('.dm-star-card p').textContent,
  'Gizlilik <img src=x>'
);

assert.equal(global.querySelector('img'),null);

console.log('PASS: Global search and original user content');

const total=calls.length;

lang.setLanguage('tr');

assert.equal(
  global.querySelector('[data-status]').textContent,
  '1 sonuç gösteriliyor.'
);

lang.setLanguage('az');

assert.equal(
  global.querySelector('[data-status]').textContent,
  '1 nəticə göstərilir.'
);

assert.equal(calls.length,total);
assert.deepEqual(errors,[]);

console.log('PASS: Live search language switch without API requests');

global.querySelector('[data-close]').click();

await tick();

console.log('=== AZ MESSAGE TOOLS TESTS 9/9 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
