# Rules-4 yerel uygulama ve doğrulama raporu

2 Kasım 2026. **Canlı deployment yapılmadı.** Gerçek API koşuları izole boş kataloglarda, `game_cards_visible=0` ile yapıldı. Canlı ayarlara dokunulmadı.

## Sonuç

Kimlik koruması önceki Romancing SaGa yanlışını engelledi; hashtag ve aynı kimliğin alias kanıtlarını birleştirme gelişim setinde kapsama kazandırdı. Ancak ilk yeni bağımsız örneklem üç yanlış LoL kimliği üretti. Bu başarısızlık saklanmadı: genel kısa-ad koruması eklendi, ilk örneklem geliştirme setine ayrıldı ve farklı bir bağımsız 100 içerik daha test edildi.

| Koşu, her biri 100 içerik | Uygun | Doğru | Yanlış | Kaçırılan | Gereksiz kart | Kapsama | Gerçek HTTP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Önceki Rules-3, artık geliştirme seti | 77 | 22 | 1 | 54 | 0 | %28,57 | 223 |
| Rules-4 aynı geliştirme seti, son kısa-ad korumasından önce | 77 | 29 | 0 | 48 | 0 | %37,66 | 343 |
| İlk bağımsız A, kısa-ad korumasından önce, başarısız | 59 | 2 | 3 | 54 | 0 | %3,39 | 540 |
| Son motorla yeni bağımsız B | 55 | 9 | 0 | 46 | 0 | %16,36 | 482 |

Son motorun geliştirme setindeki 29/0 sonucu eksiksiz kaydedilmiş gerçek yanıtlarla tekrar doğrulandı; bu tekrar yeni HTTP koşusu değildir. B'de 45 uygun olmayan içerikte kart gösterilmedi. Gözlenen doğruluk 9/9 olsa da bu küçük sayı %98 üretim doğruluğunu kanıtlamaz. A ile B farklı içeriklerdir; 2'den 9'a artış kısa-ad düzeltmesinin nedensel kazancı diye yorumlanamaz. A'nın aynı katalogla çevrimdışı tekrarında yalnızca 3 yanlış engellendi, 2 doğru korundu.

Kapsama = doğru / kart için uygun içerik; doğruluk = doğru / gösterilen kart. Yanlış kimlik ile uygun olmayan içerikte gereksiz kart ayrı sayılır. Eski geliştirme setindeki 3 ve A'daki 1 çözülemeyen sağlayıcı kimliği kapsama paydasında kaldı. B'deki 55 hedefin tamamı sağlayıcıda doğrulandı.

## Kategori sonuçları ve API maliyeti

İstekler birden fazla kategoriyle ilişkili olabilir. “Temas” o kategoriye dokunan istek sayısıdır ve toplanamaz; “Pay” ortak isteğin kategoriler arasında eşit dağılımıdır. Her koşuda ayrıca 1 ortak OAuth isteği vardır. Hata ve 429 sayıları üç ana gerçek Rules-4 koşusunda sıfırdır.

### Geliştirme 100

| Kategori | Toplam / uygun | Doğru | Yanlış | Kaçırılan | Gereksiz | Kapsama | API temas / pay |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| single | 27 / 27 | 10 | 0 | 17 | 0 | %37.04 | 86 / 81.50 |
| dlc | 7 / 7 | 0 | 0 | 7 | 0 | %0.00 | 37 / 34.50 |
| update | 39 / 39 | 19 | 0 | 20 | 0 | %48.72 | 121 / 117.00 |
| sequel | 5 / 4 | 0 | 0 | 4 | 0 | %0.00 | 27 / 25.00 |
| comparison | 10 / 0 | 0 | 0 | 0 | 0 | Yok | 50 / 47.00 |
| industry | 12 / 0 | 0 | 0 | 0 | 0 | Yok | 40 / 37.00 |

### Başarısız bağımsız A

| Kategori | Toplam / uygun | Doğru | Yanlış | Kaçırılan | Gereksiz | Kapsama | API temas / pay |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| single | 55 / 55 | 2 | 2 | 51 | 0 | %3.64 | 278 / 269.50 |
| dlc | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0 / 0.00 |
| update | 4 / 4 | 0 | 1 | 3 | 0 | %0.00 | 23 / 20.00 |
| sequel | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0 / 0.00 |
| comparison | 3 / 0 | 0 | 0 | 0 | 0 | Yok | 22 / 20.00 |
| industry | 38 / 0 | 0 | 0 | 0 | 0 | Yok | 239 / 229.50 |

### Son bağımsız B

