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

let account='account-a';
let now=0;
let requestId=null;
let deadline=null;
let posts=0;
let balance=0;
let queries=0;
let legacy=0;

const realTimeout=w.setTimeout.bind(w);

Object.defineProperty(
  w.performance,'now',
  {value:()=>now}
);

w.setInterval=()=>1;

w.setTimeout=(fn,ms,...args)=>{
  if(ms===25000)deadline=fn;
  return realTimeout(fn,ms,...args);
};

w.ErisChatAndroid={
  recoverWelcomePurchases(){
    legacy++;
  },
  recoverWelcomePurchasesV23(id){
    requestId=id;
    queries++;
  }
};

function payload(){
  return {
    read_only:true,
    wallet_changed:false,
    automatic_reissue:false,
    items:['bronze','silver','gold'].map(tier=>({
      tier,
      product_id:`welcome_${tier}_v1`,
      status:tier==='bronze'
        ?'payment_unknown'
        :'not_started',
      repurchase_blocked:tier==='bronze'
    }))
  };
}

w.ErisPlatform={
  getAccessToken:()=>account,
  api:async(path,options)=>{

    if(options.method==='POST'){
      posts++;
      throw Error('Unexpected payment write');
    }

    assert.equal(
      path,
      '/welcome-packages/payment-status'
    );

    return payload();
  }
};

w.addEventListener(
  'lidyachat:balance-refresh',
  ()=>balance++
);

function result(state,extra={}){
  w.dispatchEvent(new w.CustomEvent(
    'lidyachat:welcome-recovery-result',
    {
      detail:{
        requestId,
        state,
        advisoryOnly:true,
        googleVerified:false,
        repurchaseAllowed:false,
        credited:false,
        ...extra
      }
    }
  ));
}

const settle=()=>new Promise(
  r=>setImmediate(r)
);

(async()=>{
 try{

  for(const file of [
    'welcome-payment-live.js',
    'welcome-history-live.js'
  ]){
    w.eval(fs.readFileSync(
      'frontend/'+file,'utf8'
    ));
  }

  await settle();

  const payment=w.LidyaWelcomePayment;

  const first=payment.recoverAndWait();

  assert.match(requestId,/^[a-f0-9]{32}$/);

  assert.equal(
    payment.recoverAndWait(),first
  );

  assert.equal(queries,1);

  console.log(
    'PASS 1: Correlated single recovery'
  );

  let finished=false;

  first.then(()=>finished=true);

  result('no_items',{
    requestId:'0'.repeat(32)
  });

  await settle();

  assert.equal(finished,false);

  console.log(
    'PASS 2: Foreign request rejected'
  );

  for(const invalid of [
    {credited:true},
    {repurchaseAllowed:true},
    {googleVerified:true},
    {advisoryOnly:false}
  ]){
    result('no_items',invalid);
    await settle();
    assert.equal(finished,false);
  }

  console.log(
    'PASS 3: Unsafe callbacks rejected'
  );

  result('no_items');

  assert.equal(await first,'no_items');
  assert.equal(posts,0);
  assert.equal(balance,0);

  console.log(
    'PASS 4: Empty list cannot grant rewards'
  );

  assert.equal(
    await payment.recoverAndWait(),
    'rate_limited'
  );

  console.log(
    'PASS 5: Manual recovery rate limit'
  );

  now+=11000;

  const failed=payment.recoverAndWait();

  result('query_failed');

  assert.equal(
    await failed,'query_failed'
  );

  console.log(
    'PASS 6: Query failure distinguished'
  );

  now+=11000;

  const expired=payment.recoverAndWait();

  assert.equal(typeof deadline,'function');

  deadline();

  assert.equal(await expired,'timeout');

  console.log(
    'PASS 7: Recovery timeout'
  );

  now+=11000;

  const stale=payment.recoverAndWait();

  account='account-b';

  w.dispatchEvent(
    new w.Event('erischat:auth')
  );

  assert.equal(
    await stale,'account_changed'
  );

  console.log(
    'PASS 8: Account switch isolation'
  );

  await settle();

  now+=11000;

  const trigger=w.document.getElementById(
    'lidyaWelcomeHistory'
  );

  await w.LidyaWelcomeHistory.refresh();

  trigger.click();

  await settle();

  w.document.querySelector(
    '.lwp-history-action'
  ).click();

  await settle();

  assert.equal(
    w.document.querySelector(
      '.lwp-history-action'
    ).disabled,true
  );

  result('no_items');

  await settle();
  await settle();

  const panel=w.document.querySelector(
    '.lwp-overlay'
  );

  assert(panel);

  assert(panel.textContent.includes(
    'Bu sonuç ödeme iptalini kanıtlamaz'
  ));

  assert(panel.textContent.includes(
    'yeniden satın alma engellendi'
  ));

  console.log(
    'PASS 9: Empty recovery preserves payment lock'
  );

  now+=11000;

  delete w.ErisChatAndroid
    .recoverWelcomePurchasesV23;

  assert.equal(
    await payment.recoverAndWait(),
    'legacy'
  );

  console.log(
    'PASS 10: Legacy Android compatibility'
  );

  assert.equal(posts,0);
  assert.equal(balance,0);
  assert.equal(w.localStorage.length,0);
  assert.equal(w.sessionStorage.length,0);

  console.log(
    'PASS 11: No payment writes or stored tokens'
  );

  console.log(
    '=== WELCOME RECOVERY V23.2.1: 11/11 PASS ==='
  );

 }finally{
   w.close();
 }
})().catch(error=>{
 console.error(error);
 process.exitCode=1;
});
