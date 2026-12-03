const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');const {JSDOM}=require(process.env.ERIS_JSDOM_MODULE||'jsdom');
const tick=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r))};
async function setup(){const dom=new JSDOM('<div id="rooms"></div><div id="realRooms"></div><div id="followingRooms"></div><div id="people"></div>',{url:'https://www.erischat.com',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,d=w.document;let session='first';let data={rooms:[{id:'r1',name:'İstanbul',public_id:'101',member_count:8,daily_gift_lidya:'20',locked:true},{id:'r2',name:'Ankara',public_id:'102',member_count:3,daily_gift_lidya:'10',locked:false}],following:[],people:[{user_id:'far',nickname:'Ali',distance_km:15},{user_id:'near',nickname:'Zeynep',distance_km:2}],gender_filter:'any'};const profiles=[],rooms=[],sockets=[];w.setInterval=()=>0;w.WebSocket=class{constructor(){this.readyState=0;sockets.push(this)}close(){this.onclose?.()}send(){}};w.ErisSocialMedia={icon:()=>''};w.ErisPlatform={getAccessToken:()=>session,getRealtimeUrl:()=> 'wss://api.test',api:async p=>p==='/discover/snapshot'?data:{},setDiscovery:async()=>{},setLocation:async()=>{}};w.openUserProfile=id=>profiles.push(id);w.openRoom=id=>rooms.push(id);w.toast=()=>{};w.eval(fs.readFileSync('frontend/discovery-live.js','utf8'));await tick();return {w,d,profiles,rooms,setData:v=>data=v,snapshot:v=>{data=v;sockets.at(-1).onmessage({data:JSON.stringify({...v,type:'discovery_snapshot'})})},session:v=>{session=v;w.dispatchEvent(new w.Event('erischat:auth-state'))},data,close:()=>dom.window.close()}}
test('rooms search ID/open filter/order preserve room navigation and home layout',async()=>{const h=await setup();try{const tools=h.d.querySelector('#rooms [data-room-tools]');assert.ok(tools);assert.equal(h.d.querySelector('#realRooms [data-room-tools]'),null);tools.querySelector('input').value='102';tools.querySelector('input').dispatchEvent(new h.w.Event('input'));assert.equal(h.d.querySelectorAll('#rooms .room').length,1);h.d.querySelector('#rooms .room').click();assert.deepEqual(h.rooms,['r2']);tools.querySelector('input').value='';tools.querySelector('select').value='open';tools.querySelector('select').dispatchEvent(new h.w.Event('input'));assert.equal(h.d.querySelectorAll('#rooms .room').length,1);assert.match(tools.textContent,/1 aktif oda/)}finally{h.close()}});
test('person search/radius/sort use only authorized server snapshot and preserve profile action',async()=>{const h=await setup();try{const box=h.d.querySelector('#people .ec-directory-tools');assert.match(h.d.querySelector('#people [data-discovery-people]').textContent,/Zeynep.*Ali/);box.querySelector('select').value='5';box.querySelector('select').dispatchEvent(new h.w.Event('input'));assert.equal(h.d.querySelectorAll('.ec-person-card').length,1);h.d.querySelector('.ec-person-card').click();assert.deepEqual(h.profiles,['near']);box.querySelector('input').value='ali';box.querySelector('input').dispatchEvent(new h.w.Event('input'));assert.equal(h.d.querySelectorAll('.ec-person-card').length,0)}finally{h.close()}});
test('live snapshots retain filters and refresh result counts',async()=>{const h=await setup();try{const input=h.d.querySelector('#rooms input');input.value='İSTANBUL';input.dispatchEvent(new h.w.Event('input'));h.snapshot({...h.data,rooms:[...h.data.rooms,{id:'r3',name:'İstanbul 2',public_id:'103',member_count:1,locked:false}]});assert.equal(input.value,'İSTANBUL');assert.equal(h.d.querySelectorAll('#rooms .room').length,2)}finally{h.close()}});
test('logout immediately purges rooms, people and snapshot filter caches',async()=>{const h=await setup();try{h.session('');await tick();assert.equal(h.d.querySelectorAll('.room,.ec-person-card').length,0);assert.match(h.d.getElementById('people').textContent,/giriş yap/)}finally{h.close()}});

test('V4 avatars frames and followed people',async()=>{
  const h=await setup();
  try{
    const person={
      user_id:'u1',nickname:'Test',
      avatar_asset:'/assets/avatar.webp',
      frame_asset:'/assets/frame.webp',
      online:false,is_following:true
    };

    h.snapshot({
      ...h.data,
      people:[{...person,online:true}],
      following_people:[person],
      following:[{
        id:'saved',name:'Saved room',
        owner_id:'u1',
        owner_avatar_asset:person.avatar_asset,
        owner_frame_asset:person.frame_asset,
        member_count:0,is_following:true
      }]
    });

    assert.ok(h.d.querySelector(
      '#people .ec-discovery-avatar-img'
    ));

    assert.ok(h.d.querySelector(
      '#people .ec-discovery-frame-img'
    ));

    assert.ok(h.d.querySelector(
      '#followingRooms .room .ec-discovery-avatar-img'
    ));

    assert.ok(h.d.querySelector(
      '#followingRooms .room .ec-discovery-frame-img'
    ));

    const section=h.d.querySelector(
      '[data-following-people]'
    );

    assert.match(section.textContent,/Çevrim dışı/);
    section.querySelector('.ec-person-card').click();
    assert.deepEqual(h.profiles,['u1']);

    const requests=[];
    const original=h.w.ErisPlatform.api;

    h.w.ErisPlatform.api=async(path,options)=>{
      if(path==='/users/u1/follow'){
        requests.push([path,options.method]);
        h.setData({
          ...h.data,
          following_people:[]
        });
        return {following:false};
      }
      return original(path,options);
    };

    section.querySelector('.ec-discovery-follow').click();
    await tick();

    assert.deepEqual(requests,[
      ['/users/u1/follow','DELETE']
    ]);

    assert.equal(section.querySelectorAll(
      '.ec-person-card'
    ).length,0);

  }finally{h.close()}
});
