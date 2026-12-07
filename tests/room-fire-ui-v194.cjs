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

w.ErisCurrentRoomId='test-room';
w.LidyaI18n={language:()=>language};
w.LidyaRoomFire={refresh:async()=>{}};
w.toast=()=>{};
w.confirm=()=>true;

w.ErisPlatform={
 api:async(path,options)=>{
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

async function main(){

 publish(state());
 assert.equal(control(),null);
 console.log('PASS: Unauthorized control hidden');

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

 control().click();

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

 console.log('PASS: Free membership request');

 publish(state({
  can_subscribe:true,
  price_lidya:1500
 }));

 control().click();

 assert.equal(
  d.querySelector('.lrf-dialog div button').disabled,
  true
 );

 assert.equal(requests.length,1);

 w.LidyaRoomFireControls.close();

 console.log('PASS: Paid membership remains disabled');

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

 w.LidyaRoomFireControls.close();

 console.log('PASS: Three-option staff menu');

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

 assert.equal(control(),null);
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
