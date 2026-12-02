(() => {
  'use strict';
  const mounted=new Map();
  window.addEventListener('lidyachat:screen-awake',()=>{for(const [root,entry] of mounted){if(!root.isConnected||!entry.valid()){mounted.delete(root);continue}entry.syncAwake?.()}});
  const confirmations=new Set();
  for(const event of ['erischat:auth','erischat:auth-state','erischat:auth-ready','erischat:auth-state-changed'])window.addEventListener(event,()=>{
    for(const close of confirmations)close();
    for(const [root,entry] of mounted){if(entry.account!==token()){if(root.contains(entry.marker))root.replaceChildren();mounted.delete(root)}else if(!root.isConnected||!entry.valid())mounted.delete(root)}
  });
  function beginView(root,valid){
    const account=token(),marker=document.createElement('span');marker.hidden=true;root.replaceChildren(marker);
    const active=()=>root.isConnected&&valid()&&account===token()&&root.contains(marker);
    mounted.set(root,{account,valid:active,marker});return active;
  }
  const token=()=>window.ErisPlatform?.getAccessToken?.()||'';
  const api=(p,o)=>window.ErisPlatform.api(p,o);
  const style=document.createElement('style');style.textContent=`.eps{min-width:0;color:var(--ui-ink)}.eps .eps-intro{color:var(--ui-gold);font-size:14px;line-height:1.6;margin:0 0 20px}.eps .eps-card{padding:18px;margin:14px 0;border:1px solid var(--ui-line);border-radius:20px;background:linear-gradient(140deg,var(--ui-raised),var(--ui-raised))}.eps h3{margin:0 0 8px;font-size:16px}.eps small,.eps p{color:var(--ui-gold);font-size:13px;line-height:1.6;overflow-wrap:anywhere}.eps .eps-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.eps button.eps-button{width:auto!important;height:auto!important;min-height:44px;max-width:100%;border:1px solid var(--ui-line)!important;border-radius:13px!important;padding:11px 16px!important;background:var(--ui-button);color:var(--ui-ink);font:inherit;font-size:14px!important;white-space:normal!important;cursor:pointer}.eps button:disabled{opacity:.5;cursor:wait}.eps button:focus-visible,.eps select:focus-visible{outline:2px solid var(--ui-line);outline-offset:3px}.eps select{width:100%;box-sizing:border-box;min-height:48px;padding:12px;border:1px solid var(--ui-line);border-radius:14px;background:var(--ui-panel);color:var(--ui-ink);font:inherit;font-size:14px}.eps .eps-row{display:flex;align-items:center;justify-content:space-between;gap:12px}.eps .eps-row>div{min-width:0;flex:1}.eps .eps-danger{border-color:var(--ui-danger);color:#ffbdc8;background:var(--ui-danger-bg)}.eps .eps-status{min-height:24px;color:var(--ui-gold);font-size:13px;line-height:1.6}.eps .eps-visitor{padding:15px;margin:10px 0;border:1px solid var(--ui-line);border-radius:17px;background:var(--ui-panel)}.eph-overlay .eph-dialog-content [data-erischat-profile-controls]{display:none!important}.eps-confirm-overlay{position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(16,11,8,.70);box-sizing:border-box}.eps-confirm-dialog{box-sizing:border-box;width:min(100%,420px);max-height:calc(100dvh - 40px);overflow:auto;padding:28px 22px 22px;border:2px solid var(--ui-line,#bb9652);border-radius:24px;background:var(--ui-raised,#f5edda);color:var(--ui-ink,#39281b);box-shadow:0 24px 70px rgba(0,0,0,.4),inset 0 0 0 2px rgba(194,153,78,.15);text-align:center}.eps-confirm-dialog h2{font:700 26px/1.2 Georgia,serif;margin:0 0 18px;color:var(--ui-ink,#39281b)}.eps-confirm-dialog p{font-size:16px;line-height:1.65;margin:0 0 26px;color:var(--ui-ink,#39281b)}.eps-confirm-actions{display:flex;gap:12px;justify-content:center;flex-wrap:wrap}.eps-confirm-actions button{min-height:48px;flex:1 1 130px;padding:10px 15px;border-radius:15px;border:1px solid var(--ui-line,#b58b49);font:600 15px/1.25 inherit;cursor:pointer;color:var(--ui-ink,#39281b);background:var(--ui-button,#ead9b6);box-shadow:inset 0 1px rgba(255,255,255,.25)}.eps-confirm-actions .eps-confirm-accept{background:linear-gradient(140deg,#e9c983,#b68a3d);color:#30200f;border-color:#9b732e}.eps-confirm-actions button:focus-visible{outline:3px solid #d3aa5b;outline-offset:3px}`;document.head.append(style);
  // Lidya theme-aware confirmation, avoids native WebView origin header.
  function lidyaConfirm(message,active){
    return new Promise(resolve=>{
      const overlay=document.createElement('div');overlay.className='eps-confirm-overlay';
      overlay.setAttribute('role','presentation');
      const dialog=document.createElement('section');dialog.className='eps-confirm-dialog';
      dialog.setAttribute('role','alertdialog');dialog.setAttribute('aria-modal','true');
      const title=document.createElement('h2');localText(title,'Hesap Silme Onayı');
      const desc=document.createElement('p');localText(desc,message);dialog.setAttribute('data-l10n-aria-label','Hesap Silme Onayı');dialog.setAttribute('aria-label',tr('Hesap Silme Onayı'));
      const actions=document.createElement('div');actions.className='eps-confirm-actions';
      const cancel=document.createElement('button');cancel.type='button';localText(cancel,'İptal');cancel.className='eps-confirm-cancel';
      const accept=document.createElement('button');accept.type='button';localText(accept,'Hesabımı Sil');accept.className='eps-confirm-accept';
      let finished=false;const previous=document.activeElement;const invalidate=()=>{if(!active())close(false)};confirmations.add(invalidate);
      function close(value){if(finished)return;finished=true;confirmations.delete(invalidate);document.removeEventListener('keydown',onKey,true);overlay.remove();if(previous?.isConnected)previous.focus();resolve(value)}
      function onKey(event){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();close(false)}else if(event.key==='Tab'){const focus= document.activeElement;if(event.shiftKey&&focus===cancel){event.preventDefault();accept.focus()}else if(!event.shiftKey&&focus===accept){event.preventDefault();cancel.focus()}}}
      cancel.addEventListener('click',()=>close(false));accept.addEventListener('click',()=>close(active()));
      overlay.addEventListener('click',event=>{if(event.target===overlay)close(false)});
      actions.append(cancel,accept);dialog.append(title,desc,actions);overlay.append(dialog);document.body.append(overlay);
      document.addEventListener('keydown',onKey,true);cancel.focus();
    });
  }
  function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
  const tr=key=>window.LidyaI18n?.t(key)??key;

  function localText(node,key){
    if(window.LidyaI18n)window.LidyaI18n.setText(node,key);
    else node.textContent=key;
    return node;
  }

  function ui(tag,cls,key){
    return localText(el(tag,cls),key);
  }

  function button(text,fn){const b=ui('button','eps-button',text);b.type='button';b.onclick=fn;return b}
  async function render(root,valid=()=>true){
    const active=beginView(root,valid);let busy=false,privacy=null,restriction=null;
    root.classList.add('eps');root.append(ui('p','eps-intro','Bildirimlerini, mesaj tercihlerini ve hesabını tek yerden yönet.'));
    const status=el('p','eps-status');status.setAttribute('role','status');
    function card(title,description){const c=el('section','eps-card');c.append(ui('h3','',title),ui('p','',description));root.append(c);return c}
    const notification=card('Uygulama bildirimleri','Uygulama içindeki bildirim listesini ve yeni bildirim kartlarını açıp kapat.');
    const noticeState=ui('small','', 'Yükleniyor…'),toggle=button('Yükleniyor…',async()=>{if(!privacy)return;await save(async()=>{const next=!privacy.hide_notifications;const result=await api('/me/privacy',{method:'PATCH',body:JSON.stringify({hide_notifications:next})});if(!active())return;privacy=result;window.ErisNotifications?.apply?.(privacy);privacy=await api('/me/privacy');if(active()){if(privacy.hide_notifications!==next)throw Error('Bildirim ayarı doğrulanamadı.');window.ErisNotifications?.apply?.(privacy);window.dispatchEvent(new CustomEvent('erischat:privacy',{detail:privacy}))}})});toggle.setAttribute('role','switch');toggle.setAttribute('data-l10n-aria-label','Uygulama bildirimleri');toggle.setAttribute('aria-label',tr('Uygulama bildirimleri'));toggle.setAttribute('aria-checked','false');toggle.disabled=true;const noticeRow=el('div','eps-row');noticeRow.append(noticeState,toggle);notification.append(noticeRow);
    const message=card('Mesajları kısıtla','Açıkken sana ilk kez yazacak kişi seçtiğin hediyeyi göndermeden mesaj gönderemez.');const lockState=el('p'),label=ui('label','', 'Gerekli hediye');label.htmlFor='epsGiftChoice';const choice=el('select');choice.id='epsGiftChoice';choice.setAttribute('data-l10n-aria-label','Gerekli hediye');choice.setAttribute('aria-label',tr('Gerekli hediye'));choice.disabled=true;const lockToggle=button('Yükleniyor…',()=>{if(restriction)save(async()=>{await writeRestriction(!restriction.enabled,choice.value)})});const lockSave=button('Hediye seçimini kaydet',()=>{if(restriction)save(async()=>{await writeRestriction(restriction.enabled,choice.value)})});lockToggle.disabled=lockSave.disabled=true;const actions=el('div','eps-actions');actions.append(lockToggle,lockSave);message.append(lockState,label,choice,actions);
    const shortcuts=card('Profil ve görünürlük','Kullanıcı adı değişikliği Bilgilerim bölümünde 150 Lidya ile yapılır. Diğer profil tercihlerini ilgili bölümden yönetebilirsin.');const links=el('div','eps-actions');for(const [key,name] of [['info','Bilgilerim'],['privacy','Gizlilik'],['rooms','Odalarım']])links.append(button(name,()=>{if(active())window.ErisProfileHub?.show(key)}));links.append(button('Profilime bakanlar',()=>{if(active())visitors(root,valid)}));shortcuts.append(links);
    const screen=card('Ekranı açık tut','Site veya uygulama açıkken ekranın otomatik kapanmasını önle. Arka planda normal ekran süresi kullanılır.');
    const awakeStatus=el('small');const awakeButton=button('',async()=>{if(!active())return;const wake=window.LidyaScreenAwake;if(wake)await wake.setEnabled(!wake.state().enabled);syncAwake()});awakeButton.setAttribute('role','switch');awakeButton.setAttribute('data-l10n-aria-label','Ekranı açık tut');awakeButton.setAttribute('aria-label',tr('Ekranı açık tut'));
    function syncAwake(){if(!active())return;const state=window.LidyaScreenAwake?.state();awakeButton.disabled=!state?.supported;awakeButton.setAttribute('aria-checked',String(!!state?.enabled));localText(awakeButton,state?.enabled?'Açık · Kapat':'Kapalı · Aç');localText(awakeStatus,state?.supported?(state.enabled?'Ekranın açık tutulması etkin.':'Cihazın normal ekran süresi kullanılır.'):'Bu cihaz bu özelliği desteklemiyor.');}
    screen.append(awakeStatus,awakeButton);mounted.get(root).syncAwake=syncAwake;syncAwake();
    if(typeof window.ErisChatAndroid
        ?.showLidyaAdPrivacyOptions==='function'){

      const adPrivacy=card(
        'Reklam gizlilik tercihleri',
        'Google reklam izinlerini ve gizlilik tercihlerini yönet.'
      );

      adPrivacy.append(button(
        'Reklam tercihlerini yönet',
        ()=>{
          if(active())
            window.ErisChatAndroid
              .showLidyaAdPrivacyOptions();
        }
      ));
    }

    const security=card('Hesap güvenliği','Açık oturumlarını kontrol et. Tanımadığın oturumları veya bu cihaz dışındaki tüm oturumları kapat.');security.append(button('Açık oturumları yönet',()=>{if(active())sessions(root,valid)}));
    const deletion=card('Hesabımı Sil','Geri alınamaz. Doğrulanmış e-postana gelen kodla onaylanır.');
    const deletionActions=el('div','eps-actions');
    // ERISCHAT_ACCOUNT_OTP_FIX_V1
    const deleteButton=button('Hesabımı Sil',()=>{
      if(!active())return;
      status.textContent='';
      deletionActions.replaceChildren();
      let sending=false,confirming=false;const deletionActive=()=>active()&&deletionActions.contains(code);
      const info=ui('p','','Hesap silme için doğrulanmış e-posta adresine 6 haneli kod gönderilir.');
      const code=el('input');code.type='text';code.inputMode='numeric';code.maxLength=6;
      code.autocomplete='one-time-code';code.setAttribute(
'data-l10n-placeholder','6 haneli doğrulama kodu');
code.placeholder=tr('6 haneli doğrulama kodu');
      code.setAttribute('data-l10n-aria-label','Hesap silme doğrulama kodu');code.setAttribute('aria-label',tr('Hesap silme doğrulama kodu'));
      code.style.cssText='min-height:48px;width:100%;max-width:100%;padding:12px;border-radius:12px;border:1px solid var(--ui-line);background:var(--ui-panel);color:var(--ui-ink)';
      const feedback=ui('p','eps-status','Kod göndermek için butona bas.');feedback.setAttribute('role','status');
      const send=button('E-postama kod gönder',async()=>{
        if(!deletionActive()||sending||confirming)return;
        sending=true;send.disabled=true;feedback.textContent=tr('Kod gönderiliyor…');status.textContent='';
        try{
          const result=await api('/me/account-deletion/request',{method:'POST'});
          if(!active())return;
          if(result?.accepted!==true)throw Error('E-posta servisi gönderimi doğrulamadı.');
          feedback.textContent=tr('Kod gönderme isteği kabul edildi. Gelen kutunu ve spam klasörünü kontrol et.');
          confirm.disabled=false;code.focus();
        }catch(e){
          if(!active())return;
          feedback.textContent='Kod gönderilemedi: '+(e?.message||'Bilinmeyen hata')+'. E-posta doğrulamanı ve gönderim servisini kontrol et.';
          confirm.disabled=true;
        }finally{sending=false;if(deletionActive())send.disabled=false}
      });
      const confirm=button('Kodu doğrula ve hesabımı kalıcı sil',async()=>{
        if(!deletionActive()||confirming||sending)return;
        if(!/^[0-9]{6}$/.test(code.value.trim())){feedback.textContent=tr('6 haneli kod gir.');return}
        confirming=true;
        const agreed=await lidyaConfirm('Hesabın kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam edilsin mi?',deletionActive);
        if(!agreed||!deletionActive()){confirming=false;return;}
        confirm.disabled=true;feedback.textContent=tr('Kod doğrulanıyor…');
        try{
          const result=await api('/me/account-deletion/confirm',{method:'POST',body:JSON.stringify({code:code.value.trim()})});
          if(!deletionActive())return;
          if(result?.deleted!==true)throw Error('Sunucu silme işlemini doğrulamadı.');
          await window.ErisAuth.logout();window.location.reload();
        }catch(e){if(active()){feedback.textContent=(window.LidyaI18n?.displayError?.(e?.message,'Kod doğrulanamadı veya silme işlemi başarısız.')??(e?.message||'Kod doğrulanamadı veya silme işlemi başarısız.'));confirm.disabled=false}}finally{confirming=false}
      });confirm.disabled=true;confirm.classList.add('eps-danger');
      deletionActions.append(info,code,feedback,send,confirm,button('İptal',()=>{if(deletionActive()&&!sending&&!confirming){status.textContent='';deletionActions.replaceChildren(deleteButton)}}));
    });deleteButton.classList.add('eps-danger');deletionActions.append(deleteButton);deletion.append(deletionActions);
    const session=card('Oturum','Bu cihazdaki hesabından çıkış yap.');const sessionActions=el('div','eps-actions');const logout=button('Oturumu kapat',()=>{if(!active())return;sessionActions.replaceChildren();const cancel=button('Vazgeç',()=>sessionActions.replaceChildren(logout));const yes=button('Evet, çıkış yap',async()=>{if(!active()||busy)return;busy=true;yes.disabled=cancel.disabled=true;try{await window.ErisAuth.logout();if(active())status.textContent=(globalThis.window?.LidyaI18n?.t?.("Oturum kapatıldı.")??"Oturum kapatıldı.")}catch(e){if(active()){status.textContent=e.message||'Çıkış yapılamadı.';yes.disabled=cancel.disabled=false}}finally{busy=false}});yes.classList.add('eps-danger');sessionActions.append(yes,cancel)});logout.classList.add('eps-danger');deletion,sessionActions.append(logout);session.append(sessionActions);const reload=button('Ayarları yenile',load);root.append(status,reload);
    function sync(){if(!active())return;toggle.disabled=busy||!privacy;localText(toggle,privacy?(privacy.hide_notifications?'Bildirimleri Aç':'Bildirimleri Kapat'):'Yükleniyor…');toggle.setAttribute('aria-checked',String(!!privacy&&!privacy.hide_notifications));localText(noticeState,privacy?(privacy.hide_notifications?'Bildirimler kapalı.':'Bildirimler açık.'):'Ayar yüklenemedi.');choice.disabled=busy||!restriction;lockToggle.disabled=lockSave.disabled=busy||!restriction;reload.disabled=busy;localText(lockToggle,restriction?.enabled?'Kısıtlamayı kapat':'Kısıtlamayı aç');localText(lockState,restriction?(restriction.enabled?'Açık · İlk mesaj için hediye gerekli.':'Kapalı · İlk mesaj için hediye gerekli değil.'):'Mesaj ayarı yüklenemedi.');if(restriction&&!busy)choice.value=restriction.gift_key}
    async function writeRestriction(enabled,gift_key){await window.ErisPlatform.setMessageRestriction({enabled,gift_key});if(!active())return;restriction=await window.ErisPlatform.getMessageRestriction();if(active()&&(restriction.enabled!==enabled||restriction.gift_key!==gift_key))throw Error('Mesaj ayarı doğrulanamadı.')}
    async function save(fn){if(busy||!active())return;busy=true;sync();status.textContent=tr('Kaydediliyor…');try{await fn();if(active())status.textContent='Ayar kaydedildi.'}catch(e){if(active())status.textContent=(window.LidyaI18n?.displayError?.(e.message,'Ayar kaydedilemedi. Yenile ve tekrar dene.')??(e.message||'Ayar kaydedilemedi. Yenile ve tekrar dene.'))}finally{busy=false;sync()}}
    async function load(){if(busy||!active())return;busy=true;sync();status.textContent=tr('Ayarlar yükleniyor…');try{const results=await Promise.allSettled([api('/me/privacy'),window.ErisPlatform.getMessageRestriction(),window.ErisPlatform.messageGifts()]);if(!active())return;privacy=results[0].status==='fulfilled'?results[0].value:null;restriction=results[1].status==='fulfilled'?results[1].value:null;choice.replaceChildren();if(results[2].status==='fulfilled'){for(const gift of results[2].value){const option=el('option','',gift.gift_key+' · '+Number(gift.unit_price||0).toLocaleString('tr-TR')+' Lidya');option.value=gift.gift_key;choice.append(option)}}else restriction=null;if(restriction&&!Array.from(choice.options).some(x=>x.value===restriction.gift_key))restriction=null;if(privacy)window.ErisNotifications?.apply?.(privacy);status.textContent=results.every(r=>r.status==='fulfilled')?'Ayarların hesabına kaydedilir.':'Bazı ayarlar yüklenemedi. Yenile ve tekrar dene.'}finally{busy=false;sync()}}
    await load();
  }

  function paint(node,key,args=[]){
    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,args);
    }else{
      node.textContent=key.replace(
        /[{]([0-9]+)[}]/g,(_,i)=>{
          const v=args[Number(i)];
          return String((typeof v==='function'?v():v)??'');
        }
      );
    }
    return node;
  }

  function raw(node,value){
    if(window.LidyaI18n?.rawText)
      window.LidyaI18n.rawText(node,value);
    else node.textContent=value;
  }

  function localDate(value){
    const date=new Date(value);
    if(Number.isNaN(date.getTime()))return '';
    return date.toLocaleString(
      window.LidyaI18n?.language()==='az'
        ?'az-AZ':'tr-TR'
    );
  }

  async function sessions(root,valid){
    const active=beginView(root,valid);root.append(button('← Ayarlar',()=>{if(active())window.ErisProfileHub?.show('settings')}),ui('h3','','Hesap güvenliği'),ui('p','','Kapatılan oturumlar yeniden giriş yapmadan kullanılamaz. Canlı bağlantıların kapanması en fazla 30 saniye sürebilir.'));
    const list=el('div'),status=el('p','eps-status');status.setAttribute('role','status');const refresh=button('Yenile',()=>{if(!working)load()});root.append(refresh,list,status);let working=false,loading=false;
    function confirmAction(label,run){const box=el('div','eps-actions');const ask=button(label,()=>{if(!active()||working||loading)return;const cancel=button('Vazgeç',()=>box.replaceChildren(ask));const yes=button('Evet, kapat',async()=>{if(!active()||working||loading)return;working=true;yes.disabled=cancel.disabled=true;try{await run();if(active())await load()}catch(error){if(active())(error.message?raw(status,error.message):paint(status,'Oturum kapatılamadı.'))}finally{working=false;if(active())box.replaceChildren(ask)}});box.replaceChildren(yes,cancel)});box.append(ask);return box}
    async function load(){if(!active()||loading)return;loading=true;refresh.disabled=true;paint(status,'Oturumlar yükleniyor…');try{const result=await api('/me/security/sessions');if(!active())return;list.replaceChildren();let index=0;for(const row of result.items){const card=el('article','eps-card');card.append((row.current
      ?ui('b','','Bu oturum')
      :paint(el('b'), 'Diğer oturum {0}',[++index])),paint(el('p'),'Geçerlilik sonu: {0}',[()=>localDate(row.expires_at)]));if(!row.current)card.append(confirmAction('Bu oturumu kapat',()=>api('/me/security/sessions/'+encodeURIComponent(row.id),{method:'DELETE'})));list.append(card)}if(result.has_more)list.append(ui('p','','Daha fazla oturum var. Diğer tüm oturumları kapat seçeneği hepsini kapsar.'));list.append(confirmAction('Diğer tüm oturumları kapat',()=>api('/me/security/sessions/others',{method:'DELETE'})));paint(status,'Bu cihazdaki mevcut oturumun korunur.')}catch(error){if(active())paint(status,'{0} Yenile düğmesiyle tekrar dene.',[()=>error.message||tr('Oturumlar yüklenemedi.')])}finally{loading=false;if(active())refresh.disabled=false}}
    await load();
  }
  async function visitors(root,valid){const active=beginView(root,valid);root.append(button('← Ayarlar',()=>{if(active())window.ErisProfileHub?.show('settings')}),ui('h3','','Profilime bakanlar'));const list=el('div');list.setAttribute('aria-live','polite');root.append(list);let loading=false;async function load(){if(!active()||loading)return;loading=true;list.replaceChildren(ui('p','','Yükleniyor…'));try{const rows=await api('/me/profile-visitors');if(!active())return;list.replaceChildren();if(!rows.length)list.append(ui('p','','Henüz profilini ziyaret eden yok.'));for(const row of rows){const card=el('article','eps-visitor');const name=el('b','',row.nickname||'Kullanıcı');window.ErisRoleBadges?.bind?.(name,row);const date=new Date(row.visited_at);card.append(name,paint(el('p'),'{0}',[()=>localDate(row.visited_at)]),button('Profili aç',()=>{if(active())window.openUserProfile?.(row.user_id)}));list.append(card)}}catch(e){if(active()){list.replaceChildren(e.message
      ?el('p','',e.message)
      :ui('p','','Ziyaretçiler yüklenemedi.'));list.append(button('Tekrar dene',load))}}finally{loading=false}}await load()}
  window.ErisSettings={render};
})();
