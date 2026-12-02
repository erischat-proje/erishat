(() => {
  const API = () => (window.ERIS_API || window.ERISCHAT_API || 'https://erischat-api-production.up.railway.app/v1').replace(/\/$/,'');
  const TOKEN_KEY = 'erischat_access_token';
  const getToken = () => localStorage.getItem(TOKEN_KEY) || localStorage.getItem('erischat.accessToken.v1') || localStorage.getItem('token') || '';
  const setToken = token => { if (token) {localStorage.removeItem('erischat.accessToken.v1');localStorage.removeItem('token');localStorage.setItem(TOKEN_KEY, token);} };
  const clearToken = () => { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem('erischat.accessToken.v1'); localStorage.removeItem('token'); };

  // Saved sessions support account switching; explicit logout removes the current session.
  let authGeneration=0;
  const ACCOUNTS_KEY = 'erischat.rememberedAccounts.v1';
  const SESSIONS_KEY = 'erischat.savedSessions.v1';
  const MAX_ACCOUNTS = 5;
  function savedSessions() {
    try { const value=JSON.parse(localStorage.getItem(SESSIONS_KEY)||'{}');return value && typeof value==='object' && !Array.isArray(value) ? value : {}; } catch (_) { return {}; }
  }
  function saveSession(id,token) {
    const sessions=savedSessions();
    if(token)sessions[String(id)]=token;else delete sessions[String(id)];
    const ids=new Set(rememberedAccounts().map(row=>row.id));
    Object.keys(sessions).forEach(key=>{if(!ids.has(key))delete sessions[key]});
    try {localStorage.setItem(SESSIONS_KEY,JSON.stringify(sessions));} catch (_) {window.toast?.('Hesap oturumu kaydedilemedi.');}
  }
  const normalizeAccount = row => ({
    id:String(row?.id || '').slice(0,128),
    nickname:String(row?.nickname || 'Kullanıcı').slice(0,64),
    public_id:String(row?.public_id || '').slice(0,32),
    email:String(row?.email || '').trim().toLowerCase().slice(0,320),
    provider:row?.provider === 'google' ? 'google' : 'email',
    avatar:typeof row?.avatar==='string' ? row.avatar.slice(0,2048) : '👤',
    avatar_asset:typeof row?.avatar_asset==='string' ? row.avatar_asset.slice(0,2048) : '',
    lastUsed:Number(row?.lastUsed) || 0
  });
  function rememberedAccounts() {
    try {
      const rows=JSON.parse(localStorage.getItem(ACCOUNTS_KEY)||'[]');
      return Array.isArray(rows) ? rows.map(normalizeAccount).filter(row=>row.id).slice(0,MAX_ACCOUNTS) : [];
    } catch (_) { return []; }
  }
  function writeAccounts(rows) {
    try { localStorage.setItem(ACCOUNTS_KEY,JSON.stringify(rows)); }
    catch (_) { window.toast?.('Hesap listesi bu cihazda kaydedilemedi.'); }
  }
  function rememberAccount(user, hint={}) {
    if(!user?.id)return;
    const rows=rememberedAccounts(), previous=rows.find(row=>row.id===String(user.id))||{};
    if(!previous.id && rows.length>=MAX_ACCOUNTS){window.toast?.('En fazla 5 hesap kaydedilebilir. Önce listeden bir hesap kaldır.');return;}
    const row=normalizeAccount({...previous,...user,
      email:hint.email || previous.email || '',
      provider:hint.provider || previous.provider || 'email',lastUsed:Date.now()});
    writeAccounts([row,...rows.filter(item=>item.id!==row.id)].slice(0,MAX_ACCOUNTS));
    if(String(window.ErisAuth?.user?.id)===row.id && getToken())saveSession(row.id,getToken());
  }
  function forgetAccount(id) {
    writeAccounts(rememberedAccounts().filter(row=>row.id!==String(id)));
    saveSession(id,null);
    renderRememberedAccounts(document.getElementById('erisGoogleGate'));
  }
  let switchPending=false;
  async function switchAccount(id) {
    if(switchPending || logoutPending)throw new Error('Hesap işlemi devam ediyor.');
    if(String(window.ErisAuth.user?.id)===String(id))return true;
    const token=savedSessions()[String(id)];
    if(!token)return false;
    switchPending=true;
    try {
      const response=await fetch(`${API()}/me`,{headers:{Authorization:`Bearer ${token}`},signal:AbortSignal.timeout(15000)});
      if(response.status===401){saveSession(id,null);return false;}
      const user=await response.json();
      if(!response.ok)throw new Error(typeof user.detail==='string'?user.detail:'Hesap doğrulanamadı.');
      if(String(user.id)!==String(id)){saveSession(id,null);throw new Error('Kayıtlı hesap oturumu eşleşmiyor.');}
      rememberAccount(window.ErisAuth.user);
      authGeneration++;
      lidyaPushTransitioning = true;
      lidyaSetNativePushUser('');
      const jobs=[];
      try{jobs.push(Promise.resolve(window.closeRealRoom?.({switching:true})).catch(()=>{}));}catch(_){}
      try{jobs.push(Promise.resolve(window.ErisCalls?.closeForLogout?.()).catch(()=>{}));}catch(_){}
      await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>setTimeout(resolve,1500))]);
      try{window.ErisRoomRTC?.leaveRoom?.();}catch(_){}
      clearTimeout(retryTimer);retryTimer=null;
      if(socket){socket.onclose=null;socket.close();socket=null;}
      if(window.__erisRoomSocket){window.__erisRoomSocket.close(1000);window.__erisRoomSocket=null;}
      window.ErisChatDMVaultToken=null;
      sessionStorage.clear();localStorage.removeItem('eris_last_room');
      await lidyaPushUnregister(getToken());
      clearToken();setToken(token);
      window.ErisAuth.user=user;rememberAccount(user);
      location.reload();return true;
    } finally {switchPending=false;}
  }
  function openAccountLogin(host,account) {
    const gate=addGate();host.append(gate);
    gate.style.cssText='position:relative;inset:auto;display:block;padding:0;background:none;backdrop-filter:none';
    const card=gate.querySelector('.erisGoogleCard');
    card.style.cssText='width:100%;max-height:none;padding:14px 0;border:0;background:none;box-shadow:none';
    gate.querySelector('[data-remembered-accounts]').hidden=true;
    window.LidyaI18n.setText(gate.querySelector('h1'),'Hesabı doğrula');
    gate.querySelector('#authEmailInput').value=account.email||'';
    if(account.provider==='google')googleRegister();
    else gate.querySelector('#authEmailInput').focus();
  }
  function cancelAccountLogin(){authGeneration++;closeGate();}
  async function prepareAccountLoginTransition() {
    if(!document.getElementById('erisGoogleGate')?.closest('#erisAccountPicker'))return;
    lidyaPushTransitioning = true;
    lidyaSetNativePushUser('');
    rememberAccount(window.ErisAuth.user);
    const jobs=[];
    try{jobs.push(Promise.resolve(window.closeRealRoom?.({switching:true})).catch(()=>{}));}catch(_){}
    try{jobs.push(Promise.resolve(window.ErisCalls?.closeForLogout?.()).catch(()=>{}));}catch(_){}
    await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>setTimeout(resolve,1500))]);
    try{window.ErisRoomRTC?.leaveRoom?.();}catch(_){}
    clearTimeout(retryTimer);retryTimer=null;
    if(socket){socket.onclose=null;try{socket.close();}catch(_){}socket=null;}
    if(window.__erisRoomSocket){try{window.__erisRoomSocket.close(1000);}catch(_){}window.__erisRoomSocket=null;}
    window.ErisChatDMVaultToken=null;sessionStorage.clear();localStorage.removeItem('eris_last_room');
  }

  function credentialEmail(credential) {
    try {
      const part=String(credential).split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      return JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,'='))).email || '';
    } catch (_) { return ''; }
  }
  function renderRememberedAccounts(gate) {
    if(!gate)return;
    const host=gate.querySelector('[data-remembered-accounts]');
    if(!host)return;
    host.replaceChildren();
    const rows=rememberedAccounts();host.hidden=!rows.length;
    if(!rows.length)return;
    const title=document.createElement('h2');title.textContent='Bu cihazdaki hesaplar';
title.setAttribute('data-l10n','Bu cihazdaki hesaplar');host.append(title);
    rows.forEach(account=>{
      const row=document.createElement('div');row.className='eris-account-row';
      const select=document.createElement('button');select.type='button';select.className='eris-account-select';
      const name=document.createElement('b');name.textContent=account.nickname;
      const detail=document.createElement('small');detail.textContent=account.email || ('ID: '+(account.public_id||account.id));
      select.append(name,detail);
      select.onclick=()=>{
        gate.querySelector('#authLoginMode').click();
        gate.querySelector('#authEmailInput').value=account.email;
        gate.querySelector('#erisGoogleStatus').textContent=
      window.LidyaI18n?.format?.(
        '{0} hesabına giriş yapmak için doğrulama yap.',
        [account.nickname]
      )??(account.nickname+' hesabına giriş yapmak için doğrulama yap.');
        if(account.provider==='google')googleRegister();
        else gate.querySelector('#authEmailInput').focus();
      };
      const remove=document.createElement('button');remove.type='button';remove.className='eris-account-remove';
      remove.textContent='×';if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(remove,
        '{0} hesabını bu cihazdaki listeden kaldır',
        [account.nickname],'aria-label');
    }else{
      remove.setAttribute('aria-label',
        account.nickname+' hesabını bu cihazdaki listeden kaldır');
    }
      remove.onclick=()=>forgetAccount(account.id);row.append(select,remove);host.append(row);
    });
    const another=document.createElement('button');another.type='button';another.className='authBtn';another.textContent='Başka hesap ile giriş yap';
