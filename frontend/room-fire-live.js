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
  !document.querySelector('#erisRoomSurface.show')||
  !window.ErisPlatform?.api
 )return;

 busy=true;

 try{
  const membership=await api(id,'/membership/status');

  if(revision!==rev||room()!==id)return;

  if(!membership?.enabled){
   publish(null);
   return;
  }

  const fire=await api(id,'/fire/status');

  if(revision!==rev||room()!==id)return;

  publish({
   roomId:id,
   membership,
   fire
  });

 }catch(error){
  if(revision===rev&&room()===id)publish(null);
 }finally{
  busy=false;

  // An old room response must not delay the new room.
  if(revision!==rev&&room()&&timer){
   refresh();
  }
 }
}

function clear(){
 revision++;
 clearInterval(timer);
 timer=null;
 publish(null);
}

function opened(){
 clear();
 refresh();
 timer=setInterval(refresh,5000);
}

window.addEventListener(
 'erischat:room-opened',opened
);

window.addEventListener(
 'erischat:room-closed',clear
);

document.addEventListener(
 'visibilitychange',()=>{
  if(!document.hidden)refresh();
 }
);

window.addEventListener(
 'lidyachat:language-change',()=>{
  if(snapshot&&snapshot.roomId===room()){
   publish(snapshot);
  }
 }
);

window.LidyaRoomFire={
 refresh,
 state:()=>snapshot
};

})();
