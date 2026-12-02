 'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');const root=path.resolve(__dirname,'../frontend');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const ids='wheel crash blackjack slot horse_race vault chess dede seker balikci prenses dogparty candy kovboy bastet altin kure firavun aztek ares'.split(' ');
test('V2.20 approved 40 motif assets, two surfaces, cache versions and nav separation',()=>{
 for(const t of ['light','dark'])for(const k of [...ids,'surface']){const b=fs.readFileSync(path.join(root,'assets/lidya-games-cards-v220',t,k+'.png'));assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');}
 const css=read('games-art-v23.css'),nav=read('lidya-button-art-v2.css'),html=read('erischat-main.html');
 assert.match(css,/--lg220-surface/);assert.match(css,/mask-image:none/);assert.match(css,/object-fit:contain/);
 assert.match(nav,/BOTTOM NAV V2.20/);assert.match(nav,/background-position:center top 4px,center/);
 for(const v of ['games-art-v23.css?v=23-v220','games-png-premium.js?v=premium-art-v23-v220','lidya-button-art-v2.css?v=22-v220'])assert.ok(html.includes(v),v);
});
test('All 20 game cards select the approved theme without replacing actions',async()=>{
 const markup=ids.map(k=>`<button class="eg-launcher-card" data-game="${k}"><div class="eg-lc-title">${k}</div><div class="eg-lc-desc">Örnek</div><span class="eg-lc-play"><span>Oyna</span></span></button>`).join('');
 const dom=new JSDOM(`<html data-eris-theme="light"><body><section id="games"><h1 class="title">Oyunlar</h1><div class="eg-launcher-grid">${markup}</div></section></body></html>`,{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;
 try{w.LidyaI18n={t:k=>k};const buttons=[...d.querySelectorAll('button')];let clicks=0;buttons[0].onclick=()=>clicks++;
 w.eval(read('games-png-premium.js').replace('document.currentScript.src','"https://example.test/games-png-premium.js"'));
 await new Promise(r=>w.setTimeout(r,50));
 for(const t of ['light','dark']){d.documentElement.dataset.erisTheme=t;w.dispatchEvent(new w.Event('erischat:theme'));await new Promise(r=>w.setTimeout(r,50));for(let i=0;i<ids.length;i++){const b=buttons[i];assert.equal(d.querySelectorAll('button')[i],b);assert.equal(b.dataset.lg23,'1');assert.ok(b.querySelector('.pg-cover').src.endsWith('/lidya-games-cards-v220/'+t+'/'+ids[i]+'.png'));}}
 buttons[0].click();assert.equal(clicks,1);
 assert.ok(d.querySelector('h1').style.getPropertyValue('--lg23-header').includes('/lidya-games-art-v23/dark/header.png'));
 }finally{w.close()}
});
