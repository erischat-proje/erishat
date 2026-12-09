const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function setup() {
  const calls = [];
  const document = new EventTarget();
  const window = new EventTarget();

  function element() {
    return {
      hidden:true,
      dataset:{},
      style:{},
      children:[],
      appendChild(item){this.children.push(item);},
      replaceChildren(){this.children=[];},
      remove(){},
      classList:{contains:()=>true}
    };
  }

  const stage = element();
  stage.offsetTop = 120;
  stage.offsetHeight = 300;

  const surface = element();
  surface.dataset = {entranceRoomId:'r1'};
  surface.querySelector = () => stage;

  document.visibilityState = 'visible';
  document.createElement = element;
  document.getElementById = () => surface;

  let config;
  let currentSlots=[];

  let currentState = {
    enabled:true,
    mode:'camera'
  };

  window.ErisCurrentUserId = 'u1';
  window.toast = value => calls.push(value);

  window.ErisRoomRTC = {
    cameraControls:{
      start:async()=>{calls.push('start');return true;},
      stop:async()=>{calls.push('stop');return true;},
      switchCamera:async()=>{
        calls.push('switch');return true;
      },
      bindDisplay:()=>null
    }
  };

  window.LidyaCameraAPI = {
    createCameraAPI:()=>({})
  };

  window.LidyaCameraMount = {
    mount(options){
      config = options;
      return {
        start:async()=>true,
        refresh:async()=>calls.push('refresh'),
        state:()=>currentState,

        actions:{
          leave:async()=>{
            calls.push('leave-action');
            return true;
          },
          remove:async id=>{
            calls.push('remove:'+id);
            return true;
          },
          switchCamera:async()=>{
            calls.push('switch-action');
            return true;
          }
        },
        slots:()=>currentSlots,
        dispose:()=>calls.push('dispose')
      };
    }
  };

  vm.runInNewContext(
    fs.readFileSync(
      'frontend/room-camera-live.js','utf8'
    ),{window,document}
  );

  window.LidyaCameraLive.open({
    id:'r1',current_user_id:'u1'
  });

  return {
    calls,window,document,rtc:config.rtc,
    setSlots(rows){currentSlots=rows;},
    surface,
    resolveName:config.resolveName,
    onState(state, incoming=[]){
      currentState=state;
      config.onState(state,incoming);
    },
    session:window.LidyaCameraLive.current(),
    visibility(value){
      document.visibilityState = value;
      document.dispatchEvent(
        new Event('visibilitychange')
      );
    }
  };
}

test('background stops camera',()=>{
  const s = setup();
  s.visibility('hidden');
  assert.ok(s.calls.includes('stop'));
});

test('foreground never restarts camera',()=>{
  const s = setup();
  s.visibility('hidden');
  s.visibility('visible');
  assert.ok(s.calls.includes('refresh'));
  assert.ok(!s.calls.includes('start'));
});

test('hidden camera start denied',async()=>{
  const s = setup();
  s.visibility('hidden');
  assert.equal(await s.rtc.start('r1'),false);
  assert.ok(!s.calls.includes('start'));
});

test('hidden camera switch denied',async()=>{
  const s = setup();
  s.visibility('hidden');
  assert.equal(await s.rtc.switchCamera('r1'),false);
  assert.ok(!s.calls.includes('switch'));
});

test('page exit stops camera',()=>{
  const s = setup();
  s.window.dispatchEvent(new Event('pagehide'));
  assert.ok(s.calls.includes('stop'));
});

test('closed room ignores visibility changes',()=>{
  const s = setup();
  s.window.LidyaCameraLive.close();
  s.calls.length = 0;
  s.visibility('hidden');
  assert.equal(s.calls.length,0);
});

test('pagehide blocks new capture even while visible',async()=>{
  const s = setup();
  s.window.dispatchEvent(new Event('pagehide'));
  assert.equal(await s.rtc.start('r1'),false);
  assert.ok(!s.calls.includes('start'));
});

