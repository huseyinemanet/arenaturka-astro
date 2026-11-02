# Rules-5 yerel uygulama ve doğrulama

2 Kasım 2026. Bu rapor yerel ölçüm aşamasını kaydeder. Kullanıcı daha sonra doğrulama tamamlandığında canlıya yayın talimatı verdi; yayın sonucu resmi deploy/release-state.json kaydı ve teslim mesajıyla ayrıca doğrulanır. Ölçüm sırasında canlı ayarlar değiştirilmedi. Bütün deney veritabanlarında kart görünürlüğü `0` olarak doğrulandı. AI, yeni servis, bağımlılık veya migration eklenmedi. Manuel kararlar, worker lease/öncelik yapısı ve ortak kimlik doğrulama eşikleri korundu.

## Ana sonuçlar

Eski bağımsız B seti artık geliştirme setidir. Yeni bağımsız örneklem ayrı 100 içerikten oluşur. Sıcak koşu aynı yeni örneklemin eşleştirilmiş tekrarıdır, ikinci bağımsız örneklem değildir.

| Gerçek IGDB koşusu | Uygun | Doğru | Yanlış | Gereksiz | Kaçırılan | Kapsama | Katalog / başlangıç | HTTP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| baseline | 55 | 9 | 0 | 0 | 46 | %16.36 | 7 / 0 | 482 |
| dev | 55 | 15 | 0 | 0 | 40 | %27.27 | 11 / 0 | 509 |
| holdout | 59 | 10 | 0 | 0 | 49 | %16.95 | 10 / 0 | 511 |
| holdout-warm | 59 | 10 | 0 | 0 | 49 | %16.95 | 17 / 11 | 510 |

`baseline`: aynı geliştirme içeriği ve worker üzerinde Rules-4 dedektörü; eski raporla aynı 9 doğru / 0 yanlış / 482 istek yeniden üretildi. `dev`: Rules-5'in son karşılaştırma güvenlik testinden hemen önce başlayan gerçek koşusu. Son kaynak, eksiksiz kayıtlı yanıtlarla tekrar ölçüldü; aşağıdaki final replay satırı son kodun geliştirme sonucudur. `holdout` ve `holdout-warm`: son kaynakla gerçek IGDB koşuları.

Kapsama doğru/uygun içeriktir. Yanlış kimlik ve uygun olmayan içerikte gereksiz kart ayrı sayılır. Hiç gösterilmeyen kartlar doğruluğun paydasına girmez. Az sayıda doğru kart, üretimde %98 doğruluğun kanıtı değildir.

## Değişikliklerin ayrı katkısı

Aşağıdaki deneyler aynı 100 geliştirme içeriğinde, gerçek IGDB'den kaydedilmiş yanıtlarla, her varyantta ayrı boş veritabanıyla çalıştı. Eksik yanıtlar gerçek sağlayıcıdan tamamlandı ve son tekrarların tamamında eksik anahtar sıfırdı. Bu tablodaki işlemler simülasyondur; OAuth hariçtir ve ek HTTP olarak sayılmaz. Warm satırı hariç hazır katalog yoktur.

| Varyant | Doğru | Yanlış | Gereksiz | Kapsama | Katalog / başlangıç | Simüle sorgu | Önceki aşamaya göre doğru / sorgu farkı |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| baseline | 9 | 0 | 0 | %16.36 | 7 / 0 | 481 | Referans |
| query | 12 | 0 | 0 | %21.82 | 9 / 0 | 522 | +3 / +41 |
| operation | 15 | 0 | 0 | %27.27 | 11 / 0 | 508 | +3 / -14 |
| final | 15 | 0 | 0 | %27.27 | 11 / 0 | 508 | +0 / +0 |
| prune | 15 | 0 | 0 | %27.27 | 11 / 0 | 324 | +0 / -184 |
| warm | 15 | 0 | 0 | %27.27 | 11 / 11 | 502 | +0 / -6 |

`query`: başlık/girişten aday çıkarma, doğrulanmış metin tekrarına göre sıralama ve desteklenmeyen genel etiketleri eleme. `operation`: buna işlem ifadelerinin kimlik uzantısından ayrılması eklenir. `final`: dar işlem ifadesinin karşılaştırma kontrolünde ayrılması; ifadenin ardından gelen ikinci oyun gizlenmez. `prune`: final üzerine yalnızca ölçüm amaçlı sektör/oyun dışı erken eleme. `warm`: geliştirme soğuk koşusunda otomatik öğrenilmiş katalogla aynı geliştirme setini tekrar görme deneyi; bağımsız başarı kanıtı değildir.

