const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');

const root=path.resolve(__dirname,'..');

const sandbox={window:{}};

vm.createContext(sandbox);

vm.runInContext(
  fs.readFileSync(
    path.join(root,'frontend/game-demo-bridge.js'),
    'utf8'
  ),
  sandbox
);

const bridge=sandbox.window.LidyaGameDemoBridge;
const base='/v1/admin/game-demo';

function setup(game,options={}){
  const calls=[];
  let count=0;
  let current;

  async function request(url,method,body){
    calls.push({url,method,body});

    if(url===base+'/sessions'&&method==='POST'){
      count++;

      current={
        demo:true,
        demo_id:String(count).padStart(32,'0'),
        game:body.game,
        balance:0,
        seats:[1,2,3,4].map(seat=>({
          seat,user_id:'demo-'+seat
        })),
        state:{
          round_id:'round-'+count,
          version:1,
          mode:body.mode,
          victory:body.victory,
          status:'playing',
          pool:0,
          turn:1,
          players:[1,2,3,4].map(seat=>({
            seat,bot:seat!==1
          }))
        }
      };

      return structuredClone(current);
    }

    if(method==='DELETE'){
      current.state.status='closed';

      return {closed:true};
    }

    if(url.endsWith('/action')){
      current.state.version++;
    }

    if(url.endsWith('/bots')){
      current.state.version++;
      current.state.turn=1;
    }

    return structuredClone(current);
  }

  const transport=bridge.createTransport(
    request,{game,...options}
  );

  return {
    transport,calls,
    state:()=>current
  };
}

async function action(x,game,v,name,extra={}){
  return x.transport.handle(
    '/rooms/demo/'+game,{
      method:'POST',
      body:JSON.stringify({
        action:name,
        round_id:v.state.round_id,
        version:v.state.version,
        request_key:'local-demo-request-key',
        ...extra
      })
    }
  );
}

test('UNO points mode initialization',async()=>{
  const x=setup('uno',{
    mode:'paired',victory:'points'
  });

  const v=await x.transport.start();

  assert.equal(v.game,'uno');
  assert.equal(v.state.mode,'paired');
  assert.equal(v.state.victory,'points');
  assert.equal(v.balance,0);
});

test('UNO original card payload',async()=>{
  const x=setup('uno');
  const v=await x.transport.start();

  const next=await action(
    x,'uno',v,'play',{
      card:108,
      color:'red',
      target:2,
      call_uno:true,
      stake:300
    }
  );

  const sent=x.calls.at(-1).body;

  assert.equal(sent.card,108);
  assert.equal(sent.color,'red');
  assert.equal(sent.target,2);
  assert.equal(sent.call_uno,true);
  assert.equal(sent.stake,undefined);
  assert.equal(sent.request_key,undefined);

  assert.equal(next.state.version,2);
});

test('UNO bots use demo endpoint',async()=>{
  const x=setup('uno');
  await x.transport.start();

  x.state().state.turn=2;

  await x.transport.handle(
    '/rooms/demo/uno'
  );

  assert.match(x.calls.at(-1).url,/\/bots$/);
  assert.equal(x.calls.at(-1).body.limit,1);
});

test('UNO real room access blocked',async()=>{
  const x=setup('uno');
  await x.transport.start();

  const before=x.calls.length;

  await assert.rejects(
    x.transport.handle('/rooms/real-room/uno')
  );

  assert.equal(x.calls.length,before);
});

test('Cross-game request blocked',async()=>{
  const x=setup('uno');
  await x.transport.start();

  await assert.rejects(
    x.transport.handle('/rooms/demo/okey101')
  );

  assert.equal(x.calls.length,1);
});

test('Unsupported game rejected',()=>{
  assert.throws(()=>setup('unknown'));
});

test('UNO stale action rejected',async()=>{
  const x=setup('uno');
  const v=await x.transport.start();

  await action(x,'uno',v,'draw');

  await assert.rejects(
    action(x,'uno',v,'draw')
  );

  assert.equal(x.calls.length,2);
});

test('UNO economic actions blocked',async()=>{
  const x=setup('uno');
  const v=await x.transport.start();

  for(const name of ['ready','withdraw','configure']){
    await assert.rejects(
      action(x,'uno',v,name,{stake:300})
    );
  }

  assert.equal(x.calls.length,1);
});

