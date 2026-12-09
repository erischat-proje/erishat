const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

const source=fs.readFileSync(
  'frontend/room-music-ui.js','utf8'
);

const flush=()=>new Promise(
  resolve=>setImmediate(resolve)
);

function deferred(){
  let resolve;

  const promise=new Promise(
    r=>{resolve=r}
  );

  return {promise,resolve};
}

function setup(){
  const dom=new JSDOM(
    '<div id="erisRoomSurface" class="show"></div>',
    {
      url:'https://lidya.test',
      runScripts:'outside-only'
    }
  );

  const w=dom.window;
  const d=w.document;
  const calls=[];

  let poll;
  let rows=[];
  let failure=0;
  let nextRows=null;
  let nextAudio=null;
  let audioCreated=0;

  const track={
    id:'track1',
    title:'Test',
    audio_url:'/test-audio',
    is_playing:true,
    position_seconds:0
  };

  w.localStorage.setItem(
    'erischat_access_token','token1'
  );

  w.ErisCurrentRoomId='room1';

  w.ErisPlatform={
    async api(path,opts={}){
      calls.push({
        path,
        method:opts.method||'GET'
      });

      if(path==='/rooms/music-access/status')
        return {active:true};

      if(failure)
        throw Object.assign(
          Error('Denied'),{status:failure}
        );

      if(nextRows){
        const pending=nextRows;
        nextRows=null;
        return pending.promise;
      }

      return rows;
    }
  };

  w.ErisApiTransport={
    poll(fn){poll=fn}
  };

  w.URL.createObjectURL=()=>{
    audioCreated++;
    return 'blob:https://lidya.test/test';
  };

  w.URL.revokeObjectURL=()=>{};

  w.fetch=async()=>{
    const pending=nextAudio;

    nextAudio=null;

    return {
      ok:true,
      blob:()=>pending
        ?pending.promise
        :Promise.resolve(new w.Blob(['audio']))
    };
  };

  w.Audio=function(){
    const node=d.createElement('audio');

    let paused=true;

    Object.defineProperty(node,'paused',{
      get:()=>paused
    });

    node.play=async()=>{paused=false};
    node.pause=()=>{paused=true};

    return node;
  };

  w.eval(source);

  w.ErisChatMusic.open();

  return {
    dom,w,d,calls,track,

    poll:()=>poll(),

    rows:value=>{rows=value},

    fail:value=>{failure=value},

    audioCreated:()=>audioCreated,

    delayRows(){
      nextRows=deferred();
      return nextRows;
    },

    delayAudio(){
      nextAudio=deferred();
      return nextAudio;
    },

    leave(){
      d.querySelector('#erisRoomSurface')
        .classList.remove('show');

      w.dispatchEvent(
        new w.Event('erischat:room-closing')
      );
    },

    enter(){
      w.ErisCurrentRoomId='room2';

      d.querySelector('#erisRoomSurface')
        .classList.add('show');
    }
  };
}

test('Music polling stops outside room',async()=>{
  const f=setup();

  try{
    await flush();

    const before=f.calls.length;

    f.leave();

    await f.poll();

    assert.equal(f.calls.length,before);

  }finally{f.dom.window.close()}
});

test('Music old room response cannot render',async()=>{
  const f=setup();

  try{
    await flush();

    const pending=f.delayRows();
    const job=f.poll();

    f.leave();
    f.enter();

    pending.resolve([f.track]);

    await job;

    assert.equal(f.audioCreated(),0);

    assert.equal(
      f.d.querySelector('#erisMusicList').children.length,
      0
    );

  }finally{f.dom.window.close()}
});

test('Music old audio cannot attach after room switch',async()=>{
  const f=setup();

  try{
    await flush();

    f.rows([f.track]);

    const pending=f.delayAudio();
    const job=f.poll();

    await flush();

    f.leave();
    f.enter();

    pending.resolve(new f.w.Blob(['audio']));

    await job;

    assert.equal(f.audioCreated(),0);
    assert.equal(f.d.querySelector('audio'),null);

  }finally{f.dom.window.close()}
});

test('Music authorization failure stops audio',async()=>{
  const f=setup();

  try{
    await flush();

    f.rows([f.track]);

    await f.poll();

    assert(f.d.querySelector('audio'));

    f.fail(403);

    await f.poll();

    assert.equal(f.d.querySelector('audio'),null);

    const before=f.calls.length;

    await f.poll();

    assert.equal(f.calls.length,before);

  }finally{f.dom.window.close()}
});

test('Music logout rejects pending audio',async()=>{
  const f=setup();

  try{
    await flush();

    f.rows([f.track]);

    const pending=f.delayAudio();
    const job=f.poll();

    await flush();

    f.w.localStorage.removeItem(
      'erischat_access_token'
    );

    f.w.dispatchEvent(
      new f.w.Event('erischat:auth')
    );

    pending.resolve(new f.w.Blob(['audio']));

    await job;

    assert.equal(f.audioCreated(),0);
    assert.equal(f.d.querySelector('audio'),null);

  }finally{f.dom.window.close()}
});
