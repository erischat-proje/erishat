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
const errors=[],requests=[],revoked=[],protection=[];
let pending=null,hold=false,serial=0;

const tick=(ms=40)=>new Promise(r=>setTimeout(r,ms));
const q=s=>d.querySelector(s);

let clock=Date.now();
w.Date.now=()=>clock;

w.localStorage.setItem('token','fixture');
w.toast=()=>{};
w.ErisApiTransport={poll(){}};

w.ErisScreenProtection={
  set:(key,value)=>protection.push([key,value])
};

w.addEventListener('error',e=>{
  errors.push(e.error?.stack||e.message);
});

w.URL.createObjectURL=()=>`blob:photo-${++serial}`;
w.URL.revokeObjectURL=url=>revoked.push(url);

const message=id=>({
  id,
  conversation_id:'dm',
  sender_id:'peer',
  text:'[Fotoğraf]',
  media_type:'image',
  temporary:true,
  view_seconds:20,
  media_url:'/messages/dm/'+id+'/media',
  created_at:new Date().toISOString()
});

let rows=[message(10)];

w.fetch=async(url,opts)=>{
  requests.push({url,opts});

  if(hold)await new Promise(r=>pending=r);

  return {
    ok:true,
    blob:async()=>new w.Blob(['fixture']),
    headers:{
      get:key=>key==='X-Erischat-Expires-In'?'20':null
    }
  };
};

w.ErisPlatform={
  conversations(){},
  getMe:async()=>({id:'me'}),
  getAccessToken:()=> 'fixture',
  messageMediaUrl:path=>path,
  messages:async()=>rows,
  messageHistory:async(id)=>({
    messages:id==='dm'?rows:[],
    has_more:false
  }),
  api:async path=>path.startsWith('/conversations?')
    ?['dm','other'].map(id=>({
      id,type:'dm',
      members:[{user_id:'peer',nickname:'Ayarlar'}]
    }))
    :{}
};

try{

for(const file of ['lidya-i18n.js','dm-live.js'])
  w.eval(fs.readFileSync('frontend/'+file,'utf8'));

w.LidyaI18n.setLanguage('az');

await tick();
await w.ErisChatDM.load();
await w.ErisChatDM.open('dm','Ayarlar','A','peer');
await tick();

assert.equal(
  q('.dm-temp-label b').textContent,
  'Müddətli fotoşəkil'
);

assert.equal(
  q('.dm-temp-label small').textContent,
  '20 san · Açmaq üçün toxun'
);

assert.equal(requests.length,0);

console.log('PASS: AZ timed photo label without premature fetch');

q('.dm-temp-preview').click();
await tick();

const viewer=q('#erisTemporaryPhotoViewer');
const image=viewer.querySelector('img');
const url=image.src;

assert.equal(
  viewer.querySelector('[data-photo-label]').textContent,
  'Müddətli fotoşəkil'
);

assert.equal(
  viewer.querySelector('[data-photo-timer]').textContent,
  'Qalan vaxt · 20 san'
);

assert.equal(requests.length,1);
assert.equal(requests[0].opts.headers.Authorization,'Bearer fixture');

assert(protection.some(
  p=>p[0]==='temporary-photo'&&p[1]===true
));

console.log('PASS: Authorized photo open and capture protection');

clock+=3000;
await tick(300);

assert.equal(
  viewer.querySelector('[data-photo-timer]').textContent,
  'Qalan vaxt · 17 san'
);

w.LidyaI18n.setLanguage('tr');

assert.equal(
  viewer.querySelector('[data-photo-timer]').textContent,
  'Kalan süre · 17 sn'
);

w.LidyaI18n.setLanguage('az');

assert.equal(
  viewer.querySelector('[data-photo-timer]').textContent,
  'Qalan vaxt · 17 san'
);

assert.equal(q('#erisTemporaryPhotoViewer'),viewer);
assert.equal(image.src,url);
assert.equal(requests.length,1);

console.log('PASS: Language switch does not restart photo timer');

viewer.querySelector('[data-photo-close]').click();

assert.equal(q('#erisTemporaryPhotoViewer'),null);
assert(revoked.includes(url));

assert.equal(
  q('.dm-temp-preview.expired b').textContent,
  'Müddət bitdi'
);

assert(protection.some(
  p=>p[0]==='temporary-photo'&&p[1]===false
));

console.log('PASS: Expired photo state and resource cleanup');

rows=[message(11)];

await w.ErisChatDM.open('dm','Ayarlar','A','peer');
await tick();

hold=true;
q('.dm-temp-preview').click();

await tick();

assert.equal(typeof pending,'function');

await w.ErisChatDM.open('other','Diğer','D','peer');

pending();
hold=false;
await tick();

assert.equal(q('#erisTemporaryPhotoViewer'),null);
assert.equal(serial,1);

console.log('PASS: Stale photo response cannot open in another chat');

assert.deepEqual(errors,[]);

console.log('=== AZ PHOTO TESTS 5/5 PASS ===');

}finally{
  dom.window.close();
}

})().catch(e=>{
  console.error(e);
  process.exit(1);
});
