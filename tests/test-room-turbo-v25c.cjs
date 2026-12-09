const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');

function setup(){
  const s=fs.readFileSync(
    'frontend/room-pk-live.js','utf8'
  );

  const start=s.indexOf('function schedule(c)');
  const end=s.indexOf('function modal(',start);

  assert(start>=0&&end>start);

  let now=1000;
  let calls=0;
  let delay=0;
  let status=403;

  const c={
    id:'room1',
    enabled:true,
    fresh:true,
    battle:{status:'running'},
    busy:false,
    action:false,
    epoch:0
  };

  const ctx=vm.createContext({
    ctx:c,
    timer:null,
    document:{hidden:false},
    performance:{now:()=>now},
    active:x=>x===c,
    running:x=>x.battle?.status==='running',
    clearTimeout:()=>{},
    setTimeout:(fn,ms)=>{
      delay=ms;
      return 1;
    },
    api:async()=>{
      calls++;

      if(status)
        throw Object.assign(Error('Denied'),{status});

      return {
        battle:{status:'running'}
      };
    },
    render:()=>{},
    close:()=>{}
  });

  vm.runInContext(
    s.slice(start,end),
    ctx
  );

  // Isolate the real refresh/schedule functions
  // from battle DOM rendering.
  ctx.apply=(x,data)=>{
    x.enabled=true;
    x.fresh=true;
    x.battle=data.battle;
  };

  return {
    ctx,c,
    calls:()=>calls,
    delay:()=>delay,
    now:value=>{now=value},
    status:value=>{status=value}
  };
}

for(const status of [401,403]){
  test('PK '+status+' backoff',async()=>{
    const f=setup();

    f.status(status);

    await f.ctx.refresh();

    assert.equal(f.calls(),1);
    assert.equal(f.c.fresh,false);
    assert.equal(f.c.enabled,false);
    assert.equal(f.delay(),30000);

    f.now(30000);

    await f.ctx.refresh();

    assert.equal(f.calls(),1);
    assert.equal(f.delay(),1000);

    f.now(31000);
    f.status(0);

    await f.ctx.refresh();

    assert.equal(f.calls(),2);
    assert.equal(f.c.deniedUntil,0);
    assert.equal(f.delay(),2000);
  });
}

test('PK healthy battle retains 2s cadence',async()=>{
  const f=setup();

  f.status(0);

  await f.ctx.refresh();

  assert.equal(f.calls(),1);
  assert.equal(f.delay(),2000);
});

test('PK hidden document does not request',async()=>{
  const f=setup();

  f.ctx.document.hidden=true;

  await f.ctx.refresh();

  assert.equal(f.calls(),0);
});

test('PK closure lifecycle exists',()=>{
  const s=fs.readFileSync(
    'frontend/room-pk-live.js','utf8'
  );

  assert(s.includes(
    "'erischat:room-closing',clear"
  ));
});
