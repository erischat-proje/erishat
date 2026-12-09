const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(
  'frontend/room-camera-live.js','utf8'
);

const start = source.indexOf('function positionPanel()');
const end = source.indexOf('button.onclick =',start);
assert.ok(start >= 0 && end > start);

function setup(height,hidden=false){
  const stage={offsetTop:120,offsetHeight:height};
  const panel={hidden,style:{},dataset:{}};
  const values={};
  const surface={style:{
    setProperty:(key,value)=>values[key]=value
  }};

  const position=vm.runInNewContext(
    '('+source.slice(start,end).trim()+')',
    {stage,panel,surface,window:{
      getComputedStyle:()=>({top:'120px'})
    }}
  );

  position();

  return {stage,panel,values,position};
}

test('large stage preserves microphone space',()=>{
  const s=setup(400);
  assert.equal(s.panel.dataset.split,'true');
  assert.ok(400-parseFloat(
    s.values['--lc-camera-reserve']
  )>=100);
});

test('minimum split preserves 100px',()=>{
  const s=setup(218);
  assert.equal(s.panel.dataset.split,'true');
  assert.equal(
    218-parseFloat(s.values['--lc-camera-reserve']),100
  );
});

test('compact screen uses fallback',()=>{
  const s=setup(180);
  assert.equal(s.panel.dataset.split,'false');
  assert.equal(s.values['--lc-camera-reserve'],'0px');
});

test('hidden camera restores original stage',()=>{
  const s=setup(400,true);
  assert.equal(s.values['--lc-camera-reserve'],'0px');
});

test('repeated resize does not shrink camera stage',()=>{
  const s=setup(400);
  const reserve=parseFloat(s.values['--lc-camera-reserve']);
  s.stage.offsetTop+=reserve;
  s.stage.offsetHeight-=reserve;

  for(let i=0;i<10;i++) s.position();

  assert.equal(
    parseFloat(s.values['--lc-camera-reserve']),reserve
  );
});
