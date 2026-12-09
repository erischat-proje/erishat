const test=require('node:test');
const assert=require('node:assert/strict');

const {createSession}=require(
  '../frontend/room-cinema-session.js'
);

const tick=()=>new Promise(setImmediate);

function fixture(){
  let reads=0;
  let holdRead=false,holdWrite=false;
  let resolveRead,resolveWrite;

  let current={
    room_id:'room-a',
    activation_epoch:'cinema-test-epoch-001',
    revision:1,
    server_now:1000,
    video_id:'abcdefghijk',
    duration_seconds:100,
    position:10,
    playing:false,
    ended:false
  };

  const ws={
    readyState:1,
    __erisRoomId:'room-a',
    send(){}
  };

  const session=createSession({
    roomId:'room-a',
    getSocket:()=>ws,

    async api(path,options){
      if(path.endsWith('/cinema'))
        return {enabled:true,room_id:'room-a'};

      if(options.method==='POST'){
        if(holdWrite){
          holdWrite=false;
          return new Promise(r=>resolveWrite=r);
        }

        return {...current};
      }

      reads++;

      if(holdRead){
        holdRead=false;
        return new Promise(r=>resolveRead=r);
      }

      return {...current};
    }
  });

  return {
    session,ws,
    reads:()=>reads,
    snapshot:()=>({...current}),

    update(fields){
      current={...current,...fields};
    },

    holdRead(){holdRead=true},
    holdWrite(){holdWrite=true},
    finishRead(value){resolveRead(value)},
    finishWrite(value){resolveWrite(value)},

    hint(){
      session.receive(ws,{
        type:'cinema_changed'
      });
    }
  };
}

test('Cinema update arriving during refresh is preserved',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.holdRead();
    const task=f.session.refresh();

    const old=f.snapshot();

    f.update({
      revision:2,
      server_now:1001
    });

    f.hint();
    f.finishRead(old);

    await task;
    await tick();

    assert.equal(f.session.current().revision,2);
    assert.equal(f.reads(),3);

  }finally{f.session.dispose()}
});

test('Cinema notification burst uses one followup request',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.holdRead();
    const task=f.session.refresh();

    for(let i=0;i<100;i++)
      f.hint();

    f.finishRead(f.snapshot());

    await task;
    await tick();

    assert.equal(f.reads(),3);

  }finally{f.session.dispose()}
});

test('Cinema closed socket cancels queued refresh',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.holdRead();
    const task=f.session.refresh();

    f.hint();

    f.session.socketClosed(f.ws);
    f.finishRead(f.snapshot());

    await task;
    await tick();

    assert.equal(f.reads(),2);
    assert.equal(f.session.current(),null);

  }finally{f.session.dispose()}
});

test('Cinema old epoch command result rejected',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.holdWrite();
    const task=f.session.command('play');

    const old={
      ...f.snapshot(),
      revision:2,
      server_now:1001,
      playing:true
    };

    f.update({
      activation_epoch:'cinema-test-epoch-002',
      revision:1,
      server_now:1002
    });

    await f.session.refresh();

    f.finishWrite(old);

    assert.equal(await task,null);

    assert.equal(
      f.session.current().activation_epoch,
      'cinema-test-epoch-002'
    );

  }finally{f.session.dispose()}
});

test('Cinema stale epoch refresh revalidated after command',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.holdRead();
    const task=f.session.refresh();

    f.update({
      revision:2,
      server_now:1001,
      playing:true
    });

    await f.session.command('play');

    const conflicting={
      ...f.snapshot(),
      activation_epoch:'cinema-test-epoch-002',
      revision:1
    };

    f.finishRead(conflicting);

    await task;
    await tick();

    assert.equal(
      f.session.current().activation_epoch,
      'cinema-test-epoch-001'
    );

    assert.equal(f.session.current().revision,2);
    assert.equal(f.reads(),3);

  }finally{f.session.dispose()}
});
