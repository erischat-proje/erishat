const {JSDOM}=require('jsdom');
const fs=require('fs');
const assert=require('node:assert/strict');

(async()=>{

const dom=new JSDOM(
  '<html><head></head><body>'+
  '<div id="messages"><div class="title">Mesajlar</div>'+
  '<div class="list"></div></div>'+
  '<div id="chat"><div class="chatHead">'+
  '<div class="ava"></div><b>Sohbet</b><small></small></div>'+
  '<div class="chatBody"></div>'+
  '<div class="compose"><input id="chatInput">'+
  '<button class="primary">Gönder</button></div>'+
  '</div></body></html>',
  {url:'https://eris.test',runScripts:'outside-only'}
);

const w=dom.window,d=w.document;
const q=s=>d.querySelector(s);
const wait=()=>new Promise(r=>setTimeout(r,40));
const panel=()=>q('[data-group-create-panel]');
const toasts=[],errors=[],writes=[];

let me='account-a';
let hold=true,resolveWrite;

w.localStorage.setItem('token','fixture');
w.toast=t=>toasts.push(t);
w.ErisApiTransport={poll(){}};

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:me}),
  getAccessToken:()=> '',
  messages:async()=>[],

  api:async(path,opts={})=>{
    if(path.startsWith('/conversations?'))return [];

    if(path==='/message-groups'&&opts.method==='POST'){
      writes.push({
        user:me,
        name:opts.body.get('name'),
        description:opts.body.get('description'),
        requestKey:opts.body.get('request_key')
      });

      if(hold)await new Promise(r=>resolveWrite=r);

      return {id:'grp_created'};
    }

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

q('[data-group-create]').click();

assert(panel());

const first=panel().querySelector('form');

first.elements.name.value='Birinci qrup';
first.elements.description.value='Açıklama';

const submit=()=>{
  first.dispatchEvent(new w.Event(
    'submit',{cancelable:true}
  ));
};

submit();
submit();

await wait();

assert.equal(writes.length,1);
assert.equal(writes[0].user,'account-a');
assert.equal(writes[0].name,'Birinci qrup');
assert(writes[0].requestKey);

console.log('PASS: Duplicate paid group submission blocked');

panel().querySelector('[data-close]').click();
q('[data-group-create]').click();

assert.equal(
  d.querySelectorAll('[data-group-create-panel]').length,
  1
);

assert.equal(panel().querySelector('form'),first);

console.log('PASS: Pending creation cannot be reopened');

me='account-b';

w.dispatchEvent(new w.CustomEvent(
  'erischat:auth',
  {detail:{state:'ready',user:{id:me}}}
));

await wait();

assert.equal(panel(),null);

submit();
await wait();

assert.equal(writes.length,1);

console.log('PASS: Old account form cannot submit again');

const toastCount=toasts.length;

resolveWrite();
hold=false;

await wait();

assert.equal(toasts.length,toastCount);

console.log('PASS: Late paid creation response is isolated');

q('[data-group-create]').click();

assert(panel());

const second=panel().querySelector('form');

second.elements.name.value='İkinci qrup';

second.dispatchEvent(new w.Event(
  'submit',{cancelable:true}
));

await wait();
await wait();

assert.equal(writes.length,2);
assert.equal(writes[1].user,'account-b');

assert.notEqual(
  writes[1].requestKey,
  writes[0].requestKey
);

assert.equal(panel(),null);
assert.deepEqual(errors,[]);

console.log('PASS: New account receives independent request key');
console.log('=== AZ GROUP CREATE SECURITY TESTS 5/5 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
