const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{

const dom=new JSDOM(
  '<html><head></head><body>'+
  '<div id="messages"><div class="title">Mesajlar</div>'+
  '<div class="list"></div></div>'+
  '<div id="chat"><div class="chatHead">'+
  '<div class="ava"></div><div class="grow">'+
  '<b>Sohbet</b><small></small></div>'+
  '<button class="close">×</button></div>'+
  '<div class="chatBody"></div>'+
  '<div class="compose"><input id="chatInput">'+
  '<button class="primary">Gönder</button>'+
  '</div></div></body></html>',
  {url:'https://eris.test',runScripts:'outside-only'}
);

const w=dom.window,d=w.document;
const calls=[],errors=[],toasts=[];
const wait=()=>new Promise(r=>setTimeout(r,40));
const q=s=>d.querySelector(s);

w.localStorage.setItem('token','fixture');
w.toast=t=>toasts.push(t);
w.ErisApiTransport={poll(){}};

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:'me'}),
  getAccessToken:()=> '',
  messages:async()=>[],
  messageHistory:async()=>({
    messages:[],has_more:false
  }),
  api:async(path,opts={})=>{
    if(path==='/message-groups'&&opts.method==='POST'){
      calls.push({path,opts});
      return {id:'grp_test'};
    }
    if(path.startsWith('/conversations?'))return [];
    return {};
  }
};

try{

for(const file of ['lidya-i18n.js','dm-live.js'])
  w.eval(fs.readFileSync('frontend/'+file,'utf8'));

w.LidyaI18n.setLanguage('az');

await wait();
await w.ErisChatDM.load();
await wait();

assert.equal(
  q('[data-group-create]').textContent,
  '✦ Qrup yarat'
);

q('[data-group-create]').click();

const form=q('.lidya-group-card');
const name=form.elements.name;
const description=form.elements.description;
const image=form.elements.image;

assert.equal(
  form.querySelector('h3').textContent,
  'Lidya Mesaj Qrupu'
);

assert.equal(
  form.querySelector('[data-group-name-label]').textContent,
  'Qrup adı'
);

assert.equal(
  form.querySelector('.group-submit').textContent,
  'Qrupu yarat · 1.000 🪙 Lidya'
);

console.log('PASS: Azerbaijani group creation interface');

assert.equal(name.minLength,2);
assert.equal(name.maxLength,64);
assert.equal(description.maxLength,500);
assert.equal(name.required,true);
assert.equal(image.accept,'image/*');

console.log('PASS: Original group form constraints');

name.value='Ayarlar';
description.value='Açıklama <img src=x>';

w.LidyaI18n.setLanguage('tr');

assert.equal(q('.lidya-group-card'),form);
assert.equal(form.elements.name,name);
assert.equal(form.elements.image,image);
assert.equal(name.value,'Ayarlar');
assert.equal(description.value,'Açıklama <img src=x>');

assert.equal(
  form.querySelector('h3').textContent,
  'Lidya Mesaj Grubu'
);

w.LidyaI18n.setLanguage('az');

assert.equal(name.value,'Ayarlar');
assert.equal(description.value,'Açıklama <img src=x>');
assert.equal(calls.length,0);

console.log('PASS: Live language switch preserves form data');

form.dispatchEvent(new w.Event(
  'submit',{cancelable:true}
));

await wait();

assert.equal(calls.length,1);
assert.equal(calls[0].opts.body.get('name'),'Ayarlar');

assert.equal(
  calls[0].opts.body.get('description'),
  'Açıklama <img src=x>'
);

assert(calls[0].opts.body.get('request_key'));

console.log('PASS: Original group payload and idempotency key');

assert.equal(q('.lidya-group-card'),null);

assert(toasts.includes(
  'Qrup yaradıldı. Üzv əlavə etmək üçün qrup söhbətini açın.'
));

assert.deepEqual(errors,[]);

console.log('PASS: Localized success and clean completion');
console.log('=== AZ GROUP CREATE TESTS 5/5 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
