 'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');const root=path.resolve(__dirname,'../frontend');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const ids='wheel crash blackjack slot horse_race vault chess dede seker balikci prenses dogparty candy kovboy bastet altin kure firavun aztek ares'.split(' ');
test('V2.20 approved 40 motif assets, two surfaces, cache versions and nav separation',()=>{
 for(const t of ['light','dark'])for(const k of [...ids,'surface']){const b=fs.readFileSync(path.join(root,'assets/lidya-games-cards-v220',t,k+'.png'));assert.equal(b.subarray(0,8).toString('hex'),'89504e470d0a1a0a');}
 const css=read('games-art-v23.css'),nav=read('lidya-button-art-v2.css'),html=read('erischat-main.html');
 assert.match(css,/--lg220-surface/);assert.match(css,/mask-image:none/);assert.match(css,/object-fit:contain/);
 assert.match(nav,/BOTTOM NAV V2.20/);assert.match(nav,/background-position:center top 4px,center/);
 for(const v of ['games-art-v23.css?v=23-v220','games-png-premium.js?v=premium-art-v23-v220','lidya-button-art-v2.css?v=ui-v32-22-v220-v232-v236-v2381'])assert.ok(html.includes(v),v);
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


test('V2.27 separate layout tracks and legacy menu art ownership, live play translations',async()=>{
 const css=read('games-art-v23.css').split('/* LIDYACHAT GAME LAYOUT V2.27:')[1];
 assert.ok(css);assert.match(css,/grid-template-columns:minmax\(0,1.45fr\) minmax\(0,1fr\)/);
 assert.match(css,/grid-column:1!important;grid-row:1!important;position:static/);
 assert.match(css,/grid-column:2!important;grid-row:1!important;position:static/);
 const legacy='dede prenses dogparty kovboy bastet altin kure firavun aztek-ares'.split(' ');
 const dom=new JSDOM('<html data-eris-theme="light"><body><section id="games"><h1 class="title">Oyunlar</h1><div class="eg-launcher-grid"></div></section></body></html>',{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});
 const w=dom.window,d=w.document;let az=false;
 const observers=[];
 const NativeObserver=w.MutationObserver;
 w.MutationObserver=class extends NativeObserver {
   constructor(callback){
     super(callback);
     observers.push(this);
   }
 };

 const load=f=>w.eval(read(f).replaceAll('document.currentScript.src',JSON.stringify('https://example.test/'+f)));
 const settle=()=>new Promise(r=>w.setTimeout(r,120));
 try{
 w.LidyaI18n={t:k=>az?({'Oyna':'Oyna AZ','Dede':'Dədə'})[k]||k:k};
 for(const k of legacy){assert.ok(read('games/'+k+'-menu.js').includes('lidya-games-cards-v220'));load('games/'+k+'-menu.js');}
 load('games-png-premium.js');await settle();
 const buttons=[...d.querySelectorAll('#games button')];assert.equal(buttons.length,10);
 for(const t of ['light','dark','light']){
 az=t==='dark';d.documentElement.dataset.erisTheme=t;w.dispatchEvent(new w.Event('lidyachat:language-change'));await settle();
 for(const b of buttons){assert.equal(b.querySelector(':scope>.pg-cover').src,'https://example.test/assets/lidya-games-cards-v220/'+t+'/'+b.dataset.game+'.png');assert.equal(b.querySelector('.eg-lc-play span').dataset.l10n,'Oyna');assert.equal(b.querySelector('.eg-lc-play span').textContent,az?'Oyna AZ':'Oyna');assert.ok(b.querySelector(':scope>.lgm-copy'));}
 assert.equal(d.querySelector('[data-game="dede"] .eg-lc-title').textContent,az?'Dədə':'Dede');
 }

 }finally{
   for(const observer of observers)
     observer.disconnect();
   await settle();
   w.close();
 }

});
