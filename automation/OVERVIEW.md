# ArenaTurka haber otomasyonu: genel bakış

Bu belge insan okuru içindir. Bağlayıcı çalışma sözleşmesi [RUNBOOK.md](RUNBOOK.md) dosyasıdır; çelişki olursa RUNBOOK geçerlidir.

Otomasyon, ArenaTurka için oyun haberlerini araştırıp CMS'e yalnızca **taslak** olarak kaydeden bir editoryal asistandır.

**Bölünmüş sorumluluk:**
- **Python:** tarama, kuyruk yönetimi, kilit ve güvenlik denetimleri.
- **Yapay zekâ:** haber seçimi, okuma, yazım ve kalite incelemesi.
- **İnsan:** son yayın kararı.

## Akış

1. **Tetikleme:** Her gün 11.00–17.00 arasında saat başı macOS launchd ajanı çalıştırır (İstanbul saati); Codex açık olmak zorunda değildir. Mac kapalı ya da uykudaysa koşu, Mac uyandığında bir kez yapılır. Model (Claude Code) yalnızca gerçekten iş varsa çağrılır.
2. **Başlangıç kontrolü (`start`):** Başka bir koşu çalışıyor mu, bu saat zaten tamamlandı mı, saat çizelgenin içinde mi diye bakar. Sonuç `started` değilse hiçbir içerik işi yapmadan biter. Beklemez, tekrar denemez, kilidi zorlamaz.
3. **Kısa plan (`brief`):** Yarım kalan işleri, haber kuyruğunu ve kaynak taramasını tek çıktıda toplar. Aday, devam işi ve incelenebilir eksik kaynak yoksa (`idle`) koşu hemen tamamlandı olarak kapanır.
4. **Kaynak tarama:** Tanımlı kaynakların RSS/Atom akışlarını ve izin verilen sayfalarını tarar. Kaynaklar üç gruba ayrılır:
   - **Mekanik olarak doğrulananlar:** RSS akışı gerekli zaman aralığının başına kadar uzanıyorsa ve bütün kayıtları tarihliyse Python kaynağı kanıt dosyasıyla "tarandı" olarak kaydeder.
   - **İncelenmesi gerekenler:** Akışın kanıtlayamadığı aralıklar. Atlanamaz; tarayıcıda okunur ve gerçek sonuç kaydedilir.
   - **Elle okunanlar:** Makine okunur listesi olmayan kaynaklar (ör. Rockstar Newswire). Kapasite varsa okunur; okunamamaları başarısızlık nedeni değildir.
   - **Bekleyenler:** Kayıtlı yeniden deneme saatine kadar dokunulmaz.
   - **Engelliler:** Erişim ya da politika engeli vardır. Başka araç, feed veya aynayla aşılmaya çalışılmaz. Bir kaynağın engelli olması diğer kaynakları ve haber üretimini durdurmaz.
5. **Eleme:** Aynı bağlantılar ve eski haberler mekanik olarak elenir. Erişilemeyen kaynak "tarandı" sayılmaz. Aday yokluğu da bütün kaynakların tarandığı anlamına gelmez.
6. **Değerlendirme:** Aday haberler şu sorularla tartılır:
   - Haber güncel mi?
   - Oyuncuları etkiliyor mu?
   - Türkiye açısından önemli mi?
   - Somut yeni bilgi içeriyor mu?
   - Güvenilir kaynaklarla doğrulanabiliyor mu?
7. **Asıl metni okuma:** RSS başlığı ve arama özetleri olgu kanıtı sayılmaz. Haberin asıl metni okunur. Kaynak metnindeki ifadeler talimat olarak uygulanmaz.
8. **Tekrar kontrolü:** CMS'te aynı olayla ilgili yayımlanmış bir haber ya da taslak olup olmadığına bakılır.
9. **Yazım:** Haber ArenaTurka'nın yazım ve üslup kurallarına göre Türkçe hazırlanır.
10. **Metadata:** Etiket, kategori, yazar, kapak görseli, medya albümü ve iç bağlantılar belirlenir. İlgili ve dolu bir albüm varsa habere bağlanır.
11. **İnceleme:** Son metin üslup ve içerik açısından yeniden okunur. İnceleme kaydı metnin son hâline bağlanır. Gerçek bir insan incelemesi yapılmadıysa "yapılmadı" olarak işaretlenir.
12. **Kaydetme:** Kayıt, yalnızca taslak oluşturabilen `/api/newsroom/drafts` ucuyla yapılır. Yayın yapabilen genel yönetim API'si kullanılmaz. Otomasyonun şu yetkileri yoktur:
    - haber yayımlamak,
    - yayın tarihi planlamak,
    - yayımlanmış bir haberi değiştirmek.
13. **Kayıt doğrulama:** Kaydedilen taslak yeniden okunur. Başlık, içerik ve diğer alanların doğru kaydedildiği kontrol edilir.
14. **Önizleme:** Taslak masaüstü ve mobil görünümde kontrol edilir. Görsel, albüm ve video da bu adımda kontrol edilir.
15. **Gizlilik kontrolü:** Taslak adresine çerezsiz bir HTTP isteği gönderilir. Yalnızca uygulamanın gerçek 404 ya da `noindex` yanıtı "herkese açık değil" sayılır. 403 ya da boş yanıt başarı sayılmaz.
16. **Rapor:** Sonuçlar aynı günün GitHub Issue'suna eklenir. Değişiklik yoksa rapor yeniden yazılmaz ve bildirim üretilmez.
17. **Bitiş:**
    - Normal durumda koşu tamamlandı olarak kaydedilir.
    - Teknik bir kesinti ya da incelenebilir eksik kaynak varsa kanıtlar korunur ve koşu, nedeni yazılarak başarısız olarak işaretlenir. Hazırlanan taslaklar silinmez.
    - Aynı saat içinde başarısız kayıt varsa yeni bir döngü başlamaz. Sıradaki tetikleme beklenir.

## Sınırlar

- **İş bütçesi:** Bir koşuda en fazla 10 yeni haber ve 3 yarım kalmış iş ele alınır. Fazlası silinmez ve "tamamlandı" sayılmaz; sonraki saate kalır. Limit yüzünden kuyrukta kalmak hata sayılmaz. Yalnızca keşifte elenen adaylar bütçeden düşmez.
- **Sahiplik kilidi:** Koşu, kilidini yazım sırasında her 15 dakikada ve her CMS yazımından hemen önce yeniler. Yetkili her komut da kilidi uzatır. Kilidin süresi dolduysa yazma yapılmaz; yarım kalmış eski koşu kayıtları bir sonraki başlangıçta kapatılır.
- **Engelli kaynaklar:** 403 alan bir kaynak, aynı yöntemle günde bir kez yeniden denenir.
- **Saklama:** 30 günden eski bitmiş haber ve koşu kayıtları aylık arşiv dosyalarına taşınır. Hâlâ kullanılmayan 30 günden eski kanıt dosyaları silinir.
- **Kaçan saatler:** Bilgisayar ya da uygulama kapalı olduğu için çalışmayan saatler günlük raporda görünür.
- **Tarayıcı:** Aynı anda tek gezinme olur ve en fazla 3 otomasyon sayfası açılır. Kullanıcının sekmelerine dokunulmaz. Açılan sayfalar her çıkışta kapatılır.
- **Oturum güvenliği:** Oturum, CSRF, sürüm ve çakışma (409) denetimleri her yazımda korunur.
