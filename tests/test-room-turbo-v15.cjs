const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-live.js','utf8'
);

const start=source.indexOf(
  'let roomSeatRenderKeys=new WeakMap();'
);

const end=source.indexOf(
  'function renderRoomSeats(',start
);

assert.ok(start>=0&&end>start);

function setup(){
  const ctx=vm.createContext({});

  vm.runInContext(
    source.slice(start,end)+`
      globalThis.key=roomSeatRenderKey;
      globalThis.reuse=reusableRoomSeat;
      globalThis.reconcile=reconcileRoomSeatNodes;
      globalThis.remember=(node,key)=>
        roomSeatRenderKeys.set(node,key);
    `,
    ctx
  );

  return ctx;
}

function mockBox(names){
  const nodes=[];
  let writes=0;

  const box={
    childNodes:nodes,
    get firstChild(){
      return nodes[0]||null;
    },
    insertBefore(node,before){
      writes++;
      const old=nodes.indexOf(node);
      if(old>=0)nodes.splice(old,1);

      const at=before===null
        ?nodes.length:nodes.indexOf(before);

      assert.ok(at>=0);
      nodes.splice(at,0,node);
    }
  };

  function make(name){
    return {
      name,
      get nextSibling(){
        return nodes[nodes.indexOf(this)+1]||null;
      },
      remove(){
        const i=nodes.indexOf(this);
        if(i>=0){
          writes++;
          nodes.splice(i,1);
        }
      }
    };
  }

  for(const name of names)nodes.push(make(name));

  return {
    box,nodes,make,
    writes:()=>writes
  };
}

test('Unchanged seat keeps identical node',()=>{
  const c=setup();
  const seat={
    seat_number:1,
    user_id:'user1',
    muted:false
  };

  const node={};
  const key=c.key(seat,['room1']);

  c.remember(node,key);

  assert.equal(
    c.reuse(node,c.key({...seat},['room1'])),
    node
  );
});

test('Seat mutation invalidates cached node',()=>{
  const c=setup();

  const seat={
    seat_number:1,
    user_id:'u1',
    locked:false,
    muted:false,
    nickname:'User',
    avatar_asset:'avatar1',
    frame_asset:'frame1',
    nobility:{rank:1}
  };

  const node={};

  c.remember(node,c.key(seat,['room1']));

  for(const change of [
    {user_id:'u2'},
    {user_id:null},
    {locked:true},
    {muted:true},
    {nickname:'New'},
    {avatar_asset:'avatar2'},
    {frame_asset:'frame2'},
    {nobility:{rank:4}}
  ]){
    assert.equal(
      c.reuse(
        node,
        c.key({...seat,...change},['room1'])
      ),
      null
    );
  }
});

test('Room and permission context invalidation',()=>{
  const c=setup();
  const seat={seat_number:1,user_id:'u1'};

  const context=[1,'room1','u1',false,'tr'];
  const node={};

  c.remember(node,c.key(seat,context));

  for(const changed of [
    [2,'room1','u1',false,'tr'],
    [1,'room2','u1',false,'tr'],
    [1,'room1','u2',false,'tr'],
    [1,'room1','u1',true,'tr'],
    [1,'room1','u1',false,'az']
  ]){
    assert.equal(
      c.reuse(node,c.key(seat,changed)),
      null
    );
  }
});

test('Identical seat grid performs zero DOM writes',()=>{
  const c=setup();
  const m=mockBox(['1','2','3','4']);

  c.reconcile(m.box,[...m.nodes]);

  assert.equal(m.writes(),0);
});

test('Replace only changed seat',()=>{
  const c=setup();
  const m=mockBox(['1','2','3','4']);

  const [a,b,d,e]=m.nodes;
  const replacement=m.make('new2');

  c.reconcile(m.box,[a,replacement,d,e]);

  assert.equal(m.nodes[0],a);
  assert.equal(m.nodes[1],replacement);
  assert.equal(m.nodes[2],d);
  assert.equal(m.nodes[3],e);

  assert.ok(!m.nodes.includes(b));
  assert.equal(m.writes(),2);
});

test('Ludo board survives seat mutation',()=>{
  const c=setup();
  const m=mockBox(['1','2','ludo']);

  const [a,b,ludo]=m.nodes;

  c.reconcile(m.box,[a,m.make('new2'),ludo]);

  assert.equal(m.nodes.at(-1),ludo);
  assert.equal(m.nodes[0],a);
  assert.ok(!m.nodes.includes(b));
  assert.equal(m.writes(),2);
});

test('Seat count change keeps surviving nodes',()=>{
  const c=setup();

  const m=mockBox(
    Array.from({length:16},(_,i)=>String(i+1))
  );

  const survivors=m.nodes.slice(0,12);

  c.reconcile(m.box,survivors);

  assert.deepEqual(m.nodes,survivors);
  assert.equal(m.writes(),4);
});

test('Room lifecycle and RTC events preserved',()=>{
  assert.ok(source.includes(
    'roomSeatRenderAuth!==auth'
  ));

  assert.ok(source.includes(
    'roomSeatRenderKeys=new WeakMap()'
  ));

  assert.ok(source.includes(
    "new CustomEvent('erischat:room-state-updated'"
  ));

  assert.ok(source.includes(
    'watchKingExpiryFor'
  ));

  assert.ok(source.includes(
    'syncSeatMicrophone'
  ));
});
