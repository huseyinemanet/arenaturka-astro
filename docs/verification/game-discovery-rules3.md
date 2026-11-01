# Oyun keşfi: rules-3 yerel doğrulaması

## Teslim sınırı

Canlı deployment, canlı migration veya görünürlük değişikliği yapılmadı. Gerçek API koşuları boş ve geçici SQLite veritabanlarında, `game_cards_visible=0` ile çalıştı. Haberler canlıdan salt okunur bağlantıyla alındı; kimlik bilgileri özel yerel ortam dosyasında kaldı. Yeni servis, AI sağlayıcısı veya bağımlılık eklenmedi.

## Davranış

- IGDB `game_type` ve `parent_game.id/name/alternative_names` alanları kullanılıyor. Eski `category` alanına bağımlılık yok. [IGDB alan sözleşmesi](https://api-docs.igdb.com/#game) kontrol edildi. Çoklu tam isim sonucunda yalnız doğrulanmış doğrudan ana oyun/DLC/güncelleme ailesi ve açık haber bağlamı seçim yapabilir. İlgisiz veya eksik ilişkilerde kart yok.
- Çocuk kaydın ana oyundan miras aldığı genel alias, çocuk oyunun kimliği olarak kataloğa yazılmıyor. Açık çocuk başlığı ve giriş metni, doğrulanmış ana oyun etiketiyle desteklenebiliyor. Yerel alias kaynağı korunuyor.
- Tarih, açık yıl/erteleme ifadesi ve yama bağlamındaki ondalıklı sürüm numarası devam oyunu sayılmıyor. Gerçek numaralı/Roma rakamlı devam oyunları, remake/remaster ve tanınmayan özel isim uzantıları korunuyor. Ana oyun kartı, ilk cümlede açıkça adı geçen DLC/genişlemeye otomatik ikame edilmiyor.
- Sayıyla biten, çok kelimeli oyun adlarında sıkıştırılmış hashtag desteği var. `#Helldivers2` destek kanıtı olabilir; tam oyun adı başlık ve girişte yine gerekli. Sıkıştırılmış ad birden çok kayda gidiyorsa kabul edilmiyor. Genel kelimelere hashtag yoluyla ek güven verilmez.
- `not_found`: sorguda tam isim/alias sonucu yok; 7, 30, sonra 90 gün. Bu, oyunun IGDB'de kesinlikle bulunmadığı anlamına gelmez.
- `ambiguous`: tek kimlik doğrulanamayan birden fazla kayıt; 30 gün.
- `context_rejected`: kayıt var fakat haber bağlamı yeterli değil; 90 gün.
- API hataları ayrı `error` durumunda geri çekilmeli yeniden deneniyor. Yetkilendirme hatası araştırmayı duraklatıyor. Yeni içerik sürümü, yeni aday-haber bağlantısı veya yönetici isteği beklemeyi kaldırabiliyor.
- Admin ekranında son 100 adayın durumu, nedeni ve Türkiye saatiyle sonraki denemesi var; haber seçildiğinde liste o habere daralıyor. Bağlantısız adayın boş iş üretmesi engellendi.
- Katalog değişiklikleri 30 saniyelik sessizlik penceresinde birleşiyor; sürekli değişimde bekleme 120 saniyeyi geçmiyor. Aktif tarama kendi epoch/üst kayıt sınırını bitiriyor; yeni değişiklik imleci sıfırlamıyor, gerekiyorsa sonraki geçişte önceki kayıtlar tekrar ele alınıyor. Yeni haberler önce, arşiv en fazla 20 kayıtlık parçalar halinde işleniyor. Aynı alias tekrar kaydı ve yalnız görsel metadata yenilemesi tarama başlatmıyor; kimlik ilişkisi değişikliği başlatıyor.

## Yöntem ve örneklem sınırı

Önce mevcut kusurları yeniden üreten testler başarısız çalıştırıldı; sonra düzeltmeler yapıldı. Bağımsız içerik kontrollerinde görülen ek kimlik hataları da önce başarısız regresyonlarla sabitlendi. Önceki 20 haberin kimlikleri ve başlıkları eski raporla doğrulandı. Eski raporda gövde hash'i olmadığı için önceki koşudan beri metinlerin hiç değişmediği kanıtlanamaz; bu koşunun içerik hash'leri sonuç kaydında tutuluyor.

Beklenen oyunlar sonuçlar görülmeden haber başlığı/gövdesinden etiketlendi. Sonuçlar IGDB kimliğiyle elle değerlendirildi; örneğin `NTE: Neverness to Everness` ad farkı hata sayılmadı. Doğruluk = doğru kart / gösterilen kart. Kapsama = doğru kart / kart için uygun haber. Çok oyunlu, stüdyo/şirket, anime ve platform haberleri tek oyun kartına uygun sayılmadı. Hedefli ve kronolojik küçük örneklemler arşivi temsil etmez; gözlenen sıfır yanlış pozitif üretimde %100 doğruluk garantisi değildir.

İlk genişletilmiş rules-3 koşusunda hedefli sette 19 doğru/0 yanlış ve 21 istek görülse de bu **nihai teslim sonucu değildir**. Ek 20 haberde eski oyuna yanlış remaster eşleşmesi bulundu. Sonraki grupta bilinmeyen alt sürümler için de benzer risk görüldü. Koruma sıkılaştırıldı; kapsama uğruna bu hatalar kabul edilmedi. Düzeltmede kullanılan ek setler artık dokunulmamış holdout olarak sunulmuyor.

## Sonuçlar

| Koşu | Uygun haber | Doğru kart | Yanlış kart | Doğruluk | Doğru kapsama | API isteği |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Önceki aynı 20 haber | 19 | 10 | 0 | %100 | %52,6 | 36 |
| Nihai kodla aynı 20 haber | 19 | 15 | 0 | %100 | %78,9 | 28 |
| Nihai kodla ek 10 haber | 9 | 7 | 0 | %100 | %77,8 | 18 |

Hedefli sette kapsama 26,3 yüzde puan arttı; API isteği %22,2 azaldı. Nihai iki koşu aynı motor kaynak hash'ini taşıyor: `fd597d7900daed6551bda7a3ec9f5e7932b81000aaac991ad54aacf3d8f7841a`. İkisinde de API hatası ve 429 sayısı sıfır. İlkinde 13, ikincisinde 7 oyun keşfedildi. Boş kataloglar birbirinden bağımsızdı; yerel alias veya hazır oyun kaydı verilmedi.

Aynı 20 haberde kart gösterilmeyenler:

- **4504, Warframe Tau:** Warframe ana kaydı ve The Old Peace ilişkisi doğrulansa da bu ilişki Tau kimliğini doğrulamıyor. Belirsiz özel isim uzantısında kart yok. Warframe grafik ayarları haberi **2717** doğru ana oyuna eşleşti.
- **4484, Monster Train 2 / The Punished:** ilk cümlede açık DLC kimliği var. Genel ana oyun kartına düşülmedi.
- **4481, Deep Rock Galactic: Survivor / Knockout:** açık ek içerik kimliği; ana oyun yerine güvenli çekimserlik.
- **4332, Helldivers 2 / GameGuard:** güvenlik yazılımı adı mevcut korumada doğrulanmamış başlık uzantısı sayılıyor. Bu bilinen bir yanlış negatif. Diğer Helldivers 2 haberi **4489**, sıkıştırılmış hashtag ile doğru eşleşti.
- **4511, Red Barrels / Outlast:** stüdyo/franchise konusu, tek oyun için uygun değil; doğru çekimserlik. Uygun haber paydasına alınmadı.

Ek 10 haberde **4447 STALKER 2** sorgusu birden fazla kayıtla çakıştı; noktalı etiket yazımı da tek bir tam kaydı doğrulamadı; **4446 WoW Forever** ayrı sürüm kimliği doğrulanamadığı için boş kaldı. **4453 War Thunder ve Mobile** iki sürümü birlikte kapsadığından tek kart verilmedi ve uygun haber paydasına alınmadı. Bu ek içerik grubu da geliştirme sırasında incelendiği için istatistiksel olarak dokunulmamış holdout iddiası yapılmıyor.

Ara doğrulamalar ayrıca 40 farklı haberi kapsadı. İlk ek 20'de eski motor 5 doğru/1 yanlış kart (46 istek) verdi; remaster korumasından sonra 5 doğru/0 yanlış (53 istek) kaldı. Doğru kapsama 5/14 ile değişmedi; yanlış kart kaldırıldı, API kullanımı bu grupta arttı. İkinci ek 20'de sıkılaştırma sonrası 5 doğru/0 yanlış, 5/14 doğru kapsama ve 56 istek görüldü. **4471 The Long Dark: Iron Road**, yanlış ana oyun yerine doğrulanmış genişleme kimliğine (423916) eşleşti. Ek setler, kısaltmalar ve IGDB'de bulunan ama haberle doğrulanamayan adlarda kapsamanın halen düşük olduğunu gösteriyor. Nihai korumalar altında bu koşularda kabul edilen kimlikler ayrıca yerel olarak yeniden kontrol edildi.

[Haber bazlı kısa sonuç kaydı](game-discovery-rules3-metrics.json) beklenen/gerçek kimlikleri, içerik hash'lerini, durumları, aday nedenlerini ve tekrar zamanlarını içerir. Tarihler ölçüm anının planlarıdır; canlı kuyruğun durumu değildir.

## Kontroller ve uyumluluk

- Önce başarısız regresyonlar, ardından 31/31 oyun testi başarılı.
- `npm run verify:release`: 557/557 uygulama testi; typecheck 0 hata/0 uyarı; production build başarılı. Araç mevcut kod için 202 hint bildiriyor.
- Python deployment testleri: 44/44 başarılı. Bu komut deployment yapmaz.
- v21 -> v22 yükseltme, ledger/veri koruma ve eski okuyucu/yazıcı kontrolü başarılı. Gerçek önceki üretim container'ı ile release kapıları bu yerel çalışmanın kapsamında çalıştırılmadı.
- Admin aday listeleme sorgusu izole gerçek test verisi üzerinde çalıştırıldı. Bu teslimde tarayıcıyla admin görsel kontrolü yapılmadı; mevcut tablo ve kontrol sınıfları korundu.


Migration 0022 yalnız zamanlama kolonları ekler; önceki migration ve checksum kayıtları değişmez. v21 üzerinde veri koruma, v22 yükseltme ve v21 okuyucu/yazıcı uyumluluğu izole veritabanında test edilir. Mevcut sürüm, lease, manuel kilit, silme, API kesintisi, yeni haber önceliği ve eşzamanlı katalog değişimi kontrolleri korunur.

Gerçek API istek sayıları OAuth dahil tamamlanan koşu bazındadır. Tanısal ve geliştirme sırasında yarıda kalan koşular bu karşılaştırmaya dahil değildir; tablolar tüm oturumun toplam kullanımını temsil etmez. Geçici veritabanları her koşunun `finally` aşamasında silinir. Tam içerik/API dökümleri ve geçici eski kaynak modülleri teslim sonunda temizlenir; yalnız kısa doğrulama kayıtları tutulur.
