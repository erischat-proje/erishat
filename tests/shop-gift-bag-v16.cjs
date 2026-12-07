const fs=require('node:fs');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');

const source=p=>fs.readFileSync(p,'utf8');

const settle=async()=>{
 for(let i=0;i<8;i++){
  await new Promise(r=>setImmediate(r));
 }
};

function browser(html){
 return new JSDOM(html,{
  url:'https://example.test/',
  runScripts:'outside-only',
  pretendToBeVisual:true
 });
}

async function shopTest(){
 const dom=browser('<body></body>');
 const w=dom.window,d=w.document;

 try{
  let token='account-1';
  let posts=[];
  let fail=true;
  let language='tr';

  const item={
   type:'frame',
   asset_key:'test.webp',
   name:'Test Frame'
  };

  const me={
   id:'buyer',
   lidya:20000,
   total_lidya:25000
  };

  w.LidyaI18n={
   language:()=>language,
   t:k=>k
  };

  w.ErisChatCosmetics={
   assetUrl:x=>x
  };

  w.confirm=()=>true;

  w.ErisPlatform={
   getAccessToken:()=>token,
   api:async(path,options)=>{
    if(path==='/me')return me;

    if(path.includes('/options?')){
     return {items:[
      [1,5200],[3,15000],
      [6,25000],[12,45000]
     ].map(([duration,price])=>({
      ...item,
      key:'market:'+duration,
      duration,
      duration_unit:'months',
      price
     }))};
    }

    if(path.startsWith('/discover/search?')){
     return {items:[
      {user_id:'buyer',nickname:'Self'},
      {user_id:'recipient',nickname:'Recipient'}
     ]};
    }

    if(path.endsWith('/purchase')){
     const p=JSON.parse(options.body);
     posts.push(p);

     if(fail){
      fail=false;
      throw Error('Network failure');
     }

     return {
      ok:true,
      delivery:'gift_bag',
      recipient_id:p.recipient_id,
      item_key:p.item_key,
      spent:p.expected_price
     };
    }

    throw Error(path);
   }
  };

  const code=source(
   'frontend/shop-expansion-live.js'
  );

  w.eval(code.replace(
   /\}\)\(\);\s*$/,
   'window.testOpenShopGift=openShopGift;})();'
  ));

  await w.testOpenShopGift(item,me);

  const q=s=>d.querySelector(s);
  const all=s=>[...d.querySelectorAll(s)];

  assert.equal(all('.sg-options button').length,4);
  assert.equal(q('.sg-send').disabled,true);

  q('.sg-search input').value='recipient';

  q('.sg-search').dispatchEvent(
   new w.Event('submit',{
    bubbles:true,cancelable:true
   })
  );

  await settle();

  assert.equal(all('.sg-results button').length,1);
  q('.sg-results button').click();

  all('.sg-options button')[2].click();
  assert.equal(q('.sg-send').disabled,true);

  all('.sg-options button')[1].click();
  assert.equal(q('.sg-send').disabled,false);

  q('.sg-send').click();
  await settle();

  assert.equal(posts.length,1);
  assert.equal(posts[0].expected_price,15000);

  const key='lidya-shop-gift-pending-v1:buyer';

  assert(w.localStorage.getItem(key));

  q('.sg-send').click();
  await settle();

  assert.equal(posts.length,2);
  assert.deepEqual(posts[0],posts[1]);
  assert.equal(w.localStorage.getItem(key),null);
  assert.equal(q('#shopGiftV13'),null);

  console.log('PASS: Duration selection');
  console.log('PASS: Recipient required');
  console.log('PASS: Self gift excluded');
  console.log('PASS: Normal balance restriction');
  console.log('PASS: Exact retry identity');
  console.log('PASS: Delivery confirmation');

  language='az';

  await w.testOpenShopGift(item,me);

  assert.equal(
   q('.sg-head h2').textContent,
   'Hədiyyə et'
  );

  token='account-2';

  w.dispatchEvent(new w.Event('erischat:auth'));

  assert.equal(q('#shopGiftV13'),null);

  console.log('PASS: Azerbaijani modal');
  console.log('PASS: Account change closes modal');

 }finally{
  dom.window.close();
 }
}

