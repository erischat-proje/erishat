const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const legacy=require('../frontend/lidya-native-placement-v3.js');

async function run(){
  let now=100000, tick, next=0;
  const events={}, nodes=[], calls=[];
  const flush=async()=>{
    for(let i=0;i<20;i++)await Promise.resolve();
  };

  let policy={
    enabled:true,mode:'test',placement:'explore',
    interval:8,max_slots:3
  };

  const posts=Array.from({length:25},(_,i)=>({
    matches:()=>true,
    dataset:{postId:String(i+1)},
    after(node){
      node.top=i===7?80:1000;
      nodes.push(node);
    }
  }));

  const target={children:posts,isConnected:true};
  const container={isConnected:true,hidden:false};

  const document={
    hidden:false,
    getElementById:()=>({
      classList:{contains:()=>true}
    }),
    querySelectorAll:()=>[],
    elementFromPoint:()=>nodes[0],
    addEventListener:(n,f)=>events[n]=f,
    createElement:()=>({
      dataset:{},style:{},isConnected:true,
      setAttribute(){},
      remove(){this.isConnected=false;},
      contains(n){return n===this;},
      getBoundingClientRect(){
        const h=parseInt(this.style.height)||0;
        return {
          left:10,top:this.top,width:320,height:h,
          right:330,bottom:this.top+h
        };
      }
    })
  };

  const bridge={};

  for(const name of [
    'measureLidyaNativeInlineV11',
    'positionLidyaNativeInlineV11',
    'hideLidyaNativeInlineV11',
    'requestLidyaNativeAdV3',
    'renewLidyaNativeAdV3',
    'releaseLidyaNativeAdV3'
  ]){
    bridge[name]=(...args)=>calls.push([name,...args]);
  }

  const window={
    innerWidth:360,innerHeight:700,
    LidyaNativePlacement:legacy,
    ErisChatAndroid:bridge,
    crypto:{getRandomValues:a=>a.fill(7)},
    addEventListener:(n,f)=>events[n]=f
  };

  vm.runInNewContext(
    fs.readFileSync(
      'frontend/lidya-native-inline-v11.js','utf8'
    ),{
      window,document,Uint8Array,
      Date:{now:()=>now},
      setTimeout:()=>++next,
      clearTimeout(){},
      setInterval:f=>{tick=f;return 1;},
      clearInterval(){}
    }
  );

  const service=window.LidyaNativeInlineV11;
  const context={
    root:container,target,
    mode:'recent',query:'',media:'all',
    valid:()=>true,getPolicy:async()=>policy
  };

  const count=name=>
    calls.filter(c=>c[0]===name).length;

  await service.refresh(context);

  assert.equal(nodes.length,3);
  console.log('PASS: Maximum three native slots');

  await tick();
  await flush();

  assert.equal(count('requestLidyaNativeAdV3'),1);

  const id=calls.find(
    c=>c[0]==='requestLidyaNativeAdV3'
  )[1];

  const event=status=>
    events['lidyachat:native-ad-v3']({
      detail:{id,status}
    });

  event('ready');
  assert.equal(count('measureLidyaNativeInlineV11'),1);

  event('inline_size:300');

  assert.equal(nodes[0].style.height,'300px');

  await tick();

  assert.equal(count('positionLidyaNativeInlineV11'),1);
  console.log('PASS: Native slot measurement and placement');

  event('inline_aligned');

  events.scroll();
  await tick();

  assert(count('hideLidyaNativeInlineV11')>0);
  assert.equal(count('positionLidyaNativeInlineV11'),1);

  now+=500;
  await tick();

  assert.equal(count('positionLidyaNativeInlineV11'),2);
  console.log('PASS: Scroll visibility guard');

  policy={...policy,enabled:false};
  now+=16000;
  await tick();

  assert.equal(count('releaseLidyaNativeAdV3'),1);
  assert(nodes.every(n=>!n.isConnected));
  assert.equal(nodes[0].style.height,'0px');
  console.log('PASS: Policy revocation releases native ad');

  policy={...policy,enabled:true,mode:'live'};
  await service.refresh(context);

  assert.equal(nodes.length,3);
  assert.equal(count('requestLidyaNativeAdV3'),1);
  console.log('PASS: Live native remains blocked');

  bridge.requestLidyaNativeAdV12=(...args)=>
    calls.push(['requestLidyaNativeAdV12',...args]);

  bridge.supportsLidyaLiveNativeV12=()=>false;

  await service.refresh(context);

  assert.equal(
    count('requestLidyaNativeAdV12'),0
  );

  assert.equal(nodes.length,3);

  console.log('PASS: Disabled production build blocked');

  bridge.supportsLidyaLiveNativeV12=()=>true;

  await service.refresh(context);

  assert.equal(nodes.length,6);

  await tick();
  await flush();

  assert.equal(
    count('requestLidyaNativeAdV12'),1
  );

  assert.equal(
    count('requestLidyaNativeAdV3'),1
  );

  console.log('PASS: Supported live native bridge');

  policy={...policy,mode:'test'};

  now+=16000;
  await tick();

  assert.equal(
    count('releaseLidyaNativeAdV3'),2
  );

  assert(nodes.every(n=>!n.isConnected));

  console.log('PASS: Policy mode change releases live session');

  policy={...policy,mode:'live'};
  await service.refresh(context);

  const before=count('requestLidyaNativeAdV12');

  await tick();
  await flush();

  assert.equal(
    count('requestLidyaNativeAdV12'),before+1
  );

  event('unavailable');

  now+=59000;
  await tick();
  await flush();

  assert.equal(
    count('requestLidyaNativeAdV12'),before+1
  );

  now+=1000;
  await tick();
  await flush();

  assert.equal(
    count('requestLidyaNativeAdV12'),before+2
  );

  event('unavailable');

  now+=120000;
  await tick();
  await flush();

  assert.equal(
    count('requestLidyaNativeAdV12'),before+2
  );

  service.reset();

  console.log('PASS: Bounded live native retry');

}

run().catch(e=>{
  console.error(e);
  process.exitCode=1;
});
