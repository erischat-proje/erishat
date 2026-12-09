const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const files=[
  'room-charisma-live.js',
  'room-versus-live.js',
  'room-fire-live.js',
  'room-rain-live-v1.js'
];

const flush=()=>new Promise(
  resolve=>setImmediate(resolve)
);

function setup(name){
  let source=fs.readFileSync(
    'frontend/'+name,'utf8'
  );

  if(name==='room-rain-live-v1.js'){
    source=source.slice(
      0,source.indexOf('function selectField')
    )+'\n})();';
  }

  let now=100000;
  let shown=false;
  let calls=0;
  let status=403;

  const events=new Map();
  const timers=new Map();
  let timerId=0;

  const surface={};

  class FakeEvent{
    constructor(type,options={}){
      this.type=type;
      this.detail=options.detail;
    }
  }

  const window={
    ErisCurrentRoomId:'r1',
    ErisCurrentUserId:'u1',

    ErisPlatform:{
      getAccessToken:()=> 'test-token',

      api:async()=>{
        calls++;

        if(status)throw Object.assign(
          Error('Denied'),{status}
        );

        return {
          enabled:false,
          active:false,
          market:[],
          rain:null
        };
      }
    },

    addEventListener:(name,fn)=>{
      if(!events.has(name))
        events.set(name,[]);

      events.get(name).push(fn);
    },

    dispatchEvent:event=>{
      for(const fn of events.get(event.type)||[])
        fn(event);
    }
  };

  const ctx=vm.createContext({
    window,
    document:{
      hidden:false,
      body:{},
      querySelector:()=>shown?surface:null,
      querySelectorAll:()=>[],
      addEventListener:()=>{}
    },

    Date:{
      now:()=>now,
      parse:Date.parse
    },

    performance:{now:()=>now},

    Event:FakeEvent,
    CustomEvent:FakeEvent,

    MutationObserver:class{
      observe(){}
    },

    setInterval:fn=>{
      timers.set(++timerId,fn);
      return timerId;
    },

    clearInterval:id=>timers.delete(id)
  });

  vm.runInContext(source,ctx);

  return {
    calls:()=>calls,

    status:value=>{status=value},

    open:async()=>{
      shown=true;

      window.dispatchEvent(
        new FakeEvent('erischat:room-opened')
      );

      await flush();
    },

    event:async name=>{
      window.dispatchEvent(
        new FakeEvent(name)
      );

      await flush();
    },

    close:async()=>{
      shown=false;

      window.dispatchEvent(
        new FakeEvent('erischat:room-closing')
      );

      await flush();
    },

    tick:async elapsed=>{
      now+=elapsed;

      for(const fn of [...timers.values()])
        fn();

      await flush();
    }
  };
}

for(const name of files){

  test(name+' 403 retry delay',async()=>{
    const f=setup(name);

    await f.open();
    assert.equal(f.calls(),1);

    await f.tick(1000);
    await f.tick(4000);
    await f.tick(24000);

    assert.equal(f.calls(),1);

    await f.tick(1000);

    assert.equal(f.calls(),2);
  });

  test(name+' 401 retry delay',async()=>{
    const f=setup(name);

    f.status(401);

    await f.open();
    await f.tick(5000);

    assert.equal(f.calls(),1);
  });

  test(name+' close stops retries',async()=>{
    const f=setup(name);

    await f.open();
    await f.close();

    await f.tick(60000);

    assert.equal(f.calls(),1);
  });

  test(name+' reentry resets denial backoff',async()=>{
    const f=setup(name);

    await f.open();
    await f.close();
    await f.open();

    assert.equal(f.calls(),2);
  });
}

test('Charisma generic room events respect cadence',async()=>{
  const f=setup('room-charisma-live.js');

  f.status(0);

  await f.open();

  for(let i=0;i<20;i++)
    await f.event('erischat:room-state-updated');

  assert.equal(f.calls(),1);

  await f.tick(6000);

  assert.equal(f.calls(),2);
});

test('Charisma denial cannot be bypassed by room events',async()=>{
  const f=setup('room-charisma-live.js');

  await f.open();

  await f.event('erischat:room-state-updated');
  await f.event('lidyachat:charisma-changed');

  assert.equal(f.calls(),1);
});

test('Versus denial cannot be bypassed by state events',async()=>{
  const f=setup('room-versus-live.js');

  await f.open();

  await f.event('lidyachat:versus-changed');

  assert.equal(f.calls(),1);
});
