'use strict';
const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {JSDOM}=require('jsdom');
(async()=>{const dom=new JSDOM('<div id="erisRoomSurface" class="show"><div class="eris-room-quick-actions"><button id="erisRoomGift">Hediye</button></div><div class="eris-room-compose"><button id="erisLiveSend">Gönder</button></div></div>',{url:'https://example.test/erischat-main.html',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;try{let sends=0,gifts=0;d.querySelector('#erisLiveSend').onclick=()=>sends++;d.querySelector('#erisRoomGift').onclick=()=>gifts++;let lang='tr';w.LidyaI18n={language:()=>lang};w.eval(fs.readFileSync(path.join(__dirname,'../frontend/room-rain-v1.js'),'utf8'));await new Promise(r=>setTimeout(r,0));const q=s=>d.querySelector(s);assert.equal(q('#lrv-wrap').nextElementSibling.id,'erisRoomGift');assert.equal(q('#lrv-timer').textContent,'');q('#erisLiveSend').click();q('#erisRoomGift').click();assert.equal(sends,1);assert.equal(gifts,1);assert(q('#erisLiveSend').classList.contains('lrv-send'));q('#lrv-open').click();assert.equal(d.querySelectorAll('[data-lrv-choice^="amount-"]').length,4);assert.equal(d.querySelectorAll('[data-lrv-choice^="time-"]').length,2);q('[data-lrv-choice="gift"]').click();q('[data-lrv-choice="amount-9600"]').click();q('[data-lrv-choice="time-15"]').click();assert.equal(q('[data-lrv-choice="gift"]').getAttribute('aria-pressed'),'true');assert.equal(q('[data-lrv-choice="amount-9600"]').getAttribute('aria-pressed'),'true');assert.equal(q('[data-lrv-choice="time-15"]').getAttribute('aria-pressed'),'true');assert(q('[data-lrv-purchase]').disabled);lang='az';w.dispatchEvent(new w.Event('lidyachat:language-change'));assert.equal(q('#lrv-heading').textContent,'Lidya Yağışı');q('.lrv-preview').click();assert.equal(d.querySelectorAll('.lrv-drop').length,32);assert(q('.lrv-drop img').src.endsWith('gift.svg'));assert.equal(q('#lrv-timer').textContent,'');w.dispatchEvent(new w.Event('erischat:room-closed'));assert(!q('.lrv-rain'));assert(!q('.lrv-overlay'));console.log('PASS: Toolbar, empty timer, 2 types, 4 amounts, 2 durations, disabled purchase, local preview, TR/AZ, existing handlers and cleanup');}finally{
  d.getElementById('erisRoomSurface')
    ?.classList.remove('show');

  w.dispatchEvent(
    new w.Event('erischat:room-closed')
  );

  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setTimeout(resolve, 0));

  w.close();
}})().catch(e=>{console.error(e);process.exitCode=1;});