another.setAttribute('data-l10n','Başka hesap ile giriş yap');
    another.onclick=()=>{gate.querySelector('#authLoginMode').click();gate.querySelector('#authEmailInput').value='';gate.querySelector('#authOtpInput').value='';gate.querySelector('#authEmailInput').focus()};
    host.append(another);
  }

  async function request(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const token = getToken();
    const publicPath = ['/auth/google-config', '/auth/google', '/auth/otp/request', '/auth/otp/verify'];
    if (token && !publicPath.includes(path)) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const response = await fetch(`${API()}${path}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.detail || `HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function emit(name, detail) { window.dispatchEvent(new CustomEvent(name, { detail })); }

  function addGate() {
  const existingGate = document.getElementById('erisGoogleGate');
  if (existingGate) return existingGate;

  const style = document.createElement('style');
  style.id = 'erisGoogleGateStyle';
  style.textContent = `
    #erisGoogleGate{position:fixed;inset:0;z-index:100000;background:color-mix(in srgb, var(--ui-panel) 97%, transparent);display:grid;place-items:center;padding:20px;box-sizing:border-box;backdrop-filter:blur(12px)}
    .erisGoogleCard{max-height:90dvh;overflow:auto;width:min(430px,100%);box-sizing:border-box;background:linear-gradient(155deg,var(--ui-raised),var(--ui-raised));border:1px solid var(--ui-line);border-radius:24px;padding:24px;box-shadow:0 25px 90px var(--ui-shadow);text-align:left;color:var(--ui-ink)}
    .lidyaAuthIdentity{display:flex;justify-content:center;align-items:center;margin:0 auto 12px;width:min(340px,100%);height:auto;min-height:76px;max-width:100%;filter:drop-shadow(0 8px 14px rgba(0,0,0,.13))}
    .lidyaAuthIdentity img{display:block;width:100%;height:auto;object-fit:contain}.lidyaAuthIdentity .lidya-auth-dark{display:none}html[data-eris-theme="dark"] .lidyaAuthIdentity .lidya-auth-light{display:none}html[data-eris-theme="dark"] .lidyaAuthIdentity .lidya-auth-dark{display:block}
    .erisGoogleCard{border-color:var(--ui-line);box-shadow:0 24px 75px var(--ui-shadow),inset 0 1px 0 rgba(211,170,94,.14)}
    .erisGoogleCard .authBtn,.erisGoogleCard .authMode{transition:transform .14s ease,filter .14s ease}
    .erisGoogleCard .authBtn:active,.erisGoogleCard .authMode:active{transform:scale(.985)}
    .erisGoogleCard .authBtn:focus-visible,.erisGoogleCard .authMode:focus-visible,.erisGoogleCard input:focus-visible{outline:2px solid var(--ui-gold);outline-offset:2px}
    .erisGoogleCard h1{margin:0 0 7px;font-size:26px;letter-spacing:-.5px}
    .erisGoogleCard p{color:var(--ui-ink);font-size:13px;line-height:1.55;margin:0 0 20px}
    .authMethods{display:grid;gap:12px}
    [data-remembered-accounts]{margin:0 0 18px}
    [data-remembered-accounts][hidden]{display:none}
    [data-remembered-accounts] h2{font-size:15px;margin:0 0 9px}
    .eris-account-row{display:flex;gap:8px;margin-bottom:8px;align-items:center}
    .eris-account-select{flex:1;min-width:0;text-align:left;border:1px solid var(--ui-line);border-radius:13px;background:var(--ui-panel);color:var(--ui-ink);padding:12px;cursor:pointer}
    .eris-account-select b,.eris-account-select small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .eris-account-select small{margin-top:5px;color:var(--ui-muted);font-size:11px}
    .eris-account-remove{flex:0 0 38px;width:38px;height:38px;border:0;border-radius:12px;background:color-mix(in srgb, var(--ui-danger-bg) 4%, transparent);color:var(--ui-danger);font-size:24px;cursor:pointer}
    .authBtn{width:100%;min-height:48px;border:1px solid var(--ui-line);border-radius:13px;color:var(--ui-primary-ink);background:var(--ui-primary);font-weight:700;font-size:14px;cursor:pointer;transition:background .15s,border-color .15s}
    .authBtn:hover{background:var(--ui-primary);border-color:var(--ui-line)}.authBtn:disabled{opacity:.58;cursor:wait}
    .authGoogle{background:var(--ui-panel);color:var(--ui-ink);border-color:var(--ui-line)}.authGoogle:hover{background:var(--ui-panel);color:var(--ui-ink)}
    .authEmail{display:grid;gap:9px;margin-top:0}
    .authEmail label{font-size:12px;color:var(--ui-muted);font-weight:600}
    .authEmail input{width:100%;box-sizing:border-box;background:var(--ui-panel);border:1px solid var(--ui-line);color:var(--ui-ink);border-radius:12px;padding:13px;margin-top:6px;outline:none;font:inherit;font-size:14px}
    .authEmail input:focus{border-color:var(--ui-line);box-shadow:0 0 0 3px var(--ui-shadow)}
    .authModes{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:1px 0 3px}
    .authMode{min-height:39px;border:1px solid var(--ui-line);border-radius:11px;background:color-mix(in srgb, var(--ui-panel) 2%, transparent);color:var(--ui-ink);font-size:13px;font-weight:600}
    .authMode[aria-pressed=true]{background:color-mix(in srgb, var(--ui-button) 15%, transparent);border-color:var(--ui-line);color:var(--ui-ink)}
    .authDivider{display:flex;align-items:center;gap:10px;color:var(--ui-ink);font-size:11px;margin:1px 0}.authDivider:before,.authDivider:after{content:"";height:1px;background:color-mix(in srgb, var(--ui-panel) 9%, transparent);flex:1}
    .authStatus{font-size:12px;color:var(--ui-danger);min-height:20px;margin-top:13px;line-height:1.45}
    .authOtp{display:none;gap:8px;margin-top:2px}
    .authOtp input{flex:1;min-width:0;margin:0}
    .authOtp button{min-width:100px;border:0;border-radius:12px;padding:0 14px;background:var(--ui-button);color:var(--ui-ink);font-weight:700}
    .realOnly{font-size:11px;color:var(--ui-ink);margin-top:16px;padding-top:13px;border-top:1px solid var(--ui-line)}
    @media(max-width:520px){.erisGoogleCard{padding:21px;border-radius:21px}}
  `;
  document.head.appendChild(style);

  const gate = document.createElement('div');
  gate.id = 'erisGoogleGate';
  gate.innerHTML = `
    <div class="erisGoogleCard">
      <div class="lidyaAuthIdentity"><img class="lidya-auth-light" src="./assets/lidya-menu/light-logo.png?v=lidya-horizontal-v2" alt="LidyaChat" width="1800" height="386" decoding="async"><img class="lidya-auth-dark" src="./assets/lidya-menu/dark-logo.png?v=lidya-horizontal-v2" alt="" aria-hidden="true" width="1800" height="405" decoding="async"></div>
      <div style="font-size:11px;letter-spacing:1.3px;color:var(--ui-gold);font-weight:700;margin-bottom:9px">LİDYACHAT • HESAP</div>
      <h1 data-l10n="Hoş geldin">Hoş geldin</h1>
      <p data-l10n="Hesabına giriş yap veya yeni hesabını oluştur.">Hesabına giriş yap veya yeni hesabını oluştur.</p>

      <div class="lidya-language-control">
  <label for="lidyaAuthLanguage" data-l10n="Uygulama dili">Uygulama dili</label>
  <select id="lidyaAuthLanguage" data-lidya-language>
    <option value="auto" data-l10n="Otomatik">Otomatik</option>
    <option value="tr">Türkçe</option>
    <option value="az">Azərbaycan dili</option>
  </select>
</div>
<section data-remembered-accounts hidden aria-label="Hatırlanan hesaplar"></section>
      <div class="authMethods">
        <div id="erisGoogleButton"></div>
        <button type="button" id="authGoogleBtn" class="authBtn authGoogle" hidden data-l10n="Google ile devam et">Google ile devam et</button>

        <div class="authEmail">
          <div class="authDivider" data-l10n="veya e-posta ile">veya e-posta ile</div>
          <div class="authModes" role="group" aria-label="E-posta işlemi">
            <button type="button" class="authMode" id="authLoginMode" aria-pressed="true" data-l10n="Giriş yap">Giriş yap</button>
            <button type="button" class="authMode" id="authRegisterMode" aria-pressed="false" data-l10n="Hesap oluştur">Hesap oluştur</button>
          </div>
          <label for="authEmailInput" data-l10n="E-posta adresi">E-posta adresi</label>
          <input id="authEmailInput" type="email" autocomplete="email" required placeholder="ornek@eposta.com">
          <button type="button" id="authEmailBtn" class="authBtn" data-l10n="E-posta kodu gönder">E-posta kodu gönder</button>
          <div class="authOtp" id="authOtpBox">
            <input id="authOtpInput" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="6 haneli kod" data-l10n-placeholder="6 haneli kod" aria-label="E-posta doğrulama kodu">
            <button type="button" id="authOtpBtn" data-l10n="Doğrula">Doğrula</button>
          </div>
        </div>
      </div>

      <section id="lidyaReviewLogin" hidden style="margin-top:16px;border-top:1px solid var(--ui-line);padding-top:12px">
        <button type="button" id="lidyaReviewToggle" class="authBtn authGoogle" style="width:100%" data-l10n="İnceleme hesabıyla giriş">İnceleme hesabıyla giriş</button>
        <div id="lidyaReviewFields" hidden style="gap:9px;margin-top:10px">
          <label for="lidyaReviewName" data-l10n="İnceleme kullanıcı adı">İnceleme kullanıcı adı</label>
          <input id="lidyaReviewName" autocomplete="username" maxlength="80" style="padding:12px;width:100%;box-sizing:border-box" />
          <label for="lidyaReviewPass" data-l10n="İnceleme parolası">İnceleme parolası</label>
          <input id="lidyaReviewPass" type="password" autocomplete="current-password" maxlength="256" style="padding:12px;width:100%;box-sizing:border-box" />
          <button type="button" id="lidyaReviewSubmit" class="authBtn" data-l10n="Giriş yap">Giriş yap</button>
        </div>
      </section>
      <div id="erisGoogleStatus" class="authStatus" role="status" aria-live="polite"></div>
      <div class="realOnly" data-l10n="Doğrulama kodu yalnızca bu e-posta adresine gönderilir.">Doğrulama kodu yalnızca bu e-posta adresine gönderilir.</div>
    </div>
  `;

  document.body.appendChild(gate);

  const status = gate.querySelector('#erisGoogleStatus');
  let emailPurpose = 'login';
  let emailCodeRequested = false;
  const setEmailPurpose = purpose => {
    emailPurpose = purpose;
    gate.querySelector('#authLoginMode').setAttribute('aria-pressed',String(purpose==='login'));
    gate.querySelector('#authRegisterMode').setAttribute('aria-pressed',String(purpose==='register'));
    if(emailCodeRequested){emailCodeRequested=false;gate.querySelector('#authOtpBox').style.display='none';gate.querySelector('#authOtpInput').value='';gate.querySelector('#authEmailBtn').disabled=false;window.LidyaI18n.setText(gate.querySelector('#authEmailBtn'),'E-posta kodu gönder');}
    status.textContent = purpose==='login' ? 'Mevcut hesabınla giriş yap.' : 'Yeni hesap için e-posta doğrulaması gönder.';
  };
  gate.querySelector('#authLoginMode').onclick=()=>setEmailPurpose('login');
  gate.querySelector('#authRegisterMode').onclick=()=>setEmailPurpose('register');

  gate.querySelector('#authGoogleBtn').onclick = () => googleRegister();

  gate.querySelector('#authEmailBtn').onclick = async () => {
    const input=gate.querySelector('#authEmailInput'),button=gate.querySelector('#authEmailBtn'),email=input.value.trim();
    if(!input.checkValidity()){input.reportValidity();return;}
    const purpose=emailPurpose,modeButtons=[gate.querySelector('#authLoginMode'),gate.querySelector('#authRegisterMode')];
    button.disabled=true;
    modeButtons.forEach(mode=>mode.disabled=true);

    try {
      status.textContent = (globalThis.window?.LidyaI18n?.t?.("Doğrulama kodu gönderiliyor…")??"Doğrulama kodu gönderiliyor…");
      await emailOtpLogin(email, null, purpose);
      emailCodeRequested=true;
      gate.querySelector('#authOtpBox').style.display = 'flex';
      gate.querySelector('#authOtpInput').focus();
      window.LidyaI18n.setText(button,'Kod yeniden gönder');
      status.textContent = (globalThis.window?.LidyaI18n?.t?.("Kod e-posta adresine gönderildi. Gelen kutunu ve spam klasörünü kontrol et.")??"Kod e-posta adresine gönderildi. Gelen kutunu ve spam klasörünü kontrol et.");
    } catch (e) {
      status.textContent = /cooldown/i.test(e.message||'') ? 'Yeni kod istemeden önce bir dakika bekle.' : (e.message || 'Kod gönderilemedi.');
    } finally {button.disabled=false;modeButtons.forEach(mode=>mode.disabled=false);}
  };

  gate.querySelector('#authOtpBtn').onclick = async () => {
    const email = gate.querySelector('#authEmailInput').value.trim();
    const codeInput=gate.querySelector('#authOtpInput'),code=codeInput.value.trim(),button=gate.querySelector('#authOtpBtn');
    if(!/^\d{6}$/.test(code)){status.textContent='E-postadaki 6 haneli kodu gir.';codeInput.focus();return;}
    button.disabled=true;

    try {
      status.textContent = (globalThis.window?.LidyaI18n?.t?.("Kod doğrulanıyor…")??"Kod doğrulanıyor…");
      await emailOtpLogin(email, code, emailPurpose);
      closeGate();
    } catch (e) {
      status.textContent = (window.LidyaI18n?.displayError?.(e.message,'Kod doğrulanamadı.')??(e.message||'Kod doğrulanamadı.'));
    } finally {button.disabled=false;}
  };
  gate.querySelector('#authOtpInput').addEventListener('input',event=>{event.target.value=event.target.value.replace(/\D/g,'').slice(0,6)});
  gate.querySelector('#authEmailInput').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();gate.querySelector('#authEmailBtn').click()}});
  gate.querySelector('#authOtpInput').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();gate.querySelector('#authOtpBtn').click()}});

  // Reviewer option appears only when backend has an enabled account.
  fetch(`${API()}/auth/reviewer/config`).then(r=>r.ok?r.json():null).then(cfg=>{
    if(cfg?.enabled)gate.querySelector('#lidyaReviewLogin').hidden=false;
  }).catch(()=>{});
  gate.querySelector('#lidyaReviewToggle').onclick=()=>{
    const fields=gate.querySelector('#lidyaReviewFields');
    fields.hidden=!fields.hidden;
    fields.style.display=fields.hidden?'none':'grid';
  };
  gate.querySelector('#lidyaReviewSubmit').onclick=async()=>{
    const username=gate.querySelector('#lidyaReviewName').value.trim();
    const password=gate.querySelector('#lidyaReviewPass').value;
    const button=gate.querySelector('#lidyaReviewSubmit');
    if(username.length<3||password.length<20){status.textContent=(globalThis.window?.LidyaI18n?.t?.("İnceleme giriş bilgilerini gir.")??"İnceleme giriş bilgilerini gir.");return;}
    button.disabled=true;
    try{
      const generation=authGeneration;
      const session=await request('/auth/reviewer/login',{method:'POST',body:JSON.stringify({username,password})});
      if(generation!==authGeneration)throw new Error('Giriş işlemi iptal edildi.');
      await prepareAccountLoginTransition();
      if(generation!==authGeneration)return;
      setToken(session.access_token);
      window.ErisAuth.user=session.user;
      // Never save reviewer password or show it in a local account record.
      emit('erischat:auth',{state:'ready',user:session.user,real:true});
      closeGate();
      continueAfterAuth(session.user);
      connectGeneralWs();
    }catch(e){status.textContent=(window.LidyaI18n?.displayError?.(e.message,'İnceleme girişi başarısız.')??(e.message||'İnceleme girişi başarısız.'));}
    finally{button.disabled=false;gate.querySelector('#lidyaReviewPass').value='';}
  };

  renderRememberedAccounts(gate);
  if(rememberedAccounts().length)gate.querySelector('#authGoogleBtn').hidden=false;
  return gate;
}