test('pageshow never automatically starts camera',()=>{
  const s = setup();
  s.window.dispatchEvent(new Event('pagehide'));
  s.window.dispatchEvent(new Event('pageshow'));
  assert.ok(s.calls.includes('refresh'));
  assert.ok(!s.calls.includes('start'));
});

test('old panel cannot start camera after close',async()=>{
  const s = setup();
  s.window.LidyaCameraLive.close();
  assert.equal(await s.rtc.start('r1'),false);
  assert.ok(!s.calls.includes('start'));
});

const cameraState = {enabled:true,mode:'camera'};
const invitation = {id:'invite1',kind:'invite'};

test('incoming invitation shows counter',()=>{
  const s=setup();
  s.onState(cameraState,[invitation]);
  assert.equal(s.session.button.dataset.pendingRequests,'1');
  assert.ok(s.calls.includes('Kamera daveti'));
});

test('duplicate invitation notification prevented',()=>{
  const s=setup();

  for(let i=0;i<10;i++)
    s.onState(cameraState,[invitation]);

  assert.equal(
    s.calls.filter(x=>x==='Kamera daveti').length,1
  );
});

test('expired invitation clears counter',()=>{
  const s=setup();
  s.onState(cameraState,[invitation]);
  s.onState(cameraState,[]);
  assert.equal(s.session.button.dataset.pendingRequests,'0');
});

test('background notification deferred',()=>{
  const s=setup();
  s.visibility('hidden');
  s.onState(cameraState,[invitation]);
  assert.ok(!s.calls.includes('Kamera daveti'));

  s.visibility('visible');
  s.onState(cameraState,[invitation]);
  assert.ok(s.calls.includes('Kamera daveti'));
});

test('invitation never automatically starts camera',()=>{
  const s=setup();
  s.onState(cameraState,[invitation]);
  assert.ok(!s.calls.includes('start'));
});

test('closed room rejects stale notifications',()=>{
  const s=setup();
  s.window.LidyaCameraLive.close();
  s.calls.length=0;
  s.onState(cameraState,[invitation]);
  assert.equal(s.calls.length,0);
});

test('camera name resolves correct seat identity',()=>{
  const s=setup();

  s.surface.querySelectorAll=()=>[
    {dataset:{userId:'u2',seatNickname:'Ali'}},
    {dataset:{userId:'u3',seatNickname:'Mert'}}
  ];

  assert.equal(s.resolveName('u3'),'Mert');
});

test('camera name resolves room chat identity',()=>{
  const s=setup();

  s.surface.querySelectorAll=selector=>
    selector.includes('erisLiveSeats') ? [] : [
      {
        dataset:{roomSenderId:'u2'},
        querySelector:()=>({textContent:'Ali'})
      }
    ];

  assert.equal(s.resolveName('u2'),'Ali');
});

test('unknown camera identity uses safe fallback',()=>{
  const s=setup();
  s.surface.querySelectorAll=()=>[];

  assert.equal(s.resolveName('unknown'),'Kullanıcı');
});

test('hidden chat excluded from name lookup',()=>{
  const s=setup();

  s.surface.querySelectorAll=selector=>{
    if(selector.includes('erisLiveSeats')) return [];
    assert.ok(selector.includes(':not([hidden])'));
    return [];
  };

  assert.equal(s.resolveName('blocked'),'Kullanıcı');
});

test('native pause suspends camera session',()=>{
  const s=setup();

  s.window.dispatchEvent(new Event('lidya:camera-native-pause'));

  assert.equal(s.session.suspended,true);
});

test('native resume restores view without camera start',()=>{
  const s=setup();

  s.window.dispatchEvent(new Event('lidya:camera-native-pause'));

  s.window.dispatchEvent(new Event('lidya:camera-native-resume'));

  assert.equal(s.session.suspended,false);
  assert.ok(!s.calls.includes('start'));
});

test('browser visibility cannot override native pause',()=>{
  const s=setup();

  s.window.dispatchEvent(new Event('lidya:camera-native-pause'));

  s.visibility('hidden');
  s.visibility('visible');

  assert.equal(s.session.suspended,true);
});

