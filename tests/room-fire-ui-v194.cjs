const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const dom=new JSDOM(`
<div id="erisRoomSurface" class="show">
 <div class="eris-room-top">
  <button id="erisRoomLevel">Seviye 1</button>
  <button id="erisRoomMoreTop">...</button>
 </div>
</div>
`,{
 url:'https://lidyachat.com/',
 runScripts:'outside-only'
});

const w=dom.window;
const d=w.document;

let language='tr';
let requests=[];
let walletRefreshes=0;
let token='test-session';
let failWalletRefresh=false;

w.ErisAuth={getToken:()=>token};

w.ErisProfile={
 refresh:async()=>{
  walletRefreshes++;
  if(failWalletRefresh){
   throw new Error('Simulated refresh error');
  }
 }
};

w.ErisCurrentRoomId='test-room';
w.LidyaI18n={language:()=>language};
w.LidyaRoomFire={refresh:async()=>{}};
w.toast=()=>{};
w.confirm=()=>true;

w.ErisPlatform={
 api:async(path,options)=>{
  if(path.includes('/membership/members?')){
   return {
    staff:[{user_id:'owner',nickname:'Owner',role:'owner'}],
    members:[{user_id:'member',nickname:'Member',role:'member'}],
    next_offset:null
   };
  }

  requests.push({path,options});

  return {
   enabled:true,
   can_set_price:true,
   price_lidya:0
  };
 }
};

// jsdom does not implement the native dialog UI.
w.HTMLDialogElement.prototype.showModal=function(){
 this.setAttribute('open','');
};

w.HTMLDialogElement.prototype.close=function(){
 this.removeAttribute('open');
 this.dispatchEvent(new w.Event('close'));
};

for(const file of [
 'room-fire-controls.js',
 'room-fire-menu.js',
 'room-fire-price.js'
]){
 w.eval(fs.readFileSync('frontend/'+file,'utf8'));
}

const state=(membership={},fire={})=>({
 roomId:'test-room',
 membership:{
  enabled:true,
  can_subscribe:false,
  price_lidya:0,
  ...membership
 },
 fire:{
  enabled:true,
  can_manage:false,
  active_fire:null,
  ...fire
 }
});

function publish(detail){
 w.dispatchEvent(new w.CustomEvent(
  'lidyachat:room-fire-state',{detail}
 ));
}

const control=()=>d.getElementById(
 'lidyaRoomFireControl'
);

const active=()=>d.getElementById(
 'lidyaRoomFireActive'
);

const tick=()=>new Promise(resolve=>
 setImmediate(resolve)
);

function openJoin(){
 control().click();
 const join=[...d.querySelectorAll('.lrf-dialog button')]
  .find(b=>['Üye ol','Üzv ol'].includes(b.textContent));
 assert.ok(join);
 join.click();
}

