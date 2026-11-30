const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const source=fs.readFileSync(
  'frontend/welcome-packages-live.js','utf8'
);

const dom=new JSDOM(
  '<section id="home" class="view show">'+
  '<button id="lidyaWelcomePackages">'+
  '<small></small></button></section>',
  {
    url:'https://www.lidyachat.com/',
    runScripts:'outside-only',
    pretendToBeVisual:true
  }
);

const w=dom.window,d=w.document;

let account='a'.repeat(64);
let time=0;
let enabled=false;
let blockedGold=false;
let launchEnabled=false;
let launchCalls=[];
let tick;
let calls=[];
let cancellations=0;
let timeoutFn=null;
let seconds=120;

Object.defineProperty(
  w.performance,'now',{value:()=>time}
);

w.setInterval=fn=>{
  tick=fn;
  return 1;
};

w.setTimeout=(fn,ms)=>{
  assert.equal(ms,25000);
  timeoutFn=fn;
  return 2;
};

w.clearTimeout=()=>{
  timeoutFn=null;
};

function payload(){
  const collection='male';

  return {
    eligible_for_offer:true,
    purchase_enabled:false,
    collection,
    remaining_seconds:seconds,

    packages:['bronze','silver','gold']
      .map((tier,i)=>({

        id:tier,
        collection,
        name:tier,
        lidya:[6000,14000,28000][i],
        price_kurus:[9999,24999,49999][i],
        currency:'TRY',
        purchase_limit:1,
        duration_days:[7,15,30][i],

        cosmetic_rewards:[
          ['frame','bubble'],
          ['frame','bubble','profile','entrance'],
          ['frame','bubble','profile','entrance','title']
        ][i].map(type=>{

          const asset_key=
            `welcome_${collection}_${tier}_${type}_v1`;

          return {
            type,
            gender:collection,
            tier,
            asset_key,
            name:asset_key,
            preview_ready:true,
            preview_asset:
              `welcome-premium-v3/${asset_key}.svg`
          };
        })
      }))
  };
}

w.ErisPlatform={
  getAccessToken:()=>account,

  api:async(path,options)=>{
    assert.equal(options.method,'GET');

    if(path.endsWith('/checkout-status')){
      return {
        preparation_enabled:enabled,
        launch_allowed:launchEnabled,
        launch_tiers:launchEnabled?(blockedGold?['bronze']:['bronze','gold']):[],
        available_tiers:enabled
          ?(blockedGold?['bronze']:['bronze','gold']):[],
        read_only:true
      };
    }

    return payload();
  }
};

w.ErisChatAndroid={

  welcomeLaunchAvailable:()=>launchEnabled,

  startWelcomePurchase:(product,token,id)=>{
    launchCalls.push({product,token,id});
  },

  cancelWelcomeLaunch:()=>{},

  prepareWelcomePurchase:(product,token,id)=>{
    calls.push({product,token,id});
  },

  cancelWelcomePreflight:()=>{
    cancellations++;
  },

  startPlayPurchase:()=>{
    throw Error('REAL CHECKOUT MUST NOT START');
  }
};

const settle=()=>new Promise(
  r=>setImmediate(r)
);

const trigger=d.getElementById(
  'lidyaWelcomePackages'
);

const buttons=()=>[
  ...d.querySelectorAll('.lwp-buy')
];

const status=()=>d.querySelector(
  '.lwp-checkout-status'
)?.textContent||'';

const reply=(call,extra={})=>{
  w.dispatchEvent(new w.CustomEvent(
    'lidyachat:welcome-preflight',
    {
      detail:{
        requestId:call.id,
        productId:call.product,
        state:'prepared_locked',
        launchAllowed:false,
        ...extra
      }
    }
  ));
};

async function open(){
  trigger.click();
  await settle();
}

function close(){
  d.querySelector('.lwp-close').click();
}

