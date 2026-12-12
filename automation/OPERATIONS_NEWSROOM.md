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
