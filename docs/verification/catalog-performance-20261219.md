# Oyun performansı · 19 Aralık 2026

Yerel Node 26.15.1, 0b85fa9 kaynak sürümü, SQLite çevrim içi kopyası, 36.282 oyun ve 62.936 çıkış. Bütünlük kontrolü geçti. Testlerde canlı veritabanına yazılmadı. Sunucudaki izole yayın ölçümleri farklı donanımda çalışıyor.

## İşlem ölçümleri

Üç ayrı süreçte ilk katalog liste çağrısının ortancası 313 ms, yeni 48 kartlık sayfada 94 ms. İlk sayfa sonrasında süreçte tutulan JS belleği yaklaşık 110 MiB ve 11 MiB. Hazır dizinde benzer oyunları hesaplama ortancası yaklaşık 48 ms ve 6 ms. İlk benzerlik dizini oluşturma yeni yolda yaklaşık 216 ms sürüyor. Eski sonuçlarla 756 sayfa, 36 takvim sorgusu ve 18 sabitlenmiş öneri senaryosu karşılaştırıldı.

İlk öneri verisi hazırlığı pahalı kalıyor. Tek oyun seçimi yeni yolda doğrudan sorgu kullanıyor. Filtreli takvimde ilk ortak dizin hazırlığı da sürüyor. Grand araması sıcak dizinde yaklaşık 75 ms'den 3 ms'ye indi.

## Yerel HTTP deneyi

Üretim derlemesi ve izole kopyada her 500 ms'de bir beş eşzamanlı GET. İlk çağrılar ayrı tutuldu. Her turda ayrı SQLite bağlantısında test tablosuna bir güncelleme yapıldı. Bu işlem editör kaydını veya gerçek bir arka plan işini temsil etmez. Çalışan sürüm 3468ddd. 1.000 turda 5.000 başarılı HTTP yanıtı. Süreler yanıt gövdesi dahil ms.

| Yol | İlk | p50 | p95 | p99 |
|---|---:|---:|---:|---:|
| Ana sayfa (hazır) | 21 | 89 | 96 | 101 |
| Oyunlar | 447 | 49 | 55 | 59 |
| Takvim araması | 432 | 73 | 79 | 84 |
| Ne Oynasam | 325 | 17 | 24 | 30 |
| Kimlik sorgusu | 2 | 18 | 25 | 31 |

## Sentetik ölçek

Ayrı süreçlerde tek koşu. Eski tam liste ilk çağrısı ile yeni 48 kartlık ilk sayfa karşılaştırılıyor. Tekrarlamak için OPERATIONS.md içindeki check-game-scale komutları kullanılır.

| Oyun | Eski ms | Yeni ms | Son sayfa ms | Düzenleme sonrası ms |
|---|---:|---:|---:|---:|
| 50.000 | 226 | 89 | 41 | 18 |
| 100.000 | 471 | 176 | 95 | 44 |
| 500.000 | 2.429 | 996 | 464 | 187 |

500 bin oyunda adres dizinini kurma ve derin sayfalama halen büyüyor. Bu ölçüm tam site kapasitesi göstermez. Yeni testte 500 bin satırlık süreçte görülen en yüksek RSS 180 MiB. Üretim kilidi için yaklaşık 100 ms aralıklı 600 pasif örneğin 13'ünde yazıcı görüldü. Bu sonuç kilit sürelerini veya zaman aşımı oranını belirlemez. PostgreSQL geçişi için henüz yeterli kanıt yok.
