const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/nobility-entrance.js','utf8'
);

function fixture(options={}){
  const nodes=[];
  const videos=[];
  const timers=new Map();
  const listeners=new Map();
  let observer=null;
  let seq=0;
  let done=0;

  function element(tag){
    const n={
      tag,
      children:[],
      attrs:{},
      hidden:false,
      currentTime:0,
      plays:0,
      pauses:0,
      removed:false,
      style:{
        setProperty(key,value){
          this[key]=value;
        }
      },

      append(...items){
        this.children.push(...items);
      },

      setAttribute(key,value){
        this.attrs[key]=value;
      },

      removeAttribute(key){
        delete this[key];
      },

      remove(){
        this.removed=true;
      },

      play(){
        this.plays++;
        return Promise.resolve();
      },

      pause(){
        this.pauses++;
      },

      load(){}
    };

    if(tag==='video')videos.push(n);

    return n;
  }

  const chat={
    getBoundingClientRect(){
      return options.rect||{
        left:0,top:430,
        right:393,bottom:650,
        width:393,height:220
      };
    }
  };

  const document={
    hidden:false,

    body:{
      append(node){
        nodes.push(node);
      }
    },

    createElement:element,

    getElementById(id){
      assert.equal(id,'erisLiveChat');
      return options.missing?null:chat;
    },

    addEventListener(){},
    removeEventListener(){}
  };

  const window={
    innerWidth:393,
    innerHeight:820,

    LidyaNobilityAssets:{
      resolve:(rank,key)=>rank+'/'+key
    },

    matchMedia:()=>({matches:false}),

    addEventListener(name,fn){
      listeners.set(name,fn);
    },

    removeEventListener(name,fn){
      if(listeners.get(name)===fn)
        listeners.delete(name);
    }
  };

  class ResizeObserver{
    constructor(fn){
      this.fn=fn;
      this.closed=false;
      observer=this;
    }

    observe(node){
      assert.equal(node,chat);
    }

    disconnect(){
      this.closed=true;
    }
  }

  vm.runInNewContext(source,{
    window,document,ResizeObserver,

    setTimeout(fn,delay){
      const id=++seq;
      timers.set(id,{fn,delay});
      return id;
    },

    clearTimeout(id){
      timers.delete(id);
    }
  });

  const api=window.LidyaNobilityEntrance;

  function start(rank=4,live=true){
    api.play(rank,'Test',()=>done++,{live});

    const overlay=nodes.at(-1);

    return {
      overlay,
      video:videos.at(-1),
      back:overlay.children.find(
        n=>n.className==='ln-entrance-return'
      )
    };
  }

  return {
    api,start,nodes,videos,timers,
    listeners,window,

    observer:()=>observer,
    done:()=>done
  };
}

test('All four live ranks can return to room',()=>{
  for(const rank of [1,2,3,4]){
    const f=fixture();
    const {overlay,video,back}=f.start(rank);

    assert(back);
    assert.equal(back.textContent,'Odaya dön');
    assert.equal(
      overlay.attrs['data-room-docked'],
      undefined
    );

    back.onclick();

    assert.equal(
      overlay.attrs['data-room-docked'],
      'true'
    );

    assert.equal(video.plays,1);
    assert.equal(video.pauses,0);
    assert.equal(video.muted,false);
    assert.equal(back.hidden,true);

    f.api.close();
  }
});

test('Dock remains inside chat bounds',()=>{
  const f=fixture();
  const {overlay,back}=f.start();

  back.onclick();

  const style=overlay.style;

  const x=parseInt(style['--ln-dock-x']);
  const y=parseInt(style['--ln-dock-y']);
  const w=parseInt(style['--ln-dock-width']);
  const h=parseInt(style['--ln-dock-height']);

  assert(x>=0&&x+w<=393);
  assert(y>=430&&y+h<=650);
  assert(h<=180);

  f.api.close();
});

test('Dock does not restart existing playback',()=>{
  const f=fixture();
  const {video,back}=f.start();

  video.currentTime=5;

  back.onclick();

  assert.equal(video.currentTime,5);
  assert.equal(video.plays,1);
  assert.equal(video.pauses,0);

  f.api.close();
});

test('Store preview remains full screen',()=>{
  const f=fixture();

  const {overlay,back}=f.start(4,false);

  assert.equal(back,undefined);
  assert.equal(overlay.attrs['aria-modal'],'true');
  assert.equal(
    overlay.attrs['data-room-docked'],
    undefined
  );

  f.api.close();
});

test('Missing chat safely closes animation',()=>{
  const f=fixture({missing:true});

  const {overlay,back}=f.start();

  back.onclick();

  assert.equal(overlay.removed,true);
  assert.equal(f.done(),1);
  assert.equal(f.timers.size,0);
});

test('Insufficient chat height closes animation',()=>{
  const f=fixture({
    rect:{
      left:0,top:500,right:393,bottom:550,
      width:393,height:50
    }
  });

  const {overlay,back}=f.start();

  back.onclick();

  assert.equal(overlay.removed,true);
  assert.equal(f.timers.size,0);
});

test('Closing dock clears resize resources',()=>{
  const f=fixture();
  const {back}=f.start();

  back.onclick();

  const observer=f.observer();

  assert(observer);
  assert(f.listeners.has('resize'));

  f.api.close();

  assert.equal(observer.closed,true);
  assert.equal(f.listeners.has('resize'),false);
  assert.equal(f.timers.size,0);
});

test('Old return button cannot affect new video',()=>{
  const f=fixture();

  const old=f.start(1);
  const fresh=f.start(4);

  old.back.onclick();

  assert.equal(
    fresh.overlay.attrs['data-room-docked'],
    undefined
  );

  assert.equal(fresh.video.pauses,0);

  f.api.close();
});

test('Room closure removes docked animation',()=>{
  const f=fixture();
  const {overlay,back}=f.start();

  back.onclick();

  f.listeners.get('erischat:room-closed')();

  assert.equal(overlay.removed,true);
  assert.equal(f.timers.size,0);
  assert.equal(f.listeners.has('resize'),false);
});

test('Original overlay remains modal until return',()=>{
  const css=fs.readFileSync(
    'frontend/nobility.css','utf8'
  );

  assert(css.includes(
    '.ln-entrance-overlay[data-room-docked="true"]'
  ));

  assert(css.includes(
    'left:var(--ln-dock-x)!important'
  ));

  assert(css.includes(
    'width:var(--ln-dock-width)!important'
  ));

  assert(css.includes(
    'pointer-events:auto!important'
  ));
});
