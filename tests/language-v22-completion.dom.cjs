const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
const versions={"lidya-i18n.js": "language-v1412e-v1413a4-v1414final-v1415deep-followearn-v21-v2full-v21visual-v22final-v22audit-v22complete-catalogfinal-visualfinal-profile-v24-messages-v26-admin-v27-admob-v1552-discovery-v46-giftpayout-v21-social-safety-v212-camera-v111final-camera-v116c-camera-v119a-referral-v15", "auth-live.js": "language-v134-v2full-v22complete", "dm-live.js": "language-v145-v2full-v22final-v22complete-catalogfinal-messages-v26", "settings-live.js": "language-v134-v2full-v22complete-admob-v1552", "admin-workspace.js": "welcome-recovery-v2315-v1414final-v21visual-v22final-v22audit-v22complete-gamedemo110a-okeyv210-referral-v15", "payment-assistance.js": "international-v1-followearn-v1-v2full-v22audit-v22complete"};
const known=["Hesap güvenli biçimde tamamen silinemedi; hiçbir değişiklik kaydedilmedi.", "Önce hesabınıza doğrulanmış e-posta ekleyin.", "Doğrulama e-postası gönderilemedi. E-posta servisinin Gmail/SMTP ayarlarını kontrol edin.", "Doğrulanmış e-posta bulunamadı.", "Kod geçersiz veya süresi dolmuş.", "Kullanıcı bulunamadı.", "Kullanıcı bulunamadı", "Yönetici kendi hesabını bu panelden silemez.", "Yetkili yönetici hesabı bu panelden silinemez.", "Yönetim yetkisi gerekli", "İstek anahtarı başka işlemde kullanılmış", "İstek anahtarı zaten kullanılmış.", "Kullanım limiti doldu.", "Konuşma bulunamadı.", "Bu konuşmaya erişiminiz yok.", "Mesaj artık görüntülenemiyor.", "Yanıtlanan mesaj silindi.", "Tek bir geçmiş imleci kullanın.", "Arama metni en az 2 karakter olmalı.", "Sistem mesajları düzenlenemez.", "Engelli sohbet mesajları düzenlenemez.", "Mesaj isteğiniz kabul edilmeden düzenleme yapılamaz.", "Anket sorusu ve seçenekleri sonradan düzenlenemez.", "Yalnızca kendi mesajınızı düzenleyebilirsiniz.", "Yalnızca normal fotoğraf, video ve belge açıklamaları düzenlenebilir.", "Dosya artık görüntülenemiyor.", "Yalnızca metin mesajları düzenlenebilir.", "Düzenleme süresi doldu. İlk 15 dakika içinde düzenleyebilirsiniz.", "Mesaj başka bir oturumda değişti. Sohbeti yenileyin.", "Hesap aktif değil", "Bu işlem yalnızca DA yetkililerine açıktır.", "Ödeme isteği bulunamadı.", "Bu görüşme size atanmamış.", "İstek başka bir DA yetkilisinde.", "Bu istek veya işlem başka bir oturumda tamamlandı. Kaydı yenileyin.", "İstek veya ödeme referansı zaten kullanılmış. Kaydı yenileyin.", "Önce üstlendiğiniz ödeme görüşmesini tamamlayın veya kuyruğa bırakın.", "Kendi ödeme isteğinizi üstlenemezsiniz.", "Eski ödeme kaydı size ait değil.", "Bu eski ödeme kaydı kapanmış.", "İstek anahtarı başka paket için kullanılmış.", "Mevcut ödeme isteğinizi mesaj kutunuzdan takip edin.", "Önce eski ödeme kaydınızı iptal edin. Önceden yaptığınız ödeme için DA ile iletişime geçin.", "Kayıt size ait değil.", "Bu ödeme kaydı size ait değil.", "Bu istek başka bir DA tarafından üstlenildi veya kapandı.", "Başka bir görüşme veya yetkili bu işlemi üstlendi.", "Ayarlar başka bir yerde değişti. Taslağın korunuyor; yenileyip karşılaştır.", "Önce ana VIP seçimini kapat.", "Ayarlar değişti; işlem uygulanmadı.", "Bildirim ayarı değişti; işlem uygulanmadı.", "Engeller değişti; işlem uygulanmadı.", "Google ID token alınamadı.", "Google giriş sonucu alınamadı (resultCode: {0}).", "Google giriş hatası ({0})", "Google giriş penceresi açılamadı.", "Google ile tekrar dene", "Google girişi tamamlanamadı.", "Kod doğrulanamadı.", "İnceleme girişi başarısız.", "Google giriş arayüzü yüklenemedi.", "Google girişi hazırlanamadı.", "Giriş sistemi kullanılamıyor.", "Bildirim ayarı yüklenemedi.", "Bildirim ayarı kaydedilemedi.", "Yıldızlı mesajlar yüklenemedi.", "Tepki kaydedilemedi.", "Sohbetler yüklenemedi.", "Mesajlar iletilemedi. Tekrar deneyebilirsin.", "Hediyeler yüklenemedi.", "Kod doğrulanamadı veya silme işlemi başarısız.", "Ayar kaydedilemedi. Yenile ve tekrar dene.", "Bağlantı zaman aşımına uğradı. Tekrar deneyin.", "Ayarlar kaydedilemedi", "İstek iptal edildi.", "Ağ bağlantısı kurulamadı. İnternet bağlantınızı kontrol edin.", "Bu özellik için sunucu güncellemesi gerekli."];
function dom(fn){const d=new JSDOM('<body></body>',{url:'https://lidya.test/',runScripts:'outside-only'});try{return fn(d.window)}finally{d.window.close()}}
test('Native preference sync and persistence preserve auto, TR and AZ; invalid values rejected',()=>dom(w=>{
 const values=[];w.ErisChatAndroid={setLidyaLanguagePreference:v=>values.push(v)};
 w.eval(read('frontend/lidya-i18n.js'));const i=w.LidyaI18n;
 assert(i.setLanguage('az'));assert(i.setLanguage('tr'));assert(i.setLanguage('auto'));
 assert.deepEqual(values.slice(-3),['az','tr','auto']);assert.equal(i.setLanguage('invalid'),false);
 assert.equal(w.localStorage.getItem('lidya_language_v1'),'auto');assert.equal(values.at(-1),'auto');
}));
test('Known error display is localized, raw error contracts and unknown values preserved',()=>dom(w=>{
 w.eval(read('frontend/lidya-i18n.js'));const i=w.LidyaI18n;
 const err=new w.Error('Kod geçersiz veya süresi dolmuş.');err.status=400;err.detail={message:err.message,request_id:'000123'};
 i.setLanguage('tr');assert.equal(i.displayError(err.message),err.message);
 i.setLanguage('az');assert.notEqual(i.displayError(err.message),err.message);
 assert.equal(err.message,'Kod geçersiz veya süresi dolmuş.');assert.equal(err.status,400);assert.equal(err.detail.request_id,'000123');
 assert.equal(i.displayError('Google giriş hatası (-125)'),i.format('Google giriş hatası ({0})',['-125']));
 assert.equal(i.displayError('Google giriş sonucu alınamadı (resultCode: -1).'),i.format('Google giriş sonucu alınamadı (resultCode: {0}).',['-1']));
 for(const raw of ['<img src=x> 001','unknown_error_123','purchase_failed','Google giriş hatası (<raw>)'])assert.equal(i.displayError(raw),raw);
 for(const key of known){assert.equal(typeof i.displayError(key),'string');assert(i.displayError(key).length>0);}
 assert.equal(i.displayError(undefined,'Kod doğrulanamadı.'),i.t('Kod doğrulanamadı.'));
 i.setLanguage('tr');assert.equal(i.displayError(err.message),err.message);
}));
test('Native bridge remains trusted-page scoped and notification identity/privacy unchanged',()=>{
 const dir='android-native/app/src/main/java/com/erischat/app/';
 const a=read(dir+'MainActivity.java'),l=read(dir+'LidyaNativeLanguage.java'),p=read(dir+'LidyaMessagingService.java');
 const bridge=a.slice(a.indexOf('public void setLidyaLanguagePreference'),a.indexOf('/** TEST ADS ONLY.'));
 assert(bridge.includes('!trustedPage() || isFinishing() || isDestroyed()'));
 assert(bridge.includes('LidyaNativeLanguage.valid(preference)'));
 assert(l.includes('"tr".equals(value) || "az".equals(value) || "auto".equals(value)'));
 assert(p.includes('"lidyachat_messages"'));assert(p.includes('Notification.VISIBILITY_PRIVATE'));
 assert(p.includes('LidyaNativeLanguage.text(this, "Yeni bir bildirimin var"'));
 assert(a.includes('.setPositiveButton(LidyaNativeLanguage.text(this, "Çıkış"'));
});
test('Current cache versions and canonical payment API remain intact',()=>{
 const html=read('frontend/erischat-main.html');for(const [name,version] of Object.entries(versions))assert(html.includes('src="./'+name+'?v='+version+'"'),name);
 assert(read('frontend/payment-assistance.js').includes('bridge.startPlayPurchase(productId,config.account_hash)'));
 assert(read('frontend/platform.js').includes('error.detail=data.detail'));
});