| Kategori | Toplam / uygun | Doğru | Yanlış | Kaçırılan | Gereksiz | Kapsama | API temas / pay |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| single | 48 / 48 | 5 | 0 | 43 | 0 | %10.42 | 233 / 222.17 |
| dlc | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0 / 0.00 |
| update | 7 / 7 | 4 | 0 | 3 | 0 | %57.14 | 24 / 21.17 |
| sequel | 0 / 0 | 0 | 0 | 0 | 0 | Yok | 0 / 0.00 |
| comparison | 2 / 0 | 0 | 0 | 0 | 0 | Yok | 15 / 11.33 |
| industry | 43 / 0 | 0 | 0 | 0 | 0 | Yok | 235 / 226.33 |

Bu görevde hazırlık/kimlik doğrulama 42, ara geliştirme koşusu 349, ana geliştirme koşusu 343, A 540 ve B 482 olmak üzere **1.756 gerçek HTTP isteği** yapıldı. Tarihsel Rules-3'ün 223 isteği bu toplama dahil değildir. Replay ve sabit-katalog dedektör tekrarları ek HTTP tüketmedi. B 624,346 saniyede tamamlandı ve 7 oyunluk katalog oluşturdu.

## B'de kaçırılan 46 uygun içeriğin incelenmesi

Bunlar nihai motor karar nedenleridir, birbirini dışlayan gruplardır. “Doğrulanmış ad bulunamadı” IGDB'de oyun bulunmadığı anlamına gelmez.

| Nihai neden | İçerik |
| --- | ---: |
| Katalogda doğrulanmış oyun adı yok | 25 |
| Sürüm, devam oyunu veya ek içerik kimliği doğrulanamadı | 14 |
| Karşılaştırma / çok konu filtresi | 6 |
| Başlık, giriş ve kategori/etiket desteği yetersiz veya çelişkili | 1 |

Somut örnekler:

- **4060 ARC Raiders, 2695 Apex Legends, 2838 Dota 2:** ilk dört aday büyük ölçüde etiketlerle doldu. Örneğin 4060'ta `#ArcRaiders`, `#EmbarkStudios`, `#ExtractionShooter`, `#RewardPass` sorgulandı; boş katalogda boşluklu resmi oyun adı sorgulanmadı. Hashtag kanıtı iyileştirmesi ile sıfır katalogdan doğru arama adını üretmek farklı sorunlardır.
- **836 Yakuza 0, 83 Fallout 4, 781 Total War: Warhammer III:** doğru ad sorguları bulundu fakat bağlam reddedildi. Rehber başlığındaki Hileleri gibi devam eden kelimeler kimlik korumalarıyla çakışıyor. Bu korumaları topluca kaldırmak remake/sequel güvenliğini bozabilir.
- **162 Battlefield 6 Helikopter Kullanma Rehberi:** Battlefield 6 katalogda doğrulanmış olmasına rağmen başlığın devamı kimlik engeline takıldı. 14 kimlik engelinin tamamı aynı nedenden kaynaklanıyor diye yorumlanmamalı; Java/Bedrock ayrımı da bu grupta.
- **3676 Battlefield 6, 145 Battlefield 6 ses ayarları, 4419 Dead by Daylight kozmetikleri:** tek ana oyun için uygun etiketlenmelerine rağmen karşılaştırma filtresi kartı engelledi. 4419'da ayrıca Dead by Daylight ve Diablo sağlayıcı sonuçları belirsizdi; tek filtreyi değiştirmek otomatik olarak çözüm sağlamaz.
- **2690 ve 2807 Fortnite:** gerçek arama sonuçları `ambiguous` kaldı. İsim benzerliğinden birini seçilmedi.
- **2115 Minecraft:** katalogda oyun olmasına rağmen başlık/giriş/etiket kanıtı yeterli bulunmadı.

Sonraki deney önerisi, yeni özellik veya bu teslimde yapılmış değişiklik değildir: keşif adaylarında resmi başlık adına ayrılmış sınırlı bir yer; rehber başlığındaki işlem kelimeleri ile gerçek kimlik uzantısının ayrı değerlendirilmesi; karşılaştırma filtresinin ana konu kanıtıyla incelenmesi. Her biri ayrı regresyon, maliyet ve yeni bağımsız örneklemle sınanmalı. Tam isim aramasını her başarısız genel etikete uygulamanın maliyeti de ayrıca azaltılabilir. Güvenlik eşikleri topluca gevşetilmedi.

## Uygulanan degisiklikler

