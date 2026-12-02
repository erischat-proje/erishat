(() => {
  // V1412D: bind system copy; leave server and user values raw.
  const giftText=(el,key,args=[],attr='textContent')=>{
    if(window.LidyaI18n?.bindText)return window.LidyaI18n.bindText(el,key,args,attr);
    const value=String(key).replace(/[{]([0-9]+)[}]/g,(_,i)=>String(args[Number(i)]??''));
    if(attr==='textContent')el.textContent=value;else el.setAttribute(attr,value);
  };
  const giftRaw=(el,value)=>{if(window.LidyaI18n?.rawText)return window.LidyaI18n.rawText(el,value);el.textContent=value;};

  const API = () => (
    window.ERIS_API ||
    window.ERISCHAT_API ||
    'https://erischat-api-production.up.railway.app/v1'
  ).replace(/\/$/, '');

  const token = () =>
    localStorage.getItem('erischat_access_token') ||
    localStorage.getItem('eris_token') ||
    '';

  async function request(path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    const t = token();
    if (t) headers.Authorization = `Bearer ${t}`;

    const response = await fetch(`${API()}${path}`, {
      ...options,
      headers,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(data.detail || data.message || `HTTP ${response.status}`);
    }

    return data;
  }

  function removeExisting() {
    document.getElementById('erisWelcomeGift')?.remove();
  }

  function createUI(user) {
    removeExisting();

    const root = document.createElement('div');
    root.id = 'erisWelcomeGift';

    root.innerHTML = `
      <div class="eris-welcome-backdrop">
        <div class="eris-welcome-card">
          <div class="eris-welcome-logo eris-shared-brand"><img class="eris-brand-image" src="./assets/lidyachat-brand/lidya-auth-logo.png?v=welcome-v3" alt="LidyaChat" width="400" height="400" decoding="async"></div>

          <div class="eris-welcome-title"></div>

          <div class="eris-welcome-text"></div>

          <div class="eris-welcome-gifts">
            <div>💰 <b>+500 Lidya</b></div>
            <div>🧑 <b>Standart avatar</b></div>
            <div>🖼️ <b>Standart çerçeve</b></div>
          </div>

          <button type="button" id="erisClaimWelcome" class="eris-welcome-claim">
            Hediyelerini Kabul Et
          </button>

          <div id="erisWelcomeStatus" class="eris-welcome-status"></div>
        </div>
      </div>
    `;

    const style = document.createElement('style');
    style.textContent = `
      /* LIDYACHAT_WELCOME_IDENTITY_V3 */
      #erisWelcomeGift .eris-welcome-logo.eris-shared-brand {
        display:block;width:min(132px,38vw);height:auto;max-height:none;
        margin:0 auto 18px;border:0;border-radius:0;background:none;box-shadow:none;
      }
      #erisWelcomeGift .eris-welcome-logo .eris-brand-image {
        display:block;width:100%;height:auto;max-height:none;object-fit:contain;mix-blend-mode:normal;
      }
      #erisWelcomeGift .eris-welcome-backdrop {overflow-y:auto;}
      #erisWelcomeGift .eris-welcome-card {margin:auto;}

      #erisWelcomeGift {
        position: fixed;
        inset: 0;
        z-index: 2147483000;
        font-family: inherit;
      }

      .eris-welcome-backdrop {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: color-mix(in srgb, var(--ui-panel) 82%, transparent);
        backdrop-filter: blur(12px);
      }

      .eris-welcome-card {
        width: min(430px, 100%);
        box-sizing: border-box;
        padding: 28px 22px 22px;
        text-align: center;
        color: var(--ui-ink);
        border: 1px solid var(--ui-line);
        border-radius: 28px;
        background: linear-gradient(180deg, var(--ui-raised), var(--ui-raised));
        box-shadow: 0 25px 80px var(--ui-shadow);
      }

      .eris-welcome-logo {
        width: 58px;
        height: 58px;
        margin: 0 auto 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 18px;
        background: linear-gradient(135deg, var(--ui-button), var(--ui-button));
        font-size: 30px;
        font-weight: 900;
      }

      .eris-welcome-brand {
        font-size: 14px;
        font-weight: 800;
        opacity: .82;
        margin-bottom: 22px;
      }

      .eris-welcome-title {
        font-size: 22px;
        font-weight: 900;
        margin-bottom: 15px;
      }

      .eris-welcome-text {
        color: var(--ui-ink);
        font-size: 13px;
        line-height: 1.65;
      }

      .eris-welcome-gifts {
        margin: 20px 0;
        padding: 14px;
        display: grid;
        gap: 9px;
        border-radius: 18px;
        background: color-mix(in srgb, var(--ui-panel) 6%, transparent);
        color: var(--ui-ink);
        font-size: 13px;
      }

      .eris-welcome-claim {
        width: 100%;
        min-height: 48px;
        border: 0;
        border-radius: 16px;
        cursor: pointer;
        color: var(--ui-primary-ink);
        background: linear-gradient(135deg, var(--ui-primary), var(--ui-primary));
        font-size: 14px;
        font-weight: 900;
      }

      .eris-welcome-claim:disabled {
        opacity: .55;
        cursor: wait;
      }

      .eris-welcome-status {
        min-height: 18px;
        margin-top: 10px;
        color: var(--ui-muted);
        font-size: 11px;
      }
    `;

    document.head.appendChild(style);
    document.body.appendChild(root);
    giftText(root.querySelector('.eris-welcome-title'),"Hoşgeldin {0} 💚",[String(user.nickname||'')]);
    giftText(root.querySelector('.eris-welcome-text'),"Selam {0} LidyaChat'e hoşgeldin seni aramızda gördüğümüz için çok mutlu olduk. Umarım uygulamada keyifli vakit geçirirsin sana hoşgeldin hediyeleri veriyoruz uygulamada vakit geçirmen dileği ile keyifli vakitler.",[String(user.nickname||'')]);
    for(const el of root.querySelectorAll('.eris-welcome-gifts b')){const key=el.textContent;if(key==='Standart avatar'||key==='Standart çerçeve')giftText(el,key);}
    giftText(root.querySelector('#erisClaimWelcome'),'Hediyelerini Kabul Et');

    root.querySelector('#erisClaimWelcome').onclick = async () => {
      const button = root.querySelector('#erisClaimWelcome');
      const status = root.querySelector('#erisWelcomeStatus');

      button.disabled = true;
      giftText(button,'Hediyelerin veriliyor…');
      giftRaw(status,'');

      try {
        const updatedUser = await request('/welcome/claim', {
          method: 'POST',
        });

        window.ErisAuth = window.ErisAuth || {};
        window.ErisAuth.user = updatedUser;

        window.dispatchEvent(new CustomEvent('erischat:auth', {
          detail: {
            state: 'ready',
            user: updatedUser,
            real: true,
            welcome_claimed: true,
          }
        }));

        giftText(status,'Hediyelerin hesabına eklendi! 🎁');
        giftText(button,'Hediyeler Alındı ✓');

        setTimeout(() => root.remove(), 900);
      } catch (error) {
        button.disabled = false;
        giftText(button,'Hediyelerini Kabul Et');
        if(error.message)giftRaw(status,error.message);else giftText(status,'Hediyeler alınamadı.');
      }
    };

    return root;
  }

  function show(user) {
    if (!user || !user.profile_completed || user.welcome_gift_claimed) return;
    createUI(user);
  }

  window.ErisWelcome = { show };

  if (window.ErisAuth?.user) setTimeout(() => show(window.ErisAuth.user), 100);

  window.addEventListener('erischat:auth', event => {
    const detail = event.detail || {};
    if (detail.state === 'ready' && detail.user) {
      setTimeout(() => show(detail.user), 150);
    }
  });
})();