Geliştirme setindeki altı kazanım: 91 Hearts of Iron IV, 4060 ARC Raiders, 83 Fallout 4, 162 Battlefield 6, 2838 ve 2833 Dota 2. Eski doğru kart kaybı veya yeni yanlış kart yoktur. Yakuza 0 (836) artık Hileleri ifadesinden kimlik engeli almıyor ancak kategori/etiket desteği yetersiz olduğu için kart yine boş. Apex Legends (2695) artık doğru sorgulanıyor; başlıktaki FPS ifadesi mevcut kimlik korumasında halen engel. 145 Battlefield 6 ses ayarları yazısı karşılaştırma filtresine takılmaya devam ediyor. Bu sınırlamalar gizlenmedi veya yeni eşiklerle aşılmadı.

Gerçek geliştirme HTTP maliyeti 482'den 509'a çıktı (%5,60 artış). Doğru kart başına maliyet yaklaşık 53,56'dan 33,93'e indi; bu, toplam isteklerin azaldığı anlamına gelmez. Erken eleme yalnız deneydir; üretimdeki worker'a taşınmadı.

Değişen içerik kimlikleri ve kazanım/kayıplar JSON raporunda ayrı listelenir. Aynı isimli oyunlar ilk sonuçtan seçilmez. Adaylar IGDB doğrulamasından ve ortak güvenlik kontrollerinden geçmeden karta dönüşmez.

## Sıcak katalog ve örneklem yöntemi

Sıcak başlangıç yalnızca geliştirme koşusunda otomatik kabul edilen oyunlardan üretildi. Yeni bağımsız örneklemin beklenen kimlikleri veya kendi soğuk koşusunun çıktıları başlangıç kataloğuna yüklenmedi. Başlangıç kimlikleri ve dosya hash'i JSON raporundadır. Katalog sütunu toplam oyun sayısıdır; yeni keşfedilen sayı toplamdan başlangıç sayısının çıkarılmasıyla bulunur.

Geliştirme setindeki 100 içeriğin tam snapshot hashleri önceki kayıtlarla aynıydı; yeni örneklemin 100 içerik hash'i de ön kayıtla doğrulandı. Önceki 570 içerik dışlandı. Kalan arşivden SHA256(seed:postId) sırasıyla 60 oyun, 20 teknoloji, 20 ekran/dizi/film içeriği seçildi; sonuçlara göre örnek değiştirilmedi. Bu, yalnızca haberlerden değil rehberlerden de oluşan tabakalı bir örneklemdir; site geneli ağırlıklı kapsama tahmini değildir. Etiketler `134fa47` commitinde, karşılaştırma güvenlik düzeltmesinden sonra yalnızca kaynak hash'i `62359d2` commitinde sabitlendi. Beklenen kimlikler değişmedi. Son kaynak `30602e4`; motor hash'i etiket dosyasında kayıtlıdır.

Etiketleyen ve geliştiren aynı asistandır. Metinler etiketleme sırasında aynı geliştirici tarafından görüldü; yalnız motor sonuçları gizli kaldı. Bu, dış değerlendiricili tam kör doğrulama değildir. İkinci insan doğrulaması yapılmadı; kullanıcı tek değerlendirici sınırıyla ilerlemeyi kabul etti. Haberlerin dünya hakkındaki iddiaları fact-check edilmedi, metnin anlattığı oyun kimliği değerlendirildi. Java/Bedrock açıkça ayrıldığı yazılarda yalnızca ilgili kimlik kabul edildi; sürümsüz genel Minecraft içeriklerinde iki kimlik de kabul edilebilir. Zoo Tycoon yazısındaki klasik hileler 2001 Blue Fang kimliğiyle etiketlendi; 2013 oyunuyla eşdeğer sayılmadı. Path of Exile başlığında 2 eksik olan 320 numaralı içerikte girişte açıkça Path of Exile 2 geçtiğinden eski oyun kabul edilmedi.

Yeni örneklemde DLC/genişleme, devam oyunu ve karşılaştırma sınıfları için bağımsız genelleme yapacak örnek yoktur. Bu ayrımlar mevcut regresyonlarda korunur; yeni setin sonucu tüm oyun kimliği ilişkilerine genellenmez.

## Yeni örneklemde kategori sonuçları

