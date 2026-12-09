const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source=fs.readFileSync(
  'frontend/room-camera-live.js','utf8'
);

const start=source.indexOf('function positionPanel()');
const end=source.indexOf('button.onclick =',start);

function setup(height,broadcast){
  const stage={offsetTop:120,offsetHeight:height};
  const panel={style:{},dataset:{}};
  const values={};

  const surface={
    dataset:{cameraStage:String(broadcast)},
    style:{
      setProperty:(key,value)=>values[key]=value
    }
  };

  const position=vm.runInNewContext(
    '('+source.slice(start,end).trim()+')',
    {
      stage,panel,surface,
      window:{
        getComputedStyle:()=>({top:'120px'})
      }
    }
  );

  position();

  return {stage,panel,values,position,surface};
}

test('broadcast occupies entire stage',()=>{
  const s=setup(400,true);

  assert.equal(s.panel.style.height,'400px');
  assert.equal(s.panel.dataset.split,'false');
  assert.equal(
    s.values['--lc-camera-reserve'],'0px'
  );
});

test('compact camera screen uses full stage',()=>{
  const s=setup(180,true);
  assert.equal(s.panel.style.height,'180px');
});

test('voice mode restores normal stage',()=>{
  const s=setup(400,true);

  delete s.surface.dataset.cameraStage;
  s.position();

  assert.equal(s.panel.style.height,'');
  assert.equal(
    s.values['--lc-camera-reserve'],'0px'
  );
});

test('repeated resize never reduces stage',()=>{
  const s=setup(400,true);

  for(let i=0;i<20;i++)s.position();

  assert.equal(s.panel.style.height,'400px');
});
