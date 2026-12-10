(()=>{
  'use strict';

  let sequence=0;
  let initialized=false;

  const pending=new Map();

  // DEMO_FRAME_V16

  const scope='lidya-game-demo';

  const game=document.documentElement
    .dataset.demoGame||'okey101';

  const route='/rooms/demo/'+game;

  // DEMO_LUDO_FRAME_V17

  let ludoWaiting=false;
  let ludoStarted=false;

  function openGame(){
    if(game==='okey101'){
      window.ErisOkey101?.open();
    }else if(game==='uno'){
      window.ErisUno?.open();

    }else if(game==='ludo'){

      if(!ludoStarted){
        ludoStarted=true;
        ludoWaiting=true;

        window.dispatchEvent(
          new CustomEvent(
            'erischat:room-opened',
            {detail:{room:{id:'demo'}}}
          )
        );

        return;
      }

      window.ErisLudo?.open();
    }
  }

  function send(data){
    window.parent.postMessage({
      scope,...data
    },'*');
  }

  function status(value){
    const n=document.getElementById('demoStatus');
    if(n)n.textContent=value;
  }

  window.ErisCurrentRoomId='demo';
  window.currentRoomId='demo';

  window.toast=message=>status(String(message));

  if(!crypto.randomUUID){
    crypto.randomUUID=()=>{
      const b=crypto.getRandomValues(
        new Uint8Array(16)
      );

      b[6]=(b[6]&15)|64;
      b[8]=(b[8]&63)|128;

      const s=Array.from(
        b,x=>x.toString(16).padStart(2,'0')
      ).join('');

      return [
        s.slice(0,8),
        s.slice(8,12),
        s.slice(12,16),
        s.slice(16,20),
        s.slice(20)
      ].join('-');
    };
  }

  window.ErisPlatform=Object.freeze({
    api(requestedRoute,options={}){

      if(
        !initialized ||
        requestedRoute!==route
      ){
        return Promise.reject(
          Error('Demo bağlantısı geçersiz.')
        );
      }

      if(pending.size>=8){
        return Promise.reject(
          Error('Demo istek sınırı.')
        );
      }

      return new Promise((resolve,reject)=>{

        const id=++sequence;

        const timer=setTimeout(()=>{
          pending.delete(id);
          reject(Error('Demo bağlantısı zaman aşımı.'));
        },15000);

        pending.set(id,{
          resolve,reject,timer
        });

        send({
          type:'request',
          id,route:requestedRoute,options
        });
      });
    }
  });

  window.addEventListener('message',e=>{

    if(e.source!==window.parent)return;

    const m=e.data;

    if(!m||m.scope!==scope)return;


    // OKEY_FRAME_THEME_V27

    if(
      game==='okey101'&&
      ['init','theme'].includes(m.type)&&
      ['light','dark'].includes(m.theme)
    ){

      document.documentElement.setAttribute(
        'data-eris-theme',
        m.theme
      );
    }

    if(m.type==='theme')return;

    if(m.type==='init'&&!initialized){
      initialized=true;
      status('Aktif');
      openGame();
      return;
    }

    const item=pending.get(m.id);

    if(!item)return;

    if(!['result','error'].includes(m.type))return;

    pending.delete(m.id);
    clearTimeout(item.timer);

    if(m.type==='result'){
      status('Aktif');
      item.resolve(m.value);

      if(game==='ludo'&&ludoWaiting){

        ludoWaiting=false;

        setTimeout(()=>{
          window.ErisLudo?.open();
        },0);
      }
    }else{
      status('İşlem hatası');
      ludoWaiting=false;

      const error=Error(m.message);
      error.status=m.status;

      item.reject(error);
    }
  });

  document.addEventListener(
    'DOMContentLoaded',()=>{

      document.getElementById(
        'demoReopen'
      ).onclick=()=>{
        if(initialized){
          openGame();
        }
      };


      // OKEY_MELD_OWNER_V212
      if(game==='okey101'){

        document.addEventListener('click',e=>{

          const label=document.getElementById(
            'demoMeldOwner'
          );

          if(!label)return;

          const meld=e.target.closest?.(
            '.o101-meld'
          );

          const owner=meld?.querySelector(
            'small'
          )?.textContent;

          label.textContent=owner||
            'Test oturumu • 1 DA + 3 bot';

        },true);
      }

      send({type:'ready'});

    }
  );

})();
