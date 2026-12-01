(()=>{
  'use strict';

  const STORAGE='lidya_language_v1';

  const AZ=Object.freeze({
    "Ad":"Ad",
    "Soyad":"Soyad",
    "Hakkımda":"Haqqımda",
    "İsteğe bağlı":"İstəyə bağlı",
    "PROFİL BİLGİLERİN":"PROFİL MƏLUMATLARIN",
    "Profil bilgileri yükleniyor…":"Profil məlumatları yüklənir…",
    "ID’yi kopyala":"ID-ni kopyala",
    "Kendinden bahset…":"Özündən bəhs et…",
    "Biyografi önizlemesi":"Bioqrafiyanın ön baxışı",
    "Biyografin burada görünecek.":"Bioqrafiyan burada görünəcək.",
    "Değişiklikleri kaydet":"Dəyişiklikləri yadda saxla",
    "Değişiklikleri geri al":"Dəyişiklikləri geri qaytar",
    "Değişiklikler geri alındı.":"Dəyişikliklər geri qaytarıldı.",
    "Kullanıcı ID · {0}":"İstifadəçi ID · {0}",
    "{0} yaş":"{0} yaş",
    "Yaş bilgisi eklenmemiş":"Yaş məlumatı əlavə edilməyib",
    "Kullanıcı ID kopyalandı.":"İstifadəçi ID-si kopyalandı.",
    "ID’yi seçerek kopyalayabilirsin: {0}":"ID-ni seçərək kopyalaya bilərsən: {0}",
    "Yeniden dene":"Yenidən cəhd et",
    "Güncel bilgilerle karşılaştır":"Cari məlumatlarla müqayisə et",
    "Her alan için hangi değeri kullanacağını seç. Bu adım kaydetmez.":"Hər sahə üçün hansı dəyərdən istifadə edəcəyini seç. Bu addım məlumatları yadda saxlamır.",
    "Seçimleri forma aktar":"Seçimləri formaya köçür",
    "Sunucudakini kullan":"Serverdəki məlumatı istifadə et",
    "Yazdığımı koru":"Yazdığımı saxla",
    "Sunucu: {0}":"Server: {0}",
    "Taslak: {0}":"Qaralama: {0}",
    "Boş":"Boş",
    "Seçimler forma aktarıldı. Kaydetmeden önce kontrol et.":"Seçimlər formaya köçürüldü. Yadda saxlamadan əvvəl yoxla.",
    "Profil bilgilerin kaydedildi.":"Profil məlumatların yadda saxlanıldı.",
    "Yönetim profili bu ekrandan düzenlenemez.":"İdarəetmə profili bu ekrandan redaktə edilə bilməz.",
    "Kullanıcı adını değiştir":"İstifadəçi adını dəyiş",
    "Kullanıcı adı değişikliği":"İstifadəçi adının dəyişdirilməsi",
    "Ad, soyad ve biyografi kaydı ücretsizdir.":"Ad, soyad və bioqrafiyanın yadda saxlanması pulsuzdur.",
    "Yeni kullanıcı adı":"Yeni istifadəçi adı",
    "Değişiklik için 150 Lidya ödemeyi onaylıyorum.":"Dəyişiklik üçün 150 Lidya ödəməyi təsdiqləyirəm.",
    "Kullanıcı adını değiştir · 150 Lidya":"İstifadəçi adını dəyiş · 150 Lidya",
    "Kullanıcı adı değiştiriliyor…":"İstifadəçi adı dəyişdirilir…",
    "Kullanıcı adın güncellendi. Güncel bakiyen: {0} Lidya.":"İstifadəçi adın yeniləndi. Cari balansın: {0} Lidya.",
    "Kaydedilmemiş profil değişikliklerin var. Kaydetmeden çıkılsın mı?":"Yadda saxlanılmamış profil dəyişikliklərin var. Yadda saxlamadan çıxılsın?",
    "PAYLAŞIM YÖNETİMİ":"PAYLAŞIMLARIN İDARƏ EDİLMƏSİ",
    "＋ Yeni gönderi":"＋ Yeni paylaşım",
    "Gönderilerimde ara":"Paylaşımlarımda axtar",
    "Görünürlük":"Görünürlük",
    "Tüm gönderilerim":"Bütün paylaşımlarım",
    "Herkese açık":"Hamıya açıq",
    "Takipçilere açık":"İzləyicilərə açıq",
    "Profilden gizli":"Profildə gizli",
    "Medya türü":"Media növü",
    "Tüm türler":"Bütün növlər",
    "Yazı":"Mətn",
    "Fotoğraf":"Fotoşəkil",
    "Video":"Video",
    "Gönderi sırası":"Paylaşım sırası",
    "En yeni":"Ən yeni",
    "En eski":"Ən köhnə",
    "Ara / yenile":"Axtar / yenilə",
    "Yüklenenlerden seç":"Yüklənənlərdən seç",
    "Seçimi temizle":"Seçimi təmizlə",
    "Toplu işlem":"Kütləvi əməliyyat",
    "Profilden gizle":"Profildən gizlət",
    "Gizlemeyi kaldır":"Gizlətməni ləğv et",
    "Herkese açık yap":"Hamıya açıq et",
    "Takipçilere açık yap":"İzləyicilərə açıq et",
    "Kalıcı sil":"Həmişəlik sil",
    "İşlemi gözden geçir":"Əməliyyatı nəzərdən keçir",
    "Daha fazla gönderi":"Daha çox paylaşım",
    "{0} / 20 seçili":"{0} / 20 seçilib",
    "{0} gönderi · {1} görünür · {2} gizli":"{0} paylaşım · {1} görünən · {2} gizli",
    "Gönderi #{0} seç":"#{0} paylaşımını seç",
    "Seç · #{0}":"Seç · #{0}",
    "Bir işlemde en fazla 20 gönderi seçebilirsin.":"Bir əməliyyatda ən çox 20 paylaşım seçə bilərsən.",
    "Gönderiler yükleniyor…":"Paylaşımlar yüklənir…",
    "Yüklenen gönderi: {0}":"Yüklənən paylaşım: {0}",
    "Bu filtrelerde gönderi yok.":"Bu filtrlərə uyğun paylaşım yoxdur.",
    "Toplu işlem onayı":"Kütləvi əməliyyatın təsdiqi",
    "Seçtiğim gönderilerin ve yorumlarının kalıcı olarak silinmesini onaylıyorum.":"Seçdiyim paylaşımların və şərhlərinin həmişəlik silinməsini təsdiqləyirəm.",
    "Onayla ve uygula":"Təsdiqlə və tətbiq et",
    "{0} gönderi · {1}":"{0} paylaşım · {1}",
    "Bu işlem geri alınamaz. Gönderilerin yorumları ve beğenileri de silinir.":"Bu əməliyyat geri qaytarıla bilməz. Paylaşımların şərhləri və bəyənmələri də silinir.",
    "İşlem yalnızca seçtiğin gönderilere uygulanır. Gizlemeyi kaldırmak mevcut hedef kitleyi değiştirmez.":"Əməliyyat yalnız seçdiyin paylaşımlara tətbiq edilir. Gizlətməni ləğv etmək mövcud auditoriyanı dəyişmir.",
    "Medya gönderisi":"Media paylaşımı",
    "#{0} · Medya gönderisi":"#{0} · Media paylaşımı",
    "İşlem uygulanıyor…":"Əməliyyat tətbiq edilir…",
    "{0} gönderi için işlem tamamlandı.":"{0} paylaşım üçün əməliyyat tamamlandı.",
    "LİDYACHAT • HESABIM":"LİDYACHAT • HESABIM",
    "LİDYACHAT • PROFİL":"LİDYACHAT • PROFİL",
    "Profil bölümleri":"Profil bölmələri",
    "Bilgilerim":"Məlumatlarım",
    "Gönderilerim":"Paylaşımlarım",
    "Hayran sıralamam":"Pərəstişkar reytinqim",
    "Oyun sıralaması":"Oyun reytinqi",
    "Görevler":"Tapşırıqlar",
    "Koleksiyon":"Kolleksiya",
    "Lidya Asaleti":"Lidya Zadəganlığı",
    "Lidya Yükleme":"Lidya yükləmə",
    "Lidya geçmişi":"Lidya tarixçəsi",
    "Arama geçmişleri":"Zəng tarixçəsi",
    "Bildirimler":"Bildirişlər",
    "Engellenenler":"Bloklananlar",
    "Odalarım":"Otaqlarım",
    "Gelişim Fikri":"İnkişaf təklifi",
    "Ayarlar":"Parametrlər",
    "İlişki":"Münasibət",
    "Hesap değiştir":"Hesabı dəyiş",
    "Çıkış yap":"Çıxış et",
    "Takip ve hayranlar":"İzləmə və pərəstişkarlar",
    "Hediyeler":"Hədiyyələr",
    "Kapat":"Bağla",
    "Aç":"Aç",
    "Yükleniyor…":"Yüklənir…",
    "Uygulama teması":"Tətbiqin mövzusu",
    "Lidya tasarımını açık veya koyu renklerle kullan.":"Lidya dizaynını açıq və ya tünd rənglərdə istifadə et.",
    "Açık tema seçili.":"Açıq mövzu seçilib.",
    "Koyu tema seçili.":"Tünd mövzu seçilib.",
    "Tema bu oturum için seçildi.":"Mövzu bu sessiya üçün seçilib.",
    "Bildirimlerini, mesaj tercihlerini ve hesabını tek yerden yönet.":"Bildirişlərini, mesaj seçimlərini və hesabını bir yerdən idarə et.",
    "Uygulama bildirimleri":"Tətbiq bildirişləri",
    "Uygulama içindeki bildirim listesini ve yeni bildirim kartlarını açıp kapat.":"Tətbiqdaxili bildiriş siyahısını və yeni bildiriş kartlarını aç və ya bağla.",
    "Mesajları kısıtla":"Mesajları məhdudlaşdır",
    "Açıkken sana ilk kez yazacak kişi seçtiğin hediyeyi göndermeden mesaj gönderemez.":"Aktiv olduqda sənə ilk dəfə yazan şəxs seçdiyin hədiyyəni göndərmədən mesaj yaza bilməz.",
    "Gerekli hediye":"Tələb olunan hədiyyə",
    "Hediye seçimini kaydet":"Hədiyyə seçimini yadda saxla",
    "Profil ve görünürlük":"Profil və görünürlük",
    "Kullanıcı adı değişikliği Bilgilerim bölümünde 150 Lidya ile yapılır. Diğer profil tercihlerini ilgili bölümden yönetebilirsin.":"İstifadəçi adını Məlumatlarım bölməsində 150 Lidya qarşılığında dəyişə bilərsən. Digər profil seçimlərini müvafiq bölmədən idarə et.",
    "Profilime bakanlar":"Profilimə baxanlar",
    "Ekranı açık tut":"Ekranı açıq saxla",
    "Site veya uygulama açıkken ekranın otomatik kapanmasını önle. Arka planda normal ekran süresi kullanılır.":"Sayt və ya tətbiq açıq olduqda ekranın avtomatik sönməsinin qarşısını al. Arxa planda normal ekran vaxtı istifadə olunur.",
    "Hesap güvenliği":"Hesab təhlükəsizliyi",
    "Açık oturumlarını kontrol et. Tanımadığın oturumları veya bu cihaz dışındaki tüm oturumları kapat.":"Aktiv sessiyalarını yoxla. Tanımadığın sessiyaları və ya bu cihazdan başqa bütün sessiyaları bağla.",
    "Açık oturumları yönet":"Aktiv sessiyaları idarə et",
    "Hesabımı Sil":"Hesabımı sil",
    "Hesap Silme Onayı":"Hesabın silinməsinin təsdiqi",
    "Geri alınamaz. Doğrulanmış e-postana gelen kodla onaylanır.":"Geri qaytarıla bilməz. Təsdiqlənmiş e-poçtuna gələn kodla təsdiqlənir.",
    "Hesap silme için doğrulanmış e-posta adresine 6 haneli kod gönderilir.":"Hesabı silmək üçün təsdiqlənmiş e-poçt ünvanına 6 rəqəmli kod göndərilir.",
    "Hesabın kalıcı olarak silinecek. Bu işlem geri alınamaz. Devam edilsin mi?":"Hesabın həmişəlik silinəcək. Bu əməliyyat geri qaytarıla bilməz. Davam edilsin?",
    "6 haneli doğrulama kodu":"6 rəqəmli təsdiq kodu",
    "Hesap silme doğrulama kodu":"Hesabın silinməsi üçün təsdiq kodu",
    "E-postama kod gönder":"E-poçtuma kod göndər",
    "Kodu doğrula ve hesabımı kalıcı sil":"Kodu təsdiqlə və hesabımı həmişəlik sil",
    "Kod göndermek için butona bas.":"Kod göndərmək üçün düyməyə bas.",
    "Kod gönderiliyor…":"Kod göndərilir…",
    "Kod doğrulanıyor…":"Kod təsdiqlənir…",
    "6 haneli kod gir.":"6 rəqəmli kod daxil et.",
    "Kod gönderme isteği kabul edildi. Gelen kutunu ve spam klasörünü kontrol et.":"Kod göndərmə sorğusu qəbul edildi. Gələnlər qutusunu və spam qovluğunu yoxla.",
    "Kod doğrulanamadı veya silme işlemi başarısız.":"Kod təsdiqlənmədi və ya silmə əməliyyatı uğursuz oldu.",
    "İptal":"Ləğv et",
    "Vazgeç":"İmtina et",
    "Oturum":"Sessiya",
    "Bu cihazdaki hesabından çıkış yap.":"Bu cihazdakı hesabından çıxış et.",
    "Oturumu kapat":"Sessiyanı bağla",
    "Evet, çıkış yap":"Bəli, çıxış et",
    "Oturum kapatıldı.":"Sessiya bağlandı.",
    "Ayarları yenile":"Parametrləri yenilə",
    "Yenile":"Yenilə",
    "Açık · Kapat":"Aktiv · Bağla",
    "Kapalı · Aç":"Deaktiv · Aç",
    "Ekranın açık tutulması etkin.":"Ekranın açıq saxlanması aktivdir.",
    "Cihazın normal ekran süresi kullanılır.":"Cihazın normal ekran vaxtı istifadə olunur.",
    "Bu cihaz bu özelliği desteklemiyor.":"Bu cihaz bu funksiyanı dəstəkləmir.",
    "Bildirimleri Aç":"Bildirişləri aç",
    "Bildirimleri Kapat":"Bildirişləri bağla",
    "Bildirimler açık.":"Bildirişlər aktivdir.",
    "Bildirimler kapalı.":"Bildirişlər deaktivdir.",
    "Ayar yüklenemedi.":"Parametr yüklənmədi.",
    "Kısıtlamayı kapat":"Məhdudiyyəti deaktiv et",
    "Kısıtlamayı aç":"Məhdudiyyəti aktiv et",
    "Açık · İlk mesaj için hediye gerekli.":"Aktiv · İlk mesaj üçün hədiyyə tələb olunur.",
    "Kapalı · İlk mesaj için hediye gerekli değil.":"Deaktiv · İlk mesaj üçün hədiyyə tələb olunmur.",
    "Mesaj ayarı yüklenemedi.":"Mesaj parametri yüklənmədi.",
    "Kaydediliyor…":"Yadda saxlanılır…",
    "Ayar kaydedildi.":"Parametr yadda saxlanıldı.",
    "Ayarlar yükleniyor…":"Parametrlər yüklənir…",
    "Ayarların hesabına kaydedilir.":"Parametrlərin hesabında yadda saxlanılır.",
    "Bazı ayarlar yüklenemedi. Yenile ve tekrar dene.":"Bəzi parametrlər yüklənmədi. Yenilə və yenidən cəhd et.",
    "← Ayarlar":"← Parametrlər",
    "Evet, kapat":"Bəli, bağla",
    "Bu oturum":"Bu sessiya",
    "Bu oturumu kapat":"Bu sessiyanı bağla",
    "Diğer tüm oturumları kapat":"Digər bütün sessiyaları bağla",
    "Bu cihazdaki mevcut oturumun korunur.":"Bu cihazdakı cari sessiyan qorunur.",
    "Oturumlar yükleniyor…":"Sessiyalar yüklənir…",
    "Henüz profilini ziyaret eden yok.":"Hələ profilini ziyarət edən yoxdur.",
    "Profili aç":"Profili aç",
    "Tekrar dene":"Yenidən cəhd et",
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
