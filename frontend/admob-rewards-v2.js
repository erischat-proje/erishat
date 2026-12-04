/* LidyaChat AdMob V15.3.3 — Server-confirmed rewards only. */
(() => {
  'use strict';
  const API = () => (window.ERIS_API || window.ERISCHAT_API || 'https://erischat-api-production.up.railway.app/v1').replace(/\/$/, '');
  const token = () => localStorage.getItem('erischat_access_token') || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
  let busy = false;
  let activeReward = null;
  let statusEpoch = 0;
  let previewAllowed = false;
  let rewardsEnabled = false;
  let dailyRemaining = 5;
  const toast = message => { if (typeof window.toast === 'function') window.toast(message); };
  const native = () => window.ErisChatAndroid;
  const androidApp = () =>
    Boolean(native()) ||
    /ErisChatAndroid\//i.test(window.navigator?.userAgent || '');
  const missingBridgeMessage = () => androidApp()
    ? 'Reklam ödülleri için uygulama güncellemesi gerekli.'
    : 'Ödüllü reklamlar Android uygulamasında kullanılabilir.';

  function syncRewardLocation(root, originalMarker, viewId) {
    const host = viewId === 'followEarn'
      ? document.getElementById('lidyaFollowEarnRewardHost')
      : null;
    if (host?.isConnected) {
      if (root.parentNode !== host) host.appendChild(root);
      return;
    }
    const parent = originalMarker.parentNode;
    if (parent && root.parentNode !== parent) {
      parent.insertBefore(root, originalMarker.nextSibling);
    }
  }

  function mount() {
    const root = document.getElementById('lidyaAdmobRewardMount');
    if (!root || root.dataset.ready === '1') return;
    root.dataset.ready = '1';
    const style = document.createElement('style');
    style.textContent = `
      #lidyaAdmobRewardMount {margin:12px 0 16px}
      #lidyaAdmobRewardMount .lidya-ad-card {padding:16px;border:1px solid var(--line,#8e7b55);border-radius:18px;background:var(--p,#201916);color:var(--ui-ink,#fff)}
      #lidyaAdmobRewardMount .lidya-ad-title {font-size:17px;font-weight:800;margin:0 0 6px}
      #lidyaAdmobRewardMount .lidya-ad-copy {font-size:12px;line-height:1.55;color:var(--muted,#a99e92);margin:0 0 12px}
      #lidyaAdmobRewardMount .lidya-ad-actions {display:flex;flex-wrap:wrap;gap:9px}
      #lidyaAdmobRewardMount button {border-radius:11px;padding:11px 13px;font-size:12px;font-weight:750;cursor:pointer;min-height:42px;background:var(--ui-button,#fff);color:var(--ui-button-text,#000);border:1px solid var(--line,#8e7b55)}
      #lidyaAdmobRewardMount button:disabled {opacity:.55;cursor:default}
      #lidyaAdmobRewardMount .lidya-ad-status {font-size:12px;line-height:1.4;min-height:18px;margin:10px 0 0;color:var(--muted,#a99e92)}
    `;
    root.appendChild(style);
    const card = document.createElement('section');
    card.className = 'lidya-ad-card';
    card.setAttribute('aria-label', 'Reklam ile Lidya kazan');
    const heading = document.createElement('h2');
    heading.className = 'lidya-ad-title';
    (globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(heading,"🎬 Reklam İzle · 5 Lidya",[],"textContent"):heading.textContent="🎬 Reklam İzle · 5 Lidya");
    const copy = document.createElement('p');
    copy.className = 'lidya-ad-copy';
    copy.textContent = (globalThis.window?.LidyaI18n?.t?.("Reklam ödülleri şu anda kullanılamıyor.")??"Reklam ödülleri şu anda kullanılamıyor.");
    const actions = document.createElement('div');
    actions.className = 'lidya-ad-actions';
    const earn = document.createElement('button');
    earn.type = 'button';
    earn.textContent = 'Reklam durumu kontrol ediliyor';
    earn.disabled = true;
    const status = document.createElement('p');
    status.className = 'lidya-ad-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = (globalThis.window?.LidyaI18n?.t?.("Reklam durumu kontrol ediliyor…")??"Reklam durumu kontrol ediliyor…");
    const daily = document.createElement('p');
    daily.className = 'lidya-ad-status';
    daily.textContent = (globalThis.window?.LidyaI18n?.t?.("Günlük ödül hakkı kontrol ediliyor…")??"Günlük ödül hakkı kontrol ediliyor…");
    const notice = document.createElement('p');
    notice.className = 'lidya-ad-copy';

    const noticeKey =
      'Reklamdan kazanılan Lidya kişisel görünüm kiralamalarında kullanılabilir; aktarılamaz.';

    if(window.LidyaI18n?.bindText)
      window.LidyaI18n.bindText(notice,noticeKey);
    else notice.textContent=noticeKey;

    actions.append(earn);

    if(typeof native()?.showLidyaAdPrivacyOptions==='function'){
      const privacy=document.createElement('button');
      privacy.type='button';

      const key='Reklam gizlilik tercihleri';

      if(window.LidyaI18n?.bindText)
        window.LidyaI18n.bindText(privacy,key);
      else privacy.textContent=key;

      privacy.addEventListener('click',()=>{
        native().showLidyaAdPrivacyOptions();
      });

      actions.append(privacy);
    }
    card.append(heading, copy, daily, actions, status, notice);
    root.appendChild(card);

    function setStatus(message) {
      if(window.LidyaI18n?.bindText)
        window.LidyaI18n.bindText(status,message);
      else status.textContent=message;
    }
    function setBusy(value) {
      busy = value;
      earn.disabled = value ||
        (!previewAllowed && !rewardsEnabled) ||
        (rewardsEnabled && dailyRemaining <= 0);
    }

    async function refreshStatus() {
      if(activeReward)return;

      const epoch=++statusEpoch;
      const auth = token();

      const valid=()=>epoch===statusEpoch &&
        auth===token() && !activeReward;
      previewAllowed = false;
      rewardsEnabled = false;
      dailyRemaining = 5;
      daily.textContent = (globalThis.window?.LidyaI18n?.t?.("Günlük ödül hakkı kontrol ediliyor…")??"Günlük ödül hakkı kontrol ediliyor…");
      earn.disabled = true;

      if (!auth) {
        earn.textContent = 'Giris yapman gerekiyor';
        setStatus('Reklam durumunu gormek icin giris yap.');
        return;
      }

      try {
        const response = await fetch(`${API()}/admob/status`, {
          headers: {
            'Accept': 'application/json',
            'Authorization': `Bearer ${auth}`
          },
          cache: 'no-store'
        });

        if(!valid())return;

        if (!response.ok) {
          setStatus('Reklam durumu sorgulanamadi.');
          return;
        }

        const data = await response.json();
        if(!valid())return;
        previewAllowed = data.mode === 'preview'
          && data.preview_allowed === true;
        rewardsEnabled = data.mode === 'live'
          && data.rewards_enabled === true;

        if (rewardsEnabled) {
          const remaining = Number(data.daily_remaining);
          dailyRemaining = Number.isInteger(remaining)
            ? Math.max(0, Math.min(5, remaining))
            : 0;

          daily.textContent =
            `Günlük ödül: ${5 - dailyRemaining}/5 kullanıldı · ` +
            `${dailyRemaining} hak kaldı`;
        } else if (previewAllowed) {
          daily.textContent =
            'Test modu · Gerçek ödül hakkı tüketilmez';
        } else {
          daily.textContent = (globalThis.window?.LidyaI18n?.t?.("Günlük ödüller henüz aktif değil")??"Günlük ödüller henüz aktif değil");
        }

        copy.textContent = rewardsEnabled
          ? 'Her doğrulanan reklam 5 Lidya kazandırır. Günlük en fazla 25 Lidya.'
          : 'Reklam ödülleri şu anda kullanılamıyor.';

        if (previewAllowed) {
          earn.textContent = (globalThis.window?.LidyaI18n?.t?.("Reklam İzle")??"Reklam İzle");
          setStatus('Yetkili test hesabi. Testte Lidya verilmez.');
        } else if (rewardsEnabled) {
          earn.textContent = dailyRemaining > 0
            ? 'Reklam İzle · +5 Lidya' : 'Günlük Limit Doldu';
          setStatus(dailyRemaining > 0
            ? 'Reklam ödülü sunucuda doğrulanır.'
            : 'Bugünkü 5 reklam ödülünü tamamladın.');
        } else {
          earn.textContent = (globalThis.window?.LidyaI18n?.t?.("Reklamlar Hazırlanıyor")??"Reklamlar Hazırlanıyor");
          setStatus('Reklam ödülleri şu anda kullanılamıyor.');
        }

        setBusy(false);
      } catch (_) {
        setStatus('Sunucuya baglanilamadi.');
      }
    }
    const current = op =>
      activeReward===op && token()===op.auth;

    async function finish(op,message,credited=false){
      if(!current(op))return;

      activeReward=null;
      setBusy(false);

      await refreshStatus();

      if(token()!==op.auth || activeReward)return;

      if(credited){
        try{
          await window.ErisProfile?.refresh?.();
        }catch(_){}

        if(token()!==op.auth || activeReward)return;
      }

      setStatus(message);

      if(credited)
        toast(window.LidyaI18n?.t(message)??message);
    }

    async function checkReward(op){
      if(!current(op)||op.checking||!op.claim)return;
      op.checking=true;

      try{
        const response=await fetch(
          `${API()}/admob/claim/status`,
          {
            method:'POST',
            headers:{
              'Content-Type':'application/json',
              'Accept':'application/json',
              'Authorization':`Bearer ${op.auth}`
            },
            body:JSON.stringify({
              custom_data:op.claim
            }),
            cache:'no-store'
          }
        );

        if(!current(op))return;

        if(response.ok){
          const data=await response.json();

          if(!current(op))return;

          if(data.status==='credited' &&
             data.reward===5){
            await finish(
              op,'+5 Lidya kazandın!',true
            );
            return;
          }

          if(data.status==='no_credit' ||
             data.status==='expired'){
            await finish(
              op,'Bu reklam için ödül verilmedi.'
            );
            return;
          }
        }
      }catch(_){
        // Temporary network failures may be retried.
      }finally{
        op.checking=false;
      }

      if(!current(op))return;

      const delays=[3000,7000,15000,30000];

      if(op.attempt>=delays.length){
        await finish(
          op,
          'Ödül henüz doğrulanmadı. Doğrulanırsa bakiyene yansır.'
        );
        return;
      }

      setTimeout(
        ()=>checkReward(op),
        delays[op.attempt++]
      );
    }

    earn.addEventListener('click',async()=>{
      if(busy||activeReward||
         (!previewAllowed&&!rewardsEnabled)||
         (rewardsEnabled&&dailyRemaining<=0))
        return;

      const auth=token();

      if(!auth)return;

      if(!native() ||
         typeof native().showLidyaRewardedAdV15
           !=='function'){
        setStatus(missingBridgeMessage());
        return;
      }

      const op={
        auth,
        claim:null,
        preview:previewAllowed,
        attempt:0,
        checking:false,
        test:false,
        closed:false
      };

      activeReward=op;
      ++statusEpoch;
      setBusy(true);

      setStatus('Ödül isteği oluşturuluyor…');

      try{
        const response=await fetch(
          `${API()}/admob/claim`,
          {
            method:'POST',
            headers:{
              'Accept':'application/json',
              'Authorization':`Bearer ${auth}`
            },
            cache:'no-store'
          }
        );

        if(!current(op))return;

        if(!response.ok){
          await finish(op,response.status===409
            ?'Günlük reklam ödülü sınırına ulaştın.'
            :'Ödül isteği şu anda oluşturulamadı.'
          );
          return;
        }

        const data=await response.json();
        if(!current(op))return;

        const claim=data?.custom_data;

        if(typeof claim!=='string' ||
           !/^[A-Za-z0-9_-]{24,128}$/.test(claim)){
          await finish(
            op,'Geçerli ödül kodu alınamadı.'
          );
          return;
        }

        op.claim=claim;

        setStatus(op.preview
          ?'Test reklamı yükleniyor…'
          :'Reklam yükleniyor…'
        );

        native().showLidyaRewardedAdV15(
          claim,
          !op.preview
        );

      }catch(_){
        await finish(
          op,'Reklam başlatılamadı. Tekrar deneyebilirsin.'
        );
      }
    });

    // One card for Shop and Follow Earn; never mount it in payment modals.
    const originalParent = root.parentNode;
    const originalMarker = document.createComment('admob-original-position');
    originalParent.insertBefore(originalMarker, root);
    const sync = () => syncRewardLocation(
      root, originalMarker,
      document.getElementById('followEarn')?.classList.contains('show')
        ? 'followEarn' : 'shop'
    );

    // Compatibility with older cached callers: ignore external host arguments.
    window.LidyaAdmobReward = {
      attachTo() { sync(); },
      restore() { sync(); }
    };
    sync();

    refreshStatus();
    window.addEventListener('focus', refreshStatus);

    window.addEventListener(
      'erischat:view-changed', event=>{
        sync();
        if(['shop','followEarn'].includes(event.detail?.id)){
          refreshStatus();
        }
      }
    );
    window.addEventListener(
      'erischat:auth',()=>{
        if(activeReward &&
           activeReward.auth!==token()){
          activeReward=null;
          setBusy(false);
          ++statusEpoch;
        }

        refreshStatus();
      }
    );

    window.addEventListener(
      'lidyachat:language-change',()=>{
        if(!activeReward)refreshStatus();
      }
    );

    window.addEventListener(
      'lidyachat:rewarded-ad',event=>{
        const op=activeReward;
        const value=event?.detail?.status;

        if(!op||!current(op)||!op.claim)return;

        if(event?.detail?.claim!==op.claim)return;


        if(value==='loading'){
          setStatus(op.preview
            ?'Test reklamı yükleniyor…'
            :'Reklam yükleniyor…');
        }

        else if(value==='test_completed_no_credit'){
          op.test=true;
          setStatus(
            'Test reklamı tamamlandı. Ödül verilmedi.'
          );
        }

        else if(value==='reward_pending_ssv'){
          setStatus('Ödülün doğrulanıyor…');
        }

        else if(value==='closed'){
          if(op.closed)return;
          op.closed=true;

          if(op.test||op.preview){
            finish(
              op,'Test reklamı tamamlandı. Ödül verilmedi.'
            );
          }else{
            setStatus('Ödülün doğrulanıyor…');
            checkReward(op);
          }
        }

        else if(typeof value==='string' &&
          /^load_error_[0-9]+$/.test(value)){
          finish(
            op,'Reklam şu anda yüklenemedi.'
          );
        }

        else if(value==='consent_required'){
          finish(
            op,'Reklam gizlilik tercihlerini kontrol et ve tekrar dene.'
          );
        }

        else if(value==='sdk_preparing'){
          finish(
            op,'Reklam servisi hazırlanıyor. Tekrar deneyebilirsin.'
          );
        }

        else if(value==='release_disabled'){
          finish(
            op,'Reklam ödülleri için uygulama güncellemesi gerekli.'
          );
        }

        else if(value==='unavailable' ||
                value==='invalid_custom_data'){
          finish(
            op,'Reklam başlatılamadı. Tekrar deneyebilirsin.'
          );
        }
      }
    );
  }
  window.addEventListener('lidyachat:ad-privacy',event=>{
    const labels={
      busy:'Reklam işlemi devam ediyor.',
      pending:'Reklam gizlilik tercihleri hazırlanıyor.',
      not_required:'Şu anda ek reklam gizlilik seçeneği gerekmiyor.',
      updated:'Reklam gizlilik tercihlerin güncellendi.',
      error:'Reklam gizlilik tercihleri açılamadı.'
    };

    const key=labels[event?.detail?.status];

    if(key)toast(window.LidyaI18n?.t(key)??key);
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once: true});
  else mount();
})();