(async()=>{
 try{
  w.eval(fs.readFileSync(
    'frontend/welcome-catalog-preview-v11.js','utf8'
  ));
  w.eval(source);
  await settle();

  await open();

  assert.equal(buttons().length,3);
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 1: Disabled server gate');

  close();
  enabled=true;
  await open();

  assert.equal(buttons()[0].disabled,false);
  assert.equal(buttons()[1].disabled,true);
  assert.equal(buttons()[2].disabled,false);

  console.log('PASS 2: Per-tier availability');

  buttons()[2].click();

  assert.equal(calls.length,1);
  assert.equal(calls[0].product,'welcome_gold_v1');
  assert.equal(calls[0].token,account);
  assert.match(calls[0].id,/^[a-f0-9]{32}$/);

  console.log('PASS 3: Native request binding');

  buttons()[0].click();

  assert.equal(calls.length,1);
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 4: Concurrent request blocked');

  reply(calls[0],{requestId:'f'.repeat(32)});

  assert(buttons().every(b=>b.disabled));

  console.log('PASS 5: Wrong request ID rejected');

  reply(calls[0],{
    productId:'welcome_bronze_v1'
  });

  assert(buttons().every(b=>b.disabled));

  console.log('PASS 6: Wrong product rejected');

  reply(calls[0]);
  await settle();

  assert(status().includes('Gerçek ödeme'));
  assert.equal(buttons()[2].disabled,false);

  console.log('PASS 7: Verified preparation only');

  buttons()[2].click();

  reply(calls.at(-1),{launchAllowed:true});

  assert(buttons().every(b=>b.disabled));
  assert(status().includes('doğrulanamadı'));

  console.log('PASS 8: Forged launch permission rejected');

  close();
  await open();

  buttons()[2].click();

  const old=calls.at(-1);
  const before=cancellations;

  close();

  assert.equal(cancellations,before+1);

  reply(old);
  await open();

  assert.equal(status(),'');

  console.log('PASS 9: Close cancels old request');

  buttons()[0].click();

  const previous=calls.at(-1);

  account='b'.repeat(64);

  w.dispatchEvent(new w.Event('erischat:auth'));

  await settle();

  assert(!d.querySelector('.lwp-overlay'));

  await open();

  buttons()[0].click();

  reply(previous);

  assert(buttons().every(b=>b.disabled));

  console.log('PASS 10: Account switch isolation');

  assert(timeoutFn);

  timeoutFn();
  await settle();

  assert(status().includes('zaman aşımı'));
  assert.equal(buttons()[0].disabled,false);

  console.log('PASS 11: Timeout recovery');


  close();
  launchEnabled=true;
  await open();

  assert.equal(buttons()[2].disabled,false);
  assert(buttons()[2].textContent.includes('Google Play'));

  console.log('PASS 13: Native launch eligibility');

  buttons()[2].click();

  assert.equal(launchCalls.length,1);
  assert.equal(launchCalls[0].token,account);
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 14: Launch request binding');

  const notice=(extra={})=>{
    w.dispatchEvent(new w.CustomEvent(
      'lidyachat:welcome-payment-notice',
      {
        detail:{
          productId:'welcome_gold_v1',
          state:'cancel_reported',
          advisoryOnly:true,
          googleVerified:false,
          repurchaseAllowed:false,
          credited:false,
          ...extra
        }
      }
    ));
  };

  let balanceEvents=0;

  w.addEventListener(
    'lidyachat:balance-refresh',
    ()=>balanceEvents++
  );

  notice();

  assert(status().includes('iptal bildirimi'));
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 15: Cancellation retains payment lock');

  notice({state:'pending'});

  assert(status().includes('bekleyen ödeme'));
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 16: Pending payment remains locked');

  notice({state:'receipt_observed'});

  assert(status().includes('Sunucu doğrulaması'));
  assert.equal(balanceEvents,0);

  console.log('PASS 17: Receipt notice cannot credit');

  notice({state:'payment_unknown'});

  assert(status().includes('Tekrar ödeme yapmayın'));

  console.log('PASS 18: Unknown payment warning');

  const previousMessage=status();

  notice({productId:'welcome_bronze_v1'});

  assert.equal(status(),previousMessage);

  console.log('PASS 19: Wrong product rejected');

  notice({googleVerified:true});

  assert.equal(status(),previousMessage);

  console.log('PASS 20: Forged verification rejected');

  notice({repurchaseAllowed:true});

  assert.equal(status(),previousMessage);
  assert(buttons().every(b=>b.disabled));

  console.log('PASS 21: Forged repurchase permission rejected');

  notice({credited:true});

  assert.equal(status(),previousMessage);
  assert.equal(balanceEvents,0);

  console.log('PASS 22: Forged credit rejected');

  notice({advisoryOnly:false});
  notice({state:'<script>alert(1)</script>'});

  assert.equal(status(),previousMessage);

  console.log('PASS 23: Invalid notice rejected');

  account='c'.repeat(64);

  notice();

  assert.equal(status(),previousMessage);

  w.dispatchEvent(new w.Event('erischat:auth'));

  await settle();

  assert(!d.querySelector('.lwp-overlay'));

  console.log('PASS 24: Account switch isolation');

  launchEnabled=true;
  blockedGold=false;

  await open();

  const beforeRetry=launchCalls.length;

  buttons()[2].click();

  assert.equal(launchCalls.length,beforeRetry+1);

  blockedGold=true;

  assert(timeoutFn);
  timeoutFn();

  await settle();

  assert.equal(buttons()[2].disabled,true);

  time+=5000;
  tick();

  await settle();

  assert.equal(buttons()[2].disabled,true);

  console.log(
    'PASS: V2310 unresolved payment remains blocked'
  );

  blockedGold=false;

  time+=5000;
  tick();

  await settle();

  assert.equal(buttons()[2].disabled,false);
  assert.equal(launchCalls.length,beforeRetry+1);

  console.log(
    'PASS: V2310 automatic checkout recheck'
  );

  close();

  launchEnabled=false;
  await open();

  const beforeExpiry=cancellations;
  const beforePrepare=calls.length;
  const beforeLaunch=launchCalls.length;
  const expiredButton=buttons()[2];
  expiredButton.click();
  assert.equal(calls.length,beforePrepare+1);
  const expiredRequest=calls.at(-1);
  assert(timeoutFn);

  time+=121000;
  seconds=0;
  tick();

  assert(!d.querySelector('.lwp-overlay'));
  assert.equal(trigger.hidden,false);
  assert.equal(cancellations,beforeExpiry+1);
  assert.equal(timeoutFn,null);
  await settle();
  await open();
  assert(d.querySelector('.lwp-preview-overlay'));
  assert.equal(d.querySelectorAll('.lwp-card').length,3);
  assert.equal(buttons().length,0);
  assert.equal(d.querySelector('[data-wp-time]'),null);
  expiredButton.dispatchEvent(new w.Event('click'));
  reply(expiredRequest,{launchAllowed:true});
  notice({credited:true});
  await settle();
  assert(d.querySelector('.lwp-preview-overlay'));
  assert.equal(buttons().length,0);
  assert.equal(calls.length,beforePrepare+1);
  assert.equal(launchCalls.length,beforeLaunch);
  assert.equal(balanceEvents,0);
  account='';
  tick();
  assert(trigger.hidden);
  assert(!d.querySelector('.lwp-overlay'));

  console.log('PASS 12: Campaign expiry cancellation and read-only preview');

  console.log(
    '=== WELCOME CHECKOUT DOM V11.3: 24/24 PASS ==='
  );

 }finally{
   w.close();
 }
})().catch(error=>{
 console.error(error);
 process.exitCode=1;
});