function closeGate() { initializedGoogleClientId=''; document.getElementById('erisGoogleGate')?.remove(); document.getElementById('erisGoogleGateStyle')?.remove(); }

  function loadGsi() {
    return new Promise((resolve, reject) => {
      if (window.google?.accounts?.id) return resolve();
      let script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
      let settled=false;
      const finish=(error)=>{if(settled)return;settled=true;clearTimeout(timer);if(error)reject(error);else if(window.google?.accounts?.id)resolve();else reject(new Error('Google giriş kütüphanesi yüklenemedi.'))};
      const timer=setTimeout(()=>finish(new Error('Google giriş servisi zaman aşımına uğradı.')),12000);
      if(!script){script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.defer=true;document.head.appendChild(script);}
      script.addEventListener('load',()=>finish(),{once:true});
      script.addEventListener('error',()=>finish(new Error('Google giriş servisine ulaşılamadı.')),{once:true});
    });
  }

  let googlePending=false;
  let initializedGoogleClientId='';
  async function googleRegister() {
    if(googlePending)return;
    googlePending=true;
    const gate = document.getElementById('erisGoogleGate') || addGate();
    const status = gate.querySelector('#erisGoogleStatus');
    const box = gate.querySelector('#erisGoogleButton');
    const googleBtn = gate.querySelector('#authGoogleBtn');

    try {
      // Android APK: Google girişini WebView içinde açma.
      // Native Android köprüsü hesap seçiciyi açacak.
      if (window.ErisChatAndroid?.googleSignIn) {
        status.textContent = (globalThis.window?.LidyaI18n?.t?.("Google hesabı açılıyor…")??"Google hesabı açılıyor…");
        box.replaceChildren();
        googleBtn.hidden = true;

        const generation=authGeneration;
        const cleanupNative=()=>{
          window.removeEventListener('erischat:native-google-token',tokenHandler);
          window.removeEventListener('erischat:native-google-error',errorHandler);
        };
        const tokenHandler = async event => {
          cleanupNative();
          if(generation!==authGeneration)return;
          const credential = event?.detail?.credential;
          if (!credential) {
            status.textContent = (globalThis.window?.LidyaI18n?.t?.("Google doğrulama bilgisi alınamadı.")??"Google doğrulama bilgisi alınamadı.");
            return;
          }

          status.textContent = (globalThis.window?.LidyaI18n?.t?.("Google hesabı doğrulanıyor…")??"Google hesabı doğrulanıyor…");

          try {
            const session = await request('/auth/google', {
              method: 'POST',
              body: JSON.stringify({credential})
            });

            if(generation!==authGeneration)return;
            await prepareAccountLoginTransition();
            if(generation!==authGeneration)return;
            setToken(session.access_token);
            window.ErisAuth.user = session.user;
            rememberAccount(session.user,{provider:'google',email:credentialEmail(credential)});
            emit('erischat:auth', {
              state:'ready',
              user:session.user,
              real:true
            });

            continueAfterAuth(session.user);
            setTimeout(closeGate,250);
            connectGeneralWs();

          } catch (e) {
            status.textContent =
              (window.LidyaI18n?.displayError?.(e.message,'Google girişi tamamlanamadı.')??(e.message||'Google girişi tamamlanamadı.'));
          }
        };

        const errorHandler = event => {
          cleanupNative();
          if(generation!==authGeneration)return;
          status.textContent =
            (window.LidyaI18n?.displayError?.(event?.detail?.message,'Google giriş penceresi açılamadı.')??(event?.detail?.message||'Google giriş penceresi açılamadı.'));
          googleBtn.hidden = false;
          googleBtn.textContent = (window.LidyaI18n?.t?.('Google ile tekrar dene')??'Google ile tekrar dene');
          googleBtn.onclick = () => googleRegister();
        };

        window.addEventListener(
          'erischat:native-google-token',
          tokenHandler,
          {once:true}
        );

        window.addEventListener(
          'erischat:native-google-error',
          errorHandler,
          {once:true}
        );

        window.ErisChatAndroid.googleSignIn();
        return;
      }

      const cfg = await request('/auth/google-config');

      if (!cfg.enabled || !cfg.client_id) {
        status.textContent = (globalThis.window?.LidyaI18n?.t?.("Google girişi yapılandırılmamış. E-posta ile giriş yapabilirsin.")??"Google girişi yapılandırılmamış. E-posta ile giriş yapabilirsin.");
        box.replaceChildren();
        googleBtn.hidden=true;
        return;
      }

      await loadGsi();
      const googleId=window.google?.accounts?.id;
      if(!googleId)throw new Error('Google giriş arayüzü hazır değil.');
      if(initializedGoogleClientId!==cfg.client_id){
        googleId.initialize({
          client_id: cfg.client_id,
          callback: async response => {
            if(!response?.credential){status.textContent=(globalThis.window?.LidyaI18n?.t?.("Google doğrulama yanıtı alınamadı.")??"Google doğrulama yanıtı alınamadı.");return;}
            const generation=authGeneration;
            status.textContent = (globalThis.window?.LidyaI18n?.t?.("Google hesabı doğrulanıyor…")??"Google hesabı doğrulanıyor…");
            try {
              const session = await request('/auth/google', {method:'POST',body:JSON.stringify({credential:response.credential})});
              if(generation!==authGeneration)return;
              await prepareAccountLoginTransition();
            if(generation!==authGeneration)return;
            setToken(session.access_token);
              window.ErisAuth.user = session.user;
              rememberAccount(session.user,{provider:'google',email:credentialEmail(response.credential)});
              emit('erischat:auth', {state:'ready',user:session.user,real:true});
              continueAfterAuth(session.user);
              setTimeout(closeGate,250);
              connectGeneralWs();
            } catch (e) {status.textContent = (window.LidyaI18n?.displayError?.(e.message,'Google girişi tamamlanamadı.')??(e.message||'Google girişi tamamlanamadı.'));}
          },
          auto_select: false,
          cancel_on_tap_outside: false
        });
        initializedGoogleClientId=cfg.client_id;
      }
      box.replaceChildren();
      googleId.renderButton(box, {
        theme:'filled_black',
        size:'large',
        shape:'pill',
        text:'continue_with',
        width:320
      });
      googleBtn.hidden=true;
      status.textContent='';
      setTimeout(()=>{
        if(!document.getElementById('erisGoogleGate')||box.querySelector('iframe'))return;
        googleBtn.hidden=false;googleBtn.textContent=(globalThis.window?.LidyaI18n?.t?.("Google ile giriş penceresini aç")??"Google ile giriş penceresini aç");
        googleBtn.onclick=()=>{
          status.textContent=(globalThis.window?.LidyaI18n?.t?.("Google giriş penceresi açılıyor…")??"Google giriş penceresi açılıyor…");
          try{googleId.prompt(notification=>{if(notification.isNotDisplayed?.())status.textContent=(globalThis.window?.LidyaI18n?.t?.("Google penceresi açılamadı. E-posta ile giriş yapabilir veya sayfayı yenileyebilirsin.")??"Google penceresi açılamadı. E-posta ile giriş yapabilir veya sayfayı yenileyebilirsin.");});}
          catch(error){status.textContent=(window.LidyaI18n?.displayError?.(error.message,'Google giriş penceresi açılamadı.')??(error.message||'Google giriş penceresi açılamadı.'));}
        };
      },1800);
    } catch (e) {
      status.textContent = (window.LidyaI18n?.displayError?.(e.message,'Google giriş arayüzü yüklenemedi.')??(e.message||'Google giriş arayüzü yüklenemedi.'));
      box.replaceChildren();googleBtn.hidden=false;googleBtn.textContent='Google ile tekrar dene';
      googleBtn.onclick=()=>googleRegister();
    } finally {googlePending=false;}
  }


