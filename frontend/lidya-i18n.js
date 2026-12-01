(()=>{
  'use strict';

  const STORAGE='lidya_language_v1';

  const AZ=Object.freeze({
    "Sabitlenenler ({0})":"Sabitlənənlər ({0})",
    "6 haneli şifre":"6 rəqəmli şifrə",
    "Şifre ipucu (en fazla 30 karakter)":"Şifrə ipucu (ən çox 30 simvol)",
    "İpucu cevabı (en fazla 100 karakter)":"İpucunun cavabı (ən çox 100 simvol)",
    "Kilitli sohbetlere erişmek için mesajlardaki Kullanıcı ID ara alanına 6 haneli şifrenizi yazın. Şifreyi unutursanız ipucu cevabınız istenir.":"Kilidli söhbətlərə daxil olmaq üçün mesajlardakı istifadəçi ID-si axtarış sahəsinə 6 rəqəmli şifrənizi yazın. Şifrəni unutsanız, ipucunun cavabı tələb olunacaq.",
    "Şifrenizi unutursanız kurtarma seçeneğini kullanın.":"Şifrənizi unutsanız, bərpa seçimindən istifadə edin.",
    "Şifremi unuttum":"Şifrəmi unutdum",
    "İpucu: {0}":"İpucu: {0}",
    "{0} deneme hakkınız kaldı. Beş yanlış cevapta kilitli mesajlarınız imha edilir.":"{0} cəhd haqqınız qalıb. Beş yanlış cavabdan sonra kilidli mesajlarınız məhv edilir.",
    "Geri":"Geri",
    "Yeni kilitli sohbet şifresi":"Yeni kilidli söhbət şifrəsi",
    "Şifreniz değişmiştir.":"Şifrəniz dəyişdirildi.",
    "Kilitli sohbetlere girilemedi.":"Kilidli söhbətlərə daxil olmaq mümkün olmadı.",
    "Mevcut 6 haneli şifre":"Mövcud 6 rəqəmli şifrə",
    "Mevcut ipucu: {0} · cevabı":"Mövcud ipucu: {0} · cavabı",
    "Yeni şifre ve ipucu":"Yeni şifrə və ipucu",
    "Şifre değiştirilemedi.":"Şifrə dəyişdirilmədi.",
    "Kilitli sohbet şifresi oluştur":"Kilidli söhbət şifrəsi yarat",
    "Bilgileri sıfırla":"Məlumatları sıfırla",
    "Sohbet kilidini kaldır":"Söhbətin kilidini aç",
    "Bu işlem için mevcut şifrenizi yeniden girin.":"Bu əməliyyat üçün mövcud şifrənizi yenidən daxil edin.",
    "Tüm mesajlarda ara":"Bütün mesajlarda axtar",
    "Sohbette mesaj ara":"Söhbətdə mesaj axtar",
    "Mesaj metninde ve dosya adında ara. Süreli mesajlar arama sonuçlarına dahil edilmez.":"Mesaj mətnində və fayl adında axtar. Müddətli mesajlar axtarış nəticələrinə daxil edilmir.",
    "Aranacak metin":"Axtarılacaq mətn",
    "Aranacak kelime":"Axtarılacaq söz",
    "En az 2 karakter":"Ən azı 2 simvol",
    "Mesaj türü":"Mesaj növü",
    "Metin":"Mətn",
    "Belge":"Sənəd",
    "Kapsam":"Əhatə dairəsi",
    "Sohbetler ve Arşiv":"Söhbətlər və Arxiv",
    "Kilitli sohbetler":"Kilidli söhbətlər",
    "Daha fazla sonuç":"Daha çox nəticə",
    "Daha eski sonuçlar":"Daha köhnə nəticələr",
    "Aramak için Ara düğmesine dokun.":"Axtarmaq üçün Axtar düyməsinə toxun.",
    "En az 2 karakter yazın.":"Ən azı 2 simvol yazın.",
    "Mesajlar aranıyor…":"Mesajlar axtarılır…",
    "Sohbette göster":"Söhbətdə göstər",
    "Sohbet açılamadı.":"Söhbət açılmadı.",
    "{0} sonuç gösteriliyor.":"{0} nəticə göstərilir.",
    "Mesajlar aranamadı. Yeniden deneyin.":"Mesajlar axtarılmadı. Yenidən cəhd edin.",
    "Aramak için en az 2 karakter yazın.":"Axtarmaq üçün ən azı 2 simvol yazın.",
    "Mesaj arama için uygulamayı yenileyin.":"Mesaj axtarışı üçün tətbiqi yeniləyin.",
    "Eşleşen mesaj bulunamadı.":"Uyğun mesaj tapılmadı.",
    "Arama yapılamadı.":"Axtarış mümkün olmadı.",
    "Sohbet":"Söhbət",
    "Medya":"Media",
    "Gönder":"Göndər",
    "Kaydet":"Yadda saxla",
    "Mesaj yaz":"Mesaj yaz",
    "Mesaj yaz…":"Mesaj yaz…",
    "Yeni satır: Enter · Gönder: Ctrl/⌘+Enter":"Yeni sətir: Enter · Göndər: Ctrl/⌘+Enter",
    "Mesajı düzenle":"Mesajı redaktə et",
    "{0} kişisine yanıt":"{0} adlı istifadəçiyə cavab",
    "Mesaja yanıt":"Mesaja cavab",
    "Yanıtı veya düzenlemeyi iptal et":"Cavabı və ya redaktəni ləğv et",
    "Bu sohbette şu anda mesaj gönderemezsiniz.":"Hazırda bu söhbətdə mesaj göndərə bilməzsiniz.",
    "Önce ses kaydını gönderin veya silin.":"Əvvəlcə səs yazısını göndərin və ya silin.",
    "Yalnızca kendi metin mesajınızı ilk 15 dakika içinde düzenleyebilirsiniz.":"Yalnız öz mətn mesajınızı ilk 15 dəqiqə ərzində redaktə edə bilərsiniz.",
    "Mesaj en fazla 2000 karakter olabilir.":"Mesaj ən çox 2000 simvoldan ibarət ola bilər.",
    "Mesaj gönderilemedi.":"Mesaj göndərilmədi.",
    "Mesaj artık görüntülenemiyor.":"Mesaja artıq baxmaq mümkün deyil.",
    "Yanıtlanan mesaj":"Cavab verilən mesaj",
    "düzenlendi":"redaktə edildi",
    "↪ İletildi":"↪ Yönləndirildi",
    "Sesli mesaj":"Səsli mesaj",
    "Sohbet araçları":"Söhbət alətləri",
    "Eski mesajları yükle":"Köhnə mesajları yüklə",
    "En yeni mesajlar":"Ən yeni mesajlar",
    "Sohbette ara":"Söhbətdə axtar",
    "Sohbetin başlangıcı":"Söhbətin başlanğıcı",
    "Eski mesajlar yüklenemedi.":"Köhnə mesajlar yüklənmədi.",
    "Paylaşılanlar":"Paylaşılanlar",
    "Yıldızlılar":"Ulduzlular",
    "Sabitlenenler":"Sabitlənənlər",
    "Anket oluştur":"Sorğu yarat",
    "Tüm mesajlar seçildi":"Bütün mesajlar seçildi",
    "{0} seçildi":"{0} seçildi",
    "Tümünü seç":"Hamısını seç",
    "Yanıtla":"Cavab ver",
    "Düzenle":"Redaktə et",
    "Açıklamayı düzenle":"Açıqlamanı redaktə et",
    "Tepki":"Reaksiya",
    "İlet":"Yönləndir",
    "Yıldızla":"Ulduzla",
    "Yıldızı kaldır":"Ulduzu sil",
    "Sadece sana görünür":"Yalnız sənə görünür",
    "Mesaj bilgisi":"Mesaj məlumatı",
    "Seçilenleri sil":"Seçilənləri sil",
    "Seçimi kapat":"Seçimi bağla",
    "Diğer işlemler":"Digər əməliyyatlar",
    "Mesajları ne şekilde silmek istiyorsunuz?":"Mesajları necə silmək istəyirsiniz?",
    "Kendim İçin":"Özüm üçün",
    "Herkes İçin":"Hamı üçün",
    "İki Taraf İçin":"Hər iki tərəf üçün",
    "İşlem onayı":"Əməliyyat təsdiqi",
    "Kabul et":"Qəbul et",
    "Seçilen mesajlar herkes için silinsin mi?":"Seçilmiş mesajlar hamı üçün silinsin?",
    "Bu mesajı iki taraf için de silmek istediğinize emin misiniz?":"Bu mesajı hər iki tərəf üçün silmək istədiyinizə əminsiniz?",
    "Bu mesajı kendiniz için silmek istediğinize emin misiniz?":"Bu mesajı özünüz üçün silmək istədiyinizə əminsiniz?",
    "Aranıyor…":"Axtarılır…",
    "Kullanıcı bulunamadı.":"İstifadəçi tapılmadı.",
    "ID: {0} • Profili görüntüle":"ID: {0} • Profilə bax",
    "Sohbetler silindi.":"Söhbətlər silindi.",
    "Mesajlar silinemedi.":"Mesajlar silinmədi.",
    "Kilitli sohbetler güncellendi.":"Kilidli söhbətlər yeniləndi.",
    "Arşiv güncellendi.":"Arxiv yeniləndi.",
    "Sohbet taşınamadı.":"Söhbət köçürülmədi.",
    "✦ Grup Kur":"✦ Qrup yarat",
    "✉ Davetler":"✉ Dəvətlər",
    "Süresiz sessizde":"Müddətsiz səssiz rejimdə",
    "Şu zamana kadar sessizde: {0}":"Bu vaxta qədər səssiz rejimdə: {0}",
    "Sohbet seçimini iptal et":"Söhbət seçimini ləğv et",
    "Kilitli sohbet şifresini değiştir":"Kilidli söhbətin şifrəsini dəyiş",
    "MESAJLAR":"MESAJLAR",
    "Konuşmalar yükleniyor…":"Söhbətlər yüklənir…",
    "Konuşmalar yüklenemedi":"Söhbətlər yüklənmədi",
    "Bağlantını kontrol edip yeniden dene.":"Bağlantını yoxla və yenidən cəhd et.",
    "Sohbetlerde ara":"Söhbətlərdə axtar",
    "Kişi, grup, aile adı veya kullanıcı ID":"Şəxs, qrup, ailə adı və ya istifadəçi ID-si",
    "Sohbet filtreleri":"Söhbət filtrləri",
    "Kullanıcı ID ara…":"İstifadəçi ID-si axtar…",
    "Kullanıcı ID veya kilitli sohbet şifresi":"İstifadəçi ID-si və ya kilidli söhbətin şifrəsi",
    "Sohbet bildirimlerini yönet":"Söhbət bildirişlərini idarə et",
    "Önce bir sohbet seçin.":"Əvvəlcə söhbət seçin.",
    "Arşiv":"Arxiv",
    "Sabitlenmiş":"Sabitlənmiş",
    "Sabitle":"Sabitlə",
    "Sabitlemeyi kaldır":"Sabitləməni ləğv et",
    "Okunmadı":"Oxunmadı",
    "Sohbetler güncellendi.":"Söhbətlər yeniləndi.",
    "Sohbetler güncellenemedi.":"Söhbətlər yenilənmədi.",
    "Sohbetler yükleniyor…":"Söhbətlər yüklənir…",
    "Sohbetler yüklenemedi.":"Söhbətlər yüklənmədi.",
    "{0} sohbet":"{0} söhbət",
    "{0} sohbet · Devamı var":"{0} söhbət · Davamı var",
    "Bu filtrede sohbet yok":"Bu filtrə uyğun söhbət yoxdur",
    "Aramayı veya sohbet filtresini değiştirebilirsin.":"Axtarışı və ya söhbət filtrini dəyişə bilərsən.",
    "Arşivin boş":"Arxivin boşdur",
    "Kilitli sohbet yok":"Kilidli söhbət yoxdur",
    "İlk sohbetini başlat":"İlk söhbətinə başla",
    "Bir kullanıcı ID’si aratarak konuşmaya başlayabilirsin.":"İstifadəçi ID-si axtararaq söhbətə başlaya bilərsən.",
    "Grup sohbeti":"Qrup söhbəti",
    "Aile sohbeti":"Ailə söhbəti",
    "Mesajlaşma":"Mesajlaşma",
    "Daha fazla sohbet":"Daha çox söhbət",
    "Sohbet bildirimleri sessizde":"Söhbət bildirişləri səssiz rejimdədir",
    "Sabitlenmiş sohbet":"Sabitlənmiş söhbət",
    "{0} okunmamış mesaj":"{0} oxunmamış mesaj",
    "Okunmadı olarak işaretlendi":"Oxunmamış kimi işarələndi",
    "{0} sohbet seçildi":"{0} söhbət seçildi",
    "✉ Arşivden çıkar":"✉ Arxivdən çıxar",
    "✉ Arşivle":"✉ Arxivlə",
    "🔓 Kilidi kaldır":"🔓 Kilidi aç",
    "🔒 Kilitle":"🔒 Kilidlə",
    "Görünen sohbetleri seç":"Görünən söhbətləri seç",
    "Seçilen sohbetlerin mesajlarını sil":"Seçilmiş söhbətlərin mesajlarını sil",
    "← Geri":"← Geri",
    "Mesajlarda ara":"Mesajlarda axtar",
    "★ Yıldızlı mesajlar":"★ Ulduzlu mesajlar",
    "Kapatılan oturumlar yeniden giriş yapmadan kullanılamaz. Canlı bağlantıların kapanması en fazla 30 saniye sürebilir.":"Bağlanan sessiyalardan yenidən daxil olmadan istifadə etmək mümkün deyil. Canlı bağlantıların bağlanması ən çox 30 saniyə çəkə bilər.",
    "Diğer oturum {0}":"Digər sessiya {0}",
    "Geçerlilik sonu: {0}":"Etibarlılıq müddətinin sonu: {0}",
    "Daha fazla oturum var. Diğer tüm oturumları kapat seçeneği hepsini kapsar.":"Daha çox sessiya var. Digər bütün sessiyaları bağlama seçimi onların hamısını əhatə edir.",
    "Oturum kapatılamadı.":"Sessiya bağlanmadı.",
    "Oturumlar yüklenemedi.":"Sessiyalar yüklənmədi.",
    "Ziyaretçiler yüklenemedi.":"Ziyarətçilər yüklənmədi.",
    "Kayıtlı hesaplar":"Qeyd edilmiş hesablar",
    "Bu cihazda en fazla 5 hesap kaydedilebilir.":"Bu cihazda ən çox 5 hesab yadda saxlanıla bilər.",
    "Henüz kayıtlı hesap yok.":"Hələ qeyd edilmiş hesab yoxdur.",
    "Aktif hesap · ID: {0}":"Aktiv hesab · ID: {0}",
    "ID: {0}":"ID: {0}",
    "Hesaba geçiliyor…":"Hesaba keçilir…",
    "Bu hesabın ilk doğrulamasını aşağıdan tamamla.":"Bu hesabın ilkin təsdiqini aşağıdan tamamla.",
    "Hesaba geçilemedi.":"Hesaba keçmək mümkün olmadı.",
    "{0} hesabını listeden kaldır":"{0} hesabını siyahıdan sil",
    "Hesap kayıtlı listeden kaldırıldı.":"Hesab qeyd edilmiş siyahıdan silindi.",
    "Çıkış tamamlanamadı.":"Çıxış tamamlanmadı.",
    "Oturum durumu":"Sessiya vəziyyəti",
    "Kontrol ediliyor…":"Yoxlanılır…",
    "Canlı bağlantı hatası":"Canlı bağlantı xətası",
    "Oturum kullanılamıyor":"Sessiyadan istifadə etmək mümkün deyil",
    "Bağlantı tekrar kurulacak.":"Bağlantı yenidən qurulacaq.",
    "Oturum oluşturulamadı.":"Sessiya yaradıla bilmədi.",
    "Oturum kapalı":"Sessiya bağlıdır",
    "Hesap listede hatırlanır. Geri girişte doğrulama yapılır.":"Hesab siyahıda saxlanılır. Yenidən giriş zamanı təsdiq tələb olunur.",
    "Oturum aktif":"Sessiya aktivdir",
    "{0} • oturum güvenli":"{0} • sessiya təhlükəsizdir",
    "Oturum token ile aktif":"Sessiya token ilə aktivdir",
    "Canlı bağlantı aktif":"Canlı bağlantı aktivdir",
    "Gerçek zamanlı bağlantı açık.":"Real vaxt bağlantısı aktivdir.",
    "Canlı bağlantı yeniden deneniyor":"Canlı bağlantı yenidən yoxlanılır",
    "Oturum korunuyor, bağlantı tekrar kurulacak.":"Sessiya qorunur, bağlantı yenidən qurulacaq.",
    "Bu cihazdaki hesaplar":"Bu cihazdakı hesablar",
    "Başka hesap ile giriş yap":"Başqa hesabla daxil ol",
    "{0} hesabını bu cihazdaki listeden kaldır":"{0} hesabını bu cihazdakı siyahıdan sil",
    "{0} hesabına giriş yapmak için doğrulama yap.":"{0} hesabına daxil olmaq üçün təsdiqləmə apar.",
    "BİLDİRİM MERKEZİ":"BİLDİRİŞ MƏRKƏZİ",
    "Gelişmeler burada":"Yeniliklər burada",
    "Bildirim ayarları":"Bildiriş parametrləri",
    "Bildirimlerin kapalı. Geçmişini görmek ve uygulama içi bildirimleri almak için Ayarlar’dan açabilirsin.":"Bildirişlərin deaktivdir. Tarixçəni görmək və tətbiqdaxili bildirişləri almaq üçün Parametrlərdən aktiv edə bilərsən.",
    "Bildirimlerde ara":"Bildirişlərdə axtar",
    "Başlık veya içerik":"Başlıq və ya məzmun",
    "Bildirim türü":"Bildiriş növü",
    "Okunma durumu":"Oxunma vəziyyəti",
    "Sistem ve hesap":"Sistem və hesab",
    "Sosyal":"Sosial",
    "Okunmamış":"Oxunmamış",
    "Okunmuş":"Oxunmuş",
    "Okundu":"Oxundu",
    "Yeni bildirimler var. Görmek için yenile.":"Yeni bildirişlər var. Görmək üçün yenilə.",
    "Seçilenleri okundu yap":"Seçilənləri oxunmuş et",
    "Seçilenleri okunmamış yap":"Seçilənləri oxunmamış et",
    "Filtredekileri okundu yap":"Filtrdəkiləri oxunmuş et",
    "Daha fazla bildirim":"Daha çox bildiriş",
    "Bildirim":"Bildiriş",
    "Yeni bildirim":"Yeni bildiriş",
    "Bildirimi kapat":"Bildirişi bağla",
    "Bildirim #{0} seç":"#{0} bildirişini seç",
    "{0} / 50 seçili":"{0} / 50 seçilib",
    "{0} bildirim · {1} okunmamış":"{0} bildiriş · {1} oxunmamış",
    "Okunmamış olarak işaretle":"Oxunmamış kimi işarələ",
    "Okundu olarak işaretle":"Oxunmuş kimi işarələ",
    "Bildirimler yükleniyor…":"Bildirişlər yüklənir…",
    "Bu filtrelerde bildirim yok.":"Bu filtrlərə uyğun bildiriş yoxdur.",
    "Okunmamış bildirimin yok.":"Oxunmamış bildirişin yoxdur.",
    "Henüz okunmuş bildirim yok.":"Hələ oxunmuş bildiriş yoxdur.",
    "Henüz bildirim yok.":"Hələ bildiriş yoxdur.",
    "{0} eşleşme · {1} bildirim yüklendi.":"{0} uyğun nəticə · {1} bildiriş yükləndi.",
    "Bildirimler yüklenemedi.":"Bildirişlər yüklənmədi.",
    "Bildirimler güncelleniyor…":"Bildirişlər yenilənir…",
    "{0} bildirim okundu olarak işaretlendi.":"{0} bildiriş oxunmuş kimi işarələndi.",
    "{0} bildirim okunmamış olarak işaretlendi.":"{0} bildiriş oxunmamış kimi işarələndi.",
    "İşlem tamamlanamadı. Seçimin korunuyor.":"Əməliyyat tamamlanmadı. Seçimin qorunur.",
    "Filtredeki bildirimleri okundu yap":"Filtrdəki bildirişləri oxunmuş et",
    "{0} okunmamış bildirim bu işleme uygun. Sonradan gelen bildirimler okunmamış kalır. Bildirimler silinmez.":"{0} oxunmamış bildiriş bu əməliyyata uyğundur. Sonradan gələn bildirişlər oxunmamış qalır. Bildirişlər silinmir.",
    "Açık":"Aktiv",
    "Kapalı":"Deaktiv",
    "Aranan kişi":"Axtarılan şəxs",
    "Kişi ara":"Şəxs axtar",
    "Kullanıcı":"İstifadəçi",
    "Kullanıcı ara":"İstifadəçi axtar",
    "Arama yönü":"Zəng istiqaməti",
    "Tüm yönler":"Bütün istiqamətlər",
    "Gelen":"Gələn",
    "Giden":"Gedən",
    "Arama türü":"Zəng növü",
    "Sesli":"Səsli",
    "Görüntülü":"Video",
    "Arama sonucu":"Zəng nəticəsi",
    "Tüm sonuçlar":"Bütün nəticələr",
    "Yanıtsız":"Cavabsız",
    "Tamamlandı":"Tamamlandı",
    "Reddedildi":"Rədd edildi",
    "Müsait değil":"Məşğuldur",
    "Sürüyor":"Davam edir",
    "Çalıyor":"Zəng çalır",
    "Bilinmeyen sonuç":"Naməlum nəticə",
    "Tarih bilinmiyor":"Tarix məlum deyil",
    "Son 100 görünür görüşmeni kişi, yön ve türüne göre bul.":"Son 100 görünən zəngini şəxs, istiqamət və növə görə tap.",
    "Geçmişi temizle":"Tarixçəni təmizlə",
    "Geçmişimi temizle":"Tarixçəmi təmizlə",
    "Filtrelerden bağımsız olarak tüm arama geçmişin kendi listenden temizlenecek. Karşı tarafın geçmişi değişmez.":"Filtrlərdən asılı olmayaraq bütün zəng tarixçən öz siyahından silinəcək. Qarşı tərəfin tarixçəsi dəyişməyəcək.",
    "Geçmiş temizleniyor…":"Tarixçə təmizlənir…",
    "Arama geçmişin kendi listenden temizlendi.":"Zəng tarixçən öz siyahından təmizləndi.",
    "Geçmiş temizlenemedi. Tekrar dene.":"Tarixçə təmizlənmədi. Yenidən cəhd et.",
    "Aramalar yükleniyor…":"Zənglər yüklənir…",
    "Aramalar yüklenemedi.":"Zənglər yüklənmədi.",
    "{0} Yenile düğmesiyle tekrar dene.":"{0} Yenilə düyməsi ilə yenidən cəhd et.",
    "{0} kayıt · {1} eşleşme":"{0} qeyd · {1} uyğun nəticə",
    "{0} · {1} · {2}":"{0} · {1} · {2}",
    "{0} · {1} dk {2} sn":"{0} · {1} dəq {2} san",
    "Bu filtrelerde arama bulunamadı.":"Bu filtrlərə uyğun zəng tapılmadı.",
    "Henüz arama geçmişin yok.":"Hələ zəng tarixçən yoxdur.",
    "Takipler için onay iste":"İzləmə üçün təsdiq tələb et",
    "Konumumu gizle":"Məkanımı gizlət",
    "Hayran listemi gizle":"Pərəstişkar siyahımı gizlət",
    "Aldığım hediyeleri gizle":"Aldığım hədiyyələri gizlət",
    "VIP bilgilerimi gizle":"VIP məlumatlarımı gizlət",
    "VIP rozetimi gizle":"VIP nişanımı gizlət",
    "VIP neonumu gizle":"VIP neonumu gizlət",
    "VIP girişimi gizle":"VIP girişimi gizlət",
    "VIP ünvanımı gizle":"VIP titulumu gizlət",
    "Bildirimlerimi gizle":"Bildirişlərimi gizlət",
    "Gizlilik seçimlerin":"Məxfilik seçimlərin",
    "Seçimler önce taslak olur. Takip onayı mevcut takipçileri veya herkese açık gönderileri gizlemez; gönderi hedef kitlesini Gönderilerim’den yönet. VIP ana seçimi dört alt seçeneği birlikte değiştirir. Bildirimleri gizlemek eski kayıtları silmez.":"Seçimlər əvvəlcə qaralama kimi saxlanılır. İzləmə təsdiqi mövcud izləyiciləri və ya hamıya açıq paylaşımları gizlətmir. Paylaşım auditoriyasını Paylaşımlarım bölməsindən idarə et. Əsas VIP seçimi dörd alt seçimi birlikdə dəyişdirir. Bildirişləri gizlətmək köhnə qeydləri silmir.",
    "Kaydedilmemiş gizlilik değişikliklerin var. Kaydetmeden çıkılsın mı?":"Yadda saxlanılmamış məxfilik dəyişikliklərin var. Yadda saxlamadan çıxılsın?",
    "Taslak değişti; henüz kaydedilmedi.":"Qaralama dəyişdi; hələ yadda saxlanılmayıb.",
    "Güncel ayarların yüklendi.":"Cari parametrlərin yükləndi.",
    "Değişiklikleri gözden geçir":"Dəyişiklikləri nəzərdən keçir",
    "Kaydedilecek değişiklikler":"Yadda saxlanılacaq dəyişikliklər",
    "Onayla ve kaydet":"Təsdiqlə və yadda saxla",
    "Ayarların kaydedildi.":"Parametrlərin yadda saxlanıldı.",
    "Güncel ayarlarla karşılaştır":"Cari parametrlərlə müqayisə et",
    "Sunucu ve taslak":"Server və qaralama",
    "Taslağı koru":"Qaralamanı saxla",
    "Seçimleri taslağa aktar":"Seçimləri qaralamaya köçür",
    "Seçimler taslağa aktarıldı; henüz kaydedilmedi.":"Seçimlər qaralamaya köçürüldü; hələ yadda saxlanılmayıb.",
    "{0}: {1} → {2}":"{0}: {1} → {2}",
    "{0} · Sunucu: {1} · Taslak: {2}":"{0} · Server: {1} · Qaralama: {2}",
    "Engelleme birebir mesajları ve Keşfet görünürlüğünü sınırlar; ortak grup veya oda geçmişini silmez. Yeni birini engellemek için profilindeki Engelle düğmesini kullan.":"Bloklama şəxsi mesajları və Kəşf et bölməsində görünməni məhdudlaşdırır; ortaq qrup və ya otaq tarixçəsini silmir. Birini bloklamaq üçün profilindəki Blokla düyməsindən istifadə et.",
    "Engellenenlerde kullanıcı adı ara":"Bloklananlarda istifadəçi adı axtar",
    "{0} kişinin engeli kaldırılacak":"{0} şəxsin bloku ləğv ediləcək",
    "Mevcut takip ve mesaj kısıtlama ayarların değişmez.":"Mövcud izləmə və mesaj məhdudiyyəti parametrlərin dəyişməyəcək.",
    "Evet, engelleri kaldır":"Bəli, blokları ləğv et",
    "{0} engel kaldırıldı.":"{0} blok ləğv edildi.",
    "{0} seç":"{0} seç",
    "Seç":"Seç",
    "Engellendi":"Bloklandı",
    "Engellendi · {0}":"Bloklandı · {0}",
    "Engeli kaldır":"Bloku ləğv et",
    "{0} kişi yüklendi.":"{0} şəxs yükləndi.",
    "Bu aramada engellenen kullanıcı yok.":"Bu axtarışda bloklanan istifadəçi yoxdur.",
    "Seçilen engelleri kaldır":"Seçilmiş blokları ləğv et",
    "Daha fazla kullanıcı":"Daha çox istifadəçi",
    "{0} Ara / yenile ile tekrar dene.":"{0} Axtar / yenilə ilə yenidən cəhd et.",
    "Sahibi veya moderatörü olduğun odalar burada. Bir odaya girerek yönetim araçlarına ulaşabilirsin.":"Sahibi və ya moderatoru olduğun otaqlar buradadır. Otağa daxil olaraq idarəetmə alətlərinə çata bilərsən.",
    "Güvenli alanını yönet. Engeli kaldırmak için ilgili kişinin kartındaki düğmeyi kullan.":"Təhlükəsiz məkanını idarə et. Bloku ləğv etmək üçün şəxsin kartındakı düymədən istifadə et.",
    "Oda adı veya ID ara":"Otaq adı və ya ID axtar",
    "Tümü":"Hamısı",
    "Sahibi olduklarım":"Sahibi olduqlarım",
    "Moderatörlük":"Moderatorluq",
    "Oda erişimi":"Otağa giriş",
    "Açık ve kilitli":"Açıq və kilidli",
    "Açık odalar":"Açıq otaqlar",
    "Kilitli odalar":"Kilidli otaqlar",
    "Oda sırası":"Otaq sırası",
    "Mevcut sıra":"Cari sıra",
    "Oda adına göre":"Otaq adına görə",
    "Kişi sayısına göre":"Şəxs sayına görə",
    "{0} oda":"{0} otaq",
    "{0} engellenen kullanıcı":"{0} bloklanan istifadəçi",
    "{0} oda · {1} sahiplik · {2} moderatörlük · {3} eşleşme":"{0} otaq · {1} sahiblik · {2} moderatorluq · {3} uyğun nəticə",
    "Bu aramada sonuç yok.":"Bu axtarışda nəticə yoxdur.",
    "Engellenen kullanıcı yok.":"Bloklanan istifadəçi yoxdur.",
    "Henüz sahibi veya moderatörü olduğun bir oda yok.":"Hələ sahibi və ya moderatoru olduğun otaq yoxdur.",
    "Oda sahibi":"Otaq sahibi",
    "Moderatör":"Moderator",
    "Oda":"Otaq",
    "Kilitli":"Kilidli",
    "{0} · {1} kişi":"{0} · {1} nəfər",
    "{0} · {1} kişi · Kilitli":"{0} · {1} nəfər · Kilidli",
    "Odaya gir":"Otağa daxil ol",
    "Oda açılıyor…":"Otaq açılır…",
    "Oda sistemi hazır değil. Uygulamayı yeniden aç.":"Otaq sistemi hazır deyil. Tətbiqi yenidən aç.",
    "Odaya girilemedi.":"Otağa daxil olmaq mümkün olmadı.",
    "ID kopyala":"ID-ni kopyala",
    "Oda ID’si kopyalandı.":"Otaq ID-si kopyalandı.",
    "Oda ID: {0}":"Otaq ID: {0}",
    "Daha fazla oda":"Daha çox otaq",
    "Engellenenler yüklenemedi. Yenile düğmesiyle tekrar dene.":"Bloklananlar yüklənmədi. Yenilə düyməsi ilə yenidən cəhd et.",
    "Odaların yüklenemedi. Yenile düğmesiyle tekrar dene.":"Otaqların yüklənmədi. Yenilə düyməsi ilə yenidən cəhd et.",
    "Bağlantını kontrol et.":"Bağlantını yoxla.",
    "Evet, engeli kaldır":"Bəli, bloku ləğv et",
    "Engel kaldırılıyor…":"Blok ləğv edilir…",
    "Engel kaldırıldı.":"Blok ləğv edildi.",
    "Engel kaldırılamadı. Tekrar dene.":"Blok ləğv edilmədi. Yenidən cəhd et.",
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


  const dynamicBindings=new WeakMap();

  function format(key,args=[]){
    return t(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>{
        const value=args[Number(i)];
        return String(
          (typeof value==='function'?value():value)??''
        );
      }
    );
  }

  function bindText(node,key,args=[],attr='textContent'){
    if(!node)return;
    let bindings=dynamicBindings.get(node);
    if(!bindings){
      bindings=new Map();
      dynamicBindings.set(node,bindings);
    }
    bindings.set(attr,{key,args});
    node.setAttribute('data-lidya-dynamic','1');
    const value=format(key,args);
    if(attr==='textContent'){
      if(node.textContent!==value)
        node.textContent=value;
    }else if(node.getAttribute(attr)!==value){
      node.setAttribute(attr,value);
    }
  }

  function rawText(node,value){
    if(!node)return;
    const bindings=dynamicBindings.get(node);
    bindings?.delete('textContent');
    if(!bindings?.size)
      node.removeAttribute('data-lidya-dynamic');
    node.textContent=value;
  }

  function repaintDynamic(){
    document.querySelectorAll(
      '[data-lidya-dynamic]'
    ).forEach(node=>{
      const bindings=dynamicBindings.get(node);
      if(!bindings)return;
      for(const [attr,binding] of bindings)
        bindText(node,binding.key,binding.args,attr);
    });
  }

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
    repaintDynamic();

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
      repaintDynamic();
    }
  });

  window.LidyaI18n=Object.freeze({
    t,apply,language,setLanguage,setText,format,bindText,rawText,
    preference:()=>preference
  });

  if(document.readyState==='loading'){
    document.addEventListener(
      'DOMContentLoaded',start,{once:true}
    );
  }else start();

})();