API payı, ortak isteğin ilişkili kategoriler arasında eşit dağıtımıdır; her gerçek koşuda ayrıca ortak OAuth isteği vardır. Paylaştırma sağlayıcının hesap kotası değildir.

### holdout

| Sınıf | Toplam / uygun | Doğru | Yanlış | Kaçırılan | Gereksiz | Kapsama | API payı |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| single | 56 / 56 | 10 | 0 | 46 | 0 | %17.86 | 245.00 |
| dlc | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| update | 3 / 3 | 0 | 0 | 3 | 0 | %0.00 | 19.00 |
| sequel | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| comparison | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| industry | 41 / 0 | 0 | 0 | 0 | 0 | Yok | 246.00 |

### holdout-warm

| Sınıf | Toplam / uygun | Doğru | Yanlış | Kaçırılan | Gereksiz | Kapsama | API payı |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| single | 56 / 56 | 10 | 0 | 46 | 0 | %17.86 | 244.00 |
| dlc | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| update | 3 / 3 | 0 | 0 | 3 | 0 | %0.00 | 19.00 |
| sequel | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| comparison | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0.00 |
| industry | 41 / 0 | 0 | 0 | 0 | 0 | Yok | 246.00 |

## Kaçırılma nedenleri

**holdout**

- Devam oyunu, sürüm veya ek içerik kimliği doğrulanamadı: 18
- Doğrulanmış oyun adı bulunamadı: 19
- Karşılaştırma veya çok konulu başlık: 8
- Ana oyun icin baslik, giris ve kategori/etiket destegi yetersiz veya celiskili: 4

**holdout-warm**

- Devam oyunu, sürüm veya ek içerik kimliği doğrulanamadı: 21
- Doğrulanmış oyun adı bulunamadı: 14
- Karşılaştırma veya çok konulu başlık: 8
- Ana oyun icin baslik, giris ve kategori/etiket destegi yetersiz veya celiskili: 6

Nihai neden “oyun adı bulunamadı” ise bu IGDB'de kayıt olmadığı anlamına gelmez; katalog kabulü, sorgu üretimi veya bağlam reddi de buna yol açabilir. Aday bulma artışı, diğer kimlik kontrollerinden geçileceği garantisi değildir.

## API kullanımı ve doğrulama

Yerel doğrulama deneylerinde gerçek HTTP toplamı **2031**: taban 482, geliştirme 509, yeni soğuk 511, yeni sıcak 510, beklenen yeni kimliklerin sağlayıcı doğrulaması 8, eksik replay yanıtlarını toplama 11. Replay sayaçları bu toplama tekrar eklenmedi.

Son kaynakta tam uygulama testleri, oyun regresyonları, typecheck, production build/strict origin kontrolü ve yerel deployment betiği testleri tamamlandı. Sayılar JSON raporundadır. Deployment testlerinin geçmesi canlıya deployment yapıldığı anlamına gelmez. Manuel kilit, içerik sürümü, lease kaybı, API kesintisi ve geçmiş kimlik güvenliği testleri mevcut paket içinde korundu.

Geçici veritabanları, arşiv ihracı, ham yanıtlar, varyant dosyaları ve build çıktıları doğrulama sonunda temizlendi. Kalıcı veriler ve özel ortam dosyaları korunur. Kaynak ve ölçüm kayıtları Git üzerinden teslim edildi.

Bu teslim Rules-5 ile sınırlıdır. Rules-6/7 veya AI entegrasyonu otomatik başlatılmadı. Kalan kapsam sorunu için sonraki karar, bu ölçümler üzerinden ayrıca verilmeli.

## Bağımsız örneklemde erken eleme deneyi

Aynı bağımsız örneklemin eksiksiz kayıtlı yanıtlarla tekrarında 10 doğru, 0 yanlış ve 510 simüle sorgu vardı. Ayrı erken eleme deneyinde 10 doğru, 0 yanlış ve 341 simüle sorgu kaldı. Ek HTTP yoktu. Erken eleme uygulama worker'ına etkinleştirilmedi.

Sıcak başlangıç yeni örneklemde ek doğru kart kazandırmadı: iki gerçek koşuda da 10/59 uygun içerik (%16,95), 0 yanlış, 0 gereksiz kart. Soğukta 10 oyun keşfedildi; sıcak başlangıç 11 oyun içeriyordu ve toplam 17 oyuna ulaştı (6 yeni oyun). HTTP 511 ve 510. Katalog büyüklüğü tek başına kalan bağlam/kimlik engellerini çözmüyor.