1. **Kimlik korumasi:** IGDB `remakes`, `remasters`, `expansions`, `dlcs` iliskilerindeki daha ozgul ad giriste geciyorsa eski oyunun kisa adi yeterli sayilmiyor. Iliskili oyun yerel katalogda olmasa da koruma calisiyor. Iliski metadata'si henuz gelmediginde iki nokta ile ayrilmis bilinmeyen ozel ad da guvenli bicimde reddediliyor. Bu kontrol oyun ismine ozel bir liste kullanmiyor.
2. **Kimlik bazinda kanit birlestirme:** Baslik, giris ve etiket kanitlari yalniz ayni oyun ID'sinin dogrulanmis alias'lari arasinda birlesiyor. Cakisma veya kimlik engeli baska alias ile silinemiyor. Ayni ID'nin daha uzun dogrulanmis adi yeni bir devam oyunu sanilmiyor. Rakamsiz bitisik hashtag icin cok kelimeli, en az sekiz karakterli dogrulanmis ad ve tekil sahiplik gerekiyor; onceki sayisal hashtag destegi korunuyor. Genel tek kelimeli hashtag korumalari gevsetilmedi.
3. **Icerik kimligi:** Mevcut DLC/guncelleme ana oyun iliskisi ve bilinmeyen surum korumalari devam ediyor; yeni iliskiler remake/remaster/genisleme durumunda ana oyuna dusmeyi engelliyor. Belirsiz durumda kart bos kaliyor. Her remake/DLC'nin dogru kaydini otomatik secme iddiasi yok; oncelik yanlis ana oyunu yayinlamamak.
4. **Tam ad aramasi:** Normal arama dogrulanabilir tam isim/alias sonucu vermezse en fazla bir ek tam isim/alternatif isim sorgusu yapiliyor. Bu, ilk sonucu otomatik kabul etmiyor; ayni baglam dogrulamasi ve ayni isimli oyunlarin belirsizlik kontrolu uygulanmaya devam ediyor.

Yeni servis, AI saglayicisi veya bagimlilik yok. Yeni `0023-game-exact-search.mjs` migration'i ikinci arama asamasini `exact_search` alaninda sakliyor. Eski migration'lar degismedi; minimum okuyucu sozlesmesi 15 olarak korundu. Ag istegi yazma transaction'i disinda, her worker turunda en fazla bir istek ve mevcut bir saniyelik kalici API araligiyla calisiyor. API kesintisi sonrasi tam arama asamasi korunuyor; tamamlanan denemede alan sifirlaniyor ve mevcut 7/30/90 gunluk durum bazli strateji devam ediyor. Yeni/değisen haber onceligi, lease kontrolu, manuel kilit, katalog taramalarini birlestirme ve admin ekranlari korundu.