test('native resume cannot override hidden document',()=>{
  const s=setup();

  s.visibility('hidden');

  s.window.dispatchEvent(new Event('lidya:camera-native-resume'));

  assert.equal(s.session.suspended,true);
});

test('native lifecycle safe after room closure',()=>{
  const s=setup();

  s.window.LidyaCameraLive.close();

  s.window.dispatchEvent(new Event('lidya:camera-native-pause'));

  s.window.dispatchEvent(new Event('lidya:camera-native-resume'));

  assert.equal(s.window.LidyaCameraLive.current(),null);
});

test('camera language updates without replacing session',()=>{
  const s=setup();
  const before=s.window.LidyaCameraLive.current();

  s.window.LidyaI18n={
    t:key=>key==='Kameralı oda'?'Kameralı otaq':key
  };

  s.window.dispatchEvent(
    new Event('lidyachat:language-change')
  );

  assert.ok(s.session.button.textContent.includes('Kameralı otaq'));
  assert.equal(s.window.LidyaCameraLive.current(),before);
});

test('language change preserves pending invitation count',()=>{
  const s=setup();

  s.onState(
    {enabled:true,mode:'camera'},
    [{id:'invite-lang',kind:'invite'}]
  );

  s.window.dispatchEvent(
    new Event('lidyachat:language-change')
  );

  assert.equal(s.session.button.dataset.pendingRequests,'1');
  assert.ok(s.session.button.textContent.includes('(1)'));
});

test('language change does not start or stop camera',()=>{
  const s=setup();
  s.calls.length=0;

  s.window.dispatchEvent(
    new Event('lidyachat:language-change')
  );

  assert.ok(!s.calls.includes('start'));
  assert.ok(!s.calls.includes('stop'));
});

test('language event safe after room closure',()=>{
  const s=setup();
  s.window.LidyaCameraLive.close();

  s.window.dispatchEvent(
    new Event('lidyachat:language-change')
  );

  assert.equal(s.window.LidyaCameraLive.current(),null);
});


test('camera panel survives repeated state updates',()=>{
  const s=setup();

  s.onState(cameraState);
  assert.equal(s.session.panel.hidden,false);

  for(let i=0;i<20;i++){
    s.onState(cameraState);
    assert.equal(s.session.panel.hidden,false);
  }
});

test('disabled camera hides panel',()=>{
  const s=setup();

  s.onState(cameraState);
  s.onState({enabled:false,mode:'voice'});

  assert.equal(s.session.panel.hidden,true);
});

test('camera menu closes without hiding broadcast',()=>{
  const s=setup();

  s.onState(cameraState);
  s.session.button.onclick();
  s.session.button.onclick();
  s.onState(cameraState);

  assert.equal(s.session.panel.hidden,false);
  assert.equal(s.session.panel.dataset.menu,'false');
});


test('camera mode hides voice stage',()=>{
  const s=setup();
  s.onState(cameraState);

  assert.equal(s.surface.dataset.cameraStage,'true');
});

test('voice mode restores microphone stage',()=>{
  const s=setup();
  s.onState(cameraState);
  s.onState({enabled:true,mode:'voice'});

  assert.equal(s.surface.dataset.cameraStage,undefined);
  assert.equal(s.session.panel.hidden,true);
});

test('closing room restores normal stage',()=>{
  const s=setup();
  s.onState(cameraState);
  s.window.LidyaCameraLive.close();

  assert.equal(s.surface.dataset.cameraStage,undefined);
});


test('successful broadcast hides management menu',()=>{
  const s=setup();

  s.onState({
    ...cameraState,
    canManage:true,
    hasSlot:false
  });

  assert.equal(
    s.session.panel.dataset.menu,'true'
  );

  s.onState({
    ...cameraState,
    canManage:true,
    hasSlot:true,
    camera:true
  });

  assert.equal(
    s.session.panel.dataset.menu,'false'
  );

  assert.equal(s.session.panel.hidden,false);
});

test('accepted participant sees explicit camera action',()=>{
  const s=setup();

  s.onState({
    ...cameraState,
    hasSlot:true,
    camera:false
  });

  assert.equal(s.session.primary.hidden,false);

  assert.equal(
    s.session.primary.textContent,'Kamera aç'
  );

  assert.ok(!s.calls.includes('start'));
});

