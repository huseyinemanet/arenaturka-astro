# Oyun çıkış takvimi

Takvim, IGDB taraması ve e-posta ayrı anahtarlardır. İlk kurulumda üçü de kapalıdır.
Yönetici ayarları /admin/cikis-takvimi?sekme=ayar adresindedir. Mevcut oyun
kataloğu korunur. 0032 yalnız pozitif IGDB kimliklerini yenileme sırasına ekler.
0033 eski sürümde de çalışan SQL tetikleyicileriyle HTML önbelleğini geçersiz kılar.

## Veri kontrolü

- IGDB taraması oyun worker'ının mevcut hız sınırı ve görev kilidini kullanır.
  Eski kayıtlarda tarih kesinliği bilinmediğinden ilk dolum sağlayıcıdan tekrar okunur.
  Bir parti en çok 20 oyun işler. Geniş tarama son kimlikten devam eder.
- Boş değer, yıl, yıl ve çeyrek, yıl ve ay, tam gün farklı anlam taşır.
  Geri sayım ve ICS için tam gün gerekir. Avrupa kayıtları yerel kapsam
  onaylanana kadar gizlidir. Kaybolan bir kayıt tek başına iptal sayılmaz.
- Bekleyenler sekmesinde kilitli kayıtların farkları, gizli kayıtlar ve geçmişte kalan
  planlı tarihler kontrol edilir. Tarih değişikliği tek başına erteleme haberi üretmez.
  İptal, erteleme ve platform çıkışları editör tarafından doğrulanabilir.
- Takvim görünür olmadan önce ilk dolum, bekleyenler, oyun bağlantıları ve platform
  filtreleri kontrol edilebilir. Takvim, oyun profili, ana sayfa ve haber kartları ortak
  görünürlük ayarını kullanır. Haber önerileri yayın oluşturmaz.

## Üyelik

/api/takvim kişisel durum ve CSRF korumalı takip, oy, tercih, bildirim ve abonelik
işlemlerini sunar. ICS için ics parametresi çıkış kimliğidir. abonelik parametresi
özel erişim bağlantısıdır. Paylaşılmamalı, kayıt ve analitik raporlarına eklenmemelidir.
Üye /hesabim/takvim üzerinden anahtarı iptal edebilir veya yenileyebilir.
Tekil takvim indirmeleri otomatik güncellenmez.

E-posta sadece etkin üyelik, açık tercih, geçerli takip ve güncel kayıtla gönderilir.
Mail worker önce hesap ve iletişim kuyruğuna bakar. Bildirimler SMTP bilgisi ya da
adres saklamaz. E-posta teslimi için bildirim kimliği sabit kalır. Yerel kopya
hazırlanırken kişisel takvim verileri temizlenir ve gönderim devre dışı bırakılır.

## Doğrulama

- npm run verify:release
- Derlemeden sonra node scripts/check-release-calendar-http.mjs
- python3 -m unittest discover -s deploy -p 'test_*.py'

HTTP testi geçici bir veritabanı ve yalnız yerel sunucu kullanır. Mail worker
başlatmaz. Görünürlük, kişisel yanıtlar, CSRF, abonelik iptali ve eşzamanlı
düzenleme kontrol edilir.