async function main(){

 publish(state());
 assert.equal(control().dataset.kind,'member');
 control().click();
 await tick();
 assert.match(d.querySelector('.lrf-dialog').textContent,/Member/);
 w.LidyaRoomFireControls.close();
 console.log('PASS: Nonmember can view permanent members');

 publish(state({can_subscribe:true}));

 assert.equal(control().dataset.kind,'member');
 assert.equal(control().textContent.trim(),'');
 assert.ok(control().querySelector(
  'img[src$="member-icon.png"]'
 ));
 assert.equal(
  control().previousElementSibling.id,
  'erisRoomLevel'
 );

 console.log('PASS: Avatar plus only and correct placement');

 openJoin();

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Odaya Üye Ol/
 );

 assert.match(
  d.querySelector('.lrf-price').textContent,
  /Ücretsiz/
 );

 d.querySelector('.lrf-dialog div button').click();
 await tick();

 assert.equal(requests.length,1);
 assert.equal(
  requests[0].path,
  '/rooms/test-room/membership/join'
 );
 assert.equal(
  JSON.parse(requests[0].options.body).expected_price,
  0
 );

 assert.equal(walletRefreshes,0);

 console.log('PASS: Free membership request');

 publish(state({
  can_subscribe:true,
  price_lidya:1500
 }));

 openJoin();

 assert.equal(
  d.querySelector('.lrf-dialog div button').disabled,
  true
 );

 assert.equal(requests.length,1);

 w.LidyaRoomFireControls.close();

 console.log('PASS: Paid membership remains disabled');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:1500
 }));

 openJoin();

 const paidButton=d.querySelector(
  '.lrf-dialog div button'
 );

 assert.equal(paidButton.disabled,false);

 assert.match(
  d.querySelector('.lrf-price').textContent,
  /1[.,]500 Lidya/
 );

 failWalletRefresh=true;

 paidButton.click();
 paidButton.click();

 await tick();

 assert.equal(requests.length,2);

 assert.equal(
  JSON.parse(requests[1].options.body).expected_price,
  1500
 );

 assert.equal(walletRefreshes,1);
 assert.equal(d.querySelector('.lrf-dialog'),null);

 failWalletRefresh=false;

 console.log('PASS: Wallet refresh requested after payment');
 console.log('PASS: Refresh failure cannot reverse successful purchase');
 console.log('PASS: Paid confirmation and duplicate protection');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:1500
 }));

 openJoin();

 const stale=d.querySelector('.lrf-dialog div button');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:2000
 }));

 stale.click();
 await tick();

 assert.equal(requests.length,2);
 assert.equal(d.querySelector('.lrf-dialog'),null);

 console.log('PASS: Changed price requires new confirmation');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:1500
 }));

 openJoin();

 const disabled=d.querySelector('.lrf-dialog div button');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:false,
  price_lidya:1500
 }));

 disabled.click();
 await tick();

 assert.equal(requests.length,2);

 console.log('PASS: Server activation change prevents payment');

 language='az';

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:1500
 }));

 openJoin();

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Otağa üzv ol/
 );

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Üzvlük daimidir/
 );

 w.LidyaRoomFireControls.close();

 language='tr';

 console.log('PASS: Azerbaijani paid membership confirmation');

 publish(state({
  can_subscribe:true,
  paid_membership_enabled:true,
  price_lidya:1500
 }));

 openJoin();

 const oldSessionButton=d.querySelector(
  '.lrf-dialog div button'
 );

 token='new-session';

 oldSessionButton.click();
 await tick();

 assert.equal(requests.length,2);
 assert.equal(walletRefreshes,1);

 console.log('PASS: Stale session cannot purchase');


 const staff={
  can_manage:true,
  start_enabled:true,
  can_start_followers:true,
  can_start_normal:true,
  can_start_purple:true,
  purple_rights:3,
  gift_progress:950,
  followers_remaining:0,
  normal_remaining:0
 };

 publish(state({},staff));

 assert.ok(control().querySelector(
  'img[src$="fire-badge.png"]'
 ));

 control().click();

 assert.equal(
  d.querySelectorAll('.lrf-option').length,3
 );

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Normal Ateş/
 );

 const dismiss=d.querySelector('.lrf-dialog .lrf-close');
 assert.ok(dismiss);
 assert.equal(dismiss.getAttribute('aria-label'),'Kapat');

 const requestCount=requests.length;
 dismiss.click();

 assert.equal(d.querySelector('.lrf-dialog'),null);
 assert.equal(requests.length,requestCount);

 console.log('PASS: Close X without fire mutation');
 console.log('PASS: Three-option staff menu');

 publish(state({},staff));
 control().click();

 const roster=[...d.querySelectorAll('.lrf-dialog button')]
  .find(b=>b.textContent==='Oda Üyeleri');
 assert.ok(roster);
 roster.click();
 await tick();

 assert.match(d.querySelector('.lrf-dialog').textContent,/Member/);
 assert.match(d.querySelector('.lrf-dialog').textContent,/Owner/);
 w.LidyaRoomFireControls.close();

 console.log('PASS: Staff can view members');

 publish(state({is_permanent_member:true,can_leave:true}));
 assert.equal(control().dataset.kind,'member');
 control().click();
 await tick();

 assert.match(d.querySelector('.lrf-dialog').textContent,/Member/);

 const leave=[...d.querySelectorAll('.lrf-dialog button')]
  .find(b=>b.textContent==='Üyelikten ayrıl');
 assert.ok(leave);

 const before=requests.length;

 w.confirm=()=>false;
 leave.click();
 assert.equal(requests.length,before);

 w.confirm=()=>true;
 leave.click();
 leave.click();
 await tick();

 assert.equal(requests.length,before+1);
 assert.equal(requests.at(-1).path,
  '/rooms/test-room/membership/leave');
 assert.equal(d.querySelector('.lrf-dialog'),null);

 console.log('PASS: Member leave confirmation and duplicate protection');


 publish(state({},{
  ...staff,
  active_fire:{
   kind:'normal',arrived:4,target:10
  }
 }));

 const img=control().querySelector(
  'img[src$="normal.gif"]'
 );

 assert.ok(img);
 assert.equal(
  control().querySelector('.lrf-counter').textContent,
  '4/10'
 );

 publish(state({},{
  ...staff,
  active_fire:{
   kind:'normal',arrived:5,target:10
  }
 }));

 assert.equal(control().querySelector(
  'img[src$="normal.gif"]'
 ),img);

 console.log('PASS: Animation preserved between updates');

 publish(state({},{
  active_fire:{
   kind:'purple',arrived:18,target:30
  }
 }));

 assert.equal(control().dataset.kind,'member');
 assert.ok(active().querySelector(
  'img[src$="purple.gif"]'
 ));
 assert.equal(
  active().querySelector('.lrf-counter').textContent,
  '18/30'
 );

 publish(state());
 assert.equal(active(),null);

 console.log('PASS: Public purple counter and cleanup');

 publish(state({},staff));

 language='az';

 w.dispatchEvent(new w.CustomEvent(
  'lidyachat:language-change'
 ));

 control().click();

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Otaq alovu/
 );

 assert.match(
  d.querySelector('.lrf-dialog').textContent,
  /Bənövşəyi alov/
 );

 w.dispatchEvent(new w.Event(
  'erischat:room-closing'
 ));

 assert.equal(
  d.querySelector('.lrf-dialog'),null
 );

 console.log('PASS: Immediate membership dialog cleanup');

 w.dispatchEvent(new w.Event(
  'erischat:room-closed'
 ));

 assert.equal(control(),null);
 assert.equal(active(),null);
 assert.equal(d.querySelector('.lrf-dialog'),null);

 console.log('PASS: Azerbaijani menu and room cleanup');

 const body=d.createElement('div');

 body.innerHTML=`
 <div class="room-v3-control-card">
  <button data-level-seat-permission></button>
 </div>`;

 d.body.append(body);

 await w.LidyaRoomFirePrice.mount(
  body,{is_owner:false}
 );

 assert.equal(
  body.querySelector('[data-room-fire-price]'),
  null
 );

 await w.LidyaRoomFirePrice.mount(
  body,{is_owner:true}
 );

 const card=body.querySelector(
  '[data-room-fire-price]'
 );

 assert.ok(card);
 assert.equal(
  card.nextElementSibling.className,
  'room-v3-control-card'
 );

 console.log('PASS: Owner-only price control placement');
 console.log('PASS: All UI assertions passed');
}

main().catch(error=>{
 console.error(error);
 process.exitCode=1;
}).finally(()=>w.close());
