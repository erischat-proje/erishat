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
let configured=false,locked=false;

w.localStorage.setItem('token','fixture');
w.ErisApiTransport={poll(){}};
w.toast=()=>{};

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

const row={
  id:'vault-test',
  type:'dm',
  members:[
    {user_id:'peer',nickname:'Ayarlar'}
  ],
  last_message:'Gizlilik'
};

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:'me'}),
  getAccessToken:()=> 'fixture',

  api:async(path,opts)=>{
    calls.push({path,opts});

    if(path.startsWith('/conversations?')){
      const url=new URL(path,'https://test.invalid');

      const folder=url.searchParams.get('folder');

      return (folder==='locked')===locked?[row]:[];
    }

    if(path==='/me/dm-vault'&&!opts?.method)
      return {configured};

    if(path==='/me/dm-vault/setup'){
      configured=true;
      return {token:'fixture-vault'};
    }

    if(path==='/conversations/vault-test/folder'){
      locked=JSON.parse(opts.body).locked;
      return {ok:true};
    }

    if(path==='/me/dm-vault/unlock')
      return {token:'fixture-vault'};

    if(path==='/me/dm-vault/recover')
      return {
        hint:'Ayarlar <img src=x>',
        attempts_left:4
      };

    throw Error('Unexpected API: '+path);
  }
};

const q=s=>d.querySelector(s);
const tick=()=>new Promise(r=>setTimeout(r,40));
const modal=()=>q('.dm-vault-modal');
const writes=()=>calls.filter(
  c=>['POST','PUT','PATCH','DELETE'].includes(
    c.opts?.method
  )
);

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

q('[data-inbox-select]').click();
q('.dm-list-tools [data-lock]').click();
await tick();

assert.equal(
  modal().querySelector('h3').textContent,
  'Kilidli söhbət şifrəsi yarat'
);

console.log('PASS: AZ vault setup');

const pin=modal().querySelector('[name=pin]');
const hint=modal().querySelector('[name=hint]');
const answer=modal().querySelector('[name=answer]');

assert.equal(pin.type,'password');
assert.equal(pin.maxLength,6);
assert.equal(pin.pattern,'[0-9]{6}');
assert.equal(hint.maxLength,30);
assert.equal(answer.maxLength,100);

console.log('PASS: Original validation constraints');

pin.value='123456';
hint.value='Ayarlar';
answer.value='Gizlilik';

const before=calls.length;

lang.setLanguage('tr');

assert.equal(
  modal().querySelector('h3').textContent,
  'Kilitli sohbet şifresi oluştur'
);

lang.setLanguage('az');

assert.equal(pin.value,'123456');
assert.equal(hint.value,'Ayarlar');
assert.equal(answer.value,'Gizlilik');
assert.equal(calls.length,before);

console.log('PASS: Language switch preserves vault fields');

modal().querySelector('.reject').click();

assert.equal(pin.value,'');
assert.equal(hint.value,'');
assert.equal(answer.value,'');
assert.equal(writes().length,0);

console.log('PASS: Reset action remains local');

pin.value='123456';
hint.value='Ayarlar';
answer.value='Gizlilik';

modal().querySelector('form').dispatchEvent(
  new w.Event('submit',{cancelable:true})
);

await tick();

const setup=writes().find(
  c=>c.path==='/me/dm-vault/setup'
);

assert.deepEqual(JSON.parse(setup.opts.body),{
  pin:'123456',
  hint:'Ayarlar',
  answer:'Gizlilik'
});

assert.equal(locked,true);

console.log('PASS: Exact setup payload');

const search=q('[data-dm-user-search]');
search.value='123456';
q('[data-dm-search-btn]').click();

await tick();

assert.equal(
  w.ErisChatDMVaultToken,'fixture-vault'
);

assert.ok(
  q('[data-conversation-id="vault-test"]')
);

console.log('PASS: Existing unlock route preserved');

q('.dm-inbox-nav [data-change]').click();
await tick();

assert.equal(
  modal().querySelector('h3').textContent,
  'Kilidli söhbətin şifrəsini dəyiş'
);

assert.match(
  modal().textContent,
  /Ayarlar <img src=x>/
);

assert.equal(
  modal().querySelector('img'),null
);

console.log('PASS: Safe original recovery hint');

const oldPin=modal().querySelector('[name=old_pin]');
const oldAnswer=modal().querySelector('[name=old_answer]');

oldPin.value='123456';
oldAnswer.value='Gizlilik';

const count=writes().length;

lang.setLanguage('tr');
lang.setLanguage('az');

assert.equal(oldPin.value,'123456');
assert.equal(oldAnswer.value,'Gizlilik');

modal().querySelector('.reject').click();

await tick();

assert.equal(modal(),null);
assert.equal(writes().length,count);

console.log('PASS: Cancel does not change password');

q('.dm-inbox-nav [data-back]').click();
await tick();

assert.equal(w.ErisChatDMVaultToken,'');
assert.deepEqual(errors,[]);

console.log('PASS: Vault token cleared on exit');

console.log('=== AZ VAULT TESTS 9/9 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
