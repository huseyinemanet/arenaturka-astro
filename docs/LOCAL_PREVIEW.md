# Lokal içerik önizlemesi

`npm run dev:sync` canlıdan tek yönlü veritabanı ve medya kopyası alır, doğrular ve
127.0.0.1:4345 üzerinde çalıştırır. Canlı veritabanı yalnız `mode=ro` ile açılır;
yazma, migration, checkpoint, deploy veya canlı durum dosyasına güncelleme yapılmaz.
Sunucudaki geçici SQLite kopyası RAM'de tutulur ve aktarım sonunda silinir.

- Güncel lokal veri: `data/local-preview/`.
- Önceki lokal veri ve taslaklar: `data/local-preview.previous/`.
- Son aktarım özeti: `data/local-preview-control.json`.
- Yeniden başlatma: `npm run dev:local`.

Aktarım bozuk veya şema uyumsuzsa çalışan lokal veri değiştirilmez. Yeni sunucu
açılamazsa eski lokal veriyle tekrar başlatılır. Her yenileme lokal içerik
çalışmalarını önceki kopyaya taşır; canlıya hiçbir lokal değişiklik göndermez.
Önceki kopyada saklamak istediğiniz eski taslakları bir sonraki yenilemeden önce alın.

Canlı SMTP, OAuth, Cloudinary veya diğer sağlayıcı sırları kopyalanmaz. Lokal başlatıcı
bu ayarları `.env` dosyalarından da devralmaz. Üretim oturumları, giriş bağlantıları,
e-posta ve arka plan iş kuyrukları temizlenir. Yalnız mevcut `Tasarım önizlemesi`
yönetici oturumu lokal kopyadan korunur. Üretim parolalarıyla giriş kapalıdır.
Satış ayarı yerel kopyada kapalıdır. İçerik ve bakım worker’ı çalışır; mail worker’ı başlatılmaz. Site staging
olarak çalışır ve arama motorlarına kapalıdır. Teknik ölçümler canlı sunucunun değil,
lokal çalışma ortamının durumunu gösterir.

İlk geçişte `--previous-data-dir` parametresiyle mevcut eski geçici önizleme korunabilir.
Normal yenilemede bu parametre gerekmez. Eski dış kaynak dizin otomatik silinmez;
önceki kopya doğrulandıktan sonra temizlenebilir. Bu işlem Mac kurtarma yedeklerinin
iki kopyalık saklama düzenini değiştirmez.

İçerik aktarımı için lokal content worker çalışır; mail worker başlatılmaz ve sağlayıcı bilgileri boş kalır. `dev:sync` yalnız kendisine kayıtlı content worker’ı durdurur, yerel kopyayı uyumlu migration’larla hazırlar ve doğru veri dizininde yeniden başlatır. Üretim aktarım kuyruğu ve geçici paket kayıtları lokal kopyadan temizlenir.