async function emailOtpLogin(email, code = null, purpose = 'login') {
  const generation=authGeneration;
  email = String(email || '').trim().toLowerCase();
  if (!email) throw new Error('Email adresini gir.');

  if (!code) {
    return request('/auth/otp/request', {
      method: 'POST',
      body: JSON.stringify({
        provider: 'email',
        identifier: email,
        purpose: purpose === 'register' ? 'register' : 'login'
      })
    });
  }

  const session = await request('/auth/otp/verify', {
    method: 'POST',
    body: JSON.stringify({
      provider: 'email',
      identifier: email,
      purpose: purpose === 'register' ? 'register' : 'login',
      code: String(code).trim()
    })
  });

  if(generation!==authGeneration)throw new Error('Giriş işlemi iptal edildi.');
  await prepareAccountLoginTransition();
            if(generation!==authGeneration)return;
            setToken(session.access_token);
  window.ErisAuth.user = session.user;
  rememberAccount(session.user,{provider:'email',email});
  emit('erischat:auth', {state:'ready', user:session.user, real:true});
  continueAfterAuth(session.user);
  connectGeneralWs();
  return session.user;
}

async function registerAnonymous() {
    const suffix = Math.random().toString(36).slice(2, 7);
    const session = await request('/users', { method:'POST', body:JSON.stringify({ nickname:`Anonim_${suffix}`, gender:'male', avatar:'👤' }) });
    setToken(session.access_token);
    window.ErisAuth.user = session.user;
    rememberAccount(session.user);
    return session.user;
  }

  function dropSavedToken(token) {
    if (!token) return;

    const sessions = savedSessions();

    for (const id of Object.keys(sessions)) {
      if (sessions[id] === token) {
        saveSession(id, null);
      }
    }
  }

  async function ensureSession() {
    const generation=authGeneration;
    const token=getToken();
    if (token) {
      try {
        const user = await request('/me');
        if(generation!==authGeneration)return null;
        window.ErisAuth.user = user;
    lidyaRequestPushToken();
        rememberAccount(user);
        return user;
      } catch (error) {
        if(generation!==authGeneration)return null;
        if (error?.status !== 401) throw error;
        if (getToken() !== token) return null;
        dropSavedToken(token);
        clearToken();
      }
    }
    return null;
  }


  // LIDYACHAT_DELETED_ACCOUNT_SESSION_V1

  let sessionCheck = null;

  async function verifyActiveSession() {
    const token = getToken();
    const generation = authGeneration;

    if (!token || logoutPending || switchPending ||
        sessionCheck === token) return;

    sessionCheck = token;

    try {
      const response = await fetch(
        `${API()}/auth/session-status`,
        {
          headers: {
            Authorization: `Bearer ${token}`
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(10000)
        }
      );

      if (
        response.status === 401 &&
        getToken() === token &&
        generation === authGeneration &&
        !switchPending &&
        !logoutPending
      ) {
        await logout();
      }
    } catch (_) {
      // Network errors must never trigger logout.
    } finally {
      if (sessionCheck === token) {
        sessionCheck = null;
      }
    }
  }

  let socket = null, retryTimer = null, retryMs = 1000;
  function connectGeneralWs() {
    const token = getToken();
    if (!token || (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING))) return;
    const base = API().replace(/^http/, 'ws').replace(/\/v1$/, '');
    socket = new WebSocket(`${base}/ws`, ['erischat', `token.${token}`]);
    socket.onopen = () => { retryMs=1000; emit('erischat:ws',{state:'open'}); socket.send(JSON.stringify({type:'ping'})); };
    socket.onmessage = event => { try { emit('erischat:event', JSON.parse(event.data)); } catch (_) {} };
    socket.onclose = () => { emit('erischat:ws',{state:'closed'}); if(!getToken() || logoutPending)return; verifyActiveSession(); clearTimeout(retryTimer); retryTimer=setTimeout(connectGeneralWs,retryMs); retryMs=Math.min(retryMs*2,15000); };
    socket.onerror = () => emit('erischat:ws',{state:'error'});
  }

  let logoutPending=false;
  async function logout() {
    if(logoutPending)return;
    logoutPending=true;
    authGeneration++;
    lidyaPushTransitioning = true;
    lidyaSetNativePushUser('');
    const token=getToken();rememberAccount(window.ErisAuth.user);
    if(window.ErisAuth.user?.id)saveSession(window.ErisAuth.user.id,null);
    dropSavedToken(token);
    // Teardown begins while the old token is still available to room/call APIs.
    const gate=addGate();
    gate.querySelector('#erisGoogleStatus').textContent=(globalThis.window?.LidyaI18n?.t?.("Çıkış yapılıyor…")??"Çıkış yapılıyor…");
    gate.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    const jobs=[];
    try { jobs.push(Promise.resolve(window.closeRealRoom?.({switching:true})).catch(()=>{})); } catch (_) {}
    try { jobs.push(Promise.resolve(window.ErisCalls?.closeForLogout?.()).catch(()=>{})); } catch (_) {}
    try { window.ErisRoomRTC?.leaveRoom?.(); } catch (_) {}
    await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>setTimeout(resolve,1500))]);
    await lidyaPushUnregister(token);
    clearToken();window.ErisAuth.user=null;
    clearTimeout(retryTimer);retryTimer=null;
    if(socket){socket.onclose=null;try{socket.close()}catch(_){}}socket=null;
    if(window.__erisRoomSocket){try{window.__erisRoomSocket.close(1000)}catch(_){}window.__erisRoomSocket=null;}
    window.ErisChatDMVaultToken=null;
    sessionStorage.clear();
    localStorage.removeItem('eris_last_room');
    emit('erischat:auth',{state:'logged_out'});
    if(token){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),4000);
      jobs.push(request('/logout',{method:'POST',headers:{Authorization:'Bearer '+token},signal:controller.signal})
        .catch(()=>{}).finally(()=>clearTimeout(timer)));
    }
    await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>setTimeout(resolve,4500))]);
    location.reload();
  }


  // Native account identity prevents cross-account notifications.
  function lidyaSetNativePushUser(userId) {
    try {
      window.ErisChatAndroid?.setActivePushUser?.(
        String(userId || '')
      );
    } catch (_) {}
  }

  // LidyaChat Firebase V2 - Android push device lifecycle.
  let lidyaPushToken = '';
  let lidyaPushRegisteredFor = '';
  let lidyaPushTransitioning = false;
  let lidyaPushPending = Promise.resolve();

  async function lidyaPushUnregister(sessionToken) {
    const token = lidyaPushToken;
    if (!token || !sessionToken) return;
    // Let in-flight registrations settle before unregistering.
    await lidyaPushPending.catch(() => {});
    try {
      await fetch(`${API()}/push/device`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`
        },
        body: JSON.stringify({token}),
        signal: AbortSignal.timeout(2500)
      });
    } catch (_) {
      // Network failures must not block logout.
    }
    lidyaPushRegisteredFor = '';
  }

  function lidyaPushRegister(token) {
    if (lidyaPushTransitioning || logoutPending || switchPending) {
      return lidyaPushPending;
    }

    const sessionToken = getToken();
    const userId = String(window.ErisAuth?.user?.id || '');
    if (!sessionToken || !userId || !token) return lidyaPushPending;

    // Serialize registrations so an older request cannot
    // overtake a newer request initiated on this page.
    lidyaPushPending = lidyaPushPending.catch(() => {}).then(async () => {
      if (lidyaPushTransitioning || logoutPending || switchPending ||
          getToken() !== sessionToken ||
          String(window.ErisAuth?.user?.id || '') !== userId) return;

      try {
        const response = await fetch(`${API()}/push/device`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`
          },
          body: JSON.stringify({token}),
          signal: AbortSignal.timeout(10000)
        });

        if (response.ok &&
            !lidyaPushTransitioning &&
            getToken() === sessionToken &&
            String(window.ErisAuth?.user?.id || '') === userId) {
          lidyaPushRegisteredFor = userId;
        }
      } catch (_) {
        // Retry on next authenticated initialization.
      }
    });

    return lidyaPushPending;
  }

  function lidyaRequestPushToken() {
    if (lidyaPushTransitioning || logoutPending || switchPending) return;
    if (!getToken() || !window.ErisAuth?.user?.id) return;
    try {
      window.ErisChatAndroid?.requestPushToken?.();
    } catch (_) {}
  }

  window.addEventListener('lidyachat:fcm-token', event => {
    const token = event.detail?.token;
    if (typeof token !== 'string' ||
        token.length < 20 || token.length > 4096) return;
    lidyaPushToken = token;
    lidyaPushRegister(token);
  });

  window.addEventListener('erischat:auth', event => {
    if (event.detail?.state === 'ready') {
      lidyaPushTransitioning = false;
      lidyaSetNativePushUser(event.detail?.user?.id || '');
      lidyaRequestPushToken();
    } else if (
      event.detail?.state === 'logged_out' ||
      event.detail?.state === 'login_required' ||
      event.detail?.state === 'error'
    ) {
      lidyaSetNativePushUser('');
    }
  });

  window.ErisAuth = { ensureSession, registerAnonymous, googleRegister, emailOtpLogin, logout, switchAccount, openAccountLogin, cancelAccountLogin, rememberedAccounts, forgetAccount, getToken, connectGeneralWs, getMe:()=>request('/me',{cache:'no-store'}), updateMe:payload=>request('/me',{method:'PATCH',body:JSON.stringify(payload)}) };

  function continueAfterAuth(user) {
    if(document.getElementById('erisGoogleGate')?.closest('#erisAccountPicker')){location.reload();return;}
    const generation=authGeneration;
    window.ErisAuth = window.ErisAuth || {};
    window.ErisAuth.user = user;
    let attempts = 0;

    const run = () => {
      if(generation!==authGeneration || logoutPending)return;
      attempts++;
      const current = window.ErisAuth?.user || user;
      if (!current) return;

      if (!current.profile_completed) {
        if (window.ErisOnboarding?.show) {
          window.ErisOnboarding.show(current);
          return;
        }
      } else if (!current.welcome_gift_claimed) {
        if (window.ErisWelcome?.show) {
          window.ErisWelcome.show(current);
          return;
        }
      }

      if (attempts < 50) setTimeout(run, 100);
    };

    setTimeout(run, 0);
  }


  setInterval(() => {
    if (!document.hidden) verifyActiveSession();
  }, 30000);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) verifyActiveSession();
  });

  window.addEventListener('online', verifyActiveSession);

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      const user = await ensureSession();
      if (user) {
        emit('erischat:auth',{state:'ready',user,real:!!user.google_email});
        continueAfterAuth(user);
        connectGeneralWs();
      } else {
        addGate();
        emit('erischat:auth',{state:'login_required'});
        if(!rememberedAccounts().length)googleRegister().catch(error=>{
          const status=document.getElementById('erisGoogleStatus');
          if(status)status.textContent=(window.LidyaI18n?.displayError?.(error.message,'Google girişi hazırlanamadı.')??(error.message||'Google girişi hazırlanamadı.'));
        });
      }
    } catch (error) {
      console.warn('[LidyaChat] auth unavailable', error);
      addGate().querySelector('#erisGoogleStatus').textContent = (window.LidyaI18n?.displayError?.(error.message,'Giriş sistemi kullanılamıyor.')??(error.message||'Giriş sistemi kullanılamıyor.'));
      emit('erischat:auth',{state:'error',error:error.message});
    }
  }, {once:true});
})();
