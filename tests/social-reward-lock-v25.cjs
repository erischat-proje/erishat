'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const channels=['tiktok','instagram','telegram'];

let auth='user1';
let lang='tr';
let failOpen=false;

const visits=new Map();
const claims=new Map();
const calls=[];

const getSet=(map,key)=>{
  if(!map.has(key)) map.set(key,new Set());
  return map.get(key);
};

function element(dataset={}){
  const events={};
  return {
    dataset,
    disabled:true,
    textContent:'',
    addEventListener:(k,f)=>events[k]=f,
    fire:(k)=>events[k]?.({defaultPrevented:false})
  };
}

const buttons=Object.fromEntries(
  channels.map(c=>[c,element({socialClaim:c})])
);

const links=Object.fromEntries(
  channels.map(c=>[c,element({channel:c})])
);

const total=element();
const status=element();
const retry=element();

const root={
  classList:{contains:()=>true},
  querySelector(sel){
    if(sel==='#socialRewardTotal')return total;
    if(sel==='#socialRewardStatus')return status;
    if(sel==='#socialRewardRefresh')return retry;
    const m=sel.match(/data-social-claim="([^"]+)"/);
    return m?buttons[m[1]]:null;
  },
  querySelectorAll(sel){
    if(sel==='a[data-channel]')
      return Object.values(links);
    return Object.values(buttons);
  }
};

const events={};

const window={
  LidyaI18n:{
    language:()=>lang,
    t:k=>k
  },
  addEventListener:(k,f)=>events[k]=f
};

const document={
  readyState:'complete',
  getElementById:()=>root
};

async function fetch(url,options){
  const uid=options.headers.Authorization.slice(7);
  const path=url.split('/social-rewards')[1];

  calls.push({uid,path});

  const v=getSet(visits,uid);
  const c=getSet(claims,uid);

  let data;

  if(path==='/status'){
    data={
      enabled:true,
      channels:Object.fromEntries(
        channels.map(k=>[k,{
          amount:100,
          opened:v.has(k),
          claimed:c.has(k)
        }])
      )
    };
  }else if(path.startsWith('/open/')){
    assert.equal(options.keepalive,true);

    if(failOpen)return {ok:false};

    const k=path.split('/').at(-1);
    v.add(k);
    data={opened:true,channel:k};
  }else if(path.startsWith('/claim/')){
    const k=path.split('/').at(-1);

    assert(v.has(k));

    const credited=!c.has(k);
    c.add(k);

    data={
      credited,
      claimed:true,
      amount:credited?100:0
    };
  }else{
    throw Error(path);
  }

  return {ok:true,json:async()=>data};
}

const tick=()=>new Promise(
  resolve=>setImmediate(resolve)
);

async function settle(){
  await tick();
  await tick();
}

(async()=>{
  vm.runInNewContext(
    fs.readFileSync(
      'frontend/social-rewards-live.js','utf8'
    ),
    {
      window,
      document,
      fetch,
      localStorage:{
        getItem:k=>k==='erischat_access_token'?auth:null
      }
    }
  );

  await settle();

  assert(channels.every(c=>buttons[c].disabled));
  assert.equal(total.textContent,'0 / 300 Lidya');

  // Programmatic claim cannot bypass the lock.
  buttons.tiktok.fire('click');

  await settle();

  assert(!calls.some(x=>x.path.startsWith('/claim/')));

  links.tiktok.fire('click');
  await settle();

  assert(!buttons.tiktok.disabled);
  assert(buttons.instagram.disabled);
  assert(buttons.telegram.disabled);

  assert.equal(total.textContent,'0 / 300 Lidya');

  buttons.tiktok.fire('click');
  await settle();

  assert(buttons.tiktok.disabled);
  assert.equal(total.textContent,'100 / 300 Lidya');

  failOpen=true;
  links.instagram.fire('click');
  await settle();
  assert(buttons.instagram.disabled);

  failOpen=false;
  links.instagram.fire('click');
  await settle();

  assert(!buttons.instagram.disabled);
  assert(buttons.telegram.disabled);

  // Azerbaijani locked-state instruction.
  lang='az';
  events['lidyachat:language-change']();

  assert.equal(
    status.textContent,
    'Əvvəl müvafiq sosial media hesabını aç.'
  );

  auth='user2';
  events['erischat:auth']();
  await settle();

  assert(channels.every(c=>buttons[c].disabled));
  assert.equal(total.textContent,'0 / 300 Lidya');

  auth='user1';
  events['erischat:auth']();
  await settle();

  assert(buttons.tiktok.disabled);
  assert(!buttons.instagram.disabled);
  assert(buttons.telegram.disabled);
  assert.equal(total.textContent,'100 / 300 Lidya');

  console.log('PASS: All rewards initially locked');
  console.log('PASS: Independent channel unlock');
  console.log('PASS: Failed visit remains locked');
  console.log('PASS: Claim bypass denied');
  console.log('PASS: Account switching isolation');
  console.log('PASS: Persistent reward state');
  console.log('PASS: Azerbaijani instruction');

})().catch(e=>{
  console.error(e);
  process.exitCode=1;
});
