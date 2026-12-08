const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const entrance=fs.readFileSync(
  'frontend/vip-entrance.js','utf8'
);

const microphone=fs.readFileSync(
  'frontend/room-sfu-microphone.js','utf8'
);

function extract(source,start,end){
  const a=source.indexOf(start);
  const b=source.indexOf(end,a+start.length);
  assert(a>=0&&b>a);
  return source.slice(a,b);
}

const canvas=vm.runInNewContext(
  extract(
    entrance,
    '  function entryCanvasRatio(',
    '  function paint('
  )+
  '\n({entryCanvasRatio,entryFrameDue,entryFrameCost})'
);

test('Low RAM canvas stays within budget',()=>{
  const r=canvas.entryCanvasRatio(
    900,1100,3,4
  );
  assert(r<=1);
  assert(900*1100*r*r<=420001);
});

test('High DPI canvas stays within budget',()=>{
  const r=canvas.entryCanvasRatio(
    900,1100,3,8
  );
  assert(r<=1.5);
  assert(900*1100*r*r<=700001);
});

test('Normal resolution remains supported',()=>{
  assert.equal(
    canvas.entryCanvasRatio(360,640,1,8),1
  );
});

test('Unknown RAM does not force low quality',()=>{
  assert.equal(
    canvas.entryCanvasRatio(360,640,2,undefined),
    1.5
  );
});

function budget(){
  return {
    last:-Infinity,
    expensive:0,
    slow:false
  };
}

test('High refresh device avoids excess drawing',()=>{
  const b=budget();

  assert.equal(canvas.entryFrameDue(b,0),true);
  assert.equal(canvas.entryFrameDue(b,8),false);
  assert.equal(canvas.entryFrameDue(b,17),true);
});

test('Expensive drawing switches to 30 FPS',()=>{
  const b=budget();

  for(let i=0;i<3;i++)
    canvas.entryFrameCost(b,12);

  assert.equal(b.slow,true);

  assert.equal(canvas.entryFrameDue(b,0),true);
  assert.equal(canvas.entryFrameDue(b,17),false);
  assert.equal(canvas.entryFrameDue(b,34),true);
});

test('Occasional expensive frame preserves quality',()=>{
  const b=budget();

  canvas.entryFrameCost(b,12);
  canvas.entryFrameCost(b,2);

  assert.equal(b.expensive,0);
  assert.equal(b.slow,false);
});

function probe(permissions){
  return vm.runInNewContext(
    extract(
      microphone,
      '  async function capturePermissionFast(',
      '  function createMicrophone('
    )+'\ncapturePermissionFast',
    {
      navigator:{permissions},
      setTimeout,
      clearTimeout
    }
  );
}

test('Granted microphone permission fast path',async()=>{
  const fn=probe({
    query:async()=>({state:'granted'})
  });

  assert.equal(await fn(),true);
});

test('Prompt and denied permissions stay safe',async()=>{
  for(const state of ['prompt','denied']){
    const fn=probe({
      query:async()=>({state})
    });

    assert.equal(await fn(),false);
  }
});

test('Unsupported permission API falls back safely',async()=>{
  assert.equal(
    await probe(undefined)(),false
  );
});

test('Rejected permission probe falls back safely',async()=>{
  const fn=probe({
    query:async()=>{throw Error('unsupported');}
  });

  assert.equal(await fn(),false);
});

test('Stalled Android permission probe is bounded',async()=>{
  const fn=probe({
    query:()=>new Promise(()=>{})
  });

  assert.equal(await fn(10),false);
});

test('Late permission cannot override timeout',async()=>{
  let resolve;
  const fn=probe({
    query:()=>new Promise(r=>{resolve=r;})
  });

  assert.equal(await fn(10),false);
  resolve({state:'granted'});
});

test('Microphone authorization remains mandatory',()=>{
  const grant=microphone.indexOf('await permission(true)');
  const publish=microphone.indexOf(
    'await room.localParticipant.publishTrack('
  );
  const enable=microphone.indexOf(
    'track.mediaStreamTrack.enabled = true;'
  );

  assert(grant>=0&&publish>grant&&enable>publish);

  assert(microphone.includes(
    "capturePermission = capturePermissionFast"
  ));

  assert(microphone.includes(
    'captured.mediaStreamTrack.enabled=false'
  ));

  assert(microphone.includes(
    'if(!valid(ticket))'
  ));
});

test('Entrance queue and lifecycle protections remain',()=>{
  assert(entrance.includes('if(queue.length<8)'));
  assert(entrance.includes('seen.has(d.event_id)'));
  assert(entrance.includes('if(ticket!==epoch)return'));
  assert(entrance.includes('clearTimeout(entryTimer)'));
  assert(entrance.includes('!roomHost(d)'));
  assert(entrance.includes(
    'window.ErisRoomBlocks?.has?.(d.user_id)'
  ));

  assert(entrance.includes(
    "document.addEventListener('visibilitychange'"
  ));
});
