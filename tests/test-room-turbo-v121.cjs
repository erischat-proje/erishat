const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-live.js','utf8'
);

function section(start,end){
  const a=source.indexOf(start);
  const b=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a);
  return source.slice(a,b);
}

function deferred(){
  let resolve,reject;
  const promise=new Promise((a,b)=>{
    resolve=a;
    reject=b;
  });
  return {promise,resolve,reject};
}

const snapshotCode=section(
  'async function loadRoomSnapshot(',
  "  window.addEventListener('erischat:user-block-changed'"
);

const refreshCode=section(
  'async function refreshRoom(options=',
  '  async function refreshRoomSnapshot('
);

const paintCode=section(
  'async function refreshRoomSnapshot(',
  "  window.addEventListener('online'"
);

const seatCode=section(
  'async function joinSeatFast(',
  '  window.ErisRoomUI={'
);

test('Join snapshot avoids duplicate requests',async()=>{
  let gets=0,permissions=0,blocks=0;

  const room={
    id:'room1',
    public_id:'123456789012',
    seats:[],
    seat_permission:false
  };

  const ctx=vm.createContext({
    console,
    window:{
      ErisRoom:{
        get:async()=>{
          gets++;
          return room;
        }
      },
      ErisPlatform:{
        api:async()=>{
          permissions++;
          return {enabled:true};
        }
      }
    },
    loadRoomBlocks:async()=>{blocks++}
  });

  vm.runInContext(snapshotCode,ctx);

  const result=await ctx.loadRoomSnapshot(
    'room1',true,room
  );

  assert.equal(result,room);
  assert.equal(gets,0);
  assert.equal(permissions,0);
  assert.equal(blocks,1);

  await ctx.loadRoomSnapshot(
    room.public_id,false,room
  );

  assert.equal(gets,0);

  await ctx.loadRoomSnapshot(
    'room1',false,{id:'wrong',seats:[]}
  );

  assert.equal(gets,1);

  const legacy={id:'room1',seats:[]};

  await ctx.loadRoomSnapshot(
    'room1',false,legacy
  );

  assert.equal(permissions,1);
  assert.equal(legacy.seat_permission,true);
});

test('Concurrent refreshes share one request',async()=>{
  let calls=0;
  const first=deferred();

  const ctx=vm.createContext({
    joinedRoomId:'room1',
    roomOpenRequest:1,
    roomRefreshFlight:null,
    refreshRoomSnapshot:async()=>{
      calls++;
      if(calls===1)return first.promise;
      return 'fresh';
    }
  });

  vm.runInContext(refreshCode,ctx);

  const a=ctx.refreshRoom();
  const b=ctx.refreshRoom();

  assert.equal(calls,1);

  const fresh=ctx.refreshRoom({fresh:true});

  first.resolve('original');

  assert.equal(await a,'original');
  assert.equal(await b,'original');
  assert.equal(await fresh,'fresh');
  assert.equal(calls,2);
});

function seatContext(){
  const reply=deferred();
  const refresh=deferred();
  const calls=[];

  const ctx=vm.createContext({
    console,
    joinedRoomId:'room1',
    roomOpenRequest:1,
    seatMutationRevision:0,
    auth:'account-token',
    window:{
      ErisCurrentRoomId:'room1',
      ErisCurrentUserId:'user1',
      __erisRoomPermissions:{
        current_user_seat:null
      },
      ErisRoom:{
        joinSeat:()=>reply.promise
      },
      ErisRoomRTC:{
        syncSeatMicrophone:()=>{
          calls.push('microphone');
        }
      }
    },
    token:()=>ctx.auth,
    refreshRoom:async options=>{
      assert.equal(options.fresh,true);
      calls.push('refresh');
      return refresh.promise;
    }
  });

  vm.runInContext(seatCode,ctx);

  return {ctx,reply,refresh,calls};
}

test('Confirmed seat starts mic before room refresh',async()=>{
  const {ctx,reply,refresh,calls}=seatContext();

  const job=ctx.joinSeatFast('room1',2);

  assert.equal(calls.length,0);

  reply.resolve({
    seated:true,
    seat_number:2,
    user_id:'user1'
  });

  await new Promise(setImmediate);

  assert.equal(
    ctx.window.__erisRoomPermissions.current_user_seat,2
  );

  assert.equal(calls.join(','),'microphone,refresh');
  assert.equal(ctx.seatMutationRevision,1);

  refresh.resolve();
  await job;
});

test('Pending seat request never starts mic',async()=>{
  const {ctx,reply,refresh,calls}=seatContext();

  const job=ctx.joinSeatFast('room1',2);

  reply.resolve({
    pending:true,
    seat_number:2
  });

  refresh.resolve();
  await job;

  assert.equal(calls.join(','),'refresh');
  assert.equal(
    ctx.window.__erisRoomPermissions.current_user_seat,null
  );
});

for(const kind of ['room','account','user']){
  test('Reject stale '+kind+' response',async()=>{
    const {ctx,reply,calls}=seatContext();

    const job=ctx.joinSeatFast('room1',2);

    if(kind==='room'){
      ctx.joinedRoomId='room2';
      ctx.roomOpenRequest++;
    }

    if(kind==='account')ctx.auth='other-token';

    if(kind==='user'){
      ctx.window.ErisCurrentUserId='user2';
    }

    reply.resolve({
      seated:true,
      user_id:'user1',
      seat_number:2
    });

    await job;

    assert.equal(calls.length,0);
    assert.equal(ctx.seatMutationRevision,0);
  });
}

test('Denied seat cannot activate microphone',async()=>{
  const {ctx,reply,calls}=seatContext();

  const job=ctx.joinSeatFast('room1',2);

  reply.reject(new Error('Forbidden'));

  await assert.rejects(job,/Forbidden/);

  assert.equal(calls.length,0);
});

for(const kind of ['mutation','account']){
  test('Discard stale snapshot after '+kind,async()=>{
    const pending=deferred();

    const ctx=vm.createContext({
      seatMutationRevision:0,
      roomOpenRequest:1,
      joinedRoomId:'room1',
      auth:'original',
      token:()=>ctx.auth,
      loadRoomSnapshot:()=>pending.promise
    });

    vm.runInContext(paintCode,ctx);

    const job=ctx.refreshRoomSnapshot('room1',1);

    if(kind==='mutation')ctx.seatMutationRevision++;
    else ctx.auth='changed';

    pending.resolve({id:'room1'});

    assert.equal(await job,undefined);
  });
}
