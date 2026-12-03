const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function fixture(kind){
  let next=0, state='allow', deferred, calls=0;
  const timers=new Map(), events={}, released=[], renewed=[], requested=[];
  const set=(fn,ms)=>{timers.set(++next,{fn,ms});return next;};
  const clear=id=>timers.delete(id);
  const button={style:{},isConnected:true,disabled:false,remove(){this.isConnected=false;},contains(){return false;}};
  const post={matches:()=>true,dataset:{postId:'8'},after(){}};
  const target={isConnected:true,children:Array.from({length:8},(_,i)=>({...post,dataset:{postId:String(i+1)}}))};
  const root={isConnected:true,hidden:false,querySelector:s=>s==='[data-feed]'?target:post};
  const document={hidden:false,getElementById:()=>({classList:{contains:()=>true},contains:()=>true}),querySelectorAll:()=>[],createElement:()=>button,addEventListener:(n,f)=>events[n]=f};
  const bridge={requestLidyaNativeAdV3:id=>requested.push(id),showLidyaNativePreviewV3:()=>{},releaseLidyaNativeAdV3:id=>released.push(id),renewLidyaNativeAdV3:id=>renewed.push(id),requestLidyaBannerV4:id=>requested.push(id),renewLidyaBannerV4:id=>renewed.push(id),releaseLidyaBannerV4:id=>released.push(id)};
  const window={ErisChatAndroid:bridge,crypto:{getRandomValues:a=>{a.fill(++calls);return a;}},addEventListener:(n,f)=>events[n]=f};
  vm.runInNewContext(fs.readFileSync(`frontend/lidya-${kind}-placement-${kind==='native'?'v3':'v4'}.js`,'utf8'),{window,document,setTimeout:set,clearTimeout:clear,setInterval:set,clearInterval:clear,Date,Uint8Array});
  const service=window[kind==='native'?'LidyaNativePlacement':'LidyaBannerPlacement'];
  const policy={enabled:true,mode:'test',placement:'explore',interval:8,max_slots:3,max_session_seconds:60};
  const context={root,target,mode:'recent',query:'',media:'all',valid:()=>true,getPolicy:()=>{
    if(state==='error')return Promise.reject(Error('offline'));
    if(state==='hang')return new Promise(r=>deferred=r);
    return Promise.resolve({...policy,enabled:state==='allow'});
  }};
  async function tick(ms){const hit=[...timers].find(([,t])=>t.ms===ms);assert(hit,`missing ${ms} timer`);timers.delete(hit[0]);hit[1].fn();await flush();}
  async function start(){await service.refresh(context);await button.onclick();await flush();assert.equal(requested.length,1);if(kind==='native'){events['lidyachat:native-ad-v3']({detail:{id:requested[0],status:'ready'}});events['lidyachat:native-ad-v3']({detail:{id:requested[0],status:'shown'}});}}
  return {start,tick,events,released,renewed,requested,service,button,setState:s=>state=s,resolve:()=>deferred(policy)};
}
(async()=>{
 for(const kind of ['native','banner']){
  for(const state of ['deny','error','hang']){
   const f=fixture(kind);await f.start();f.setState(state);await f.tick(15000);if(state==='hang')await f.tick(4000);assert.deepEqual(f.released,f.requested);assert.equal(f.button.isConnected,false);
   if(state==='hang'){f.resolve();await flush();assert.equal(f.renewed.length,0);}
   console.log(`PASS: ${kind} ${state} releases active ad`);
  }
  const f=fixture(kind);await f.start();await f.tick(15000);assert.equal(f.released.length,0);if(kind==='native')assert.equal(f.renewed.length,1);f.setState('hang');await f.tick(15000);f.service.reset();f.resolve();await flush();assert.deepEqual(f.released,f.requested);assert.equal(f.renewed.length,kind==='native'?1:0);console.log(`PASS: ${kind} renew and stale response guard`);
  const o=fixture(kind);await o.start();o.events.offline();assert.deepEqual(o.released,o.requested);console.log(`PASS: ${kind} offline event`);
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
