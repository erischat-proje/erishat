(()=>{
'use strict';
 // V1411: localization of system-owned labels only.
 function vlTr(k){return window.LidyaI18n?.t(k)??k;}
 function vlFmt(k,a=[]){k=String(k??'');return window.LidyaI18n?.format(k,a)??vlTr(k).replace(/[{]([0-9]+)[}]/g,(_,i)=>{const v=a[Number(i)];return String((typeof v==='function'?v():v)??'');});}
 function vlText(n,k,a=[],attr='textContent'){if(!n)return;k=String(k??'');if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(n,k,a,attr);const v=vlFmt(k,a);if(attr==='textContent')n.textContent=v;else n.setAttribute(attr,v);}
 function vlRaw(n,v){if(window.LidyaI18n?.rawText)return window.LidyaI18n.rawText(n,v);n.textContent=v;}
 function vlApply(n){window.LidyaI18n?.apply?.(n);}
 function vlNum(n){return ()=>n.toLocaleString(window.LidyaI18n?.language()==='az'?'az-AZ':'tr-TR');}


let active=null;

function close(){
 if(!active)return;

 const state=active;
 active=null;

 clearTimeout(state.timer);
 clearTimeout(state.progressTimer);
 state.progressTimer=null;

 state.dockObserver?.disconnect();
 if(state.dockResize){
  window.removeEventListener(
   'resize',state.dockResize
  );
 }

 document.removeEventListener('keydown',state.key,true);

 state.video.onerror=null;
 state.video.onended=null;
 state.video.ontimeupdate=null;
 state.video.pause();
 state.video.removeAttribute('src');
 state.video.load();
 state.overlay.remove();
 if(typeof state.onDone==='function'){
  state.onDone();
 }
}

function play(rank,nickname,onDone,options={}){
 const knight=rank===1;
 const count=rank===2;
 const duke=rank===3;
 const king=rank===4;
 const timed=knight||count||duke||king;
 const live=timed&&options.live===true;

 if(timed&&document.hidden)return false;
 const assets=window.LidyaNobilityAssets;
 const src=assets?.resolve(rank,'entrance_video');

 if(!src)return false;

 close();

 const overlay=document.createElement('section');
 overlay.className='ln-entrance-overlay';

 if(knight){
  overlay.className+=' lidya-knight-timed-entrance';
 }
 if(count){
  overlay.className+=' lidya-count-timed-entrance';
 }
 if(duke){
  overlay.className+=' lidya-duke-timed-entrance';
 }
 if(king){
  overlay.className+=' lidya-king-timed-entrance';
 }
 if(live){
  overlay.className+=knight
   ? ' lidya-knight-live-entrance'
   : count
    ? ' lidya-count-live-entrance'
    : duke
     ? ' lidya-duke-live-entrance'
     : ' lidya-king-live-entrance';
  overlay.setAttribute('role','region');
  vlText(overlay,knight?'Şövalye oda girişi':count?'Kont oda girişi':duke?'Dük oda girişi':'Kral oda girişi',[],'aria-label');
 }else{
  overlay.setAttribute('role','dialog');
  overlay.setAttribute('aria-modal','true');
 }

 const stage=document.createElement('div');
 stage.className='ln-entrance-stage';

 const video=document.createElement('video');
 video.className='ln-entrance-video';
 video.muted=!timed;
 video.defaultMuted=!timed;

 if(timed)video.volume=1;
 video.playsInline=true;
 video.preload=live?'auto':'metadata';
 video.poster=assets.resolve(rank,'entrance');
 const videoSource=duke?src+'?v=duke-v1213':src;

 const name=document.createElement('div');
 name.className='ln-entrance-name';
 name.textContent=String(
  nickname||'LidyaChat'
 ).slice(0,32);

 if(timed){
  name.hidden=true;

  function fitName(){
   if(!name.style||!name.clientWidth)return;

   name.style.fontSize='';

   let size=parseFloat(
    window.getComputedStyle(name).fontSize
   )||24;

   while(name.scrollWidth>name.clientWidth&&size>8){
    size--;
    name.style.fontSize=size+'px';
   }
  }

  video.ontimeupdate=()=>{
   const visible=knight
    ? video.currentTime>=8
    : count
     ? video.currentTime>=7 &&
       video.currentTime<9.8
     : duke
      ? video.currentTime>=6.4 &&
        video.currentTime<9.6
      : video.currentTime>=8.5 &&
        video.currentTime<9.5;

   if(name.hidden===visible){
    name.hidden=!visible;
    if(visible)fitName();
   }
  };
 }

 const exit=document.createElement('button');
 exit.type='button';
 exit.className='ln-entrance-close';
 exit.textContent='×';
 exit.setAttribute('aria-label','Videoyu kapat');
 exit.onclick=close;

 stage.append(video,name);
 overlay.append(stage,exit);

 const state={
  overlay,video,timer:null,progressTimer:null,onDone,
  knight,timed,live,userId:String(options.userId||''),
  key:e=>{
   if(live)return;

   if(e.key==='Escape'){
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
   }
  }
 };

 active=state;

 // ROOM TURBO V2.4B
 // Keep full-screen artwork until the user chooses
 // to return to the interactive room.
 if(live){
  const back=document.createElement('button');

  back.type='button';
  back.className='ln-entrance-return';

  vlText(back,'Odaya dön');

  overlay.append(back);

  function dock(){
   if(active!==state)return;

   const chat=document.getElementById(
    'erisLiveChat'
   );

   const rect=chat?.getBoundingClientRect();

   if(!rect||
      rect.width<100||
      rect.height<75){
    close();
    return;
   }

   const height=Math.floor(
    Math.min(180,rect.height-8,(rect.width-8)*16/9)
   );

   const width=Math.floor(height*9/16);

   const x=Math.floor(rect.right-width-4);
   const y=Math.floor(rect.bottom-height-4);

   if(x<0||y<0||
      x+width>window.innerWidth||
      y+height>window.innerHeight){
    close();
    return;
   }

   overlay.style.setProperty(
    '--ln-dock-x',x+'px'
   );

   overlay.style.setProperty(
    '--ln-dock-y',y+'px'
   );

   overlay.style.setProperty(
    '--ln-dock-width',width+'px'
   );

   overlay.style.setProperty(
    '--ln-dock-height',height+'px'
   );

   overlay.setAttribute(
    'data-room-docked','true'
   );

   // Keep a bounded, visible touch target.
   // Never forward touches through opaque video.
   back.hidden=true;

   if(!name.hidden)
    name.style.fontSize='';
  }

  back.onclick=()=>{
   if(active!==state)return;

   dock();

   if(active!==state)return;

   if(!state.dockResize){
    state.dockResize=dock;

    window.addEventListener(
     'resize',dock,{passive:true}
    );

    if(typeof ResizeObserver==='function'){
     const chat=document.getElementById(
      'erisLiveChat'
     );

     if(chat){
      state.dockObserver=
       new ResizeObserver(dock);

      state.dockObserver.observe(chat);
     }
    }
   }
  };
 }

 function finish(){
  if(active===state)close();
 }

 let fallbackUsed=false;
 let lastPosition=0;

 function watchProgress(timeout){
  if(!live||active!==state||fallbackUsed)return;

  clearTimeout(state.progressTimer);

  state.progressTimer=setTimeout(()=>{
   state.progressTimer=null;
   if(active===state&&!fallbackUsed){
    fallback();
   }
  },timeout);
 }

 function fallback(){
  if(active!==state||fallbackUsed)return;
  fallbackUsed=true;

  clearTimeout(state.progressTimer);
  state.progressTimer=null;

  video.onerror=null;
  video.onended=null;
  video.pause();
  video.removeAttribute('src');
  video.load();

  if(timed){
   video.hidden=true;
   video.ontimeupdate=null;
   name.hidden=false;

   const poster=document.createElement('img');
   poster.className='lidya-knight-entrance-poster';
   poster.decoding='async';
   poster.src=assets.resolve(rank,'entrance')||'';
   poster.alt='';
   poster.draggable=false;
   poster.onerror=()=>poster.remove();

   stage.append(poster);
  }

  clearTimeout(state.timer);
  state.timer=setTimeout(finish,3000);
 }

 // Preserve original nickname timing while
 // monitoring actual video progress.
 if(live){
  const originalTimeUpdate=video.ontimeupdate;

  video.ontimeupdate=event=>{
   if(active!==state||fallbackUsed)return;

   const position=video.currentTime;

   if(Number.isFinite(position)&&
      position>lastPosition+0.01){
    lastPosition=position;
    watchProgress(2500);
   }

   originalTimeUpdate?.call(video,event);
  };
 }

 video.onended=finish;
 video.onerror=fallback;

 document.body.append(overlay);
 document.addEventListener('keydown',state.key,true);

 state.timer=setTimeout(
  finish,timed?12000:15000
 );

 if(timed&&window.matchMedia?.(
  '(prefers-reduced-motion: reduce)'
 )?.matches){
  fallback();
 }else{
  try{
   watchProgress(3500);

   video.src=videoSource;

   Promise.resolve(video.play()).catch(fallback);
  }catch{
   fallback();
  }
 }

 return true;
}

function show(rank,nickname,options={}){
 return new Promise(resolve=>{
  try{
   if(!play(rank,nickname,resolve,options))resolve();
  }catch(error){
   close();
   resolve();
  }
 });
}

window.addEventListener('erischat:room-closed',()=>{
 if(active?.live)close();
});

window.addEventListener('erischat:auth',()=>{
 if(active?.timed)close();
});

window.addEventListener('erischat:user-block-changed',event=>{
 if(
  active?.live &&
  event.detail?.blocked &&
  active.userId &&
  String(event.detail.userId)===active.userId
 )close();
});

document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&active?.timed)close();
});

window.LidyaNobilityEntrance=Object.freeze({
 play,close,show
});
})();