test('UNO close and new demo',async()=>{
  const x=setup('uno');
  const v=await x.transport.start();

  const closed=await action(
    x,'uno',v,'close'
  );

  assert.equal(closed.state.status,'closed');
  assert.equal(x.calls.at(-1).method,'DELETE');

  const next=await action(
    x,'uno',closed,'create'
  );

  assert.notEqual(next.demo_id,v.demo_id);
  assert.equal(next.state.status,'playing');
});

test('Okey transport remains compatible',async()=>{
  const x=setup('okey101');
  const v=await x.transport.start();

  await action(x,'okey101',v,'discard',{
    tile:12
  });

  assert.equal(x.calls.at(-1).body.tile,12);
  assert.equal(v.state.payouts['1'],0);
});

test('Demo iframe source isolation',()=>{
  const b=fs.readFileSync(
    path.join(root,'frontend/game-demo-bridge.js'),
    'utf8'
  );

  assert.ok(!b.includes('allow-same-origin'));

  for(const game of ['okey','uno']){
    const h=fs.readFileSync(
      path.join(root,'frontend/game-demo-'+game+'.html'),
      'utf8'
    );

    assert.ok(h.includes("connect-src 'none'"));
  }
});

// DEMO_LUDO_TESTS_V17

test('Ludo paired initialization',async()=>{
  const x=setup('ludo',{mode:'paired'});
  const v=await x.transport.start();

  assert.equal(v.game,'ludo');
  assert.equal(v.state.mode,'paired');
  assert.equal(v.balance,0);
});

test('Ludo roll reaches demo API',async()=>{
  const x=setup('ludo');
  const v=await x.transport.start();

  await action(x,'ludo',v,'roll');

  const call=x.calls.at(-1);

  assert.match(call.url,/\/action$/);
  assert.equal(call.body.action,'roll');
});

test('Ludo pawn and die payload',async()=>{
  const x=setup('ludo');
  const v=await x.transport.start();

  await action(x,'ludo',v,'move',{
    token:3,
    die:6,
    stake:300
  });

  const sent=x.calls.at(-1).body;

  assert.equal(sent.token,3);
  assert.equal(sent.die,6);
  assert.equal(sent.stake,undefined);
});

test('Ludo bot turns use demo API',async()=>{
  const x=setup('ludo');

  await x.transport.start();

  x.state().state.turn=2;

  await x.transport.handle(
    '/rooms/demo/ludo'
  );

  assert.match(x.calls.at(-1).url,/\/bots$/);
});

test('Ludo real and cross-game routes blocked',async()=>{
  const x=setup('ludo');

  await x.transport.start();

  for(const route of [
    '/rooms/real-room/ludo',
    '/rooms/demo/uno',
    '/rooms/demo/okey101',
    '/wallet'
  ]){
    await assert.rejects(
      x.transport.handle(route)
    );
  }

  assert.equal(x.calls.length,1);
});

test('Ludo economic actions blocked',async()=>{
  const x=setup('ludo');
  const v=await x.transport.start();

  for(const name of [
    'ready','withdraw','configure','start'
  ]){
    await assert.rejects(
      action(x,'ludo',v,name,{
        stake:300
      })
    );
  }

  assert.equal(x.calls.length,1);
});

test('Ludo close and restart',async()=>{
  const x=setup('ludo');
  const v=await x.transport.start();

  const closed=await action(
    x,'ludo',v,'close'
  );

  assert.equal(closed.state.status,'closed');
  assert.equal(x.calls.at(-1).method,'DELETE');

  const next=await action(
    x,'ludo',closed,'create'
  );

  assert.notEqual(next.demo_id,v.demo_id);
});

test('Ludo original assets and frame security',()=>{
  const h=fs.readFileSync(
    path.join(root,'frontend/game-demo-ludo.html'),
    'utf8'
  );

  assert.ok(h.includes('./room-ludo.js'));
  assert.ok(h.includes('./room-ludo.css'));
  assert.ok(h.includes('./lidya-game-art.js'));
  assert.ok(h.includes("connect-src 'none'"));
});

