(function(root){
  'use strict';

  // A stalled policy request must not keep an ad alive.
  const POLICY_INTERVAL=15000;
  const POLICY_TIMEOUT=4000;
  async function readPolicy(c){
    let timer;
    try{
      return await Promise.race([
        Promise.resolve().then(()=>c.getPolicy()),
        new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(new Error('policy timeout')),POLICY_TIMEOUT);
        })
      ]);
    }finally{clearTimeout(timer);}
  }

  function availableLive(){
    return typeof root.ErisChatAndroid
      ?.requestLidyaBannerV11==='function' &&
      root.ErisChatAndroid
        ?.supportsLidyaLiveBannerV11?.()===true;
  }

  function policyAllowed(p, liveSupported=false){
    return !!p &&
      p.enabled===true &&
      p.placement==='explore' &&
      (
        (p.mode==='test' && p.max_session_seconds===60) ||
        (liveSupported && p.mode==='live' &&
         p.max_session_seconds===1800)
      );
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
  let liveMode=false;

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
    clearTimeout(old.policyTimer);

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
    liveMode=false;
    button?.remove();
    button=null;
  }

  function watchPolicy(session, selected, expected){
    const same=()=>active===session && context===selected && revision===expected;
    session.policyTimer=setTimeout(async()=>{
      if(!same())return;
      try{
        const p=await readPolicy(selected);
        if(!same())return;
        if(!selected.valid() || !visible(selected) || !eligible(selected) ||
           !policyAllowed(p, availableLive()) ||
           p.mode !== (session.live?'live':'test')) {
          reset();return;
        }
        session.policyUntil=Date.now()+POLICY_INTERVAL+POLICY_TIMEOUT;
        watchPolicy(session,selected,expected);
      }catch(_){if(same())reset();}
    },POLICY_INTERVAL);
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

    const live=liveMode;

    if(!live && (!selectedButton ||
       selectedButton.disabled))return;

    if(selectedButton)selectedButton.disabled=true;

    try{
      const p=await readPolicy(selected);

      if(expected!==revision ||
         context!==selected ||
         !selected.valid() ||
         !visible(selected) ||
         !policyAllowed(p, availableLive()) ||
         p.mode!==(live?'live':'test')){
        if(expected===revision)reset();
        return;
      }
    }catch(_){
      if(expected===revision)reset();
      return;
    }finally{
      if(selectedButton)selectedButton.disabled=false;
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

      const until=Date.now()+(live?1800000:60000);

      active={id,until,live,timer:null,policyTimer:null,
        policyUntil:Date.now()+POLICY_INTERVAL+POLICY_TIMEOUT};

      if(live){
        root.ErisChatAndroid.requestLidyaBannerV11(id);
      }else{
        root.ErisChatAndroid.requestLidyaBannerV4(id);
      }

      if(button)button.textContent=label(true);
      watchPolicy(active,selected,expected);

      active.timer=setInterval(()=>{
        if(!active || active.id!==id)return;

        if(!context ||
           !context.valid() ||
           !visible(context) ||
            Date.now()>=until || Date.now()>=active.policyUntil){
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
    if(active?.live && context &&
       context.root===c.root &&
       context.target===c.target &&
       context.mode===c.mode &&
       context.valid() && c.valid() &&
       eligible(c) && visible(c))return;

    reset();

    const expected=revision;

    if(!available() ||
       !eligible(c) ||
       !c.valid() ||
       !visible(c))return;

    try{
      const p=await readPolicy(c);

      if(expected!==revision ||
         !policyAllowed(p, availableLive()) ||
         !c.valid() ||
         !visible(c))return;

      const footer=c.root.querySelector(
        '[data-feed-hint]'
      );

      if(!footer)return;

      context=c;
      liveMode=p.mode==='live';

      if(liveMode){
        await start();
        return;
      }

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
      if(expected===revision)reset();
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
  root.addEventListener('offline',reset);

  document.addEventListener(
    'visibilitychange',
    ()=>{
      if(document.hidden){stop();revision++;}
      else if(context)refresh(context);
    }
  );

  document.addEventListener(
    'scroll',()=>{if(!active?.live)stop();},true
  );

  document.addEventListener(
    'keydown',()=>{if(!active?.live)stop();},true
  );

  document.addEventListener(
    'pointerdown',
    event=>{
      if(!active?.live && !button?.contains(event.target)){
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
