(()=>{
  'use strict';

  const STORAGE='lidya_language_v1';

  const AZ=Object.freeze({
    "Oda Aç":"Otaq aç",
    "Odam":"Otağım",
    "Yeni sesli oda aç":"Yeni səsli otaq aç",
    "Odamı aç":"Otağımı aç",
    "Kalan süre":"Qalan vaxt",
    "Paketleri incele · Önizleme":"Paketlərə bax · Ön baxış",
    "Oda veya kullanıcı ara":"Otaq və ya istifadəçi axtar",
    "Çarklar · Kalıcı ödülleri keşfet":"Çarxlar · Daimi mükafatları kəşf et",
    "Yakınındaki kullanıcılarla sesli sohbet et":"Yaxınlıqdakı istifadəçilərlə səsli söhbət et",
    "Yakınındaki kullanıcılarla görüntülü sohbet et":"Yaxınlıqdakı istifadəçilərlə video söhbət et",
    'Dil':'Dil',
    'Uygulama dili':'Tətbiqin dili',
    'Otomatik':'Avtomatik',
    'Ana menü':'Əsas menyu',
    'Ana sayfa':'Ana səhifə',
    'Mesaj':'Mesaj',
    'Mesajlar':'Mesajlar',
    'Keşfet':'Kəşf et',
    'Oyun':'Oyunlar',
    'Profil':'Profil',
    'Profilim':'Profilim',
    'Sosyal alan':'Sosial bölmə',
    'Gerçek konuşmalar':'Həqiqi söhbətlər',
    'Odalar ve kullanıcılar':'Otaqlar və istifadəçilər',
    'Avatar, çerçeve ve sosyal':'Avatar, çərçivə və sosial',
    'Lidya mağazası':'Lidya mağazası',
    'Avatar ve çerçeveler':'Avatar və çərçivələr',
    'VIP merkezi':'VIP mərkəzi',
    'Gizlilik':'Məxfilik',
    'Görünürlük ayarları':'Görünmə parametrləri',
    'Çarklar':'Çarxlar',
    'Kalıcı ödülleri keşfet':'Daimi mükafatları kəşf et',
    'Anonim işlemler':'Anonim əməliyyatlar',
    'Anonim Sesli Arama':'Anonim səsli zəng',
    'Anonim Görüntülü Arama':'Anonim videozəng',
    'Ortak sesli eşleşme havuzu':'Ümumi səsli uyğunlaşma hovuzu',
    'Ortak görüntülü eşleşme havuzu':'Ümumi görüntülü uyğunlaşma hovuzu',
    'Konuma göre eşleşme':'Məkana görə uyğunlaşma',
    'Konuma Göre Sesli':'Məkana görə səsli',
    'Konuma Göre Görüntülü':'Məkana görə görüntülü',
    'Topluluk ve destek':'İcma və dəstək',
    'Aile':'Ailə',
    'Aile ve bağış sistemi':'Ailə və ianə sistemi',
    'Güvenlik':'Təhlükəsizlik',
    'Şikayet ve güvenlik':'Şikayət və təhlükəsizlik',
    'Destek taleplerim':'Dəstək müraciətlərim',
    'Talep aç ve ekiple yanıtlaş':'Müraciət yarat və komanda ilə əlaqə saxla',
    'Hoş Geldin Paketleri':'Xoş Gəldin Paketləri',
    'Hoş Geldin Ödemelerim':'Xoş Gəldin ödənişlərim',
    'Ödeme ve teslimat takibi':'Ödəniş və çatdırılma izləmə',
    'Yeni üyeliğine özel':'Yeni üzvlüyünə özəl',
    'Görünüm':'Görünüş',
    'Açık tema':'Açıq mövzu',
    'Koyu tema':'Tünd mövzu',
    'Takipçi':'İzləyici',
    'Takip':'İzləmə',
    'Alınan hediye':'Alınan hədiyyə',
    'Arama':'Axtarış',
    'Ara':'Axtar',
    'Kişiler':'Şəxslər',
    'Odalar':'Otaqlar',
    'Daha fazla göster':'Daha çox göstər',
    'Hoş geldin':'Xoş gəlmisən',
    'Hesabına giriş yap veya yeni hesabını oluştur.':'Hesabına daxil ol və ya yeni hesab yarat.',
    'Hesabı doğrula':'Hesabı təsdiqlə',
    'Google ile devam et':'Google ilə davam et',
    'veya e-posta ile':'və ya e-poçt ilə',
    'Giriş yap':'Daxil ol',
    'Hesap oluştur':'Hesab yarat',
    'E-posta adresi':'E-poçt ünvanı',
    'E-posta kodu gönder':'E-poçt kodunu göndər',
    'Kod yeniden gönder':'Kodu yenidən göndər',
    '6 haneli kod':'6 rəqəmli kod',
    'Doğrula':'Təsdiqlə',
    'E-posta doğrulama kodu':'E-poçt təsdiq kodu',
    'Doğrulama kodu yalnızca bu e-posta adresine gönderilir.':'Təsdiq kodu yalnız bu e-poçt ünvanına göndərilir.',
    'İnceleme hesabıyla giriş':'Yoxlama hesabı ilə daxil ol',
    'İnceleme kullanıcı adı':'Yoxlama istifadəçi adı',
    'İnceleme parolası':'Yoxlama şifrəsi',
    'İsim veya ID ile ara…':'Ad və ya ID ilə axtar…',
    'İsim veya ID ile ara':'Ad və ya ID ilə axtar'
  });

  const valid=v=>['auto','tr','az'].includes(v);

  let preference='auto';

  try{
    const saved=localStorage.getItem(STORAGE);
    if(valid(saved))preference=saved;
  }catch(_){}

  const detected=()=>{
    const locale=String(navigator.language||'tr')
      .toLowerCase().split(/[-_]/)[0];
    return locale==='az'?'az':'tr';
  };

  const language=()=>preference==='auto'
    ?detected():preference;

  const t=key=>language()==='az'
    &&Object.prototype.hasOwnProperty.call(AZ,key)
    ?AZ[key]:key;

  function render(el){
    if(el.hasAttribute('data-l10n')
       &&el.children.length===0){
      el.textContent=t(el.dataset.l10n);
    }

    for(const name of ['placeholder','aria-label','title']){
      const key=el.getAttribute('data-l10n-'+name);
      if(key!==null)el.setAttribute(name,t(key));
    }

    if(el.matches('[data-lidya-language]')){
      el.value=preference;
    }
  }

  const selector=[
    '[data-l10n]',
    '[data-l10n-placeholder]',
    '[data-l10n-aria-label]',
    '[data-l10n-title]',
    '[data-lidya-language]'
  ].join(',');

  function apply(root=document){
    if(root.nodeType===1&&root.matches(selector)){
      render(root);
    }
    root.querySelectorAll?.(selector).forEach(render);
  }

  function setLanguage(next){
    if(!valid(next))return false;
    preference=next;

    try{
      localStorage.setItem(STORAGE,next);
    }catch(_){}

    document.documentElement.lang=language();
    apply();

    window.dispatchEvent(new CustomEvent(
      'lidyachat:language-change',
      {detail:{language:language(),preference}}
    ));

    return true;
  }

  function setText(element,key){
    if(!element)return;
    element.setAttribute('data-l10n',key);
    render(element);
  }

  document.documentElement.lang=language();

  document.addEventListener('change',event=>{
    if(event.target.matches?.('[data-lidya-language]')){
      setLanguage(event.target.value);
    }
  });

  function start(){
    apply();

    new MutationObserver(records=>{
      for(const record of records){
        for(const added of record.addedNodes){
          if(added.nodeType===1)apply(added);
        }
      }
    }).observe(document.body,{
      childList:true,subtree:true
    });
  }

  window.addEventListener('languagechange',()=>{
    if(preference==='auto'){
      document.documentElement.lang=language();
      apply();
    }
  });

  window.LidyaI18n=Object.freeze({
    t,apply,language,setLanguage,setText,
    preference:()=>preference
  });

  if(document.readyState==='loading'){
    document.addEventListener(
      'DOMContentLoaded',start,{once:true}
    );
  }else start();

})();
