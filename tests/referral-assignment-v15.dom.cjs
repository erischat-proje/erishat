const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const {JSDOM}=require(
 process.env.ERIS_JSDOM_MODULE||'jsdom'
);

const tick=async()=>{
 for(let i=0;i<10;i++){
  await new Promise(r=>setImmediate(r));
 }
};

async function fixture(kind){

 const dom=new JSDOM(
  '<html><head></head><body></body></html>',
  {
   url:'https://fixture.test',
   runScripts:'outside-only'
  }
 );

 const w=dom.window;
 const d=w.document;
 const calls=[];

 w.setInterval=()=>1;
 w.clearInterval=()=>{};
 w.ERISCHAT_API_BASE='https://fixture.test';

 w.localStorage.setItem(
  'erischat.accessToken.v1','fixture-token'
 );

 let clipboard=null;

 Object.defineProperty(w.navigator,'clipboard',{
  configurable:true,
  value:{
   writeText:async value=>{clipboard=value;}
  }
 });

 w.fetch=async(url,options={})=>{

  const u=new URL(url);

  calls.push({
   path:u.pathname,
   query:u.searchParams,
   options
  });

  let data={};
  let status=200;

  if(u.pathname==='/v1/dealers/me'){

   data={kind,dealer:true,stock:50000};

  }else if(u.pathname==='/v1/dealers/reference/me'){

   data={
    active:true,
    code:'1234567890123456',
    kind
   };

  }else if(
   u.pathname==='/v1/referrals/assigned/me'
  ){

   data={
    items:[{
     id:71,
     code:'LIDYA 👑',
     assigned:true,
     active:true,
     state:'active',
     counts:{
      total:2,today:1,week:2,month:2
     }
    }],
    next_before:null
   };

  }else if(
   u.pathname==='/v1/referrals/assigned/me/71/uses'
  ){

   const q=u.searchParams.get('q');
   const before=u.searchParams.get('before');

   data={
    items:q==='NONE'?[]:before?[{
     id:5,
     public_id:'1234567891',
     nickname:'İkinci kullanıcı',
     used_at:'2026-12-10T18:00:00Z'
    }]:[{
     id:6,
     public_id:'1234567890',
     nickname:'<img src=x onerror=alert(1)>',
     used_at:'2026-12-10T19:00:00Z'
    }],
    next_before:before||q?null:6
   };

  }else{

   status=404;
   data={detail:'Not Found'};

  }

  return {
   ok:status===200,
   status,
   json:async()=>data
  };

 };

 Object.defineProperty(d,'currentScript',{
  configurable:true,
  value:{
   src:'https://fixture.test/lidya-dealers.js'
  }
 });

 w.eval(fs.readFileSync(
  path.join(__dirname,'../frontend/lidya-dealers.js'),
  'utf8'
 ));

 await w.LidyaDealer.openDealer();
 await tick();

 async function click(label){

  const b=[...d.querySelectorAll('button')]
   .find(node=>node.textContent.includes(label));

  assert.ok(b,'Missing button: '+label);

  b.click();

  await tick();

 }

 return {
  w,d,calls,click,
  clipboard:()=>clipboard,
  close:()=>dom.window.close()
 };

}

for(const kind of ['dealer','support']){

 test(kind+' sees assigned codes and history',async()=>{

  const f=await fixture(kind);

  try{

   await f.click('Özel Referans Kodlarım');

   assert.ok(
    f.d.body.textContent.includes('LIDYA 👑')
   );

   assert.equal(
    f.d.querySelectorAll(
     '.lb-referral-counters-v15 strong'
    ).length,4
   );

   await f.click('Kodu kopyala');

   assert.equal(f.clipboard(),'LIDYA 👑');

   await f.click('Kullanım geçmişi');

   assert.ok(
    f.d.body.textContent.includes('1234567890')
   );

   assert.ok(
    f.d.body.textContent.includes(
     '<img src=x onerror=alert(1)>'
    )
   );

   assert.equal(
    f.d.querySelector(
     '.lb-referral-uses-v15 img'
    ),null
   );

   await f.click('Daha eski kullanımlar');

   assert.ok(
    f.d.body.textContent.includes('1234567891')
   );

   const paged=f.calls.find(
    x=>x.query.get('before')==='6'
   );

   assert.ok(paged);

   const search=f.d.querySelector(
    'input[type="search"]'
   );

   search.value='NONE';

   await f.click('Ara / Yenile');

   assert.ok(
    f.d.body.textContent.includes(
     'Henüz kullanım kaydı yok.'
    )
   );

   const select=f.d.querySelector('select');

   select.value='week';

   select.dispatchEvent(
    new f.w.Event('change')
   );

   await tick();

   const last=f.calls.at(-1);

   assert.equal(last.query.get('period'),'week');
   assert.equal(last.query.get('q'),'NONE');

   assert.equal(
    last.options.headers.Authorization,
    'Bearer fixture-token'
   );

   assert.equal(last.options.cache,'no-store');

   assert.ok(
    f.calls.every(
     c=>(c.options.method||'GET')==='GET'
    )
   );

  }finally{

   f.close();

  }

 });

}


for(const kind of ['dealer','support']){

 test(kind+' stock summary loads automatically',async()=>{

  const f=await fixture(kind);

  try{

   const summary=f.d.querySelector(
    '.lb-referral-stock-summary-v15'
   );

   assert.ok(summary);
   assert.ok(summary.textContent.includes('LIDYA 👑'));

   assert.equal(
    summary.querySelectorAll(
     '.lb-referral-counters-v15 strong'
    ).length,4
   );

   assert.ok(f.calls.some(
    c=>c.path==='/v1/referrals/assigned/me'
       &&c.query.get('limit')==='5'
   ));

   f.w.localStorage.setItem(
    'erischat.accessToken.v1',
    'different-account'
   );

   f.w.dispatchEvent(
    new f.w.Event('erischat:auth')
   );

   assert.equal(
    f.d.querySelector('.lb-mask'),null
   );

   assert.ok(
    !f.d.body.textContent.includes('LIDYA 👑')
   );

  }finally{

   f.close();

  }

 });

}
