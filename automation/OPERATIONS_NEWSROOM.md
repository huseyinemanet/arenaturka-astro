# Mac haber otomasyonu

Tek launchd ajanı 08.00 ve 10.00–18.00 saatlerinde ve beş dakikalık aralıklarla çalışır.
Süreç kilidi bütün taramayı ve modeli kapsar. Son 24 saatin eksik saatleri kalıcı telafi listesine alınır.
Güncel saat önce, ardından en eski eksik saat işlenir. Gece yayın başlatılmaz.
Başarısız turdan sonra 30 dakika beklenir. Önceki CMS kimlikleri ve iş listeleri korunur.

Tanı için newsroom.py health, catchup-plan, review-list ve summary komutlarını kullanın.
Bu komutlar model veya CMS çağırmaz. Durum dosyası sıfırlanmaz.
Günlük raporlar özel .editorial/reports klasörüne yazılır.
Yayın sayısı CMS makbuzu ve çerezsiz anonim doğrulama birlikte bulunduğunda hesaplanır.

Geçici bekleme kaydı pending durumunda transient engeliyle yapılır.
retry_after verilmezse 1, 3, 6 saat sonra tekrar denenir. Dördüncü hata incelemeye ayrılır.
Kaynak yayın tarihi veya ilk görülme tarihi 72 saati geçen adaylar inceleme listesindedir.
Belirsiz CMS yazıları önce uzlaştırılır. Eski kayıtlar silinmez.
Model sınırı 30 dakika, yeni aday başlatma sınırı 25 dakikadır.
Bölüm başına üç aday değerlendirilir. Boş kontenjan dönüşümlü paylaşılır.

Devreye almadan önce Python newsroom testleri ve medya testleri çalıştırılır.
install-macos.sh install aktif tur bittikten sonra çalıştırılır.
Geri dönüş önceki Git sürümüyle yapılır. Yayınlar ve çalışma kayıtları geri alınmaz.
İlk on normal tur ile yedi günlük karşılaştırma zaman içinde raporlardan doğrulanmalıdır.

## Doğrulanan kaynak ve medya sorunları

12 Aralık 2026 kontrolünde TechRadar ve Tom's Hardware HTTPS feeds.xml adresleri,
Tamindir ve The Hacker News için FeedBurner RSS alan adı, Jalopnik için www alan adı
doğrulandı. Makale adresi ve RSS alan adı ayrı doğrulanır.
Variety ve TechCrunch için farklı tarihli ikinci RSS sayfası doğrulandı.
Yalnız yayınevinin verdiği sonraki bağlantı veya doğrulanmış sayfa şablonu izlenir.
Sayfa sınırı dörttür. Tarama hazırlığı dört dakikayla sınırlandırılır.
Kapsanmayan zaman aralığı doğrulanmış gösterilmez.

Üretim indirme koduyla yapılan salt okunur kontrolde Android Authority, Teknoblog ve
Siliconera görselleri HTTP 403 döndürdü. Bu sonuç CMS'nin 502 yanıtının içindeki gerçek
kaynak reddidir. Aynı dosyanın boyut/kırpma varyantı tekrar denenmez.
Geçici hata bir turda en fazla iki gerçek isteğe yol açar. Kaynak reddi 24 saat saklanır.
Resmi alternatif kaynak aranır. Kapak zorunluluğu ve erişim politikaları korunur.

## Çalışma, rapor ve takip

Claude alt süreçleri ayrı süreç grubunda yönetilir. Zaman sınırı, gece sınırı veya
sinyal durumunda yalnız o çalışmaya ait grup sonlandırılır.
Claude 429 çıktısında yenilenme saati varsa İstanbul saatine göre ertelenir.
Saat yoksa 30 dakika beklenir. Bu bekleme model düzeyindedir.
Diğer teknik hataların beklemesi çalışma saatine aittir ve sonraki normal saati engellemez.

read-article, save-draft ve verify-anon sonuçları otomatik aşama kaydı oluşturur.
reconcile-event yalnız CMS okuması yapar. Kayıt bulunamazsa yeniden oluşturmaz.
Güncel kaynak/görsel kanıtı olmadan eski metin doğrudan yayımlanmaz.

daily-report --date YYYY-MM-DD günlük ölçümleri verir.
summary --slot YYYY-MM-DDTHH çalışma sayımlarını verir.
health, catchup-plan ve review-list salt okunur tanıdır.
Günlük raporlar bölüm dağılımı, bekleme nedenleri, kaynak sorunları, medya başarı oranı,
ortalama süre, model hataları ve telafi bilgilerini içerir.
Eski kayıtlarda eksik ölçümler unknown veya null görünür.
monitoring.json ilk on normal çalışmayı, önceki yedi günü ve yeni yedi günü takip eder.
Son saat için 24 saat telafi fırsatı dolmadan yedi günlük karşılaştırma tamamlanmış sayılmaz.
Bu sohbete bağlı saatlik takip, iki değerlendirme bildirilince kendini durdurur.
