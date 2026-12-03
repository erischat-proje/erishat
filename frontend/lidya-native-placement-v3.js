(function(root){
  'use strict';

  const INTERVAL = 8;
  const MAX_SLOTS = 3;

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

  function eligible(context) {
    return (
      ['for-you','recent'].includes(context.mode) &&
      context.query === '' &&
      context.media === 'all'
    );
  }

  function policyAllowed(policy) {
    return !!policy &&
      policy.enabled === true &&
      policy.mode === 'test' &&
      policy.placement === 'explore' &&
      policy.interval === INTERVAL &&
      policy.max_slots === MAX_SLOTS;
  }

  function buildPlan(ids) {
    const result = [];
    const seen = new Set();

    for(const id of ids) {
      if(typeof id !== 'string' ||
         !id || seen.has(id))continue;

      seen.add(id);

      if(seen.size % INTERVAL === 0) {
        result.push({
          afterPostId:id,
          ordinal:seen.size
        });

        if(result.length >= MAX_SLOTS)break;
      }
    }

    return result;
  }

  function visible(context, presenting=false) {
    const explore = document.getElementById('explore');

    return !!explore &&
      explore.classList.contains('show') &&
      context.root.isConnected &&
      context.target.isConnected &&
      !context.root.hidden &&
      explore.contains(context.root) &&
      context.root.querySelector('[data-feed]') === context.target &&
      (!document.hidden || presenting);
  }

  let revision=0;
  let current=null;
  let control=null;
  let active=null;

  function finish(release=true) {
    const previous=active;
    active=null;

    if(!previous)return;

    clearTimeout(previous.timer);
    clearTimeout(previous.policyTimer);

    if(release){
      try{
        root.ErisChatAndroid
          ?.releaseLidyaNativeAdV3(previous.id);
      }catch(_){}
    }

    if(previous.button.isConnected){
      previous.button.disabled=false;
      previous.button.textContent=previewLabel();
    }
  }

  function reset() {
    revision++;
    current=null;

    finish();

    control?.remove();
    control=null;
  }

  function isAz(){
    return root.LidyaI18n?.language?.()==='az';
  }

  function previewLabel(){
    return isAz()
      ?'Test reklam önizləməsi'
      :'Test reklam önizlemesi';
  }

  function available(){
    const bridge=root.ErisChatAndroid;

    return (
      typeof bridge?.requestLidyaNativeAdV3==='function' &&
      typeof bridge?.showLidyaNativePreviewV3==='function' &&
      typeof bridge?.releaseLidyaNativeAdV3==='function'
    );
  }

  function stillActive(session, expected, context){
    return active===session && revision===expected &&
      current?.context===context;
  }

  function watchPolicy(session, context, expected){
    session.policyTimer=setTimeout(async()=>{
      if(!stillActive(session,expected,context))return;
      try{
        if(!context.valid() || !eligible(context) ||
           !visible(context,session.presenting))throw new Error('scope');
        const policy=await readPolicy(context);
        if(!stillActive(session,expected,context))return;
        if(!context.valid() || !eligible(context) ||
           !visible(context,session.presenting) || !policyAllowed(policy)){
          reset();return;
        }
        root.ErisChatAndroid.renewLidyaNativeAdV3?.(session.id);
        watchPolicy(session,context,expected);
      }catch(_){
        if(stillActive(session,expected,context))reset();
      }
    },POLICY_INTERVAL);
  }

  async function startPreview(button){
    if(active || button.disabled || !current || !available())return;

    const {context}=current;

    if(!context.valid() ||
       !visible(context) ||
       !eligible(context) ||
       !button.isConnected)return;

    const expected=revision;

    button.disabled=true;

    try {
      const policy=await readPolicy(context);

      if(expected!==revision ||
         !current ||
         !context.valid() ||
         !visible(context) ||
         !policyAllowed(policy)){
        if(expected===revision)reset();
        return;
      }
    }catch(_){
      if(expected===revision)reset();
      return;
    }

    if(active ||
       !button.isConnected ||
       expected!==revision)return;

    const bytes=new Uint8Array(16);

    root.crypto.getRandomValues(bytes);

    const id=Array.from(bytes,
      value=>value.toString(16).padStart(2,'0')
    ).join('');

    active={
      id,button,
      presenting:false,
      policyTimer:null,
      timer:setTimeout(()=>finish(),20000)
    };

    watchPolicy(active,context,expected);
    button.disabled=true;

    button.textContent=isAz()
      ?'Yüklənir…'
      :'Yükleniyor…';

    try{
      root.ErisChatAndroid.requestLidyaNativeAdV3(
        id,
        root.ErisTheme?.get?.()==='dark',
        isAz()
      );
    }catch(_){
      finish();
    }
  }

  function mountPreviewControl(){
    const plan=getPlan();

    if(!current || !plan.length)return;

    const target=current.context.target;

    const post=Array.from(target.children).find(
      node=>node.matches(
        'article.ec-social-post[data-post-id]'
      ) && node.dataset.postId===plan[0].afterPostId
    );

    if(!post)return;

    const button=document.createElement('button');

    button.type='button';
    button.className='lidya-native-test-control';
    button.textContent=previewLabel();

    button.style.cssText=
      'display:block;width:100%;margin:16px 0;'+
      'padding:12px;border:1px solid var(--ui-line);'+
      'border-radius:12px;background:var(--ui-raised);'+
      'color:var(--ui-ink)';

    button.onclick=()=>startPreview(button);

    post.after(button);
    control=button;
  }

  function handleNativeEvent(event){
    const {id,status}=event.detail||{};

    if(!active || id!==active.id)return;

    if(status==='loading')return;

    if(status==='ready'){
      if(!current ||
         !current.context.valid() ||
         !visible(current.context) ||
         !active.button.isConnected){
        finish();
        return;
      }

      active.presenting=true;

      try{
        root.ErisChatAndroid
          .showLidyaNativePreviewV3(id);
      }catch(_){
        finish();
      }

      return;
    }

    if(status==='shown'){
      clearTimeout(active.timer);
      return;
    }

    finish(false);
  }

  async function refresh(context) {
    reset();

    const expected=revision;

    // Older Android versions and ordinary browsers
    // must not request native ad policies.
    if(!available())return;

    if(!eligible(context) ||
       !context.valid() ||
       !visible(context))return;

    try {
      const policy=await readPolicy(context);

      if(expected!==revision ||
         !context.valid() ||
         !visible(context) ||
         !policyAllowed(policy))return;

      current={context,policy};
      mountPreviewControl();

    }catch(_){
      // Ads must never interrupt the social feed.
    }
  }

  function getPlan() {
    if(!current)return [];

    const {context,policy}=current;

    if(!context.valid() ||
       !visible(context) ||
       !eligible(context) ||
       !policyAllowed(policy)){
      reset();
      return [];
    }

    const posts=Array.from(context.target.children)
      .filter(node=>node.matches(
        'article.ec-social-post[data-post-id]'
      ));

    return buildPlan(
      posts.map(node=>node.dataset.postId)
    );
  }

  const service=Object.freeze({
    eligible,
    policyAllowed,
    buildPlan,
    refresh,
    reset,
    getPlan
  });

  if(typeof module==='object' && module.exports){
    module.exports=service;
  }else{
    root.LidyaNativePlacement=service;

    document.addEventListener(
      'visibilitychange',
      ()=>{
        if(document.hidden && !active?.presenting){
          finish();
          revision++;
        }else if(!document.hidden && current && !active){
          refresh(current.context);
        }
      }
    );

    root.addEventListener('pagehide',reset);
    root.addEventListener('offline',reset);
    for(const name of [
      'erischat:auth','erischat:auth-state',
      'erischat:auth-ready','erischat:auth-state-changed'
    ])root.addEventListener(name,reset);

    root.addEventListener(
      'lidyachat:native-ad-v3',
      handleNativeEvent
    );

    root.addEventListener(
      'erischat:view-changed',
      ()=>{
        if(!document.getElementById('explore')
            ?.classList.contains('show')){
          reset();
        }
      }
    );
  }

})(typeof window==='object'?window:globalThis);
