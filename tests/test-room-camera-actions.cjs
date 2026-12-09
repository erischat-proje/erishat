const test = require('node:test');
const assert = require('node:assert/strict');
const {createActions} =
  require('../frontend/room-camera-actions.js');

function setup(overrides = {}, slots = []) {
  const calls = [];
  let active = true;

  const state = {
    enabled: true,
    mode: 'camera',
    canManage: false,
    hasSlot: false,
    canRequest: true,
    camera: false,
    pending: false,
    ...overrides
  };

  const mock = names => Object.fromEntries(
    names.map(name => [name, async (...args) => {
      calls.push([name, ...args]);
      return true;
    }])
  );

  const actions = createActions({
    roomId: 'r1',
    userId: 'u1',
    api: mock([
      'setMode','reserveHost','joinRequest',
      'invite','remove','setRequestsEnabled',
      'moderateMicrophone'
    ]),
    rtc: mock(['start','stop','switchCamera']),
    getState: () => state,
    getSlots: () => slots,
    refresh: async () => calls.push(['refresh']),
    isActive: () => active
  });

  return {
    actions, calls,
    deactivate: () => {active = false;}
  };
}

test('guest cannot change mode', async () => {
  const {actions,calls} = setup();
  assert.equal(await actions.setMode('voice'),false);
  assert.equal(calls.length,0);
});

test('guest cannot invite or remove users', async () => {
  const {actions,calls} = setup();
  assert.equal(await actions.invite('u2'),false);
  assert.equal(await actions.remove('u2'),false);
  assert.equal(calls.length,0);
});

test('camera requires reserved slot', async () => {
  const {actions} = setup();
  assert.equal(await actions.start(),false);
});

test('explicit camera start refreshes state', async () => {
  const {actions,calls} = setup({hasSlot:true});
  assert.equal(await actions.start(),true);
  assert.deepEqual(calls,[['start','r1'],['refresh']]);
});

test('duplicate join request prevented', async () => {
  const {actions,calls} = setup();
  const first = actions.joinRequest();
  const second = actions.joinRequest();
  assert.equal(await first,true);
  assert.equal(await second,false);
  assert.equal(calls.length,2);
});

test('leave stops camera before removing slot', async () => {
  const {actions,calls} = setup({hasSlot:true});
  await actions.leave();
  assert.deepEqual(calls,[
    ['stop','r1'],['remove','u1'],['refresh']
  ]);
});

test('inactive room rejects actions', async () => {
  const {actions,calls,deactivate} = setup();
  deactivate();
  assert.equal(await actions.joinRequest(),false);
  assert.equal(calls.length,0);
});

test('owner can disable join requests',async()=>{
  const {actions,calls}=setup({canManage:true});
  assert.equal(await actions.setRequestsEnabled(false),true);
  assert.deepEqual(calls,[
    ['setRequestsEnabled',false],['refresh']
  ]);
});

test('owner can enable join requests',async()=>{
  const {actions}=setup({canManage:true});
  assert.equal(await actions.setRequestsEnabled(true),true);
});

test('guest cannot change request policy',async()=>{
  const {actions,calls}=setup();
  assert.equal(await actions.setRequestsEnabled(false),false);
  assert.equal(calls.length,0);
});

test('voice room cannot change camera policy',async()=>{
  const {actions}=setup({
    canManage:true,mode:'voice'
  });
  assert.equal(await actions.setRequestsEnabled(true),false);
});

test('invalid request policy rejected',async()=>{
  const {actions,calls}=setup({canManage:true});
  assert.equal(await actions.setRequestsEnabled('true'),false);
  assert.equal(calls.length,0);
});

test('owner can invite eligible guest',async()=>{
  const {actions}=setup({
    canManage:true,hasSlot:true
  });
  assert.equal(await actions.invite('u2'),true);
});

test('full camera room rejects invitation',async()=>{
  const {actions}=setup(
    {canManage:true,hasSlot:true},
    Array.from({length:6},(_,i)=>({
      user_id:'u'+(i+1)
    }))
  );
  assert.equal(await actions.invite('u9'),false);
});

test('reserved guest cannot be invited again',async()=>{
  const {actions}=setup(
    {canManage:true,hasSlot:true},
    [{user_id:'u2'}]
  );
  assert.equal(await actions.invite('u2'),false);
});

test('self and invalid invite targets rejected',async()=>{
  const {actions,calls}=setup({
    canManage:true,hasSlot:true
  });
  for(const id of ['u1','',null,123]){
    assert.equal(await actions.invite(id),false);
  }
  assert.equal(calls.length,0);
});

test('owner can remove camera guest',async()=>{
  const {actions,calls}=setup(
    {canManage:true,hasSlot:true},
    [{user_id:'u2',is_host:false}]
  );
  assert.equal(await actions.remove('u2'),true);
  assert.deepEqual(calls,[
    ['remove','u2'],['refresh']
  ]);
});

