(()=>{
  'use strict';
  // V1412a: bind system-owned display text without touching purchase data.
  const wpTr=k=>window.LidyaI18n?.t(k)??k;
  function wpText(e,k,args=[],attr='textContent'){
    if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(e,k,args,attr);
    const value=wpTr(k).replace(/\{(\d+)\}/g,(_,i)=>String((typeof args[Number(i)]==='function'?args[Number(i)]():args[Number(i)])??''));
    if(attr==='textContent')e.textContent=value;else e.setAttribute(attr,value);
  }


  if(window.LidyaWelcomeHistory)return;

  const trigger=document.getElementById(
    'lidyaWelcomeHistory'
  );

  if(!trigger)return;

  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';

  const tiers={
    bronze:'Bronz Premium',
    silver:'Gümüş Premium',
    gold:'Altın Premium'
  };

  const labels={
    not_started:'Başlatılmadı',
    prepared:'Ödeme hazırlığı',
    authorization_reserved:'Ödeme izni oluşturuldu',
    payment_unknown:'Ödeme durumu belirsiz',
    reservation_expired:'Ödeme izni sona erdi',
    delivery_pending:'Teslimat bekliyor',
    review_required:'İnceleme gerekiyor',
    delivered:'Teslim edildi',
    pilot_test_pending_consume:'Ücretsiz test onayı bekliyor',
    pilot_test_verified:'Ücretsiz test doğrulandı (gerçek bakiye değişmedi)',
    refund_recorded:'İade kaydı mevcut'
  };

  const node=(tag,text,cls)=>{
    const e=document.createElement(tag);
    if(text!==undefined)e.textContent=text;
    if(cls)e.className=cls;
    return e;
  };

  const lnode=(tag,key,cls)=>{const e=node(tag,undefined,cls);wpText(e,key);return e};
  let account='';
  let revision=0;
  let records=[];
  let panel=null;
  let lastRequest=-Infinity;
  let pending=false;
  let manual=null;
  let manualMessage='';

  function close(restore=true){

    if(!panel)return;

    panel.remove();
    panel=null;

    if(restore&&!trigger.hidden)
      trigger.focus();
  }

  function clear(){
    records=[];
    trigger.hidden=true;
    close(false);
  }

  function sync(){

    const current=token();

    if(current!==account){

      account=current;
      revision++;
      pending=false;
      manual=null;
      manualMessage='';
      lastRequest=-Infinity;

      clear();
    }

    return !!account;
  }

  function valid(data){

    if(data?.read_only!==true||
       data.wallet_changed!==false||
       data.automatic_reissue!==false||
       !Array.isArray(data.items)||
       data.items.length!==3)
      return false;

    return new Set(
      data.items.map(x=>x?.tier)
    ).size===3&&data.items.every(x=>

      Object.hasOwn(tiers,x?.tier)&&
      Object.hasOwn(labels,x.status)&&
      x.product_id===`welcome_${x.tier}_v1`&&
      typeof x.repurchase_blocked==='boolean'
    );
  }

  function paint(){

    trigger.hidden=!records.length;

    if(!panel)return;

    const body=panel.querySelector('.lwp-body');
    body.replaceChildren();

    for(const item of records){

      const card=node(
        'article',undefined,'lwp-card'
      );

      card.dataset.tier=item.tier;

      card.append(
        lnode('h3',tiers[item.tier]),
        lnode('strong',labels[item.status])
      );

      if(item.status==='reservation_expired'){
        card.append(lnode(
          'p',
          'Ödeme başlatılmadı. Kampanya hakkınız devam ediyorsa yeniden deneyebilirsiniz.'
        ));
      }

      if(item.status==='payment_unknown'){
        card.append(lnode(
          'p',
          'Ödemeyi kontrol edin. Sorun devam ederse destek ekibine başvurun.'
        ));
      }

      const reconciliationMessages={

        missing_payment_evidence:
          'Doğrulanmış ödeme veya iptal kaydı henüz bulunamadı.',

        unmatched_cancellation_evidence:
          'İptal kanıtı bulundu. Ödeme girişimiyle eşleştirme gerekiyor.',

        receipt_link_missing:
          'Ödeme makbuzu bulundu. Paket bağlantısı inceleme bekliyor.'
      };

      if(item.status==='payment_unknown'&&
         Object.hasOwn(
           reconciliationMessages,
           item.reconciliation
         )){

        card.append(lnode(
          'p',
          reconciliationMessages[item.reconciliation]
        ));
      }

      if(item.repurchase_blocked){

        card.append(lnode(
          'p',
          'Bu paket için yeniden satın alma engellendi.'
        ));
      }

      if([
        'payment_unknown',
        'authorization_reserved',
        'delivery_pending',
        'review_required'
      ].includes(item.status)){

        card.append(lnode(
          'p',
          'Ödeme kesinleşene kadar tekrar ödeme yapmayın.'
        ));
      }

      body.append(card);
    }

    body.append(lnode(
      'p',
      'Bu bilgiler sistem kayıtlarına dayanır. Google Play anlık ödeme sorgusu değildir.',
      'lwp-note'
    ));

    const reload=lnode(
      'button','Kayıtları yenile','lwp-history-action'
    );

    reload.type='button';

    reload.disabled=!!manual;

    if(manual)
      wpText(reload,'Ödemeler kontrol ediliyor…');

    if(manualMessage)
      body.append(lnode(
        'p',manualMessage,'lwp-note'
      ));

    reload.onclick=async()=>{

      if(!sync()||manual)return;

      const owner=token();
      const request={};

      manual=request;
      manualMessage='';

      paint();

      try{

        const payment=window.LidyaWelcomePayment;

        let state='legacy';

        if(typeof payment?.recoverAndWait==='function'){

          state=await payment.recoverAndWait();

        }else{

          payment?.recover?.();
        }

        if(owner!==token()||manual!==request)
          return;

        const messages={

          items_found:
            'Google Play satın alma kayıtları bulundu. Sunucudaki son durum gösteriliyor.',

          no_items:
            'Google Play mevcut satın alma listesinde paket bulunamadı. Bu sonuç ödeme iptalini kanıtlamaz.',

          query_failed:
            'Google Play sorgusu başarısız oldu. Tekrar deneyin.',

          timeout:
            'Ödeme sorgusu zaman aşımına uğradı. Daha sonra tekrar deneyin.',

          legacy:
            'Anlık sorgu sonucu için uygulamanızı güncelleyin. Mevcut sistem kayıtları gösteriliyor.',

          rate_limited:
            'Yeniden sorgulamak için kısa süre bekleyin.',

          unavailable:
            'Google Play sorgusu şu anda kullanılamıyor.'
        };

        manualMessage=messages[state]||
          'Ödeme durumu kesinleştirilemedi.';

        await refresh(true);

        if(owner!==token()||manual!==request)
          return;

        window.LidyaWelcomePackages?.refresh?.();

      }catch(_){

        if(owner===token()&&manual===request)
          manualMessage='Ödeme kontrolü tamamlanamadı.';

      }finally{

        if(owner===token()&&manual===request){

          manual=null;
          paint();
        }
      }
    };

    body.append(reload);
  }

  async function refresh(force=false){

    if(!sync()||(!force&&pending)||
       !window.ErisPlatform?.api)return;

    if(!force&&(
      document.hidden||
      performance.now()-lastRequest<60000
    ))return;

    lastRequest=performance.now();
    pending=true;

    const owner=account;
    const version=++revision;

    try{

      const result=await window.ErisPlatform.api(
        '/welcome-packages/payment-status',
        {method:'GET',cache:'no-store'}
      );

      if(version!==revision||
         owner!==token())return;

      if(!valid(result)){
        clear();
        return;
      }

      records=result.items.filter(
        x=>x.status!=='not_started'
          &&x.status!=='prepared'
      );

      if(!records.length)close(false);

      paint();

    }catch(_){

      if(version===revision&&owner===token())
        clear();

    }finally{

      if(version===revision)
        pending=false;
    }
  }

  function open(){

    if(!sync()||!records.length||panel)return;

    panel=node('div',undefined,'lwp-overlay');

    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-modal','true');
    wpText(panel,'Hoş Geldin Ödemelerim',[],'aria-label');

    const header=node('header',undefined,'lwp-head');

    const title=lnode('h2','Hoş Geldin Ödemelerim');

    const x=node('button','×','lwp-close');
    x.type='button';
    wpText(x,'Kapat',[],'aria-label');
    x.onclick=()=>close();

    header.append(title,x);

    panel.append(
      header,
      node('div',undefined,'lwp-body')
    );

    panel.addEventListener('keydown',event=>{

      if(event.key==='Escape'){
        event.preventDefault();
        close();
      }

      if(event.key==='Tab'){

        const buttons=[
          ...panel.querySelectorAll('button:not(:disabled)')
        ];

        const first=buttons[0];
        const last=buttons.at(-1);

        if(event.shiftKey&&document.activeElement===first){
          event.preventDefault();
          last?.focus();

        }else if(!event.shiftKey&&document.activeElement===last){
          event.preventDefault();
          first?.focus();
        }
      }
    });

    document.body.append(panel);

    paint();
    x.focus();

    refresh(true);
  }

  trigger.addEventListener('click',open);

  function tick(){
    sync();
    refresh();
  }

  for(const event of [
    'erischat:auth',
    'erischat:auth-ready',
    'erischat:auth-state',
    'erischat:auth-state-changed',
    'storage',
    'focus',
    'online'
  ]){
    window.addEventListener(event,tick);
  }

  window.addEventListener(
    'lidyachat:balance-refresh',
    ()=>refresh(true)
  );

  document.addEventListener(
    'visibilitychange',tick
  );

  setInterval(tick,1000);

  window.LidyaWelcomeHistory={
    refresh:()=>refresh(true),
    close
  };

  tick();
})();
