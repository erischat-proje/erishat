const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function fixture(running=false){
  const timers=new Map();
  const events=new Map();
  let sequence=0;

  function classes(initial=[]){
    const values=new Set(initial);
    return {
      contains:x=>values.has(x),
      remove:x=>values.delete(x),
      toggle(x,force){
        if(force)values.add(x);
        else values.delete(x);
      }
    };
  }

  function node(cls='',value=''){
    let content=value;

    return {
      classList:classes(cls.split(' ')),
      style:{},
      dataset:{},
      children:[],
      parentNode:null,
      writes:0,

      get textContent(){
        return content;
      },

      set textContent(v){
        this.writes++;
        content=v;
      },

      append(...children){
        for(const child of children){
          child.remove();
          this.children.push(child);
          child.parentNode=this;
        }
      },

      replaceChildren(...children){
        for(const child of [...this.children]){
          child.remove();
        }
        this.append(...children);
      },

      remove(){
        if(this.parentNode){
          const parent=this.parentNode;
          parent.children=parent.children.filter(
            x=>x!==this
          );
          this.parentNode=null;
        }
      },

      setAttribute(){},

      querySelector(selector){
        for(const child of this.children){
          if(child.classList.contains(
            selector.replace('.','')
          ))return child;

          const found=child.querySelector(selector);
          if(found)return found;
        }

        return null;
      }
    };
  }

  const root=node('room-layout-v6 show');
  root.clientHeight=873;

  const actions=node('eris-room-quick-actions');
  root.append(actions);

  const document={
    hidden:false,
    querySelector:()=>root,
    addEventListener:(name,fn)=>{
      events.set(name,fn);
    }
  };

  const state={
    enabled:true,
    battle:{
      id:'battle',
      left_room_id:'r1',
      right_room_id:'r2',
      left_score:'500',
      right_score:'250',
      starts_at:'2026-01-01T00:00:00Z',
      ends_at:'2026-01-01T00:03:00Z',
      status:running?'running':'finished'
    }
  };

  const session={id:'r1'};

  let valid=true;
  let remaining=90;

  const api={
    session:()=>session,
    snapshot:()=>state,
    valid:()=>valid,
    remaining:at=>(
      at===state.battle.starts_at
        ?0:remaining
    ),
    percent:()=>50
  };

  const window={
    LidyaRoomVersus:api,
    LidyaRoomVersusBoard:{
      el:(tag,cls,value)=>node(cls,value),
      fmt:String,
      t:(tr,az)=>tr
    },
    addEventListener:(name,fn)=>{
      events.set(name,fn);
    }
  };

  vm.runInNewContext(
    fs.readFileSync(
      'frontend/room-versus-panel.js','utf8'
    ),
    {
      window,document,
      getComputedStyle:()=>({
        getPropertyValue:key=>(
          key==='--fit-header'?'72':'150'
        )
      }),
      setTimeout(fn,delay){
        const id=++sequence;
        timers.set(id,{fn,delay});
        return id;
      },
      clearTimeout:id=>timers.delete(id)
    }
  );

  return {
    root,document,state,timers,events,
    tick:()=>window.LidyaRoomVersusPanel.tick(),
    panel:()=>root.querySelector('.lrv-live-panel'),
    invalidate:()=>{valid=false;},
    remaining:n=>{remaining=n;}
  };
}

test('Idle panel has zero timers',()=>{
  const f=fixture();
  assert.equal(f.timers.size,0);
  assert.equal(f.panel(),null);
});

test('Running state starts a single timer',()=>{
  const f=fixture();
  f.state.battle.status='running';
  f.events.get('lidyachat:versus-state')();
  assert.ok(f.panel());
  assert.equal(f.timers.size,1);
  assert.equal([...f.timers.values()][0].delay,250);
});

test('Repeated active ticks never duplicate timers',()=>{
  const f=fixture(true);
  for(let i=0;i<20;i++)f.tick();
  assert.equal(f.timers.size,1);
});

test('Unchanged clock avoids DOM writes',()=>{
  const f=fixture(true);
  const clock=f.panel().querySelector('.lrv-live-clock');
  const writes=clock.writes;
  f.tick();
  f.tick();
  assert.equal(clock.writes,writes);
  f.remaining(89);
  f.tick();
  assert.equal(clock.textContent,'01:29');
  assert.equal(clock.writes,writes+1);
});

test('Hidden document stops panel timer',()=>{
  const f=fixture(true);
  f.document.hidden=true;
  f.events.get('visibilitychange')();
  assert.equal(f.timers.size,0);
  assert.equal(f.panel(),null);
});

test('Visible document restores authorized panel',()=>{
  const f=fixture(true);
  f.document.hidden=true;
  f.events.get('visibilitychange')();
  f.document.hidden=false;
  f.events.get('visibilitychange')();
  assert.ok(f.panel());
  assert.equal(f.timers.size,1);
});

test('Finished battle stops timer',()=>{
  const f=fixture(true);
  f.state.battle.status='finished';
  f.events.get('lidyachat:versus-state')();
  assert.equal(f.timers.size,0);
  assert.equal(f.panel(),null);
});

test('Invalid session cannot retain panel',()=>{
  const f=fixture(true);
  f.invalidate();
  f.tick();
  assert.equal(f.timers.size,0);
  assert.equal(f.panel(),null);
});

test('Room close and auth clear resources',()=>{
  for(const event of [
    'erischat:room-closed',
    'erischat:auth'
  ]){
    const f=fixture(true);
    f.events.get(event)();
    assert.equal(f.timers.size,0);
    assert.equal(f.panel(),null);
  }
});

test('Landscape resize updates panel immediately',()=>{
  const f=fixture(true);
  f.root.clientHeight=393;
  f.events.get('resize')();
  assert.ok(f.panel().classList.contains(
    'lrv-live-compact'
  ));
  assert.equal(f.timers.size,1);
});

test('Dialog clock avoids identical DOM writes',()=>{
  let writes=0;
  let value='';
  const clock={
    get textContent(){return value;},
    set textContent(v){value=v;writes++;}
  };

  const window={
    LidyaRoomVersus:{
      remaining:at=>at==='start'?0:90
    }
  };

  vm.runInNewContext(
    fs.readFileSync(
      'frontend/room-versus-board.js','utf8'
    ),
    {window}
  );

  const host={querySelector:()=>clock};
  const b={
    status:'running',
    starts_at:'start',
    ends_at:'end'
  };

  window.LidyaRoomVersusBoard.tick(host,b);
  window.LidyaRoomVersusBoard.tick(host,b);

  assert.equal(value,'01:30');
  assert.equal(writes,1);
});
