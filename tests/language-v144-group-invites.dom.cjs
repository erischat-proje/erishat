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
  '<button class="primary">Gönder</button>'+
  '</div></div></body></html>',
  {url:'https://eris.test',runScripts:'outside-only'}
);

const w=dom.window,d=w.document;
const calls=[],toasts=[],errors=[];
const wait=()=>new Promise(r=>setTimeout(r,40));
const q=s=>d.querySelector(s);
const panel=()=>q('[data-group-invite-panel]');

let me='me',hold=false,resolveResponse;
let rows=[];

const invite=(id,name)=>({
  conversation_id:id,
  name,
  has_image:false
});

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
  messageHistory:async()=>({
    messages:[],has_more:false
  }),
  api:async(path,opts={})=>{
    calls.push({path,opts});

    if(path.startsWith('/conversations?'))return [];

    if(path==='/message-groups/invitations/mine')
      return rows.map(r=>({...r}));

    if(path.endsWith('/invitations/respond')){
      if(hold)await new Promise(r=>resolveResponse=r);
      return {};
    }

    return {};
  }
};

const writes=()=>calls.filter(
  c=>c.path.endsWith('/invitations/respond')
);

try{

for(const file of ['lidya-i18n.js','dm-live.js'])
  w.eval(fs.readFileSync('frontend/'+file,'utf8'));

w.LidyaI18n.setLanguage('az');

await wait();
await w.ErisChatDM.load();
await wait();

rows=[invite('grp_one','Ayarlar <img src=x>')];

q('[data-group-invites]').click();
await wait();

assert(panel());

assert.equal(
  panel().querySelector('h3').textContent,
  'Qrup Dəvətləri'
);

const name=panel().querySelector('.lidya-invite-name');
const accept=panel().querySelector('.lidya-invite-accept');
const reject=panel().querySelector('.lidya-invite-reject');

assert.equal(name.textContent,'Ayarlar <img src=x>');
assert.equal(name.querySelector('img'),null);

assert.equal(
  accept.getAttribute('aria-label'),
  'Dəvəti qəbul et'
);

assert.equal(
  reject.getAttribute('aria-label'),
  'Dəvəti rədd et'
);

const before=calls.length;

w.LidyaI18n.setLanguage('tr');

assert.equal(
  accept.getAttribute('aria-label'),
  'Daveti kabul et'
);

w.LidyaI18n.setLanguage('az');

assert.equal(name.textContent,'Ayarlar <img src=x>');
assert.equal(calls.length,before);
assert.equal(writes().length,0);

console.log('PASS: AZ/TR invite labels and original group names');

reject.click();
await wait();

assert.equal(writes().length,1);

assert.deepEqual(
  JSON.parse(writes()[0].opts.body),
  {action:'reject'}
);

assert(toasts.includes('Qrup dəvəti rədd edildi.'));

assert.equal(
  panel().querySelector('[data-invite-list]').textContent,
  'Gözləyən qrup dəvətiniz yoxdur.'
);

console.log('PASS: Exact reject payload and localized empty state');

panel().querySelector('[data-close]').click();

rows=[invite('grp_two','İkinci qrup')];

q('[data-group-invites]').click();
await wait();

hold=true;

const pending=panel().querySelector('.lidya-invite-accept');

pending.click();
pending.click();

await wait();

assert.equal(writes().length,2);
assert(pending.disabled);

assert.deepEqual(
  JSON.parse(writes()[1].opts.body),
  {action:'accept'}
);

console.log('PASS: Duplicate invitation response blocked');

me='other';

w.dispatchEvent(new w.CustomEvent(
  'erischat:auth',
  {detail:{state:'ready',user:{id:me}}}
));

await wait();

assert.equal(panel(),null);

const toastCount=toasts.length;

resolveResponse();
hold=false;

await wait();

assert.equal(toasts.length,toastCount);
assert.notEqual(w.ErisChatDM.activeId(),'grp_two');

console.log('PASS: Late acceptance cannot open previous account group');

rows=[];

q('[data-group-invites]').click();
await wait();

assert.equal(
  panel().querySelector('[data-invite-list]').textContent,
  'Gözləyən qrup dəvətiniz yoxdur.'
);

w.LidyaI18n.setLanguage('tr');

assert.equal(
  panel().querySelector('[data-invite-list]').textContent,
  'Bekleyen grup davetiniz yok.'
);

assert.deepEqual(errors,[]);

console.log('PASS: New account and empty invitation language state');
console.log('=== AZ GROUP INVITATION TESTS 5/5 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
