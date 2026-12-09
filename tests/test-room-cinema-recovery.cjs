const test=require('node:test');
const assert=require('node:assert/strict');

const {createSession}=require(
  '../frontend/room-cinema-session.js'
);

function fixture(){
  let requests=0;
  let resolve;
  let revision=1;

  let ws={
    readyState:1,
    __erisRoomId:'room-a',
    send(){}
  };

  const snapshot=()=>({
    room_id:'room-a',
    activation_epoch:'cinema-test-epoch-001',
    revision,
    server_now:1000+revision,
    video_id:'abcdefghijk',
    duration_seconds:100,
    position:10,
    playing:false,
    ended:false
  });

  const session=createSession({
    roomId:'room-a',
    getSocket:()=>ws,

    async api(path,options){
      requests++;

      if(path.endsWith('/cinema'))
        return {
          enabled:true,
          room_id:'room-a'
        };

      if(path.endsWith('/playback'))
        return snapshot();

      return new Promise(r=>resolve=r);
    }
  });

  return {
    session,

    socket:()=>ws,
    requests:()=>requests,

    replace(){
      revision++;
      ws={...ws};
      return ws;
    },

    finish(value){
      resolve(value);
    }
  };
}

test('Closed socket cannot recover old session',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.session.socketClosed(f.socket());

    const before=f.requests();

    assert.equal(f.session.subscribe(),false);
    assert.equal(await f.session.refresh(),null);
    assert.equal(f.requests(),before);
    assert.equal(f.session.current(),null);
  }finally{
    f.session.dispose();
  }
});

test('Replacement socket requires fresh synchronization',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    const old=f.socket();
    const next=f.replace();

    assert.equal(f.session.current(),null);

    f.session.socketOpened(next);

    await f.session.refresh();

    assert.equal(f.session.current().revision,2);

    f.session.socketClosed(old);

    assert.equal(f.session.current().revision,2);
  }finally{
    f.session.dispose();
  }
});

test('Denied session cannot silently reopen',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.session.receive(f.socket(),{
      type:'cinema_sync_error',
      code:'cinema_access_denied'
    });

    const before=f.requests();

    f.session.socketOpened(f.replace());

    assert.equal(f.session.subscribe(),false);
    assert.equal(await f.session.refresh(),null);
    assert.equal(f.requests(),before);
  }finally{
    f.session.dispose();
  }
});

for(const [name,run] of [
  ['roles',s=>s.roles()],
  ['search',s=>s.search('film')],
  ['DJ assignment',s=>s.setDJ('guest')]
]){
  test('Stale '+name+' response rejected',async()=>{
    const f=fixture();

    try{
      await f.session.start();

      const task=run(f.session);

      const rejected=assert.rejects(
        task,/cinema_stale_response/
      );

      f.session.socketClosed(f.socket());
      f.session.socketOpened(f.replace());

      await f.session.refresh();

      f.finish({room_id:'room-a'});

      await rejected;

      assert.equal(f.session.current().revision,2);
    }finally{
      f.session.dispose();
    }
  });
}
