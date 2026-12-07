'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {JSDOM}=require('jsdom');
(async()=>{const dom=new JSDOM('<div id="erisRoomSurface" class="show"><div class="eris-room-quick-actions"><button id="erisRoomGift">Hediye</button></div><div id="erisLiveChat"></div><div class="eris-room-compose"><button id="erisLiveSend">Gönder</button></div></div>',{url:'https://example.test/erischat-main.html',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;try{let sends=0,gifts=0;d.querySelector('#erisLiveSend').onclick=()=>sends++;d.querySelector('#erisRoomGift').onclick=()=>gifts++;let clock=0,nextTimer=0;const timers=new Map();
const timer=(f,ms,repeat)=>{const id=++nextTimer;timers.set(id,{f,at:clock+ms,ms,repeat});return id;};
w.setTimeout=(f,ms)=>timer(f,ms,false);w.setInterval=(f,ms)=>timer(f,ms,true);w.clearTimeout=w.clearInterval=id=>timers.delete(id);
const advance=ms=>{const end=clock+ms;while(true){const pending=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at);if(!pending.length)break;const [id,t]=pending[0];clock=t.at;if(t.repeat)t.at+=t.ms;else timers.delete(id);t.f();}clock=end;};
let lang='tr';w.LidyaI18n={
 language:()=>lang,
 t:k=>k,
 apply:()=>{},
 rawText:(node,text)=>{
  if(node)node.textContent=text;
 }
};w.eval(fs.readFileSync(path.join(__dirname,'../frontend/room-rain-v1.js'),'utf8'));await new Promise(r=>setTimeout(r,0));const q=s=>d.querySelector(s);assert.equal(q('#lrv-wrap').nextElementSibling.id,'erisRoomGift');assert.equal(q('#lrv-timer').textContent,'');q('#erisLiveSend').click();q('#erisRoomGift').click();assert.equal(sends,1);assert.equal(gifts,1);assert(q('#erisLiveSend').classList.contains('lrv-send'));q('#lrv-open').click();assert.equal(d.querySelectorAll('[data-lrv-choice^="amount-"]').length,4);assert.equal(d.querySelectorAll('[data-lrv-choice^="time-"]').length,3);
assert.equal(q('[data-lrv-choice="time-0"]').textContent,'Şimdi');
assert.equal(q('[data-lrv-choice="time-0"]').getAttribute('aria-pressed'),'true');
assert(q('[data-lrv-choice="time-5"]').disabled);
assert(q('[data-lrv-choice="time-15"]').disabled);w.ErisCurrentRoomId='test-room';

let giftPosts=0;

w.ErisPlatform={
 getMe:async()=>({lidya:10000}),

 api:async(url,options)=>{
  if(options?.method==='POST')giftPosts++;
  return {items:[]};
 }
};

w.ErisGiftArt={
 url:()=>'/assets/test-rose.webp'
};

w.ErisRoomGift={
 catalog:async id=>{
  assert.equal(id,'test-room');

  return [{
   gift_key:'test-rose',
   name:'Test Rose',
   unit_price:10
  }];
 }
};

w.eval(fs.readFileSync(
 path.join(
  __dirname,
  '../frontend/room-gift-ui-live.js'
 ),
 'utf8'
));

q('[data-lrv-choice="gift"]').click();

assert(!q('.lrv-chest input[type="search"]'));
assert(!q('.lrv-chest select'));
assert(q('[data-lrv-chest-add="gift"]').disabled);

q('[data-lrv-chest-catalog]').click();

await new Promise(resolve=>setImmediate(resolve));

assert(q('#erischatGiftPanel.show[data-lrv-pick]'));
assert.equal(q('.lrv-overlay').style.display,'none');

q('#erischatGiftPanel .egp-close').click();

assert(!q('#erischatGiftPanel.show'));
assert.equal(q('.lrv-overlay').style.display,'');
assert(q('[data-lrv-chest-add="gift"]').disabled);

q('[data-lrv-chest-add="coin"]').click();

q('[data-lrv-chest-catalog]').click();

await new Promise(resolve=>setImmediate(resolve));

assert(
 q('[data-gift="test-rose"] img')
  .src.endsWith('test-rose.webp')
);

q('[data-gift="test-rose"]').click();
q('#erischatGiftPanel .egp-send').click();

assert(!q('#erischatGiftPanel.show'));
assert(!q('#erischatGiftPanel[data-lrv-pick]'));
assert.equal(q('.lrv-overlay').style.display,'');
assert(q('[data-lrv-chest-catalog] img'));

assert.equal(
 q('[data-lrv-chest-add="gift"]').disabled,
 false
);

assert.equal(giftPosts,0);

console.log(
 'PASS: Shared gift picker, image, cancel and zero purchases'
);

q('[data-lrv-chest-field="giftQty"]').value='3';q('[data-lrv-chest-add="gift"]').click();assert.equal(d.querySelectorAll('.lrv-chest-item').length,2);

assert(
 q('.lrv-chest-item .lrv-reward-art')
  .src.endsWith('test-rose.webp')
);

assert.match(q('[data-lrv-chest-total]').textContent,/1[.,]030 Lidya/);q('[data-lrv-choice="time-0"]').click();assert.equal(q('[data-lrv-choice="gift"]').getAttribute('aria-pressed'),'true');assert.equal(d.querySelectorAll('.lrv-chest-item').length,2);assert.equal(q('[data-lrv-choice="time-0"]').getAttribute('aria-pressed'),'true');assert(q('[data-lrv-purchase]').disabled);lang='az';w.dispatchEvent(new w.Event('lidyachat:language-change'));assert.equal(q('#lrv-heading').textContent,'Lidya Yağışı');q('.lrv-preview').click();assert.equal(d.querySelectorAll('.lrv-drop').length,1);assert(q('.lrv-drop img').src.endsWith('lidya-chest.webp'));
const giftSeen=new Set();
for(let i=0;i<750;i++){
  const drops=d.querySelectorAll('.lrv-drop');
  assert(drops.length<=5);
  for(const drop of drops){
    giftSeen.add(drop);
    assert.equal(drop.tagName,'DIV');
    assert.equal(drop.getAttribute('aria-hidden'),'true');
    assert(drop.querySelector('img').src.endsWith('lidya-chest.webp'));
    const size=parseInt(drop.style.getPropertyValue('--size'),10);
    const speed=parseInt(drop.style.getPropertyValue('--dur'),10);
    const delay=parseInt(drop.style.getPropertyValue('--delay'),10);
    assert(size>=46&&size<=54);
    assert(speed>=1600&&speed<=1800);
    assert(delay>=0&&delay<=60);
  }
  advance(20);
}
assert.equal(giftSeen.size,35);
assert(!q('.lrv-rain'));
assert(!q('[data-lrv-local-result]'));
assert.equal(timers.size,0);
console.log('PASS: Gift rain V2.7, 35 drops, 15 seconds, 46-54px');
assert.equal(q('#lrv-timer').textContent,'');w.dispatchEvent(new w.Event('erischat:room-closed'));assert(!q('.lrv-rain'));assert(!q('.lrv-overlay'));assert.equal(timers.size,0);
lang='tr';w.dispatchEvent(new w.Event('erischat:room-opened'));await new Promise(r=>setImmediate(r));
q('#lrv-open').click();q('[data-lrv-choice="amount-960"]').click();q('.lrv-preview').click();
assert.equal(d.querySelectorAll('button.lrv-drop').length,1);assert(!q('[data-lrv-local-result]'));
q('button.lrv-drop').click();assert.equal(d.querySelectorAll('button.lrv-drop').length,0);assert(!q('[data-lrv-local-result]'));
advance(380);
const secondCoin=q('button.lrv-drop');
secondCoin.click();
assert.equal(d.querySelectorAll('button.lrv-drop').length,0);
secondCoin.click();
assert.equal(d.querySelectorAll('button.lrv-drop').length,0);assert(!q('[data-lrv-local-result]'));
for(let i=0;i<731;i++){advance(20);assert(d.querySelectorAll('.lrv-drop').length<=5);}
assert(!q('.lrv-rain'));assert.equal(timers.size,0);assert.equal(d.querySelectorAll('[data-lrv-local-result]').length,1);assert.match(q('[data-lrv-local-result]').textContent,/Ön izleme.*960 Coin kazandı/);assert.equal(q('#lrv-timer').textContent,'');
q('#lrv-open').click();q('.lrv-preview').click();
const seen=new Set();
for(let i=0;i<750;i++){
 for(const drop of d.querySelectorAll('.lrv-drop')){
  seen.add(drop);
  const size=parseInt(drop.style.getPropertyValue('--size'),10);
  assert(size>=46&&size<=54);
  const speed=parseInt(drop.style.getPropertyValue('--dur'),10);
  const delay=parseInt(drop.style.getPropertyValue('--delay'),10);
  assert(speed>=1600&&speed<=1800);
  assert(delay>=0&&delay<=60);
 }
 assert(d.querySelectorAll('.lrv-drop').length<=5);
 assert(q('.lrv-rain'));
 advance(20);
}
assert.equal(seen.size,35);
assert(!q('.lrv-rain'));
console.log('PASS: Exactly 35 coins in 15000ms, size 46-54px, maximum five simultaneous drops');assert(!q('[data-lrv-local-result]'));assert.equal(timers.size,0);
q('#lrv-open').click();q('.lrv-preview').click();q('button.lrv-drop').click();w.dispatchEvent(new w.Event('erischat:room-closed'));advance(10000);assert(!q('[data-lrv-local-result]'));assert(!q('.lrv-rain'));assert.equal(timers.size,0);
console.log('PASS: V1 controls preserved; <=5 drops, individual removal and duplicate protection, one local result, no-click and close cleanup, no real purchase');}finally{
  d.getElementById('erisRoomSurface')
    ?.classList.remove('show');

  w.dispatchEvent(
    new w.Event('erischat:room-closed')
  );

  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setTimeout(resolve, 0));

  w.close();
}})().catch(e=>{console.error(e);process.exitCode=1;});
