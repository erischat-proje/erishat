const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const games=[
  'room-ludo.js',
  'room-uno.js',
  'room-okey101.js'
];

function setup(name){
  const source=fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  const a=source.indexOf(
    'async function poll(){'
  );

  const b=source.indexOf(
    name==='room-uno.js'
      ?'function key(){'
      :'async function send(',
    a
  );

  assert(a>=0&&b>a);

  let calls=0;
  let status=403;

  const ctx=vm.createContext({
    rid:'room1',
    epoch:1,
    polling:null,
    flight:null,
    visible:false,
    turboDeniedUntil:0,
    document:{hidden:false},
    window:{
      ErisPlatform:{api(){}}
    },
    Date:{now:()=>1000},
    current:()=>null,
    receive:()=>{},
    render:()=>{}
  });

  const request=async()=>{
    calls++;

    if(status){
      throw Object.assign(
        new Error('Denied'),
        {status}
      );
    }

    return {};
  };

  ctx.request=request;
  ctx.api=request;

  vm.runInContext(source.slice(a,b),ctx);

  return {
    source,ctx,
    calls:()=>calls,
    status:value=>{status=value}
  };
}

for(const name of games){

  test(name+' 403 creates automatic backoff',async()=>{
    const f=setup(name);

    await f.ctx.poll();

    assert.equal(
      f.ctx.turboDeniedUntil,31000
    );
  });

  test(name+' 401 creates automatic backoff',async()=>{
    const f=setup(name);

    f.status(401);

    await f.ctx.poll();

    assert.equal(
      f.ctx.turboDeniedUntil,31000
    );
  });

  test(name+' manual refresh recovers',async()=>{
    const f=setup(name);

    await f.ctx.poll();

    f.status(0);

    await f.ctx.poll();

    assert.equal(f.calls(),2);
    assert.equal(f.ctx.turboDeniedUntil,0);
  });

  test(name+' hidden document blocks request',async()=>{
    const f=setup(name);

    f.ctx.document.hidden=true;

    await f.ctx.poll();

    assert.equal(f.calls(),0);
  });

  test(name+' stale denial cannot block new room',async()=>{
    const f=setup(name);

    const pending=f.ctx.poll();

    f.ctx.epoch++;
    f.ctx.rid='room2';

    await pending;

    assert.equal(f.ctx.turboDeniedUntil,0);
  });

  test(name+' handles immediate room closure',()=>{
    const f=setup(name);

    assert(f.source.includes(
      "'erischat:room-closing'"
    ));

    assert(f.source.includes(
      'function leave(){turboDeniedUntil=0;'
    ));
  });
}

test('Closing event precedes server leave',()=>{
  const s=fs.readFileSync(
    'frontend/room-live.js','utf8'
  );

  const a=s.indexOf(
    'async function closeRealRoom'
  );

  const b=s.indexOf(
    "'erischat:room-closing'",a
  );

  const c=s.indexOf(
    'await window.ErisRoom?.leaveSeat?.(id)',a
  );

  const d=s.indexOf(
    'await window.ErisRoom?.leave?.(id)',a
  );

  assert(a>=0&&b>a&&c>b&&d>c);
});
