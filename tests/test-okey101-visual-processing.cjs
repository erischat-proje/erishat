const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-okey101.js','utf8'
);

const code=source.split(
  '// VISUAL_PROCESSING_V25_BEGIN'
)[1].split(
  '// VISUAL_PROCESSING_V25_END'
)[0];

const {hints,taken}=vm.runInNewContext(
  code+'\n({hints:processingHints,taken:takenOpeningAllowed})'
);

function fixture(){

  return {
    state:{
      status:'playing',
      turn:1,
      phase:'discard'
    },
    lay_options:[
      {tile:6},
      {tile:6},
      {tile:5},
      {tile:99}
    ],
    replace_options:[
      {tile:26},
      {tile:98}
    ]
  };
}

const player={
  seat:1,
  opened:'series',
  hand:[5,6,26]
};

test('Unique owned workable tiles',()=>{

  const r=hints(fixture(),player);

  assert.deepEqual(
    Array.from(r.lay).sort(),
    [5,6]
  );
});

test('Only owned replacement tiles',()=>{

  const r=hints(fixture(),player);

  assert.deepEqual(
    Array.from(r.replace),[26]
  );
});

test('No hints before opening',()=>{

  const r=hints(
    fixture(),
    {...player,opened:null}
  );

  assert.equal(r.lay.size,0);
  assert.equal(r.replace.size,0);
});

test('No hints outside own discard phase',()=>{

  const data=fixture();

  data.state.turn=2;

  assert.equal(
    hints(data,player).lay.size,0
  );

  data.state.turn=1;
  data.state.phase='draw';

  assert.equal(
    hints(data,player).replace.size,0
  );
});

test('Taken discard must be in opening groups',()=>{

  const plan={
    groups:[{tiles:[1,2,3]}]
  };

  assert.equal(taken(plan,{
    can_return_discard:true,
    taken_tile:2
  }),true);

  assert.equal(taken(plan,{
    can_return_discard:true,
    taken_tile:9
  }),false);
});

test('Missing taken tile metadata fails closed',()=>{

  assert.equal(taken({
    groups:[{tiles:[1,2,3]}]
  },{
    can_return_discard:true
  }),false);
});

test('Direct preview and version validation retained',()=>{

  assert.ok(
    source.includes("return send('preview_lay',{")
  );

  assert.ok(
    source.includes('processing.version!==s.version')
  );
});

test('Replacement uses exact server-provided target',()=>{

  assert.ok(
    source.includes('o.index===+target.dataset.index')
  );

  assert.ok(
    source.includes('o.tile===d.t')
  );
});
