(()=>{
  'use strict';

  if(window.LidyaWelcomePayment)return;

  const products=new Set([
    'welcome_bronze_v1',
    'welcome_silver_v1',
    'welcome_gold_v1'
  ]);

  const token=()=>
    window.ErisPlatform?.getAccessToken?.()||'';

  const inflight=new Map();
  const completed=new Set();

  let account='';
  let generation=0;
  let lastRecovery=-Infinity;
  let manualRecovery=null;
  let lastManual=-Infinity;

  function sync(){
    const current=token();

    if(current!==account){
      account=current;
      generation++;

      manualRecovery?.finish('account_changed');
      lastManual=-Infinity;

      inflight.clear();
      completed.clear();

      lastRecovery=-Infinity;
    }

    return !!account;
  }

  function notify(message){
    if(typeof window.toast==='function'){
      window.toast(window.LidyaI18n?.t(message)??message);
    }
  }

  async function deliver(detail){

    if(!sync())return;

    const product=detail?.productId;
    const receipt=detail?.purchaseToken;

    if(!products.has(product)||
       typeof receipt!=='string'||
       receipt.length<8||
       receipt.length>4096)
      return;

    const key=product+'|'+receipt;

    if(inflight.has(key)||
       completed.has(key)||
       inflight.size>=8)
      return;

    const owner=account;
    const version=generation;
    const request={};

    inflight.set(key,request);

    const valid=()=>
      owner===token()&&
      generation===version&&
      inflight.get(key)===request;

    try{

      const result=await window.ErisPlatform.api(
        '/welcome-packages/checkout-complete',
        {
          method:'POST',
          cache:'no-store',
          body:JSON.stringify({
            product_id:product,
            purchase_token:receipt
          })
        }
      );

      if(!valid())return;


      // Nonfinal Google states never grant rewards,
      // mark delivery completed or unlock purchases.

      if(result.status==='google_pending'||
         result.status==='google_cancelled'){

        if(result.product_id!==product||
           result.google_live_verified!==true||
           result.credited!==false||
           result.already_credited!==false||
           result.wallet_changed!==false||
           result.automatic_reissue!==false||
           (result.repurchase_blocked!==true&&
            !(
              result.status==='google_cancelled'&&
              result.repurchase_blocked===false&&
              result.cancellation_attempt_matched===true
            ))||
           result.consumption!=='not_attempted')
          return;

        if(result.status==='google_pending'){

          notify(
            'Google Play ödemeniz bekliyor. Tamamlanmadan paket teslim edilmeyecek.'
          );

        }else{

          if(result.repurchase_blocked===false&&
             result.cancellation_attempt_matched===true){

            notify(
              'Ödeme iptal edildi. Paket için yeniden satın alma izni kontrol ediliyor.'
            );

            window.LidyaWelcomePackages?.refresh?.();
            window.LidyaWelcomeHistory?.refresh?.();

          }else{

            notify(
              'Google Play ödeme iptalini doğruladı. Yeni ödeme yapmadan önce işlem durumunu kontrol edin.'
            );
          }

        }

        return;
      }

      if(result.status==='review_required'){

        notify(
          'Hoş Geldin ödemeniz inceleme bekliyor.'
        );

        return;
      }

      if(result.status==='pilot_test_pending_consume' && result.test_purchase===true &&
         result.credited===false && result.wallet_changed===false){
        notify('Ücretsiz test için Google Play onayı bekleniyor. Tekrar satın almayın.');
        return;
      }

      if(result.status==='pilot_test_verified' && result.test_purchase===true &&
         result.credited===false && result.wallet_changed===false){
        if(result.consumption==='completed'){
          if(completed.size>=64) completed.delete(completed.values().next().value);
          completed.add(key);
        }
        notify('Ücretsiz test doğrulandı. Gerçek Lidya yüklenmedi; test kozmetiklerini kontrol edin.');
        window.dispatchEvent(new Event('lidyachat:appearance-refresh'));
        window.LidyaWelcomePackages?.refresh?.();
        return;
      }

      if(result.status!=='delivered'||
         !(result.credited===true||
           result.already_credited===true))
        return;

      if(result.consumption==='completed'){
        if(completed.size>=64)
          completed.delete(completed.values().next().value);

        completed.add(key);
      }

      if(result.credited===true){

        notify(
          'Hoş Geldin paketiniz hesabınıza teslim edildi.'
        );

      }else if(result.already_credited===true){

        notify(
          'Hoş Geldin paketiniz daha önce teslim edilmiş.'
        );
      }

      window.dispatchEvent(
        new Event('lidyachat:balance-refresh')
      );

      window.dispatchEvent(
        new Event('lidyachat:appearance-refresh')
      );

      window.LidyaWelcomePackages?.refresh?.();

      window.LidyaWelcomeHistory?.refresh?.();

      if(result.consumption==='retry_required'){

        notify(
          'Teslimat tamamlandı. Google Play onayı yeniden denenecek.'
        );
      }

    }catch(_){

      if(!valid())return;

      notify(
        'Hoş Geldin ödeme doğrulaması bekliyor. Daha sonra yeniden kontrol edilecek.'
      );

    }finally{

      if(inflight.get(key)===request)
        inflight.delete(key);
    }
  }

  function recover(){

    if(!sync()||document.hidden||
       manualRecovery)return false;

    const bridge=window.ErisChatAndroid;

    if(typeof bridge?.recoverWelcomePurchases!=='function')
      return false;

    const now=performance.now();

    if(now-lastRecovery<60000)return false;

    lastRecovery=now;

    try{
      bridge.recoverWelcomePurchases();
      return true;
    }catch(_){
      return false;
    }
  }

  window.addEventListener(
    'lidyachat:welcome-play-purchased',
    event=>deliver(event.detail)
  );

  window.addEventListener(
    'lidyachat:welcome-play-pending',
    event=>deliver(event.detail)
  );


  for(const event of [
    'erischat:auth',
    'erischat:auth-ready',
    'erischat:auth-state',
    'erischat:auth-state-changed',
    'storage',
    'focus',
    'online',
    'pageshow'
  ]){
    window.addEventListener(event,recover);
  }

  document.addEventListener(
    'visibilitychange',recover
  );

  setInterval(recover,15000);

  function recoverAndWait(){

    if(!sync()||document.hidden)
      return Promise.resolve('unavailable');

    if(manualRecovery)
      return manualRecovery.promise;

    const bridge=window.ErisChatAndroid;

    if(typeof bridge?.recoverWelcomePurchasesV23
        !=='function'){

      recover();

      return Promise.resolve('legacy');
    }

    const now=performance.now();

    if(now-lastManual<10000)
      return Promise.resolve('rate_limited');

    const requestId=Array.from(
      crypto.getRandomValues(new Uint8Array(16)),
      n=>n.toString(16).padStart(2,'0')
    ).join('');

    lastManual=now;
    lastRecovery=now;

    const owner=account;
    const version=generation;

    let resolve;
    let deadline;
    let poll;

    const promise=new Promise(r=>resolve=r);

    const request={
      requestId,
      owner,
      version,
      promise,
      received:false,
      finish(state){

        if(manualRecovery!==request)return;

        clearTimeout(deadline);
        clearTimeout(poll);

        manualRecovery=null;

        resolve(state);
      }
    };

    manualRecovery=request;

    deadline=setTimeout(
      ()=>request.finish('timeout'),
      25000
    );

    try{

      bridge.recoverWelcomePurchasesV23(
        requestId
      );

    }catch(_){

      request.finish('query_failed');
    }

    return promise;
  }

  window.addEventListener(
    'lidyachat:welcome-recovery-result',
    event=>{

      const request=manualRecovery;
      const data=event.detail;

      if(!request||
         request.received||
         request.owner!==token()||
         request.version!==generation||
         data?.requestId!==request.requestId||
         data.advisoryOnly!==true||
         data.googleVerified!==false||
         data.repurchaseAllowed!==false||
         data.credited!==false)
        return;

      if(![
        'items_found',
        'no_items',
        'query_failed'
      ].includes(data.state))
        return;

      request.received=true;

      if(data.state==='query_failed'){

        request.finish('query_failed');

        return;
      }

      function waitForDelivery(){

        if(manualRecovery!==request)return;

        if(request.owner!==token()||
           request.version!==generation){

          request.finish('account_changed');

          return;
        }

        if(inflight.size===0){

          request.finish(data.state);

          return;
        }

        poll=setTimeout(waitForDelivery,100);
      }

      waitForDelivery();
    }
  );

  window.LidyaWelcomePayment={
    recover,
    recoverAndWait
  };

  recover();

})();
