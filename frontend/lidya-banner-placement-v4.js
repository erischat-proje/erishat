(function(root){
  'use strict';

  function policyAllowed(p){
    return !!p &&
      p.enabled===true &&
      p.mode==='test' &&
      p.placement==='explore' &&
      p.max_session_seconds===60;
  }

  function eligible(c){
    return ['for-you','recent'].includes(c.mode) &&
      c.query==='' &&
      c.media==='all';
  }

  function available(){
    const b=root.ErisChatAndroid;

    return typeof b?.requestLidyaBannerV4==='function' &&
      typeof b?.renewLidyaBannerV4==='function' &&
      typeof b?.releaseLidyaBannerV4==='function';
  }

  function visible(c){
    const explore=document.getElementById('explore');

    if(!explore ||
       !explore.classList.contains('show') ||
       !c.root.isConnected ||
       !c.target.isConnected ||
       c.root.hidden ||
       document.hidden ||
       !explore.contains(c.root) ||
       c.root.querySelector('[data-feed]')!==c.target){
      return false;
    }

    const overlays=document.querySelectorAll(
      '#chat.show,.ec-social-modal,[aria-modal="true"]'
    );

    return !Array.from(overlays).some(
      node=>node.getClientRects().length>0
    );
  }

  let revision=0;
  let context=null;
  let button=null;
  let active=null;

  function label(running=false){
    const az=root.LidyaI18n?.language?.()==='az';

    if(running){
      return az
        ?'Banner testini bağla'
        :'Banner testini kapat';
    }

    return az
      ?'Test banner önizləməsi'
      :'Test banner önizlemesi';
  }

  function stop(){
    const old=active;
    active=null;

    if(!old)return;

    clearInterval(old.timer);

    try{
      root.ErisChatAndroid.releaseLidyaBannerV4(
        old.id
      );
    }catch(_){}

    if(button)button.textContent=label();
  }

  function reset(){
    revision++;
    stop();
    context=null;
    button?.remove();
    button=null;
  }

  async function start(){
    if(active){
      stop();
      return;
    }

    if(!context ||
       !available() ||
       !context.valid() ||
       !visible(context))return;

    const expected=revision;
    const selected=context;
    const selectedButton=button;

    if(!selectedButton ||
       selectedButton.disabled)return;

    selectedButton.disabled=true;

    try{
      const p=await selected.getPolicy();

      if(expected!==revision ||
         context!==selected ||
         !selected.valid() ||
         !visible(selected) ||
         !policyAllowed(p)){
        if(expected===revision)reset();
        return;
      }
    }catch(_){
      if(expected===revision)reset();
      return;
    }finally{
      selectedButton.disabled=false;
    }

    if(expected!==revision ||
       context!==selected ||
       active)return;

    try{
      const bytes=root.crypto.getRandomValues(
        new Uint8Array(16)
      );

      const id=Array.from(bytes,
        n=>n.toString(16).padStart(2,'0')
      ).join('');

      const until=Date.now()+60000;

      active={id,until,timer:null};

      root.ErisChatAndroid.requestLidyaBannerV4(id);

      button.textContent=label(true);

      active.timer=setInterval(()=>{
        if(!active || active.id!==id)return;

        if(!context ||
           !context.valid() ||
           !visible(context) ||
           Date.now()>=until){
          stop();
          return;
        }

        try{
          root.ErisChatAndroid.renewLidyaBannerV4(id);
        }catch(_){
          stop();
        }
      },1000);

    }catch(_){
      stop();
    }
  }

  async function refresh(c){
    reset();

    const expected=revision;

    if(!available() ||
       !eligible(c) ||
       !c.valid() ||
       !visible(c))return;

    try{
      const p=await c.getPolicy();

      if(expected!==revision ||
         !policyAllowed(p) ||
         !c.valid() ||
         !visible(c))return;

      const footer=c.root.querySelector(
        '[data-feed-hint]'
      );

      if(!footer)return;

      context=c;

      button=document.createElement('button');
      button.type='button';
      button.className='lidya-banner-test-control';
      button.textContent=label();

      button.style.cssText=
        'display:block;margin:12px 0;width:100%;'+
        'padding:12px;border:1px solid var(--ui-line);'+
        'border-radius:12px;background:var(--ui-raised);'+
        'color:var(--ui-ink)';

      button.onclick=start;

      footer.after(button);

    }catch(_){
      reset();
    }
  }

  const service=Object.freeze({
    eligible,policyAllowed,refresh,reset
  });

  if(typeof module==='object' && module.exports){
    module.exports=service;
    return;
  }

  root.LidyaBannerPlacement=service;

  root.addEventListener(
    'erischat:view-changed',stop
  );

  root.addEventListener('pagehide',reset);

  document.addEventListener(
    'visibilitychange',
    ()=>{if(document.hidden)stop();}
  );

  document.addEventListener(
    'scroll',stop,true
  );

  document.addEventListener(
    'keydown',stop,true
  );

  document.addEventListener(
    'pointerdown',
    event=>{
      if(!button?.contains(event.target)){
        stop();
      }
    },true
  );

  for(const name of [
    'erischat:auth',
    'erischat:auth-state',
    'erischat:auth-ready',
    'erischat:auth-state-changed'
  ]){
    root.addEventListener(name,reset);
  }

})(typeof window==='object'?window:globalThis);
