const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const games=[
  ['room-ludo.js',4000],
  ['room-uno.js',5000],
  ['room-okey101.js',6000]
];

function setup(name){
  const source=fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  const start=source.indexOf(
    'function turboPollTick(){'
  );

  const end=source.indexOf(
    'function leave(){',start
  );

  assert.ok(start>=0&&end>start);

  let calls=0;

  const ctx=vm.createContext({
    rid:'room1',
    turboNextIdlePoll:0,
    turboDeniedUntil:0,
    now:0,
    game:null,
    pending:false,
    visible:false,
    ludoManualView:false,
    modal:null,
    document:{hidden:false},
    current:()=>ctx.game,
    state:()=>ctx.game,
    surface:()=>({
      classList:{contains:()=>false}
    }),
    Date:{now:()=>ctx.now},
    poll:()=>{calls++}
  });

  vm.runInContext(
    source.slice(start,end),ctx
  );

  return {
    ctx,
    calls:()=>calls,
    tick:now=>{
      ctx.now=now;
      ctx.turboPollTick();
    }
  };
}

for(const [name,delay] of games){

  test(name+' idle request reduction',()=>{
    const t=setup(name);

    t.tick(0);
    assert.equal(t.calls(),1);

    for(let now=1000;now<delay;now+=1000){
      t.tick(now);
    }

    assert.equal(t.calls(),1);

    t.tick(delay);
    assert.equal(t.calls(),2);
  });

  test(name+' active games stay at 1s',()=>{
    for(const status of [
      'lobby','playing','hand_finished'
    ]){
      const t=setup(name);

      t.ctx.game={status};

      t.tick(0);
      t.tick(1000);
      t.tick(2000);

      assert.equal(t.calls(),3);
    }
  });

  test(name+' active state bypasses idle timer',()=>{
    const t=setup(name);

    t.tick(0);
    assert.equal(t.calls(),1);

    t.ctx.game={status:'playing'};
    t.tick(1000);

    assert.equal(t.calls(),2);
  });

  test(name+' no room and hidden idle',()=>{
    const t=setup(name);

    t.ctx.rid='';
    t.tick(0);

    assert.equal(t.calls(),0);

    t.ctx.rid='room1';
    t.ctx.document.hidden=true;
    t.tick(1000);

    assert.equal(t.calls(),0);

    t.ctx.document.hidden=false;
    t.tick(2000);

    assert.equal(t.calls(),1);
  });

  test(name+' pending operation stays responsive',()=>{
    const t=setup(name);

    t.tick(0);

    t.ctx.pending=true;

    t.tick(1000);
    t.tick(2000);

    assert.equal(t.calls(),3);
  });
}


for(const [name] of games){

  test(name+' denied request backoff',()=>{
    const t=setup(name);

    t.ctx.turboDeniedUntil=30000;

    t.tick(0);
    t.tick(1000);
    t.tick(29000);

    assert.equal(t.calls(),0);

    t.tick(30000);

    assert.equal(t.calls(),1);
  });

  test(name+' hidden active game does not poll',()=>{
    const t=setup(name);

    t.ctx.game={status:'playing'};
    t.ctx.document.hidden=true;

    t.tick(0);
    t.tick(1000);

    assert.equal(t.calls(),0);

    t.ctx.document.hidden=false;
    t.tick(2000);

    assert.equal(t.calls(),1);
  });
}