[Resmi IGDB alan referansi](https://api-docs.igdb.com/#game) uzerinden iliski alanlari kontrol edildi. `game_type` ve mevcut yeni yas siniflandirmasi alanlari kullaniliyor; deprecated `category`/`status` alanlarina gecilmedi.

## Degisikliklerin ayri olcumu

Bu tablo, onceki 100 haber ve ayni sabit gercek IGDB kayitlariyla yapilan kontrollu dedektor olcumudur. Bos katalog kapsami veya yeni bagimsiz set sonucu degildir. Saglayici kayitlari iki hazirlik HTTP istegiyle alindi.

| Varyant | Dogru | Yanlis | Kimlik korumasina gore fark |
| --- | ---: | ---: | --- |
| Rules-3, ayni sabit katalog | 27 | 1 | Referans |
| Yalniz yeni kimlik korumasi | 27 | 0 | 1 yanlis kart engellendi; dogru kayip yok |
| Kimlik korumasi + hashtag | 32 | 0 | 5 yeni dogru |
| Kimlik korumasi + alias kanit birlestirme | 28 | 0 | 1 yeni dogru |
| Birlesik son rules-4 | 33 | 0 | 6 yeni dogru; dogru kayip yok |

Hashtag kazanimlari: 4366 Knight Online, 4352 Marvel Rivals, 4404 Control Resonant, 4357 Project Zomboid, 4334 Apex Legends. Alias kanit birlestirme kazanci: 4353 Euro Truck Simulator 2. FFXIV gibi birden fazla adin ayni ID'ye ait oldugu durumlar regresyonda kapsaniyor; saglayicida olmayan veya baska oyunla cakisan alias uydurulmuyor. Gercek FFXIV haberlerinin tumunun bu degisiklikle cozulecegi iddia edilmiyor.

Kesif katkisi ayrica **kaydedilmis gercek IGDB yanitlariyla**, ayni son motor, sifir katalog ve sanal saatle iki kez olculdu. Eksik yanit yoktu; eksik replay olursa ozetleyici sonucu reddediyor. Tam arama kapaliyken 28 dogru, acikken 29 dogru; ikisinde de yanlis/gereksiz kart yok. Ek dogru 4399 Genshin Impact. Simule arama islemleri 218'den 342'ye cikti (+124); bunlar gercek HTTP istegi degil ve OAuth icermiyor. Gercek HTTP kullanimi ana sonuc tablolarinda ayrica yer aliyor. Bu fark, kapsama kazancinin API maliyetini gorunur kiliyor; tam aramayi daha dar adaylara uygulamak ileride ayri bir deney konusu olabilir.

Sabit katalog 33 ile kesif 29 sayilari ayni metrik degildir. Sabit katalogda dogru kayitlar onceden mevcut; bos katalogda sorgu uretimi, isim cakismalari ve katalog kabul kosullari da sonucu sinirliyor.

## Ilk bagimsiz orneklem A ve sinirlari

Yeni set icin bilinen onceki oyun karti gelistirme/test setlerindeki 370 haber kimligi dislandi. Geriye kalan cerceve oyun grubu 1306, teknoloji grubu 681, ekran/dizi/film grubu 889 icerikti. `e158da81f0b5b4e5eec6837b748caa82` tohumu ve SHA256(`seed:postId`) siralamasiyla bu tabakalardan sirasiyla 60/20/20 icerik secildi; sonuc gorulerek degistirme yapilmadi. Yeni 100 icerik 22 kaynak kategorisinden ve 5 Nisan–23 Ekim 2026 tarihlerinden geliyor.

Bu set **yalniz haberlerden olusmuyor**: teknik rehberler, oyun haberleri ve oyun disi olumsuz ornekler birlikte. Onceki yalniz Oyun Haberleri setiyle oran farki, tek basina motor iyilesmesi/gerilemesi diye yorumlanamaz. Yeni set 55 tek oyun, 4 guncelleme, 3 karsilastirma/cok konu ve 38 sektor/oyun disi icerik iceriyor. Yeni DLC ve devam oyunu ornegi yok; bu siniflar icin bagimsiz genelleme yapilamaz, eski 100 set ve regresyonlar kanit saglar.

59 uygun icerigin 58'inde beklenen IGDB kimligi dogrulandi. League of Legends Classic (3869) icin ayri guvenilir kimlik bulunamadi; genel League of Legends karti dogru sayilmaz. Bu icerik orneklemden cikarilmadi. Surum belirtmeyen Minecraft yazilarinda Java veya Bedrock kabul ediliyor; acikca Java/Forge veya Bedrock anlatanlarda yalniz ilgili surum kabul ediliyor. PUBG baslikli 2816 haberde giris PUBG Mobile dedigi icin mobil kimlik hedeflendi. Donanim kategorisindeki 3878 Control Resonant sistem gereksinimleri yazisi tek oyun olarak uygun sayildi; kategori tek basina altin etiket olmadi.

Beklenen isimler, kimlikler ve uygunluk motor sonucu gorulmeden `2745764` commitinde kaydedildi. Gelistirme regresyonlarindan sonra yalniz motor hash'i yenilendi; beklenen etiketler degismedi. Son hash `b1bd923` commitinde, bagimsiz motor kosusundan once sabitlendi. Bu ilk bagimsiz kosu A, uc yanlis LoL kimligi uretti. Sonuc goruldukten sonra A gelistirme/regresyon setine ayrildi; asagidaki kisa ad korumasi eklendi ve tamamen farkli B seti secildi. A sonucu son motorun bagimsiz sonucu degildir.

Etiketleyen ve gelistiren ayni asistandir. Kullanici ikinci insan degerlendirici bulunmadigini kabul ederek devam edilmesini istedi; insan tarafindan ikinci dogrulama yapilmis gibi sunulmuyor. Kaynak metinlerin dunya hakkindaki iddialari fact-check edilmedi; olculen, metnin konu edindigi oyun kimligi. Ayni oyun etrafindaki icerik kumeleri ve az sayida gosterilen kart nedeniyle gozlenen %100 dogruluk uretim garantisi degildir.

Onceki 100 haberin tamaminda mevcut metin hashleri eski kayitlarla ayni. Onlar artik gelistirme/regresyon setidir; yeni bagimsiz test diye sunulmuyor. Beklenen eski kimlikler ve cozulmemis uc hedef degistirilmedi.

## Testler ve teslim

- Ilk yeni regresyonlarda Rules-3 uzerinde 5 testin 3'u basarisizdi: iliskili remake, iliski metadata'si olmayan ozgul ad ve birlesik alias kaniti. Duzeltmelerden sonra yeni negatif/sayisal hashtag/tam arama testleri ve onceki 100 icerigin yanlis kimlik regresyonu gecti.
- Son tam uygulama paketi: **571/571**. Oyun odakli paket: **45/45**. Migration yukseltilmesi, mevcut satirlarin korunmasi, eski okuyucu/yazici, API kesintisinden devam, hiz araligi, lease, editor yarisi ve manuel kilit kontrolleri dahil.
- Yerel deployment betigi testleri: **42/42**. Gercek deployment yapilmadi.
- Typecheck: **0 hata, 0 uyari**. Ayri gecici cikti dizininde production build ve strict production-origin manifest kontrolu gecti; mevcut build ciktisi ezilmedi.
- Ilk genel test denemesinde mevcut yerel eski veritabani ve schema-22'ye sabitlenmis test beklentileri hata verdi. Kalici veritabani degistirilmedi; testler izole dizinde tekrarlandi ve yeni additive schema-23 beklentileri veri koruma kontrolleriyle guncellendi.

Gercek orneklem kosulari sifir oyun katalogu, ayni mevcut worker ve `game_cards_visible=0` ile yapildi. Hazir katalog/elle alias enjekte edilmedi; sonraki haftalara ait yeniden denemeler one cekilmedi. Sonuc ilk hazir is dongusunun kapsami, uzun vadeli katalog kapsami degil. Gercek API testlerindeki sayilar OAuth dahil HTTP istekleridir; yerel replay sayilari ayridir.

Kalici veriler, ozel ortam dosyalari ve bagimsiz degisiklikler korundu. Gecici veritabanlari, tam arsiv ihraci, ham saglayici yanitlari, deney varyantlari ve gecici build temizlenir. Git'te kaynak, gerekli kisa regresyon fixture'i, dondurulmus etiketler ve ozet olcum raporu tutulur. Canli gorunurluk ayarina dokunulmadi; yerel gercek veri testlerinde kart gorunurlugu kapali kaldi.

## A basarisizligi ve ikinci bagimsiz orneklem B

A'da 2761, 3750 ve 2760 numarali LoL yazilari IGDB 115 League of Legends yerine 124474 LOL oyununa baglandi. Sinirli aramada kisa adin tam eslesmesi, haberin oyunun kimligini dogruladigi anlamina gelmiyordu. Genel koruma eklendi: tek kelimeli resmi adi en fazla uc karakter olan bir oyunda, baslik veya giriste ayni kimlige ait en az sekiz karakterli cok kelimeli dogrulanmis alias aranir. Sadece kisaltmanin tekrar edilmesi yeterli degildir. Bu oyun adina ozel bir istisna degildir.

A'nin ayni ogrenilmis kataloguyla yerel dedektor tekrarinda 2 dogru korundu, 3 yanlis engellendi; 57 uygun icerik kacirildi. Bu yeni gercek API veya bagimsiz bos katalog testi degildir. Son koruma eski gelistirme setinin tam kayitli-yanit tekrarinda 29 dogru / 0 yanlis sonucunu korudu.

B'de onceki 470 kimlik, A'nin tamami dahil, dislandi. Kalan havuz 1246 oyun, 661 teknoloji, 869 ekran icerigiydi. `64bbd2f533de755eca5ba7691d145f5a` tohumu ile ayni 60/20/20 tabakali SHA256 secimi uygulandi. Etiketler `d6e63e7` commitinde motor kosusundan once donduruldu. Son motor hash'i `ef2fdec7ad36acd905ebe8b4b7214e56470bc56f5a2e563de535ac35826280ff`; kaynak commit'i `69f0144`. B sonuclari goruldukten sonra kurallar degistirilmedi. Beklenen 55 uygun icerigin tamaminin IGDB kimligi dogrulandi. B de tek degerlendiricili ve rehberleri iceren karma bir orneklemdir; 22 kaynak kategorisinden, 5 Nisan–24 Ekim 2026 tarihleri arasindan secildi. Yeni bagimsiz B setinde DLC ve devam oyunu siniflarinda ornek yoktur. Bu siniflarda bagimsiz basari iddiasi yoktur.

Eski kataloglarda yeni iliski alanlari henuz bulunmayabilir. Gelecekteki bir yayin oncesinde mevcut metadata'nin yenilenmesi ayrica dogrulanmali; bu teslim canli katalogu yenilemedi. Bos katalog sonucunu sicak uretim katalogunun ayni davranacagi garantisi olarak kullanmayin.
