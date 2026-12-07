'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const dom=new JSDOM('<main id="body"></main>',{url:'https://www.lidyachat.com',runScripts:'outside-only'});
const w=dom.window,body=w.document.querySelector('#body');let lang='tr',fail=false,stock=3,actions=[],calls=[];
w.LidyaI18n={language:()=>lang};w.confirm=()=>true;
w.ErisPlatform={api:async(path,opts)=>{
 calls.push(path);let payload=opts?.body?JSON.parse(opts.body):null;
 if(path==='/me/gift-bag')return {items:[...(stock?[{gift_key:'rose',quantity:stock,kind:'gift',presentation:{name:'Gül'},sendable_quantity:stock}]:[]),{gift_key:'market:abc',quantity:1,kind:'market',entitlement:{type:'avatar',asset_key:'a',duration:1,duration_unit:'months'},market_display:{name:'Altın avatar'}}]};
 if(path.startsWith('/discover/search?'))return {items:[{user_id:'me',nickname:'Kendim',public_id:'1'},{user_id:'other',nickname:'Arkadaş',public_id:'1234567890'}]};
 if(path==='/conversations')return {id:'dm_me_other'};
 if(path.startsWith('/me/gift-bag/history'))return {items:[{gift_key:'rose',delta:-1,created_at:'2026-12-01T12:00:00Z'}]};
 if(path==='/me/gift-bag/transfer'||path==='/messages/dm_me_other/gifts'||path==='/me/gift-bag/redeem') {actions.push({path,payload});if(fail){fail=false;throw Error('network timeout')}if(path!=='/me/gift-bag/redeem')stock--;return {ok:true}}
 throw Error('Unexpected '+path);
}};
w.eval(fs.readFileSync('frontend/profile-gift-bag-v1.js','utf8'));

{
 const d=new JSDOM(
  '<html><body><section id="profile"></section></body></html>',
  {url:'https://www.lidyachat.com',
   runScripts:'outside-only',
   pretendToBeVisual:true}
 );
 const x=d.window;
 let language='tr';

 try {
  x.LidyaI18n={
   language:()=>language,
   t:k=>k
  };

  for(const f of [
   'lidya-button-catalog-v2.js',
   'lidya-button-supplement-v21.js',
   'lidya-button-art-v2.js',
   'profile-gift-bag-v1.js',
   'profile-hub.js'
  ]) x.eval(fs.readFileSync('frontend/'+f,'utf8'));

  x.document.dispatchEvent(
   new x.Event('DOMContentLoaded')
  );

  const b=x.document.querySelector(
   'button[data-tab="gift-bag"]'
  );

  assert(b);

  const action=b.onclick;

  for(const theme of ['light','dark']){
   x.document.documentElement.dataset.erisTheme=theme;

   for(language of ['tr','az']){
    x.dispatchEvent(
     new x.Event('lidyachat:language-change')
    );

    x.LidyaButtonArt.refresh();

    assert.equal(b.dataset.lubArt,'profile-gifts');
    assert.equal(b.dataset.lubKind,'profile');
    assert.equal(b.dataset.lubFormat,'card');
    assert.equal(b.dataset.lubMotif,'gift');

    assert.equal(
     b.querySelector('span').textContent,
     'Çanta'
    );

    assert.equal(b.onclick,action);
   }
  }

  console.log('PASS: Premium profile button TR/AZ, light/dark');
 }finally{
  x.close();
 }
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const click=(label,root=body)=>{const b=[...root.querySelectorAll('button')].find(b=>b.textContent===label);assert(b,label);assert(!b.disabled,label+' disabled');b.click()};
const search=async(label)=>{click(label);let inp=body.querySelector('input[type=search]');inp.value='Ark';click('Ara');await tick();assert(!body.textContent.includes('Kendim ·'));click('Arkadaş · 1234567890');};
(async()=>{
 await w.LidyaProfileGiftBag.render(body,{id:'me'},()=>true);
 assert(body.textContent.includes('Altın avatar'));
 click('Hediyeler');
 assert(body.textContent.includes('Gül'));assert(!body.textContent.includes('Altın avatar'));assert.equal(actions.length,0);assert(!calls.some(p=>p.includes('/rooms/')));
 click('Mağaza hediyeleri');await tick();assert(body.textContent.includes('Altın avatar'));assert(!body.textContent.includes('Gül'));click('Kendim kullan');await tick();await tick();assert.equal(actions[0].path,'/me/gift-bag/redeem');assert.equal(actions[0].payload.room_id,null);
 click('Hediyeler');await search('Başkasına gönder');fail=true;click('Gönder');await tick();await tick();assert(body.textContent.includes('Bekleyen işlem'));let first=actions.at(-1).payload.request_id;
 await w.LidyaProfileGiftBag.render(body,{id:'me'},()=>true);click('Aynı işlemi tekrar dene');await tick();await tick();assert.equal(actions.at(-1).payload.request_id,first);assert.equal(actions.at(-1).payload.recipient_id,'other');assert(!body.textContent.includes('Bekleyen işlem'));
 click('Hediyeler');await search('DM hediyesi gönder');click('Gönder');await tick();await tick();assert.equal(actions.at(-1).path,'/messages/dm_me_other/gifts');assert(actions.at(-1).payload.bag_request_id);assert.equal(actions.at(-1).payload.quantity,1);
 click('Geçmiş');await tick();assert(body.textContent.includes('-1'));click('Yenile');await tick();assert(![...body.querySelectorAll('button')].find(b=>b.textContent==='Yenile').disabled);
 lang='az';await w.LidyaProfileGiftBag.render(body,{id:'me'},()=>true);assert(body.textContent.includes('Çanta'));assert(body.textContent.includes('Hədiyyələr'));
 console.log('PASS: profile bag independent of room, categories, market activation, user search, persistent retry, DM, history, AZ');dom.window.close();
})().catch(e=>{console.error(e);dom.window.close();process.exitCode=1});
