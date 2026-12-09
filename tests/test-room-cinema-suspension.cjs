const test=require('node:test');
const assert=require('node:assert/strict');

const {createSession,installRoomBridge}=require(
  '../frontend/room-cinema-session.js'
);

function fixture(){
  let requests=0,sends=0,revision=1;
  let delay=false,resolve;

  let ws={
    readyState:1,
    __erisRoomId:'room-a',
    send(){sends++}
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

  async function api(path){
    requests++;

    if(path.endsWith('/cinema'))
      return {enabled:true,room_id:'room-a'};

    if(delay){
      delay=false;
      return new Promise(r=>resolve=r);
    }

    return snapshot();
  }

  const session=createSession({
    roomId:'room-a',
    api,
    getSocket:()=>ws
  });

  return {
    session,api,
    requests:()=>requests,
    sends:()=>sends,
    socket:()=>ws,
    advance(){revision++},
    delay(){delay=true},
    finish(){resolve(snapshot())},
    replace(){
      revision++;
      ws={...ws};
      return ws;
    }
  };
}

test('Cinema suspension clears state and blocks requests',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    await f.session.setSuspended(true);

    const before=f.requests();

    assert.equal(f.session.current(),null);
    assert.equal(f.session.subscribe(),false);
    assert.equal(await f.session.refresh(),null);

    await assert.rejects(
      f.session.command('play'),
      /cinema_sync_required/
    );

    assert.equal(f.requests(),before);
  }finally{f.session.dispose()}
});

test('Cinema resume retrieves fresh state',async()=>{
  const f=fixture();

  try{
    await f.session.start();
    await f.session.setSuspended(true);

    f.advance();

    await f.session.setSuspended(false);

    assert.equal(
      f.session.current().revision,2
    );
  }finally{f.session.dispose()}
});

test('Cinema stale background response rejected',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    f.delay();

    const task=f.session.refresh();

    await f.session.setSuspended(true);

    f.finish();

    assert.equal(await task,null);
    assert.equal(f.session.current(),null);
  }finally{f.session.dispose()}
});

test('Cinema repeated suspend and resume are idempotent',async()=>{
  const f=fixture();

  try{
    await f.session.start();

    await f.session.setSuspended(true);
    await f.session.setSuspended(true);

    await f.session.setSuspended(false);

    const before=f.requests();
    const sends=f.sends();

    await f.session.setSuspended(false);

    assert.equal(f.requests(),before);
    assert.equal(f.sends(),sends);
  }finally{f.session.dispose()}
});

test('Cinema replacement socket stays inactive in background',async()=>{
  const f=fixture();

  try{
    await f.session.start();
    await f.session.setSuspended(true);

    f.session.socketClosed(f.socket());

    const next=f.replace();
    const before=f.requests();

    f.session.socketOpened(next);

    assert.equal(f.requests(),before);

    await f.session.setSuspended(false);

    assert.equal(
      f.session.current().revision,2
    );
  }finally{f.session.dispose()}
});

test('Cinema bridge handles offline and visibility events',async()=>{
  const f=fixture();

  const win=new EventTarget();
  const doc=new EventTarget();

  win.navigator={onLine:true};
  win.ErisCurrentRoomId='room-a';
  win.__erisRoomSocket=f.socket();

  win.ErisPlatform={
    getAccessToken:()=> 'token',
    api:f.api
  };

  doc.hidden=false;

  const bridge=installRoomBridge(win,doc);

  const handle=bridge.open({
    roomId:'room-a',
    onState(){},
    onError(){}
  });

  try{
    await handle.ready;

    win.navigator.onLine=false;
    win.dispatchEvent(new Event('offline'));

    assert.equal(
      handle.session.current(),null
    );

    doc.hidden=true;
    doc.dispatchEvent(new Event('visibilitychange'));

    win.navigator.onLine=true;
    win.dispatchEvent(new Event('online'));

    assert.equal(
      handle.session.current(),null
    );

    f.advance();

    doc.hidden=false;
    doc.dispatchEvent(new Event('visibilitychange'));

    await handle.session.refresh();

    assert.equal(
      handle.session.current().revision,2
    );
  }finally{
    handle.close();
    bridge.close();
    f.session.dispose();
  }
});
