const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/nobility-entrance.js','utf8'
);

function fixture(options={}){
  const timers=new Map();
  const listeners=new Map();
  const videos=[];
  const images=[];
  let seq=0;
  let now=0;

  function node(tag){
    const n={
      tag,
      children:[],
      style:{},
      hidden:false,
      currentTime:0,
      clientWidth:180,
      scrollWidth:170,
      src:'',
      removed:false,
      plays:0,
      pauses:0,
      loads:0,

      append(...items){
        this.children.push(...items);
      },

      setAttribute(){},

      removeAttribute(key){
        this[key]='';
      },

      remove(){
        this.removed=true;
      },

      play(){
        this.plays++;

        return options.reject
          ?Promise.reject(Error('play failed'))
          :Promise.resolve();
      },

      pause(){
        this.pauses++;
      },

      load(){
        this.loads++;
      }
    };

    if(tag==='video')videos.push(n);
    if(tag==='img')images.push(n);

    return n;
  }

  const document={
    hidden:false,
    body:node('body'),
    createElement:node,

    addEventListener(name,fn){
      listeners.set(name,fn);
    },

    removeEventListener(name){
      listeners.delete(name);
    }
  };

  const window={
    LidyaNobilityAssets:{
      resolve:(rank,key)=>
        rank+'-'+key
    },

    matchMedia:()=>({
      matches:!!options.reduced
    }),

    getComputedStyle:()=>({
      fontSize:'24'
    }),

    addEventListener(name,fn){
      listeners.set(name,fn);
    }
  };

  vm.runInNewContext(source,{
    window,document,

    setTimeout(fn,delay){
      const id=++seq;
      timers.set(id,{
        fn,at:now+delay
      });
      return id;
    },

    clearTimeout(id){
      timers.delete(id);
    }
  });

  function advance(ms){
    const end=now+ms;

    while(true){
      const next=[...timers.entries()]
        .filter(([,t])=>t.at<=end)
        .sort((a,b)=>a[1].at-b[1].at)[0];

      if(!next)break;

      const [id,t]=next;
      now=t.at;
      timers.delete(id);
      t.fn();
    }

    now=end;
  }

  return {
    api:window.LidyaNobilityEntrance,
    videos,images,timers,listeners,
    document,advance
  };
}

test('All four live ranks use automatic preload',()=>{
  for(const rank of [1,2,3,4]){
    const f=fixture();

    assert.equal(
      f.api.play(rank,'Test',()=>{},{
        live:true
      }),true
    );

    assert.equal(f.videos[0].preload,'auto');
    assert.equal(f.videos[0].plays,1);
    assert.equal(f.videos[0].muted,false);

    f.api.close();

    assert.equal(f.timers.size,0);
  }
});

test('Live startup timeout uses premium poster',()=>{
  const f=fixture();

  f.api.play(1,'Test',()=>{},{live:true});

  f.advance(3499);
  assert.equal(f.images.length,0);

  f.advance(1);
  assert.equal(f.images.length,1);
  assert.equal(f.videos[0].src,'');
  assert.equal(f.videos[0].hidden,true);

  f.advance(3000);
  assert.equal(f.timers.size,0);
});

test('Healthy playback remains uninterrupted',()=>{
  const f=fixture();

  f.api.play(4,'Test',()=>{},{live:true});

  const v=f.videos[0];

  for(let i=1;i<=10;i++){
    f.advance(1000);
    v.currentTime=i;
    v.ontimeupdate();
  }

  assert.equal(f.images.length,0);
  assert.equal(v.hidden,false);
  assert.equal(v.pauses,0);

  v.onended();

  assert.equal(f.timers.size,0);
});

test('Playback stall uses poster after 2500ms',()=>{
  const f=fixture();

  f.api.play(2,'Test',()=>{},{live:true});

  const v=f.videos[0];

  f.advance(1000);
  v.currentTime=1;
  v.ontimeupdate();

  f.advance(2499);
  assert.equal(f.images.length,0);

  f.advance(1);
  assert.equal(f.images.length,1);
  assert.equal(v.src,'');
});

