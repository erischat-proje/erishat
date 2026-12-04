(function(root){
  'use strict';

  const bridge=()=>root.ErisChatAndroid;
  const legacy=()=>root.LidyaNativePlacement;

  let context=null,active=null,timer=null;
  let revision=0,motion=0;
  const slots=new Map();

  function available(){
    const b=bridge();
    return !!b && [
      'measureLidyaNativeInlineV11',
      'positionLidyaNativeInlineV11',
      'hideLidyaNativeInlineV11',
      'requestLidyaNativeAdV3',
      'renewLidyaNativeAdV3',
      'releaseLidyaNativeAdV3'
    ].every(k=>typeof b[k]==='function');
  }

  function availableLive(){
    return available() &&
      typeof bridge()?.requestLidyaNativeAdV12==='function' &&
      bridge()?.supportsLidyaLiveNativeV12?.()===true;
  }

  function scope(c){
    return c && c.valid() &&
      legacy()?.eligible(c) &&
      !document.hidden &&
      c.root.isConnected &&
      c.target.isConnected &&
      !c.root.hidden &&
      document.getElementById('explore')
        ?.classList.contains('show') &&
      !Array.from(document.querySelectorAll(
        '#chat.show,.ec-social-modal,[aria-modal="true"]'
      )).some(n=>n.getClientRects().length);
  }

  async function policy(c){
    let timeout;
    try{
      const p=await Promise.race([
        c.getPolicy(),
        new Promise((_,reject)=>{
          timeout=setTimeout(
            ()=>reject(Error('timeout')),4000
          );
        })
      ]);
      if(legacy()?.policyAllowed(p))
        return 'test';

      if(availableLive() &&
         p?.enabled===true &&
         p.mode==='live' &&
         p.placement==='explore' &&
         p.interval===8 &&
         p.max_slots===3)
        return 'live';

      return null;
    }finally{
      clearTimeout(timeout);
    }
  }

  function hide(){
    if(active){
      try{
        bridge().hideLidyaNativeInlineV11(active.id);
      }catch(_){}
    }
  }

  function stop(){
    const old=active;
    active=null;
    if(!old)return;

    try{
      bridge().hideLidyaNativeInlineV11(old.id);
      bridge().releaseLidyaNativeAdV3(old.id);
    }catch(_){}

    old.slot.node.style.height='0px';
  }

  function reset(){
    revision++;
    stop();
    clearInterval(timer);
    timer=null;
    context=null;
    slots.forEach(s=>s.node.remove());
    slots.clear();
  }

  function installSlots(){
    const posts=Array.from(context.target.children)
      .filter(n=>n.matches(
        'article.ec-social-post[data-post-id]'
      ));

    const plan=legacy().buildPlan(
      posts.map(n=>n.dataset.postId)
    );

    for(const item of plan.slice(0,3)){
      const id=item.afterPostId;
      if(slots.has(id))continue;

      const post=posts.find(
        n=>n.dataset.postId===id
      );

      if(!post)continue;

      const node=document.createElement('div');
      node.dataset.lidyaInlineNative='test';
      node.setAttribute('aria-hidden','true');
      node.style.cssText=
        'width:100%;height:0;overflow:hidden;'+
        'box-sizing:border-box;flex-shrink:0';

      post.after(node);
      slots.set(id,{
        node,attempted:false,
        retries:0,retryAt:0
      });
    }
  }

  async function start(slot){
    if(active || slot.attempted ||
       Date.now()<slot.retryAt)return;
    slot.attempted=true;

    const selected=context;
    const expected=revision;

    const id=Array.from(
      root.crypto.getRandomValues(new Uint8Array(16)),
      n=>n.toString(16).padStart(2,'0')
    ).join('');

    const s={
      id,slot,started:Date.now(),
      ready:false,shown:false,
      checking:true,policyAt:0
    };

    active=s;

    try{
      const mode=await policy(selected);

      if(!mode ||
         expected!==revision ||
         active!==s || !scope(selected)){
        if(active===s)stop();
        return;
      }

      s.checking=false;
      s.policyAt=Date.now()+15000;

      s.mode=mode;
      s.slot.node.dataset.lidyaInlineNative=mode;

      const method=mode==='live'
        ?'requestLidyaNativeAdV12'
        :'requestLidyaNativeAdV3';

      bridge()[method](
        id,
        document.documentElement
          ?.dataset?.erisTheme==='dark',
        root.LidyaI18n?.language?.()==='az'
      );
    }catch(_){
      if(active===s)stop();
    }
  }

  function safeRect(node,r){
    if(![r.left,r.top,r.width,r.height]
        .every(Number.isFinite) ||
       r.left<0 || r.top<0 ||
       r.width<200 || r.height<=0 ||
       r.right>root.innerWidth ||
       r.bottom>root.innerHeight)return false;

    if(root.visualViewport &&
       Math.abs(root.visualViewport.scale-1)>0.01)
      return false;

    const points=[
      [r.left+2,r.top+2],
      [r.right-2,r.top+2],
      [r.left+2,r.bottom-2],
      [r.right-2,r.bottom-2],
      [r.left+r.width/2,r.top+r.height/2]
    ];

    return points.every(([x,y])=>
      node.contains(document.elementFromPoint(x,y))
    );
  }

  async function tick(){
    if(!scope(context)){reset();return;}

    if(!active){
      if(Date.now()-motion<400)return;

      for(const slot of slots.values()){
        const r=slot.node.getBoundingClientRect();

        if(!slot.attempted &&
           Date.now()>=slot.retryAt &&
           slot.node.isConnected &&
           r.top>=0 &&
           r.top<root.innerHeight-140){
          start(slot);
          break;
        }
      }
      return;
    }

    const s=active;

    if(!s.slot.node.isConnected ||
       Date.now()-s.started>
         (s.shown?120000:30000)){
      stop();return;
    }

    if(s.checking){hide();return;}

    if(Date.now()>=s.policyAt){
      s.checking=true;
      hide();

      try{
        const allowed=await policy(context);
        if(active!==s)return;

        if(!allowed ||
           allowed!==s.mode ||
           !scope(context)){
          reset();return;
        }

        bridge().renewLidyaNativeAdV3(s.id);
        s.policyAt=Date.now()+15000;
      }catch(_){
        if(active===s)reset();
        return;
      }finally{
        s.checking=false;
      }
    }

    if(active!==s || !s.ready)return;

    const r=s.slot.node.getBoundingClientRect();

    if(s.shown &&
       (r.bottom<=0 || r.top>=root.innerHeight)){
      stop();return;
    }

    if(Date.now()-motion<400 ||
       !safeRect(s.slot.node,r)){
      hide();return;
    }

    try{
      bridge().positionLidyaNativeInlineV11(
        s.id,r.left,r.top,r.width,r.height,
        root.innerWidth,root.innerHeight
      );

    }catch(_){stop();}
  }

  async function refresh(c){
    if(context &&
       context.root===c.root &&
       context.target===c.target &&
       context.mode===c.mode &&
       context.valid() && scope(c)){
      installSlots();
      return;
    }

    reset();
    if(!available() || !scope(c))return;

    const expected=revision;

    try{
      if(!await policy(c) ||
         expected!==revision ||
         !scope(c))return;

      context=c;
      installSlots();
      timer=setInterval(tick,200);
    }catch(_){}
  }

  root.addEventListener(
    'lidyachat:native-ad-v3',event=>{
      const {id,status}=event.detail||{};
      const s=active;
      if(!s || id!==s.id)return;
      if(status==='loading')return;

      if(status==='inline_aligned'){
        if(s.ready&&scope(context))
          s.shown=true;
        return;
      }

      if(status==='ready'){
        try{
          bridge().measureLidyaNativeInlineV11(
            id,s.slot.node.getBoundingClientRect().width,
            root.innerWidth
          );
        }catch(_){stop();}
        return;
      }

      if(typeof status==='string' &&
         status.startsWith('inline_size:')){
        const h=Number(status.split(':')[1]);

        if(!Number.isFinite(h) ||
           h<=0 || h>root.innerHeight){
          stop();return;
        }

        s.slot.node.style.height=h+'px';
        s.ready=true;
        return;
      }

      if(status==='unavailable' &&
         s.mode==='live' &&
         !s.ready && !s.shown &&
         s.slot.retries<1 &&
         scope(context)){
        s.slot.retries++;
        s.slot.retryAt=Date.now()+60000;
        s.slot.attempted=false;
      }

      stop();
    }
  );

  function moved(){
    motion=Date.now();
    hide();
  }

  document.addEventListener('scroll',moved,true);
  document.addEventListener('pointerdown',moved,true);

  for(const event of [
    'resize','offline','pagehide',
    'erischat:view-changed',
    'erischat:auth','erischat:auth-state',
    'erischat:auth-ready','erischat:auth-state-changed'
  ])root.addEventListener(event,reset);

  document.addEventListener(
    'visibilitychange',()=>{
      if(document.hidden)reset();
    }
  );

  root.LidyaNativeInlineV11=Object.freeze({
    available,availableLive,refresh,reset
  });

})(window);
