const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=process.argv[2]||path.join(__dirname,'..','frontend');
const src=fs.readFileSync(path.join(root,'room-pk-admin.js'),'utf8');
test('PK DA labels preserve exact big integer and localization',()=>{
  const marker='let ctx=null;';assert.equal(src.split(marker).length,2);
  const c={window:{LidyaI18n:{language:()=> 'tr'}},BigInt,String,Date};vm.createContext(c);
  vm.runInContext(src.split(marker)[0]+'globalThis.h={fmt,label};})();',c);
  assert.equal(c.h.fmt('9223372036854775807'),'9.223.372.036.854.775.807');
  assert.equal(c.h.label('finished'),'Tamamlandı');
  c.window.LidyaI18n.language=()=> 'az';assert.equal(c.h.label('running'),'Davam edir');
  assert.equal(c.h.label('unknown'),'—');assert.equal(c.h.fmt('bad'),'—');
});
test('PK DA admin panel does not expose score or wallet mutation',()=>{
  assert.match(src,/me\.role!=='DA'/);assert.match(src,/c\.access===token\(\)/);
  assert.match(src,/c\.rev!==rev/);assert.match(src,/window\.confirm\(/);
  assert.match(src,/why\.length<10\|\|why\.length>500/);
  assert.equal((src.match(/method:'POST'/g)||[]).length,1);
  assert.match(src,/\+'\/cancel',\{method:'POST'/);assert.doesNotMatch(src,/innerHTML|insertAdjacentHTML/);
  if(!process.argv[2])assert.match(fs.readFileSync(path.join(root,'erischat-main.html'),'utf8'),/room-pk-admin\.js\?v=17b/);
});