test('Repeated position cannot hide a stall',()=>{
  const f=fixture();

  f.api.play(3,'Test',()=>{},{live:true});

  const v=f.videos[0];

  v.currentTime=1;
  v.ontimeupdate();

  for(let i=0;i<4;i++){
    f.advance(500);
    v.ontimeupdate();
  }

  f.advance(500);

  assert.equal(f.images.length,1);
});

test('Preview retains original startup behavior',()=>{
  const f=fixture();

  f.api.play(4,'Preview',()=>{});

  f.advance(4000);

  assert.equal(f.images.length,0);
  assert.equal(f.videos[0].preload,'metadata');
});

test('Reduced motion does not start video',()=>{
  const f=fixture({reduced:true});

  f.api.play(1,'Test',()=>{},{live:true});

  assert.equal(f.videos[0].plays,0);
  assert.equal(f.videos[0].src,'');
  assert.equal(f.images.length,1);

  f.advance(3000);
  assert.equal(f.timers.size,0);
});

test('Rejected playback falls back exactly once',async()=>{
  const f=fixture({reject:true});

  f.api.play(2,'Test',()=>{},{live:true});

  // Drain cross-realm Promise rejection callbacks.
  await new Promise(resolve=>setImmediate(resolve));

  assert.equal(f.images.length,1);
  assert.equal(f.videos[0].hidden,true);
  assert.equal(f.videos[0].src,'');

  f.advance(3500);

  assert.equal(f.images.length,1);
  assert.equal(f.timers.size,0);
});

test('Closing clears watchdog and video resources',()=>{
  const f=fixture();
  let done=0;

  f.api.play(3,'Test',()=>done++,{live:true});
  f.api.close();
  f.api.close();

  f.advance(20000);

  assert.equal(done,1);
  assert.equal(f.timers.size,0);
  assert.equal(f.images.length,0);
  assert.equal(f.videos[0].src,'');
  assert.equal(f.videos[0].ontimeupdate,null);
});

test('Room and account transitions clear live video',()=>{
  for(const event of [
    'erischat:room-closed',
    'erischat:auth',
    'visibilitychange'
  ]){
    const f=fixture();

    f.api.play(4,'Test',()=>{},{live:true});

    if(event==='visibilitychange')
      f.document.hidden=true;

    f.listeners.get(event)();

    assert.equal(f.timers.size,0);
    assert.equal(f.videos[0].src,'');
  }
});

test('Blocked user live video is immediately removed',()=>{
  const f=fixture();

  f.api.play(4,'Test',()=>{},{
    live:true,userId:'blocked-user'
  });

  f.listeners.get('erischat:user-block-changed')({
    detail:{
      blocked:true,
      userId:'blocked-user'
    }
  });

  assert.equal(f.timers.size,0);
  assert.equal(f.videos[0].src,'');
});

test('Old video callbacks cannot stop replacement',()=>{
  const f=fixture();

  f.api.play(1,'Old',()=>{},{live:true});

  const old=f.videos[0];
  const delayed=old.onerror;

  f.api.play(4,'New',()=>{},{live:true});

  delayed();

  assert.equal(f.images.length,0);
  assert.equal(f.videos[1].src,'4-entrance_video');

  f.api.close();

  assert.equal(f.timers.size,0);
});

test('All original nickname timing anchors remain',()=>{
  for(const anchor of [
    'video.currentTime>=8',
    'video.currentTime>=7',
    'video.currentTime<9.8',
    'video.currentTime>=6.4',
    'video.currentTime<9.6',
    'video.currentTime>=8.5',
    'video.currentTime<9.5'
  ]){
    assert(source.includes(anchor),anchor);
  }
});