async function bagTest(){
 const dom=browser(`
  <button id="lidyaGlobalBag">
   <span>Çanta</span>
   <svg viewBox="0 0 24 24"></svg>
  </button>
  <div id="erisRoomSurface">
   <header class="eris-room-top">
    <button class="lidya-surface-bag">
     <span>Old bag</span>
    </button>
   </header>
  </div>
  <div id="erischatGiftPanel">
   <div class="agora-picker-body"></div>
  </div>
  <div id="chat">
   <header class="chatHead"></header>
  </div>
  <div class="gv-fit">
   <header><button data-close>×</button></header>
  </div>
 `);

 const w=dom.window,d=w.document;

 try{
  let token='buyer';
  let unread=3;

  w.LidyaI18n={language:()=> 'tr'};

  w.ErisPlatform={
   getAccessToken:()=>token,
   api:async path=>{
    if(path.endsWith('/inbox')){
     return {
      unread,
      anchor:unread?10:0,
      notifications_enabled:true
     };
    }

    throw Error(path);
   }
  };

  let opened=0;

  w.ErisProfileHub={
   show(key){
    assert.equal(key,'gift-bag');
    opened++;
   }
  };

  w.eval(source(
   'frontend/profile-gift-bag-v1.js'
  ));

  await settle();

  await new Promise(r=>setTimeout(r,100));

  const global=d.querySelector('#lidyaGlobalBag');

  assert.equal(
   global.querySelector('.lgb-notice-count')
    .textContent,'3'
  );

  assert.equal(
   d.querySelector(
    '.eris-room-top .lidya-surface-bag'
   ),null
  );

  const room=d.querySelector(
   '#erischatGiftPanel .agora-picker-body .lidya-surface-bag'
  );

  const dm=d.querySelector(
   '#chat .chatHead .lidya-surface-bag'
  );

  assert(dm);
  assert(room);
  assert(room.classList.contains('lidya-room-gift-bag'));

  assert.equal(
   d.querySelectorAll(
    '#erischatGiftPanel .lidya-surface-bag'
   ).length,1
  );

  const game=d.querySelector(
   '.gv-fit .lidya-surface-bag'
  );

  assert(room);
  assert(game);

  assert.equal(
   game.querySelector('.lgb-notice-count')
    .textContent,'3'
  );

  assert(d.querySelector('#lidyaGiftNotice'));

  let pickerClosed=0;

  w.ErisRoomGiftUI={
   close(){pickerClosed++}
  };

  room.click();
  game.click();
  dm.click();

  assert.equal(opened,3);
  assert.equal(pickerClosed,1);

  const panel=d.querySelector('#erischatGiftPanel');

  panel.setAttribute('data-lrv-pick','1');

  await new Promise(r=>setTimeout(r,100));

  assert.equal(
   panel.querySelector('.lidya-surface-bag'),null
  );

  panel.removeAttribute('data-lrv-pick');

  await new Promise(r=>setTimeout(r,100));

  assert.equal(
   panel.querySelectorAll('.lidya-surface-bag').length,1
  );

  console.log('PASS: Room header bag removed');
  console.log('PASS: Reward picker isolation');
  console.log('PASS: DM bag access');
  console.log('PASS: Gift picker closes before opening bag');

  token=null;
  unread=0;

  w.dispatchEvent(new w.Event('erischat:auth'));

  await settle();

  assert.equal(global.hidden,true);
  assert.equal(d.querySelector('#lidyaGiftNotice'),null);

  assert.equal(
   global.querySelector('.lgb-notice-count').hidden,
   true
  );

  console.log('PASS: Global bag counter');
  console.log('PASS: Room gift picker bag access');
  console.log('PASS: Game bag access');
  console.log('PASS: Incoming gift popup');
  console.log('PASS: Logout clears badge and popup');

 }finally{
  dom.window.close();
 }
}

(async()=>{
 await shopTest();
 await bagTest();
 console.log('PASS: Shop gift DOM regression');
})().catch(e=>{
 console.error(e);
 process.exitCode=1;
});
