const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const dom=new JSDOM(
  '<button id="lidyaWelcomeHistory" hidden></button>',
  {
    url:'https://www.lidyachat.com/',
    runScripts:'outside-only',
    pretendToBeVisual:true
  }
);

const w=dom.window;
const d=w.document;

let account='account-a';
let state='not_started';
let calls=[];
let hold=null;
let invalid=false;
let fail=false;

w.setInterval=()=>1;

function payload(){
  return {
    read_only:true,
    wallet_changed:false,
    automatic_reissue:false,
    items:['bronze','silver','gold'].map(tier=>({
      tier,
      product_id:`welcome_${tier}_v1`,
      status:tier==='gold'?state:'not_started',
      repurchase_blocked:tier==='gold'&&
        state!=='not_started'&&state!=='prepared',
      reconciliation:tier==='gold'&&
        state==='payment_unknown'
          ?'missing_payment_evidence'
          :'not_required',
      authorization_expires_at:null
    }))
  };
}

w.ErisPlatform={
  getAccessToken:()=>account,

  api:async(path,options)=>{

    calls.push({path,...options});

    if(fail)throw Error('Offline');

    if(hold)return hold;

    const data=payload();

    if(invalid)data.wallet_changed=true;

    return data;
  }
};

const settle=()=>new Promise(
  resolve=>setImmediate(resolve)
);

const trigger=d.getElementById(
  'lidyaWelcomeHistory'
);

const panel=()=>d.querySelector('.lwp-overlay');

async function refresh(){
  await w.LidyaWelcomeHistory.refresh();
  await settle();
}

(async()=>{
 try{

  w.eval(fs.readFileSync(
    'frontend/welcome-history-live.js','utf8'
  ));

  await settle();

  assert(trigger.hidden);
  console.log('PASS 1: Empty history hidden');

  state='prepared';
  await refresh();

  assert(trigger.hidden);
  console.log('PASS 2: Preparation alone hidden');

  state='payment_unknown';
  await refresh();

  assert(!trigger.hidden);
  trigger.click();

  await settle();

  assert(panel());
  assert(panel().textContent.includes(
    'Ödeme durumu belirsiz'
  ));

  assert(panel().textContent.includes(
    'tekrar ödeme yapmayın'
  ));

  assert(panel().textContent.includes(
    'Doğrulanmış ödeme veya iptal kaydı henüz bulunamadı.'
  ));

  console.log('PASS: V23 owner evidence label');

  console.log('PASS 3: Unknown payment warning');

  state='delivered';
  await refresh();

  assert(panel().textContent.includes(
    'Teslim edildi'
  ));

  console.log('PASS 4: Delivery status refresh');

  account='account-b';
  state='not_started';

  w.dispatchEvent(new w.Event('erischat:auth'));

  await settle();

  assert(!panel());
  assert(trigger.hidden);

  console.log('PASS 5: Account isolation');

  let resolve;

  hold=new Promise(r=>resolve=r);

  const previous=w.LidyaWelcomeHistory.refresh();

  await settle();

  account='';
  w.dispatchEvent(new w.Event('erischat:auth'));

  state='delivered';
  resolve(payload());
  hold=null;

  await previous;

  assert(!panel());
  assert(trigger.hidden);

  console.log('PASS 6: Stale response after logout');

  account='account-c';
  state='delivered';
  invalid=true;

  await refresh();

  assert(trigger.hidden);

  invalid=false;
  await refresh();

  assert(!trigger.hidden);

  fail=true;
  await refresh();

  assert(trigger.hidden);
  assert(!panel());

  console.log('PASS 7: Invalid and unavailable data hidden');

  assert(calls.every(x=>
    x.method==='GET'&&
    x.cache==='no-store'&&
    x.path==='/welcome-packages/payment-status'
  ));

  console.log('PASS 8: Read-only requests');

  console.log(
    '=== WELCOME HISTORY: 8/8 PASS ==='
  );

 }finally{
   w.close();
 }
})().catch(error=>{
 console.error(error);
 process.exitCode=1;
});
