(()=>{
'use strict';

const room=()=>String(
 window.ErisCurrentRoomId||
 window.currentRoomId||''
);

const api=(id,path,options)=>
 window.ErisPlatform.api(
  '/rooms/'+encodeURIComponent(id)+path,
  options
 );

let revision=0;
let busy=false;
let snapshot=null;
let timer=null;
let openedRoom='';
let deniedUntil=0;

const visible=()=>Boolean(
 document.querySelector('#erisRoomSurface.show')
);

const current=(id,rev)=>
 revision===rev&&
 openedRoom===id&&
 room()===id&&
 visible();

function publish(data){
 snapshot=data;

 window.dispatchEvent(
  new CustomEvent('lidyachat:room-fire-state',{
   detail:data
  })
 );
}

async function refresh(){
 const id=room();
 const rev=revision;

 if(
  busy||!id||document.hidden||
  Date.now()<deniedUntil||
  !current(id,rev)||
  !window.ErisPlatform?.api
 )return;

 busy=true;

 try{
  const membership=await api(id,'/membership/status');

  if(!current(id,rev))return;

  if(!membership?.enabled){
   publish(null);
   return;
  }

  const fire=await api(id,'/fire/status');

  if(!current(id,rev))return;

  publish({
   roomId:id,
   membership,
   fire
  });

 }catch(error){
  if(current(id,rev)){
   if([401,403].includes(error?.status))
    deniedUntil=Date.now()+30000;
   publish(null);
  }
 }finally{
  // Old requests must never unlock a newer request.
  if(revision===rev)busy=false;
 }
}

function clear(){
 revision++;
 deniedUntil=0;
 busy=false;
 clearInterval(timer);
 timer=null;
 publish(null);
}

function syncView(){
 if(!openedRoom||
    room()!==openedRoom||
    !visible()){
  if(timer!==null||snapshot||busy)clear();
  return;
 }

 if(timer!==null)return;

 timer=setInterval(refresh,5000);
 refresh();
}

function opened(){
 clear();
 openedRoom=room();
 syncView();
}

function closed(){
 openedRoom='';
 clear();
}

// Stop as soon as the room becomes hidden.
// Do not wait for the server leave request.
new MutationObserver(records=>{
 if(records.some(r=>
   r.target.id==='erisRoomSurface'||
   r.type==='childList'
 )){
  syncView();
 }
}).observe(document.body,{
 childList:true,
 subtree:true,
 attributes:true,
 attributeFilter:['class','style']
});

window.addEventListener(
 'erischat:room-opened',opened
);

window.addEventListener(
 'erischat:room-closing',closed
);

window.addEventListener(
 'erischat:room-closed',closed
);

document.addEventListener(
 'visibilitychange',()=>{
  if(!document.hidden)refresh();
 }
);

window.addEventListener(
 'lidyachat:language-change',()=>{
  if(snapshot&&
     current(snapshot.roomId,revision)){
   publish(snapshot);
  }
 }
);

window.LidyaRoomFire={
 refresh,
 state:()=>snapshot
};

})();
