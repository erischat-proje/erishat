const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=process.argv[2]||path.join(__dirname,'..','frontend');
const src=fs.readFileSync(path.join(root,'room-pk-live.js'),'utf8');
const marker="window.addEventListener('erischat:room-opened',sync);";
const context={window:{},document:{},Number,String,Math,Date,BigInt};vm.createContext(context);
vm.runInContext(src.split(marker)[0]+'globalThis.h={panelFits,gameMode};})();',context);
test('PK leaves at least 100px for seats or falls back to live dialog',()=>{
  const f=context.h.panelFits;
  assert(f(720,92,240,false));assert(f(480,64,150,true));assert(!f(360,92,160,true));assert(!f(480,92,200,false));assert(!f(720,NaN,200,false));
  assert(context.h.gameMode({classList:{contains:s=>s==='okey101-mode'}}));
});
test('PK account and modal lifecycle guards',()=>{
  assert.match(src,/c\.access===profileToken\(\)/);assert.match(src,/ctx\.access===access/);assert.match(src,/dialog\.pkAccess!==token/);
  assert.match(src,/canAutoOpen\(\)/);assert.match(src,/c\.pendingResult=b\.id/);assert.match(src,/d\.pkReopen=\(\)=>open\(c,forceNew,\{left,right,duration\}\)/);assert.match(src,/d\.pkReopen=\(\)=>openRanks\(c,\{period,kind\}\)/);assert.match(src,/profileStats\(token,currentOffset\)/);
  assert.match(src,/host\.dataset\.pkPaint!==key/);assert.match(src,/if\(dialog\)close\(\);window\.ErisRoomGiftUI/);
  const css=fs.readFileSync(path.join(root,'room-pk-live.css'),'utf8');assert.match(css,/data-eris-theme="dark"/);assert.match(css,/--lpk-panel:#fff7e8/);assert.match(css,/--lpk-panel:#302219/);
});