test('nonexistent camera guest cannot be removed',async()=>{
  const {actions,calls}=setup({canManage:true});
  assert.equal(await actions.remove('u9'),false);
  assert.equal(calls.length,0);
});

test('host slot protected from guest removal',async()=>{
  const {actions}=setup(
    {canManage:true,hasSlot:true},
    [{user_id:'u1',is_host:true}]
  );
  assert.equal(await actions.remove('u1'),false);
});

test('invalid removal identifiers rejected',async()=>{
  const {actions,calls}=setup({canManage:true});
  for(const id of ['',null,123]){
    assert.equal(await actions.remove(id),false);
  }
  assert.equal(calls.length,0);
});

test('guest cannot remove another camera guest',async()=>{
  const {actions,calls}=setup(
    {hasSlot:true},
    [{user_id:'u2',is_host:false}]
  );
  assert.equal(await actions.remove('u2'),false);
  assert.equal(calls.length,0);
});


test('owner can mute reserved guest',async()=>{
  const {actions,calls}=setup({
    canManage:true,
    hasSlot:true,
    cameraMicEnabled:true
  },[
    {user_id:'u1',is_host:true},
    {user_id:'u2',is_host:false}
  ]);

  assert.equal(
    await actions.moderateMicrophone('u2',true),
    true
  );

  assert.deepEqual(calls,[
    ['moderateMicrophone','u2',true],
    ['refresh']
  ]);
});

test('guest cannot moderate another guest',async()=>{
  const {actions,calls}=setup({
    cameraMicEnabled:true
  },[
    {user_id:'u2',is_host:false}
  ]);

  assert.equal(
    await actions.moderateMicrophone('u2',true),
    false
  );

  assert.equal(calls.length,0);
});

test('owner microphone protected',async()=>{
  const {actions,calls}=setup({
    canManage:true,
    cameraMicEnabled:true
  },[
    {user_id:'u1',is_host:true}
  ]);

  assert.equal(
    await actions.moderateMicrophone('u1',true),
    false
  );

  assert.equal(calls.length,0);
});


test('host camera reserves then explicitly starts',async()=>{
  const {actions,calls}=setup({
    canManage:true,
    hasSlot:false
  });

  assert.equal(await actions.startHost(),true);

  assert.deepEqual(calls,[
    ['reserveHost'],
    ['start','r1'],
    ['refresh']
  ]);
});

test('guest cannot start host broadcast',async()=>{
  const {actions,calls}=setup();

  assert.equal(await actions.startHost(),false);
  assert.equal(calls.length,0);
});

test('pending join request cannot be repeated',async()=>{
  const {actions,calls}=setup({
    joinPending:true
  });

  assert.equal(await actions.joinRequest(),false);
  assert.equal(calls.length,0);
});

test('room departure during reservation prevents capture',async()=>{
  let active=true;
  let captured=false;

  const actions=createActions({
    api:{
      async reserveHost(){
        active=false;
        return true;
      }
    },
    rtc:{
      async start(){
        captured=true;
        return true;
      }
    },
    roomId:'r1',
    userId:'u1',
    getState:()=>({
      enabled:true,
      canManage:true,
      mode:'camera',
      hasSlot:false
    }),
    refresh:async()=>{},
    isActive:()=>active
  });

  assert.equal(await actions.startHost(),false);
  assert.equal(captured,false);
});

test('failed host reservation never starts capture',async()=>{
  let captured=false;

  const actions=createActions({
    api:{
      reserveHost:async()=>false
    },
    rtc:{
      async start(){
        captured=true;
        return true;
      }
    },
    roomId:'r1',
    userId:'u1',
    getState:()=>({
      enabled:true,
      canManage:true,
      mode:'camera',
      hasSlot:false
    }),
    refresh:async()=>{}
  });

  assert.equal(await actions.startHost(),false);
  assert.equal(captured,false);
});


test('leave stops both media sources before release',async()=>{
  const calls=[];

  const actions=createActions({
    roomId:'r1',
    userId:'u2',
    getState:()=>({
      enabled:true,
      mode:'camera',
      hasSlot:true
    }),
    rtc:{
      stopMicrophone:async()=>calls.push('mic-off'),
      stop:async()=>calls.push('camera-off')
    },
    api:{
      remove:async id=>{
        calls.push('release:'+id);
        return true;
      }
    },
    refresh:async()=>calls.push('refresh')
  });

  assert.equal(await actions.leave(),true);

  assert.deepEqual(calls,[
    'mic-off','camera-off',
    'release:u2','refresh'
  ]);
});

test('capture cleanup error cannot prevent server release',async()=>{
  let released=false;

  const actions=createActions({
    roomId:'r1',
    userId:'u2',
    getState:()=>({
      enabled:true,
      mode:'camera',
      hasSlot:true
    }),
    rtc:{
      stopMicrophone:async()=>{},
      stop:async()=>{throw new Error('capture');}
    },
    api:{
      remove:async()=>{
        released=true;
        return true;
      }
    },
    refresh:async()=>{}
  });

  assert.equal(await actions.leave(),true);
  assert.equal(released,true);
});
