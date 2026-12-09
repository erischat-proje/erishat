const test = require('node:test');
const assert = require('node:assert/strict');

const {createStateSync} =
  require('../frontend/room-camera-state.js');

const {createActions} =
  require('../frontend/room-camera-actions.js');

test('pending old state cannot overwrite camera action', async()=>{
  let resolveOld;
  let calls=0;
  const states=[];

  const sync=createStateSync({
    api:{state:()=>{
      calls++;
      if(calls===1)
        return new Promise(r=>{resolveOld=r});
      return Promise.resolve({
        enabled:true,camera:true
      });
    }},
    onState:s=>states.push(s)
  });

  try {
    const pending=sync.start();
    await Promise.resolve();

    const resume=sync.pause();

    resolveOld({enabled:true,camera:false});

    assert.equal(await pending,false);
    assert.equal(states.length,0);
    assert.equal(await sync.refresh(),false);

    resume();
    await sync.invalidate(false);

    assert.equal(states.length,1);
    assert.equal(states[0].camera,true);
  } finally {
    sync.dispose();
  }
});

test('failed action releases polling lock',async()=>{
  let paused=0;

  const actions=createActions({
    api:{setMode:async()=>{
      throw new Error('Network failure');
    }},
    getState:()=>({
      enabled:true,canManage:true
    }),
    refresh:async()=>{},
    pausePolling:()=>{
      paused++;
      return ()=>{paused--};
    }
  });

  await assert.rejects(
    actions.setMode('camera')
  );

  assert.equal(paused,0);
});

test('inactive session cannot report action success',async()=>{
  let active=true;

  const actions=createActions({
    api:{setMode:async()=>true},
    getState:()=>({
      enabled:true,canManage:true
    }),
    isActive:()=>active,
    refresh:async()=>{active=false}
  });

  assert.equal(
    await actions.setMode('camera'),false
  );
});
