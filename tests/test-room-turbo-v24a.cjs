const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const source=fs.readFileSync(
  'frontend/room-live.js','utf8'
);

const start=source.indexOf(
  'async function openRoom(roomId,name){'
);

const end=source.indexOf(
  'async function closeRealRoom',start
);

assert(start>=0&&end>start);

const open=source.slice(start,end);

function order(...anchors){
  let previous=-1;

  for(const anchor of anchors){
    const position=open.indexOf(anchor);

    assert(position>=0,anchor);
    assert(position>previous,anchor);

    previous=position;
  }
}

test('Authorization precedes early connection',()=>{
  order(
    'await window.ErisRoom.join(id)',
    'if(!joined) throw',
    'await loadRoomSnapshot(id,true,joinedSnapshot)',
    'if(!room)throw',
    'attachRoomChat(liveRoomId)'
  );
});

test('Room permission state precedes connection',()=>{
  order(
    'window.__erisRoomPermissions={',
    'surface.dataset.entranceRoomId=liveRoomId',
    'attachRoomChat(liveRoomId)'
  );
});

test('Connection begins before seat painting',()=>{
  order(
    'attachRoomChat(liveRoomId)',
    'renderRoomSeats(liveRoomId'
  );
});

test('Room chat transport is attached only once',()=>{
  assert.equal(
    open.split('attachRoomChat(liveRoomId)').length-1,
    1
  );
});

test('Failed early transport uses canonical cleanup',()=>{
  const error=open.slice(
    open.indexOf('if(transportStarted){')
  );

  assert(error.includes(
    'await closeRealRoom({switching:true});'
  ));

  order(
    'transportStarted=true',
    'attachRoomChat(liveRoomId)'
  );
});

function eventFixture(){
  const a=open.indexOf(
    '// Reject delayed events from a departed room.'
  );

  const b=open.indexOf(
    '}catch(error){',a
  );

  assert(a>=0&&b>a);

  let dispatches=0;

  const ctx=vm.createContext({
    request:1,
    roomOpenRequest:1,
    joinedRoomId:'room-1',
    liveRoomId:'room-1',
    room:{id:'room-1'},
    visible:true,

    surface:{
      classList:{
        contains:()=>ctx.visible
      }
    },

    CustomEvent:function(type,options){
      this.type=type;
      this.detail=options.detail;
    },

    window:{
      dispatchEvent(event){
        assert.equal(event.type,'erischat:room-opened');
        dispatches++;
      }
    },

    console
  });

  const callback=vm.runInContext(
    '(function(){'+open.slice(a,b)+
    '}catch(error){throw error;}})',
    ctx
  );

  return {
    ctx,callback,
    dispatches:()=>dispatches
  };
}

test('Current visible room emits opened event',()=>{
  const f=eventFixture();

  f.callback();

  assert.equal(f.dispatches(),1);
});

test('Old room request cannot emit opened event',()=>{
  const f=eventFixture();

  f.ctx.roomOpenRequest++;

  f.callback();

  assert.equal(f.dispatches(),0);
});

test('Different room cannot emit stale opened event',()=>{
  const f=eventFixture();

  f.ctx.joinedRoomId='room-2';

  f.callback();

  assert.equal(f.dispatches(),0);
});

test('Hidden room cannot emit opened event',()=>{
  const f=eventFixture();

  f.ctx.visible=false;

  f.callback();

  assert.equal(f.dispatches(),0);
});
