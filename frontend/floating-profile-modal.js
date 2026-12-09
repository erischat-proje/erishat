(() => {
  'use strict';
  const css = document.createElement('style');
  css.textContent = `
    .eris-mini-shade{position:fixed;inset:0;z-index:53050!important;display:grid;place-items:center;padding:16px;background:var(--ui-overlay);backdrop-filter:blur(8px)}
    .eris-mini-report-shade{z-index:54050!important}.eris-mini-card{box-sizing:border-box;width:min(390px,100%);padding:20px;border:1px solid var(--ui-line);border-radius:24px;background:linear-gradient(135deg,color-mix(in srgb, var(--ui-raised) 87%, transparent),color-mix(in srgb, var(--ui-raised) 91%, transparent));box-shadow:0 25px 80px var(--ui-shadow);color:var(--ui-ink)}
    .eris-mini-head{display:flex;align-items:center;gap:12px}.eris-mini-portrait{position:relative;width:64px;height:64px;flex:none;display:grid;place-items:center;padding:0;border:0;border-radius:50%;background:var(--ui-button);color:var(--ui-ink);font-size:24px;cursor:pointer}.eris-mini-portrait img:not(.eris-mini-frame){width:100%;height:100%;border-radius:50%;object-fit:cover}.eris-mini-frame{position:absolute;inset:-6px;width:76px;height:76px;object-fit:contain;pointer-events:none}
    .eris-mini-name{min-width:0;flex:1;overflow-wrap:anywhere;font-weight:800}.eris-mini-icon{flex:none;width:34px;height:34px;border:1px solid var(--ui-line);border-radius:11px;background:color-mix(in srgb, var(--ui-panel) 7%, transparent);color:var(--ui-ink);font-size:19px;cursor:pointer}.eris-mini-top{display:flex;gap:5px;align-items:center;align-self:flex-start}.eris-mini-fan{align-self:flex-start;border:0;background:transparent;padding:0;display:grid;place-items:center}
    .eris-mini-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:19px 0}.eris-mini-stats div{min-width:0;padding:10px 5px;text-align:center;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-panel) 5%, transparent)}.eris-mini-stats b{display:block;font-size:17px}.eris-mini-stats small{display:block;color:var(--ui-muted);font-size:10px}
    .eris-mini-actions{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.eris-mini-actions button,.eris-mini-submit{min-height:42px;padding:7px;border:1px solid var(--ui-line);border-radius:13px;background:color-mix(in srgb, var(--ui-primary) 27%, transparent);color:var(--ui-primary-ink);font-weight:700;cursor:pointer}.eris-mini-actions button:disabled{opacity:.5;cursor:default}
    .eris-mini-block{width:100%;margin-top:8px;border-color:var(--ui-line)!important;background:color-mix(in srgb, var(--ui-danger-bg) 9%, transparent)!important}
    #chat.eris-floating-dm{z-index:11000;align-items:center;justify-content:center;padding:14px;background:color-mix(in srgb, var(--ui-panel) 66%, transparent);backdrop-filter:blur(8px)}
    #chat.eris-floating-dm .chatSheet{width:min(480px,100%);height:min(640px,78dvh);min-height:280px;max-height:calc(100dvh - 28px);border:1px solid var(--ui-line);border-radius:24px;background:linear-gradient(145deg,color-mix(in srgb, var(--ui-panel) 92%, transparent),color-mix(in srgb, var(--ui-panel) 92%, transparent));box-shadow:0 25px 80px var(--ui-shadow);overflow:hidden;backdrop-filter:blur(18px)}
    #chat.eris-floating-dm .chatHead{background:color-mix(in srgb, var(--ui-panel) 3%, transparent)}#chat.eris-floating-dm .chatHead .ava{cursor:pointer}
    .dm-gift-sheet{z-index:11010!important;align-items:center!important;justify-content:center!important;padding:14px;backdrop-filter:blur(8px)}
    .dm-gift-sheet>section{box-sizing:border-box;border-radius:24px!important;background:color-mix(in srgb, var(--ui-panel) 93%, transparent)!important;max-height:78dvh!important;box-shadow:0 25px 80px var(--ui-shadow)}
    .eris-mini-report-shade{z-index:11040}.eris-mini-report-head{display:flex;align-items:center;justify-content:space-between;gap:10px}.eris-mini-report-head h2{margin:0;font-size:19px}.eris-mini-card textarea{box-sizing:border-box;width:100%;min-height:110px;margin:15px 0 10px;padding:11px;border:1px solid var(--ui-line);border-radius:13px;background:var(--ui-raised);color:var(--ui-ink);resize:vertical}.eris-mini-card input[type=file]{max-width:100%;margin:10px 0;color:var(--ui-ink)}.eris-mini-error{min-height:18px;color:var(--ui-danger);font-size:12px}`;
  css.textContent += `
    .eris-mini-card [hidden]{display:none!important}
    .eris-mini-card{width:min(420px,100%);padding:16px;border-radius:20px;background:linear-gradient(145deg,var(--ui-raised),var(--ui-raised))}
    .eris-mini-topbar{display:flex;align-items:center;justify-content:flex-end;gap:6px;margin-bottom:12px}.eris-mini-topbar [data-vip-card]{margin-right:auto}
    .eris-mini-head{gap:10px}.eris-mini-portrait{width:52px;height:52px}.eris-mini-frame{width:64px;height:64px}
    .eris-mini-stats{margin:13px 0;gap:6px}.eris-mini-stats div{padding:8px 3px}.eris-mini-stats b{font-size:14px}.eris-mini-stats small{font-size:10px}
    .eris-mini-actions button{min-height:38px;font-size:11px}.eris-mini-block{min-height:34px;font-size:11px}.eris-mini-error:empty{display:none}
    .eris-mini-vip{position:relative;border:0;background:transparent;padding:35% 8% 10%;box-shadow:none;width:min(490px,100%);isolation:isolate}
    .eris-mini-vip:before{content:"";position:absolute;inset:0;z-index:-1;background:var(--vip-popup) center/100% 100% no-repeat;pointer-events:none}
    .eris-mini-vip .eris-mini-topbar{margin-bottom:9px}.eris-mini-vip .eris-mini-stats div{background:#160c32b0}
    @media(max-width:380px){.eris-mini-shade{padding:10px}.eris-mini-vip{padding-top:35%}.eris-mini-name{font-size:13px}.eris-mini-vip .eris-vip-card{width:86px}}
    @media(max-height:600px){.eris-mini-shade{overflow:auto;align-items:start}.eris-mini-vip{margin:8px auto}}
  `;

  css.textContent += `
    .eris-mini-head:has(.lidya-knight-portrait){
      gap:16px;
      min-height:88px;
      padding-inline:10px;
    }

    .eris-mini-portrait.lidya-knight-portrait{
      width:68px;
      height:68px;
      overflow:visible;
      flex:0 0 68px;
      isolation:isolate;
    }

    .lidya-knight-portrait img:not(.eris-mini-frame){
      width:100%;
      height:100%;
      border-radius:50%;
      object-fit:cover;
    }

    .lidya-knight-portrait .eris-mini-frame{
      position:absolute;
      inset:auto;
      top:50%;
      left:50%;
      transform:translate(-50%,-50%);
      width:88px;
      height:88px;
      max-width:none;
      max-height:none;
      object-fit:contain;
      pointer-events:none;
      z-index:2;
    }

    @media(max-width:360px){
      .eris-mini-head:has(.lidya-knight-portrait){
        gap:12px;
        min-height:78px;
      }

      .eris-mini-portrait.lidya-knight-portrait{
        width:60px;
        height:60px;
        flex-basis:60px;
      }

      .lidya-knight-portrait .eris-mini-frame{
        width:78px;
        height:78px;
      }
    }
  `;

  document.head.append(css);
  const api = (path, options) => window.ErisPlatform.api(path, options);
  const asset = path => path ? (window.ErisChatCosmetics?.assetUrl?.(path) || path) : '';
  const count = n => Number(n || 0).toLocaleString('tr-TR');
  let profileTrigger=null;
  const closeProfile = () => { document.querySelector('.eris-mini-profile-shade .eris-mini-card')?._artObserver?.disconnect(); document.querySelector('.eris-mini-report-shade')?.remove(); document.querySelector('.eris-mini-profile-shade')?.remove();if(profileTrigger?.isConnected)profileTrigger.focus();profileTrigger=null; };
  function closeReport() { document.querySelector('.eris-mini-report-shade')?.remove(); }
  function report(user) {
    closeReport();
    const shade = document.createElement('div'); shade.className='eris-mini-shade eris-mini-report-shade';
    shade.innerHTML='<form class="eris-mini-card" role="dialog" aria-modal="true" aria-label="Kişiyi şikâyet et"><div class="eris-mini-report-head"><h2>Kişiyi şikâyet et</h2><button type="button" class="eris-mini-icon" aria-label="Şikâyeti kapat">×</button></div><textarea name="reason" required minlength="3" maxlength="2000" placeholder="Şikâyet nedenini yazın"></textarea><label>Kanıt (en fazla 3 fotoğraf veya 1 video)<input type="file" name="evidence" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple></label><p class="eris-mini-error" role="alert"></p><button class="eris-mini-submit" type="submit">Desteğe gönder</button></form>';
    document.body.append(shade);
    shade.querySelector('.eris-mini-icon').onclick=closeReport;
    shade.onclick=e=>{if(e.target===shade)closeReport()};
    const form=shade.querySelector('form'), error=shade.querySelector('.eris-mini-error');
    form.onsubmit=async e=>{
      e.preventDefault(); error.textContent='';
      const files=[...form.elements.evidence.files], videos=files.filter(f=>f.type.startsWith('video/'));
      if(files.length>3 || (videos.length && (files.length!==1 || videos.length!==1)) || files.some(f=>!['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(f.type) || f.size>(f.type.startsWith('video/')?8*1024*1024:1500000))){error.textContent=(globalThis.window?.LidyaI18n?.t?.("En fazla 3 fotoğraf (her biri 1,5 MB) veya 1 video (8 MB) seçin.")??"En fazla 3 fotoğraf (her biri 1,5 MB) veya 1 video (8 MB) seçin.");return}
      if(!form.elements.reason.value.trim() || form.elements.reason.value.trim().length<3){error.textContent=(globalThis.window?.LidyaI18n?.t?.("Şikâyet nedenini yazın.")??"Şikâyet nedenini yazın.");return}
      const submit=form.querySelector('[type=submit]');submit.disabled=true;
      try{
        const attachments=await Promise.all(files.map(f=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Kanıt okunamadı.'));r.readAsDataURL(f)})));
        await api('/support/tickets',{method:'POST',body:JSON.stringify({category:'user_report',subject:'Kullanıcı şikâyeti: '+String(user.nickname||user.id).slice(0,85),message:'Şikâyet edilen kullanıcı ID: '+user.id+'\n'+form.elements.reason.value.trim(),attachments})});
        closeReport();window.toast?.('Şikâyet kanıtlarıyla birlikte desteğe iletildi.');
      }catch(err){error.textContent=err.message||'Şikâyet gönderilemedi.';submit.disabled=false}
    };
  }
  async function open(identifier, options = {}) {
    if(!identifier&&!options.preview)return;
    const initialCameraSession =
      window.LidyaCameraLive?.current();

    closeProfile();
    profileTrigger=document.activeElement;
    const shade=document.createElement('div');shade.className='eris-mini-shade eris-mini-profile-shade';
    shade.innerHTML='<section class="eris-mini-card" role="dialog" aria-modal="true" aria-label="Mini profil"><div class="eris-mini-topbar"><img class="eris-vip-card" data-vip-card hidden alt=""><button class="eris-mini-icon eris-mini-fan" data-fans type="button" aria-label="Hayran listesi">✦</button><button class="eris-mini-icon" data-report type="button" aria-label="Şikâyet et">!</button><button class="eris-mini-icon" data-close type="button" aria-label="Profili kapat">×</button></div><div class="eris-mini-head"><button type="button" class="eris-mini-portrait" aria-label="Tam profili aç">👤</button><div class="eris-mini-identity"><div class="eris-mini-name">Yükleniyor…</div><button type="button" class="eris-mini-id" aria-label="Kullanıcı ID bilgisini kopyala"></button></div></div><div class="eris-mini-stats"><div><b data-followers>–</b><small>Takipçi</small></div><div><b data-following>–</b><small>Takip</small></div><div><b data-received-gifts>–</b><small>Alınan hediye</small></div></div><div class="eris-mini-actions"><button type="button" data-follow disabled>Takip et</button><button type="button" data-gift disabled>Hediye</button><button type="button" data-message disabled>Mesaj gönder</button><button type="button" data-interaction hidden disabled>Mikrofon etkileşimi</button></div><button type="button" class="eris-mini-submit eris-mini-block" data-block disabled>Engelle</button><p class="eris-mini-error" role="alert"></p></section>';
    document.body.append(shade);
    shade.querySelector('[data-close]').onclick=closeProfile;
    shade.querySelector('[data-close]').focus();
    shade.addEventListener('keydown',e=>{if(e.key!=='Tab')return;const controls=[...shade.querySelectorAll('button:not(:disabled)')].filter(b=>b.getClientRects().length);const first=controls[0],last=controls.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus()}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}});
    shade.onclick=e=>{if(e.target===shade)closeProfile()};
    const error=shade.querySelector('.eris-mini-error');
    try{
      const u=options.preview||await api('/users/'+encodeURIComponent(identifier));
      if(!shade.isConnected)return;
      window.LidyaNobilityAppearance?.decorateProfile(
        shade.querySelector('.eris-mini-card'),
        u
      );

      shade.querySelector('.eris-mini-name').textContent=u.nickname||'Kullanıcı';window.ErisRoleBadges?.bind(shade.querySelector('.eris-mini-name'),u);
      window.LidyaNobilityAppearance?.badge(
        shade.querySelector('.eris-mini-name'),
        u.nobility
      );

      const age=document.createElement('small');age.dataset.profileAge='';age.style.cssText='display:block;color:var(--ui-ink);margin-top:5px';age.textContent=Number.isInteger(u.age)?u.age+' yaş':'';age.hidden=!Number.isInteger(u.age);shade.querySelector('.eris-mini-name').after(age);
      const idButton=shade.querySelector('.eris-mini-id'), publicId=String(u.public_id||'');
      idButton.textContent=/^\d{10,12}$/.test(publicId)?'ID: '+publicId+' ⧉':'ID gizli';
      idButton.disabled=!/^\d{10,12}$/.test(publicId);
      idButton.onclick=async()=>{try{await navigator.clipboard.writeText(publicId);window.toast?.('Kullanıcı ID kopyalandı.')}catch{window.toast?.('ID: '+publicId)}};
      const portrait=shade.querySelector('.eris-mini-portrait'), avatar=(
        !window.ErisStaffIdentity?.isStaff(u) &&
        !/\/v1\/custom-avatar\/image\/[0-9a-f-]{36}$/.test(
          String(u.avatar_asset || '')
        )
        ? window.LidyaNobilityAppearance?.superAvatar(
            u.nobility
          )
        : null
      )||asset(u.avatar_asset);
      portrait.textContent='';
      if(avatar){const img=document.createElement('img');img.src=avatar;img.alt='';portrait.append(img)}else portrait.textContent=u.avatar||'👤';
      const frame=window.LidyaNobilityAppearance
        ?.hasEmbeddedFrame?.(u.nobility,avatar)
        ? ''
        : (
        !window.ErisStaffIdentity?.isStaff(u)
        ? window.LidyaNobilityAppearance?.resolve(
            u.nobility,'frame'
          )
        : null
      )||asset(u.frame_asset);
      const knightFrame = Boolean(
        frame &&
        [1,2,3,4].includes(u.nobility?.rank) &&
        !window.ErisStaffIdentity?.isStaff(u) &&
        frame === window.LidyaNobilityAppearance?.resolve(
          u.nobility, 'frame'
        )
      );

      portrait.classList.toggle(
        'lidya-knight-portrait', knightFrame
      );

      if(frame){
        const img=document.createElement('img');

        img.className='eris-mini-frame';
        img.src=frame;
        img.alt='';
        img.draggable=false;

        img.onerror=()=>{
          img.remove();
          portrait.classList.remove(
            'lidya-knight-portrait'
          );
        };

        portrait.append(img);
      }
      window.LidyaNobilityAppearance
        ?.watchKingExpiryFor?.(portrait,u.nobility,u.id||u.user_id,()=>{
            portrait.replaceChildren();

            portrait.classList.remove(
              'lidya-knight-portrait'
            );

            const normalAvatar=asset(u.avatar_asset);
            const normalFrame=asset(u.frame_asset);

            if(normalAvatar){
              const image=document.createElement('img');
              image.src=normalAvatar;
              image.alt='';
              portrait.append(image);
            }else{
              portrait.textContent=u.avatar||'👤';
            }

            if(normalFrame){
              const image=document.createElement('img');
              image.className='eris-mini-frame';
              image.src=normalFrame;
              image.alt='';
              portrait.append(image);
            }
          }
        );

      portrait.onclick=()=>{closeProfile();document.getElementById('chat')?.classList.remove('show','eris-floating-dm');window.openUserProfile?.(u.id)};
      const level=Math.max(0,Math.min(40,Number(u.fan_level)||0));
      const fanButton=shade.querySelector('[data-fans]');
      fanButton.hidden=!!u.fans_hidden;
      fanButton.title='Hayran seviyesi '+level+' · listeyi aç';
      fanButton.setAttribute('aria-label',fanButton.title);
      if(level){const badge=document.createElement('img');badge.src='./fan-levels/LEVEL'+level+'.png';badge.alt='Hayran seviyesi '+level;badge.style.cssText='width:34px;height:34px;object-fit:contain';fanButton.replaceChildren(badge)}
      shade.querySelector('[data-followers]').textContent=count(u.followers_count);
      shade.querySelector('[data-following]').textContent=count(u.following_count);
      window.ErisChatVIP?.decorate?.(shade,u);
      if(!options.preview)window.ErisChatVIP?.watch?.(shade,u.id);
      if(options.preview){
        shade.classList.add('eris-mini-preview-shade');
        const card=shade.querySelector('.eris-mini-card');
        const note=document.createElement('p');note.className='eris-mini-preview-note';note.textContent='VIP '+u.vip_level+' profil penceresi önizlemesi';card.append(note);
        shade.querySelectorAll('[data-follow],[data-gift],[data-message],[data-block],[data-report],[data-fans]').forEach(b=>{b.disabled=true});
        portrait.onclick=null;idButton.disabled=true;
        return;
      }
      if(u.banned){
        shade.querySelector('[data-fans]').hidden=true;
        shade.querySelector('.eris-mini-actions').hidden=true;
        shade.querySelector('[data-block]').hidden=true;
        const notice=document.createElement('p');notice.className='eris-mini-error';notice.textContent=u.ban_notice||'Bu kullanıcı yasaklanmıştır.';
        shade.querySelector('.eris-mini-stats').after(notice);
        return;
      }
      shade.querySelector('[data-fans]').onclick=()=>{closeProfile();window.ErisPersonalFanRanking?.(u.id)};
      shade.querySelector('[data-report]').onclick=()=>report(u);
      const follow=shade.querySelector('[data-follow]'), gift=shade.querySelector('[data-gift]'), message=shade.querySelector('[data-message]'), block=shade.querySelector('[data-block]');
      let cameraInvite = null;
      let following=!!u.is_following;
      let blocked=!!u.you_blocked;
      let requested=!!u.follow_requested;
      const updateFollow=()=>{follow.textContent=u.is_self?'Kendi profilin':following?'Takibi bırak':requested?'İstek gönderildi':u.is_private?'Takip İsteği Gönder':'Takip et'};
      updateFollow();
      if(u.is_private&&!u.is_self&&!u.can_view_private){
        const notice=document.createElement('p');notice.className='eris-mini-private-notice';notice.textContent='🔒 Bu profil gizli';
        notice.style.cssText='margin:12px 0;padding:15px;border:1px solid var(--ui-gold,#cba96a);border-radius:13px;text-align:center;font-weight:800';
        shade.querySelector('.eris-mini-stats')?.after(notice);
      }
      const interaction=shade.querySelector('[data-interaction]');
      interaction.hidden=!!u.is_self||!window.ErisCurrentRoomId||![...document.querySelectorAll('#erisLiveSeats > .eris-seat')].some(s=>s.dataset.userId===String(u.id));
      interaction.onclick=()=>{closeProfile();window.ErisRoomEmojis?.openInteraction?.(u.id)};
      const cameraSession = initialCameraSession;

      const cameraAllowed = () => {
        const session = window.LidyaCameraLive?.current();
        if (!session || session !== cameraSession ||
            options.cameraRoomId !== session.roomId ||
            !session.surface.classList.contains('show') ||
            u.is_self || blocked || u.blocked_by_them)
          return false;

        const state = session.mount?.state();
        const slots = session.mount?.slots() || [];

        return state?.enabled === true &&
          state.mode === 'camera' &&
          state.canManage === true &&
          state.hasSlot === true &&
          slots.length < 6 &&
          !slots.some(s => s.user_id === String(u.id));
      };

      if (cameraAllowed()) {
        const invite = document.createElement('button');
        invite.type = 'button';
        invite.dataset.cameraInvite = '';
        cameraInvite = invite;
        invite.textContent = (
          window.LidyaI18n?.t('Kamera daveti gönder') ??
          'Kamera daveti gönder'
        ) + '  ▷';

        shade.querySelector('.eris-mini-actions').append(invite);

        invite.onclick = async () => {
          if (invite.disabled || !shade.isConnected ||
              !cameraAllowed()) return;

          invite.disabled = true;

          try {
            const ok = await cameraSession.mount.actions
              .invite(String(u.id));

            if (ok && shade.isConnected) {
              closeProfile();
              window.toast?.(
                window.LidyaI18n?.t('Kamera daveti gönderildi') ??
                'Kamera daveti gönderildi'
              );
            }
          } catch {
            if (shade.isConnected)
              error.textContent =
                window.LidyaI18n?.t('Kamera işlemi başarısız') ??
                'Kamera işlemi başarısız';
          } finally {
            invite.disabled = !cameraAllowed();
          }
        };
      }

      const syncBlock=()=>{block.textContent=blocked?'Engeli kaldır':'Engelle';gift.disabled=!!u.is_self||blocked||!!u.blocked_by_them;message.disabled=gift.disabled;interaction.disabled=gift.disabled;
        if(cameraInvite){
          cameraInvite.hidden=!cameraAllowed();
          cameraInvite.disabled=!cameraAllowed();
        }
      };
      follow.disabled=!!u.is_self;block.disabled=!!u.is_self;syncBlock();
      block.onclick=async()=>{block.disabled=true;error.textContent='';try{
        await api('/users/'+encodeURIComponent(u.id)+'/block',{method:blocked?'DELETE':'POST'});
        blocked=!blocked;syncBlock();
        window.dispatchEvent(new CustomEvent('erischat:user-block-changed',{detail:{userId:u.id,blocked}}));
      }catch(e){error.textContent=e.message||'Engel işlemi başarısız.'}finally{block.disabled=!!u.is_self}};
      follow.onclick=async()=>{follow.disabled=true;error.textContent='';try{
        const wasFollowing=following;
        const result=await api('/users/'+encodeURIComponent(u.id)+'/follow',{method:following||requested?'DELETE':'POST'});
        following=!!result.following;requested=!!result.requested;updateFollow();
        if(wasFollowing!==following){const followers=shade.querySelector('[data-followers]');followers.textContent=count(Number(String(followers.textContent).replace(/\D/g,''))+(following?1:-1))}
        window.ErisProfile?.refresh?.();
      }catch(e){error.textContent=e.message||'Takip işlemi başarısız.'}finally{follow.disabled=false}};
      const conversation=async withGift=>{error.textContent='';try{if(!window.ErisChatDM?.openFloating)throw new Error('Mesajlaşma hazır değil.');await window.ErisChatDM.openFloating(u.id,u.nickname||'Kullanıcı',withGift);closeProfile()}catch(e){error.textContent=e.message||'Konuşma açılamadı.'}};
      message.onclick=()=>conversation(false);gift.onclick=()=>conversation(true);
    }catch(e){if(shade.isConnected)error.textContent=e.message||'Profil yüklenemedi.'}
  }
  function preview(level){
    const n=Math.max(1,Math.min(12,Number(level)||1)),me=window.ErisAuth?.user||window.ErisChatCosmetics?.state?.user||{};
    return open(null,{preview:{...me,id:me.id||'preview',nickname:me.nickname||'Eris kullanıcısı',public_id:me.public_id||'0000000000',vip_level:n,vip_neon_hidden:false,vip_badge_hidden:false,followers_count:me.followers_count||0,following_count:me.following_count||0,received_gift_lidya:me.received_gift_lidya||0}});
  }
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.eris-mini-profile-shade')){e.stopPropagation();closeProfile()}});
  window.ErisFloatingProfile={open,close:closeProfile,report,preview};
})();

