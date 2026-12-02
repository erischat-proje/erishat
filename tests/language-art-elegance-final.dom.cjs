const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const {JSDOM}=require('jsdom');
const script=fs.readFileSync(path.join(__dirname,'../frontend/lidya-art-elegance.js'),'utf8');
const asset='shop/title.svg';const svg='<svg xmlns="http://www.w3.org/2000/svg"><rect width="40" height="20"/><text x="20" font-size="10">İlk Işık</text></svg>';
test('approved local art changes language; source identity and unrelated images preserved',async()=>{
 const d=new JSDOM('<img id="art" src="./shop/title.svg"><img id="foreign" src="https://other.invalid/shop/title.svg"><img id="user" src="./user.svg">',{url:'https://example.invalid/app/index.html',runScripts:'outside-only'});
 const w=d.window;let language='tr',serial=0;const out=new Map(),revoked=[];let calls=0;
 w.LidyaI18n={language:()=>language};w.LidyaArtCatalog={[asset]:{slots:[{key:'İlk Işık',az:'İlk İşıq',attributes:{x:'20','font-size':'10'}}]}};
 w.fetch=async u=>{calls++;assert.equal(new URL(u).pathname,'/app/shop/title.svg');return {ok:true,text:async()=>svg}};
 w.Blob=class{constructor(parts){this.parts=parts;}};
 w.URL.createObjectURL=b=>{const id='blob:mock-'+(++serial);out.set(id,b.parts.join(''));return id;};
 w.URL.revokeObjectURL=id=>revoked.push(id);
 w.HTMLCanvasElement.prototype.getContext=()=>({font:'',measureText:t=>({width:t.length*5})});
 const tick=()=>new Promise(r=>setTimeout(r,20));
 try{
 w.eval(script);await tick();const art=w.document.querySelector('#art'),tr=art.getAttribute('src');
 assert.match(out.get(tr),/İlk Işık/);assert.match(out.get(tr),/italic/);assert.match(out.get(tr),/<rect/);
 assert.equal(w.document.querySelector('#foreign').getAttribute('src'),'https://other.invalid/shop/title.svg');assert.equal(w.document.querySelector('#user').getAttribute('src'),'./user.svg');
 language='az';w.dispatchEvent(new w.Event('lidyachat:language-change'));await tick();const az=art.getAttribute('src');assert.notEqual(az,tr);assert.match(out.get(az),/İlk İşıq/);assert.ok(revoked.includes(tr));
 art.setAttribute('src','./user.svg');await tick();assert.equal(art.getAttribute('src'),'./user.svg');assert.ok(revoked.includes(az));assert.equal(calls,2);
 }finally{d.window.close();}
});