test('pending request shows waiting action',()=>{
  const s=setup();

  s.onState({
    ...cameraState,
    canRequest:true,
    joinPending:true
  });

  assert.equal(
    s.session.primary.textContent,'İstek bekliyor'
  );

  assert.equal(s.session.primary.disabled,true);
});

test('normal voice room hides primary camera action',()=>{
  const s=setup();

  s.onState(cameraState);

  s.onState({
    enabled:true,
    mode:'voice'
  });

  assert.equal(s.session.primary.hidden,true);
});


test('viewer sees broadcast without pressing menu',()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    canManage:false,
    hasSlot:false
  });

  assert.equal(s.session.panel.hidden,false);

  assert.equal(
    s.session.panel.dataset.menu,'false'
  );

  assert.ok(!s.calls.includes('start'));
});

test('viewer display binds after RTC readiness',async()=>{
  const s=setup();

  let ready=false;
  let attached=0;

  s.window.ErisRoomRTC.cameraControls.bindDisplay=()=>{
    if(!ready)return null;

    attached++;

    return {
      refresh:()=>true,
      dispose(){}
    };
  };

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:false
  });

  assert.equal(attached,0);

  ready=true;

  s.window.dispatchEvent(
    new Event('erischat:room-audio-state')
  );

  await Promise.resolve();

  assert.equal(attached,1);
  assert.equal(s.session.panel.hidden,false);
  assert.ok(!s.calls.includes('start'));
});

test('viewer broadcast restores hidden stage',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:false
  });

  s.session.panel.hidden=true;

  s.window.dispatchEvent(
    new Event('erischat:room-state-updated')
  );

  await Promise.resolve();

  assert.equal(s.session.panel.hidden,false);
});

test('publisher sees direct camera switch',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    canManage:true,
    hasSlot:true,
    camera:true
  });

  assert.equal(s.session.flip.hidden,false);

  await s.session.flip.onclick();

  assert.ok(s.calls.includes('switch-action'));
});

test('viewer cannot switch publisher camera',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:false,
    camera:false
  });

  assert.equal(s.session.flip.hidden,true);

  await s.session.flip.onclick();

  assert.ok(!s.calls.includes('switch-action'));
});

test('camera switch denied in background',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:true,
    camera:true
  });

  s.visibility('hidden');

  await s.session.flip.onclick();

  assert.ok(!s.calls.includes('switch-action'));
});

test('closed room cannot switch old camera',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:true,
    camera:true
  });

  s.window.LidyaCameraLive.close();

  await s.session.flip.onclick();

  assert.ok(!s.calls.includes('switch-action'));
});

test('camera switch hidden after publication stops',()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:true,
    camera:true
  });

  assert.equal(s.session.flip.hidden,false);

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:true,
    camera:false
  });

  assert.equal(s.session.flip.hidden,true);
});


test('guest can leave broadcast with camera disabled',async()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    canManage:false,
    hasSlot:true,
    camera:false
  });

  assert.equal(s.session.seatDock.hidden,false);

  await s.session.seatDock.children[0].onclick();

  assert.ok(s.calls.includes('leave-action'));
});

test('viewer has no broadcast leave button',()=>{
  const s=setup();

  s.onState({
    enabled:true,
    mode:'camera',
    hasSlot:false
  });

  assert.equal(s.session.seatDock.hidden,true);
});

test('owner can remove audio-only guest',async()=>{
  const s=setup();

  s.setSlots([
    {slot_number:0,user_id:'u1',is_host:true,
     camera_enabled:true},
    {slot_number:1,user_id:'u2',is_host:false,
     camera_enabled:false}
  ]);

  s.onState({
    enabled:true,
    mode:'camera',
    canManage:true,
    hasSlot:true,
    camera:true
  });

  assert.equal(s.session.seatDock.hidden,false);

  await s.session.seatDock.children[0].onclick();

  assert.ok(s.calls.includes('remove:u2'));
});
