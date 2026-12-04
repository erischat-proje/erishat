(() => {
  'use strict';

  const channels = ['tiktok','instagram','telegram'];

  const token = () =>
    localStorage.getItem('erischat_access_token') ||
    localStorage.getItem('erischat.accessToken.v1') ||
    localStorage.getItem('token') || '';

  const api = () =>
    (window.ERIS_API ||
     window.ERISCHAT_API ||
     'https://erischat-api-production.up.railway.app/v1'
    ).replace(/\/$/,'').replace(/\/v1$/,'') +
    '/v1/social-rewards';

  const tr = key => window.LidyaI18n?.t?.(key) ?? key;

  let state = null;
  let stateAuth = '';
  let busy = false;
  let loading = false;
  let epoch = 0;
  let notice = '';

  function visible() {
    return document.getElementById('followEarn')
      ?.classList.contains('show');
  }

  function render() {
    const root = document.getElementById('followEarn');
    if (!root) return;

    if (stateAuth !== token()) state = null;
    let earned = 0;

    for (const channel of channels) {
      const button = root.querySelector(
        `[data-social-claim="${channel}"]`
      );

      if (!button) continue;

      const claimed =
        state?.channels?.[channel]?.claimed === true;

      if (claimed) earned += 100;

      button.disabled =
        claimed || busy || loading ||
        !state?.enabled || !token();

      button.textContent = tr(
        claimed ? 'Ödül alındı ✓' :
        busy || loading ? 'Ödül durumu kontrol ediliyor…' :
        '100 Lidya al'
      );
    }

    const total = root.querySelector('#socialRewardTotal');
    if (total) total.textContent = `${earned} / 300 Lidya`;

    const status = root.querySelector('#socialRewardStatus');

    if (status) {
      status.textContent = tr(
        notice ||
        (loading ? 'Ödül durumu kontrol ediliyor…' :
        !token() ? 'Giriş yap.' :
        !state?.enabled ? 'Tanıtım ödülleri şu anda kapalı.' :
        'Her tanıtım ödülü bir kez alınabilir.')
      );
    }

    const retry = root.querySelector('#socialRewardRefresh');
    if (retry) retry.disabled = busy || loading;
  }

  async function request(path, auth, method='GET') {
    const response = await fetch(api()+path, {
      method,
      cache:'no-store',
      timeout:15000,
      headers:{
        Accept:'application/json',
        Authorization:`Bearer ${auth}`
      }
    });

    if (!response.ok) throw new Error('request_failed');

    return await response.json();
  }

  async function refresh(message='') {
    if (busy) return;

    const auth = token();
    const ticket = ++epoch;

    state = null;
    notice = message;
    loading = !!auth;
    render();

    if (!auth) return;

    try {
      const data = await request('/status',auth);

      if (ticket !== epoch || auth !== token()) return;

      if (!channels.every(channel =>
        typeof data.channels?.[channel]?.claimed === 'boolean'
        && data.channels[channel].amount === 100
      )) throw new Error('invalid_status');

      state = data;
      stateAuth = auth;

    } catch (_) {
      if (ticket !== epoch || auth !== token()) return;
      state = null;
      notice = 'Ödül durumu alınamadı. Tekrar dene.';
    } finally {
      if (ticket === epoch && auth === token()) {
        loading = false;
        render();
      }
    }
  }

  async function claim(channel) {
    if (!channels.includes(channel) ||
        !state?.enabled ||
        stateAuth !== token() || busy || loading ||
        state.channels[channel]?.claimed) return;

    const auth = token();
    if (!auth) return;

    const ticket = ++epoch;
    busy = true;
    notice = '';
    render();

    let message = '';
    let credited = false;

    try {
      const data = await request(
        '/claim/'+channel,auth,'POST'
      );

      if (ticket !== epoch || auth !== token()) return;

      credited = data.credited === true &&
        data.claimed === true && data.amount === 100;

      message = credited
        ? '100 Lidya kazandın!'
        : data.claimed === true
          ? 'Ödül alındı ✓'
          : 'Ödül alınamadı. Tekrar dene.';

    } catch (_) {
      message = 'Ödül alınamadı. Tekrar dene.';
    } finally {
      if (ticket === epoch && auth === token()) {
        busy = false;
        await refresh(message);

        if (credited && auth === token()) {
          try {
            await window.ErisProfile?.refresh?.();
          } catch (_) {}
        }
      }
    }
  }

  function start() {
    const root = document.getElementById('followEarn');
    if (!root) return;

    root.querySelectorAll('[data-social-claim]')
      .forEach(button => {
        button.addEventListener('click',() =>
          claim(button.dataset.socialClaim)
        );
      });

    root.querySelector('#socialRewardRefresh')
      ?.addEventListener('click',()=>refresh());

    window.addEventListener('erischat:view-changed',event=>{
      if (event.detail?.id === 'followEarn') refresh();
    });

    window.addEventListener('erischat:auth',()=>{
      ++epoch;
      busy = false;
      loading = false;
      state = null;
      stateAuth = '';
      notice = '';
      render();
      if (visible()) refresh();
    });

    window.addEventListener('lidyachat:language-change',render);

    window.addEventListener('focus',()=>{
      if (visible()) refresh();
    });

    if (visible()) refresh();
    else render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded',start,{once:true});
  } else {
    start();
  }

})();
