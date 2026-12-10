const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync('frontend/'+p,'utf8');
const translations={"İstatistikler alınamadı: {0}": "Statistika əldə edilmədi: {0}", "Ayrıntılı sorgu yüklenemedi: {0}": "Ətraflı sorğu yüklənmədi: {0}", "Yetki doğrudan güncellendi. Yeni rol: {0}": "Səlahiyyət birbaşa yeniləndi. Yeni rol: {0}", "Standart kullanıcı": "Standart istifadəçi", "Bağlı olay dosyası #{0} hazır.": "Əlaqəli hadisə faylı #{0} hazırdır.", "Öneri #{0} iş takibi güncellendi.": "Təklif #{0} üzrə iş izləməsi yeniləndi.", "Öneri #{0} · İş takibi": "Təklif #{0} · İş izləməsi", "Yayınlayan yönetici ID: {0}": "Yayımlayan idarəçi ID-si: {0}", "İtiraz #{0} kararı kaydedildi.": "Etiraz #{0} üzrə qərar yadda saxlanıldı.", "İtiraz #{0}": "Etiraz #{0}", "Öneri #{0}": "Təklif #{0}", "🎙️ Canlı Odalar": "🎙️ Canlı Otaqlar", "Tümünü Gör ›": "Hamısına bax ›", "YARDIM MERKEZİ": "YARDIM MƏRKƏZİ", "VIP MERKEZİ": "VIP MƏRKƏZİ", "OYUN MERKEZİ": "OYUN MƏRKƏZİ", "Destek.": "Dəstək.", "Oyna.": "Oyna.", "VIP merkezi yükleniyor…": "VIP mərkəzi yüklənir…", "Özel sohbet": "Şəxsi söhbət", "Gönder": "Göndər", "Sohbeti kapat": "Söhbəti bağla", "Mesaj yaz": "Mesaj yaz", "Mesaj yaz…": "Mesaj yaz…", "Satın alma işleniyor. Uygulamayı yeniden açarak durumu güncelleyin.": "Satınalma emal olunur. Vəziyyəti yeniləmək üçün tətbiqi yenidən açın.", "Google Play ödemesi bekliyor. Tamamlanınca Lidya yüklenir.": "Google Play ödənişi gözlənilir. Tamamlandıqda Lidya yüklənəcək.", "Google Play işlemi tamamlanamadı.": "Google Play əməliyyatı tamamlanmadı.", "Google Play açılamadı.": "Google Play açıla bilmədi.", "En az 8 karakter açıklama gerekli.": "Ən azı 8 simvoldan ibarət izahat tələb olunur.", "İnceleme kaydedildi. Bu işlem Lidya veya Asalet bakiyesini değiştirmedi.": "Araşdırma yadda saxlanıldı. Bu əməliyyat Lidya və ya Əsalət balansını dəyişdirmədi.", "Bağlantı hatası": "Bağlantı xətası", "Google Play teslimatı beklemede: {0} Tekrar deneyin.": "Google Play çatdırılması gözlənilir: {0} Yenidən cəhd edin.", "İnceleme kaydedilemedi: {0}": "Araşdırma yadda saxlanılmadı: {0}", "İade dosyaları açılamadı: {0}": "Geri qaytarma faylları açıla bilmədi: {0}", "İade denetimi başarısız: {0}": "Geri qaytarma yoxlaması uğursuz oldu: {0}", "UYARI: Kayıt sayısı sorgu sınırına ulaştı; rapor eksik olabilir.": "XƏBƏRDARLIQ: Qeyd sayı sorğu həddinə çatdı; hesabat natamam ola bilər."};
const versions={"lidya-i18n.js": "language-v1412e-v1413a4-v1414final-v1415deep-followearn-v21-v2full-v21visual-v22final-v22audit-v22complete-catalogfinal-visualfinal-profile-v24-messages-v26-admin-v27-admob-v1552-discovery-v46-giftpayout-v21-social-safety-v212-camera-v111final-camera-v116c-camera-v119a-referral-v15", "admin-workspace.js": "welcome-recovery-v2315-v1414final-v21visual-v22final-v22audit-v22complete-gamedemo110a-okeyv210-referral-v15", "payment-assistance.js": "international-v1-followearn-v1-v2full-v22audit-v22complete"};
test('Reviewed V22 residual keys exist and render without changing TR',()=>{
 const d=new JSDOM('<body></body>',{url:'https://lidya.test/',runScripts:'outside-only'});
 try{const w=d.window;w.eval(read('lidya-i18n.js'));const i=w.LidyaI18n;
 for(const [key,az] of Object.entries(translations)){
  i.setLanguage('tr');assert.equal(i.t(key),key);
  i.setLanguage('az');assert.equal(typeof i.t(key),'string');assert(i.t(key).length>0);
  if(key!==az)assert.notEqual(i.t(key),key,key);
 }
 const n=w.document.createElement('p');w.document.body.append(n);
 const raw='<img src=x> 0001';
 i.bindText(n,'İtiraz #{0}',[raw]);assert.equal(n.textContent,'Etiraz #'+raw);assert.equal(n.querySelector('img'),null);
 i.setLanguage('tr');assert.equal(n.textContent,'İtiraz #'+raw);
 }finally{d.window.close()}
});
test('Reviewed cache revisions and static labels are present',()=>{
 const h=read('erischat-main.html');
 for(const [n,v] of Object.entries(versions))assert(h.includes('src="./'+n+'?v='+v+'"'),n);
 assert(h.includes('data-l10n="🎙️ Canlı Odalar"'));
 assert(h.includes('data-l10n-aria-label="Sohbeti kapat"'));
 assert(read('payment-assistance.js').includes('bridge.startPlayPurchase(productId,config.account_hash)'));
 assert(read('admin-workspace.js').includes('awBind(n,text[AW_LABEL],text.args)'));
});
