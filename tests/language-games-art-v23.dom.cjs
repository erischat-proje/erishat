'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');const root=path.resolve(__dirname,'../frontend');const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const ids='wheel crash blackjack slot horse_race vault chess dede seker balikci prenses dogparty candy kovboy bastet altin kure firavun aztek ares'.split(' ');
test('V2.3 complete artwork pairs and game-only exclusion',()=>{
 for(const theme of ['light','dark'])for(const k of [...ids,'header','surface'])assert.ok(fs.existsSync(path.join(root,'assets/lidya-games-art-v23',theme,k+'.png')),theme+'/'+k);
 const html=read('erischat-main.html');assert.ok(html.includes('games-art-v23.css?v=23'));
 assert.ok(read('games-art-v23.css').includes('grid-auto-rows:1fr'));assert.ok(read('games-art-v23.css').includes('object-fit:contain'));
 const dom=new JSDOM(`<main><section id="games"><h1 class="title">Oyunlar</h1><button class="eg-launcher-card" data-game="wheel" data-lg23="1"><div class="eg-lc-title" data-l10n="Şans Çarkı">Şans Çarkı</div><div class="eg-lc-desc" data-l10n="Açıklama">Açıklama</div><span class="eg-lc-play"><span data-l10n="Oyna">Oyna</span></span></button></section></main>`,{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;
 try{w.LidyaI18n={t:k=>k};for(const f of ['lidya-button-catalog-v2.js','lidya-button-supplement-v21.js','lidya-button-art-v2.js'])w.eval(read(f));w.LidyaButtonArt.refresh();assert.equal(d.querySelector('button').hasAttribute('data-lub-art'),false);
 }finally{w.close()}
});
test('launcher artwork changes theme and language without replacing button or canonical key',async()=>{
 const dom=new JSDOM(`<html data-eris-theme="light"><body><section id="games"><h1 class="title" data-l10n="Oyna.">Oyna.</h1><button class="eg-launcher-card" data-game="wheel"><div class="eg-lc-title" data-l10n="Şans Çarkı">Şans Çarkı</div><div class="eg-lc-desc" data-l10n="Açıklama">Açıklama</div><span class="eg-lc-play"><span data-l10n="Oyna">Oyna</span></span></button></section></body></html>`,{url:'https://example.test/',runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window,d=w.document;let az=false;
 try{w.LidyaI18n={t:k=>az?({'Şans Çarkı':'Şans Çarxı','Açıklama':'İzah'})[k]||k:k};const b=d.querySelector('button');let clicks=0;b.onclick=()=>clicks++;
 const source=read('games-png-premium.js').replace('document.currentScript.src','"https://example.test/games-png-premium.js"');w.eval(source);await new Promise(r=>w.setTimeout(r,50));assert.ok(b.querySelector('.pg-cover').src.endsWith('/light/wheel.png'));assert.equal(b.dataset.lg23,'1');
 az=true;d.documentElement.dataset.erisTheme='dark';w.dispatchEvent(new w.Event('lidyachat:language-change'));await new Promise(r=>w.setTimeout(r,50));assert.ok(b.querySelector('.pg-cover').src.endsWith('/dark/wheel.png'));assert.equal(b.querySelector('.eg-lc-title').textContent,'Şans Çarxı');assert.equal(b.querySelector('.eg-lc-title').dataset.l10n,'Şans Çarkı');assert.equal(b.querySelector('.eg-lc-desc').textContent,'İzah');b.click();assert.equal(clicks,1);assert.equal(d.querySelector('button'),b);assert.equal(d.querySelector('h1').textContent,'Oyunlar');
 }finally{w.close()}
});
