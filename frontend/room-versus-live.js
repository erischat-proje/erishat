(()=>{
'use strict';

const room=()=>String(
  window.ErisCurrentRoomId||
  window.currentRoomId||''
);
const uid=()=>String(
  window.ErisCurrentUserId||
  window.__erisCurrentRoomUserId||''
);
const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
const surface=()=>document.querySelector('#erisRoomSurface.show');

let ctx=null;

function valid(c){
  return !!(c&&ctx===c&&surface()
    &&room()===c.id&&uid()===c.uid
    &&token()===c.token);
}

function emit(){
  window.dispatchEvent(new Event('lidyachat:versus-state'));
}

function clear(){
  ctx=null;
  emit();
}

function snapshot(){
  const c=ctx;
  return valid(c)&&performance.now()<c.fresh
    ?c.data:null;
}

async function refresh(){
  const c=ctx;
  if(!valid(c)||c.busy||c.action||document.hidden)return;

  // ROOM TURBO V2.5B: scoped denial backoff.
  if(performance.now()<(c.deniedUntil||0))return;

  c.busy=true;
  const revision=c.revision;
  const started=performance.now();

  try{
    const data=await window.ErisPlatform.api(
      '/rooms/'+encodeURIComponent(c.id)+'/versus'
    );

    if(!valid(c)||revision!==c.revision)return;

    if(data?.enabled&&String(data.room_id)!==c.id)
      throw new Error('wrong_room');

    c.data=data;
    c.deniedUntil=0;
    c.fresh=performance.now()+8000;
    c.offset=Date.parse(data.server_time)-started;

    c.next=performance.now()+(
      data.battle?.status==='running'||
      data.battle?.status==='pending'?2000:6000
    );

  }catch(error){
    if(valid(c)&&revision===c.revision){
      c.data=null;
      c.fresh=0;
      const denied=[401,403].includes(error?.status);
      c.deniedUntil=denied
        ?performance.now()+30000:0;
      c.next=denied
        ?c.deniedUntil:performance.now()+5000;
    }
  }finally{
    c.busy=false;
    if(valid(c)){
      if(c.pending){c.pending=false;c.next=0;}
      emit();
    }
  }
}

function sync(){
  if(!surface()||!room()||!uid()||!token()){
    if(ctx)clear();
    return;
  }

  if(valid(ctx))return;

  ctx={
    id:room(),uid:uid(),token:token(),
    data:null,busy:false,action:false,
    revision:0,fresh:0,next:0,offset:0
  };

  emit();
  refresh();
}

function invalidate(){
  if(!valid(ctx))return;
  if(performance.now()<(ctx.deniedUntil||0))return;
  ctx.next=0;
  if(ctx.busy||ctx.action){
    ctx.pending=true;
  }else refresh();
}

function remaining(at){
  if(!snapshot()||!at)return 0;
  return Math.max(0,Math.ceil(
    (Date.parse(at)-performance.now()-ctx.offset)/1000
  )||0);
}

function points(value){
  try{
    const raw=String(value??'0');
    if(!/^\d{1,19}$/.test(raw))return 0n;
    const n=BigInt(raw);
    return n<=9223372036854775807n?n:0n;
  }catch{return 0n;}
}

function percent(a,b){
  a=points(a);
  b=points(b);
  return a+b?Number(a*10000n/(a+b))/100:50;
}

function session(){
  return valid(ctx)?ctx:null;
}

async function request(c,path,options){
  if(!valid(c))throw new Error('room_changed');

  const data=await window.ErisPlatform.api(
    '/rooms/'+encodeURIComponent(c.id)
    +'/versus'+path,options
  );

  if(!valid(c))throw new Error('room_changed');

  return data;
}

async function command(c,path,payload){
  if(!valid(c)||!snapshot()?.can_manage||c.action)
    throw new Error('versus_forbidden');

  c.action=true;
  c.revision++;

  try{
    const options={method:'POST'};

    if(payload!==undefined)
      options.body=JSON.stringify(payload);

    const result=await request(c,path,options);

    if(valid(c)){
      c.data=null;
      c.fresh=0;
    }

    return result;

  }finally{
    c.action=false;
    c.next=0;
    if(valid(c))invalidate();
  }
}

window.LidyaRoomVersus={
  sync,refresh,invalidate,snapshot,remaining,
  points,percent,session,valid,request,command,
  allowed:()=>{
    const data=snapshot();
    return Boolean(data?.enabled&&(
      data.can_manage===true
      ||data.battle?.status==='running'
    ));
  }
};

window.addEventListener('erischat:room-opened',sync);
window.addEventListener('erischat:room-closing',clear);
window.addEventListener('erischat:room-closed',clear);
window.addEventListener('erischat:room-state-updated',sync);
window.addEventListener('erischat:auth',()=>{clear();sync();});
window.addEventListener('storage',sync);
window.addEventListener('lidyachat:versus-changed',invalidate);
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden){sync();invalidate();}
});

setInterval(()=>{
  if(document.hidden)return;
  sync();
  if(valid(ctx)&&performance.now()>=ctx.next)refresh();
},500);

sync();
})();
