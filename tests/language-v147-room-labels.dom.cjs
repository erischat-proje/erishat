const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const dom=new JSDOM('<html><body><div id="erisRoomSurface"><div class="eris-room-top"></div><div class="eris-room-compose"><button id="erisLiveSend"></button></div></div></body></html>',{url:'https://lidya.test',runScripts:'outside-only'});
 const w=dom.window,d=w.document;
 try{
  w.eval(fs.readFileSync('frontend/lidya-i18n.js','utf8'));
  const source=fs.readFileSync('frontend/room-reference-ui.js','utf8');
  // Run the actual app-owned initial title/ARIA assignment expressions.
  const assignments=[...source.matchAll(/\b(b|more|leave|output|p)\.(?:title=window\.LidyaI18n\?\.t\("([^"]+)"\)\?\?"\2";window\.LidyaI18n\?\.bindText\(\1,"\2",\[\],'title'\)|setAttribute\('aria-label',window\.LidyaI18n\?\.t\("([^"]+)"\)\?\?"\3"\);window\.LidyaI18n\?\.bindText\(\1,"\3",\[\],'aria-label'\))/g)];
  assert(assignments.length>=8,`Expected at least 8 initial label bindings, got ${assignments.length}`);
  for(const m of assignments){
   const key=m[2]||m[3],attr=m[2]?'title':'aria-label';
   const node=d.createElement('button');d.body.append(node);
   w.LidyaI18n.setLanguage('az');
   w.Function(m[1],m[0])(node);
   assert.equal(node.getAttribute(attr),w.LidyaI18n.t(key));
   assert.notEqual(node.getAttribute(attr),key);
   w.LidyaI18n.setLanguage('tr');assert.equal(node.getAttribute(attr),key);
   w.LidyaI18n.setLanguage('az');assert.equal(node.getAttribute(attr),w.LidyaI18n.t(key));
   node.remove();
  }
  const nickname=d.createElement('span');nickname.textContent='Oda menüsü';d.body.append(nickname);
  w.LidyaI18n.setLanguage('tr');w.LidyaI18n.setLanguage('az');assert.equal(nickname.textContent,'Oda menüsü');
  console.log('PASS: Initial title and ARIA bindings switch language without rewriting raw nicknames');
 }finally{await Promise.resolve();w.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
