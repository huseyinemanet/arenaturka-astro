# Rules-3: bagimsiz 100 haber, bos katalog dogrulamasi

2 Kasim 2026, yerel test. Tespit kurallari ve uygulama kaynaklari degistirilmedi. Deployment yapilmadi. Izole test veritabaninda `game_cards_visible=0` her dongude kontrol edildi; canli ayarlara dokunulmadi.

## Sonuc

100 haberde 23 kart uretildi: **22 dogru, 1 yanlis**. Kart dogrulugu **%95,65**; 77 uygun haberde dogru kart kapsami **%28,57**. 54 uygun haber kartsiz kaldi. Kart gerektirmeyen 23 haberde kart gosterilmedi. Bu orneklemde %98 dogruluk hedefine ulasilmadi.

| Sinif | Haber | Uygun | Dogru | Yanlis oyun | Kacirilan uygun | Gereksiz kart | Dogru kapsam | Ilgili API istegi | Paylastirilmis API |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Tek oyun | 27 | 27 | 8 | 1 | 18 | 0 | %29,63 | 58 | 54,25 |
| DLC / genisleme | 7 | 7 | 0 | 0 | 7 | 0 | %0 | 22 | 20,50 |
| Guncelleme | 39 | 39 | 14 | 0 | 25 | 0 | %35,90 | 88 | 84,75 |
| Devam oyunu | 5 | 4 | 0 | 0 | 4 | 0 | %0 | 16 | 15,00 |
| Karsilastirma / cok oyun | 10 | 0 | 0 | 0 | 0 | 0 | Uygulanmaz | 27 | 25,25 |
| Genel sektor | 12 | 0 | 0 | 0 | 0 | 0 | Uygulanmaz | 24 | 22,25 |
| Toplam | 100 | 77 | 22 | 1 | 54 | 0 | %28,57 | 223 benzersiz | 222 + 1 OAuth |

Tek oyun kart dogrulugu 8/9 (%88,89), guncelleme 14/14 (%100); diger siniflarda kart olmadigindan kart dogrulugu hesaplanamaz. Bir sorgu birden fazla sinifa hizmet edebilir: ilgili istek sutunu toplanamaz. Paylastirilmis sutun her istegi bagli oldugu k farkli sinifa 1/k boler; tahmini kota degil olculen istek dagitimidir. Siniflarin toplam 222 istegine ortak 1 OAuth eklenir. Motor 223 gercek HTTP istegi, 0 hata ve 0 HTTP 429 ile 268,679 saniyede bitirdi; 20 oyun kesfetti. Etiketleme icin motor oncesi yapilan 82 kimlik arastirma istegi ayridir. Bu calismanin toplam IGDB/Twitch HTTP maliyeti 305 istektir, ucret tahmini degildir.

Kapsam = dogru / uygun. Yanlis oyun = uygun habere yanlis kimlik. Kacirilan = uygun fakat kartsiz. Gereksiz kart = kart gerektirmeyen habere kart. Yanlis pozitif toplam 1 (yanlis oyun + gereksiz kart). Orneklemin tamaminda dogru kart orani %22; bu kapsamla ayni metrik degildir.

## Orneklem ve sonuctan bagimsiz etiketleme

- Kaynak: gercek yayindaki `Oyun Haberleri` kategorisinin 180 haberi, salt okunur arsiv ihraci. Rehber, donanim ve film kategorileri bu evrende yoktur.
- Onceki gelistirme/test fixture ve raporlarindan 270 benzersiz kullanilmis haber kimligi dislandi. Onceki ek 40 buna dahildir. Bu haber evreninde geriye 115 kullanilmamis haber kaldi.
- Rastgele uretilen `b1e137f4b90852f3215452a74b3784ec` tohumu ile SHA256(`seed:postId`) siralamasinin ilk 100 haberi alindi. Sonuca gore eleme, degistirme veya kota dengeleme yapilmadi.
- Sinif, uygunluk, beklenen isim/IGDB kimligi ve metin hashleri motor calismadan once Git `f4d8700` commitinde sabitlendi. Kayit SHA256: `6ea4d6aad16f8aa083258c2e2f8c2b7d7ed188af6e44d2d169c9d13ba07bb562`.
- Tespit surumu `rules-3`, kaynak `fa24095`; dort oyun modulunun birlesik SHA256 degeri `fd597d7900daed6551bda7a3ec9f5e7932b81000aaac991ad54aacf3d8f7841a`. Sonuclar bu kaynakla alindi.
- Tek degerlendirici (asistan), motor sonucunu gormeden baslik, giris ve supheli durumlarda metnin devamini okuyarak etiketledi. Beklenen kimlikler resmi IGDB verisinden ayri sorgularla dogrulandi. Ikinci bagimsiz insan degerlendirici yoktur; degerlendirici mevcut kurallari biliyordu.
- Etiketler veritabanina/kataloga girmez. Sifir oyunla yeni SQLite acildi; mevcut worker, kuyruk, katalog yeniden taramasi ve gercek IGDB istemcisi calisti. O an hazir isler tuketildi; 7/30/90 gun sonraki tekrarlar yapay olarak one cekilmedi. Sonuc ilk kesif dongusudur, zamanla olusacak kapsam tahmini degildir.
- Sinif politikasi dondurulmus JSON'da bulunur. Ucretsiz sezon/senaryo host oyuna, ucretli adlandirilmis genisleme kendi kaydina gider. Baslikta rakam olmasi tek basina devam oyunu sinifi sayilmaz. Cok oyunlu listeye tek kart beklenmez. Dogrulanmamis Battlefront 3 haberi iptal edilmis eski projeye baglanmaz.

77 uygun haberin 74'unun kimligi dogrulandi. 4371 (Hearts of Iron IV: Romania Focus Pack), 4398 (Troublemaker 3: Fallen Dynasty), 4410 (Modern Warfare 4 C.O.D.E. Valor Pack) icin bu arastirmada guvenilir IGDB kimligi bulunamadi. Bunlar silinmedi, beklenen kimlik uydurulmadi; ucu de kartsiz kaldi. Sadece kimligi dogrulanabilen 74 uygun haberde kapsam 22/74 = **%29,73**. Aramada bulunamamasi IGDB'de kesinlikle kayit olmadigi anlami tasimaz.

## Yanlis eslesme: yeniden yapim yerine eski oyun

[4380: Romancing SaGa 2 bir milyonu gecti](https://arenaturka.com/romancing-saga-2-bir-milyonu-gecti-seri-29-yil-sonra-bu-esige-dondu)

Onceden sabitlenen hedef **Romancing SaGa 2: Revenge of the Seven, 306154**. Motor **Romancing SaGa 2, 11312** secti. Baslik ve etiket kisa eski adi tasirken ilk cumle yeniden yapimin tam adini acikca veriyor. Kisa ad giris metninde de alt ifade olarak eslestigi icin eski oyun yeterli baglam puani aliyor. Kimlik korumasi bu adlandirilmis yeniden yapim iliskisini yakalamiyor. Dogru hedef tek basina verilse dahi baslik ve etiket destegi eksik oldugundan reddediliyor. Bu nedenle sadece katalog buyutmek guvenlik sorununu cozmez. Sonuctan sonra altin etiket degistirilmedi, motor duzeltilmedi.

## Kapsam kaybinin ayrilmasi

Sonuctan sonra, daha once kimlik arastirmasinda alinmis dogru IGDB kaydi tek basina ayni dedektore verilerek salt okunur tanisal kontrol yapildi. Bu ikinci bir gercek API/bos katalog testi degildir; cakismalari kaldiran ideal kosuldur ve kapsam sonucuna eklenmez.

51 kimligi bilinen kartsiz haberin:

- **5'i** yalniz dogru hedef verildiginde geciyor: 4391 Dead by Daylight; 4381 ve 4440 Peak; 4403 Exodus; 4399 Genshin Impact. Ilk dort haberde aday ayni adli kayitlarla belirsiz; Genshin sorgusunun sinirli sonuc sayfasinda ana oyun yok. Bu grupta kesif/aday secimi engeli var.
- **46'si** dogru hedef verilse de reddediliyor. Ortusen tani sayilari: 31 baglam destegi yok, 15 baslikta hedef alias yok, 8 giriste alias yok, 11 baslik kimligi korumasina takiliyor, 4 karsilastirma kabul ediliyor. Bunlar toplanamaz; bir haberde birden cok engel olabilir.
- **3 haberin** hedef kimligi arastirmada cozulemedi; bu deneyle onlar icin dedektor kapasitesi olculemez.

Ornekler: `#ProjectZomboid` gibi rakamsiz bitisik hashtag destek sayilmiyor; FFXIV baslik kisaltmasi, giristeki uzun ad ve seri etiketi ayni guclu kanita birlesemiyor. Yayinciyla baslayan basliklar ve eksik oyun alt basliklari baslik kosulunda kaybediyor. Aion 2 (4432), Saros (4396), Grounded 2 (4329), Modern Warfare 4 (4420) tek oyun haberleri olmasina ragmen karsilastirma filtresine takiliyor. Diablo IV 3.3.0 PTR (4424) kimlik engeli aliyor. Bunlar sonucu aciklayan gozlemler; kural genisletme bu calismada yapilmadi.

Arama ayrica bir varlik testi degil: hazirlikta The Finals ancak tam ad filtresiyle 214417 olarak bulunabildi; Genshin Impact ana kaydi 119277 iken normal sinirli arama guncellemeleri dondurdu. Deadlock, Rematch, Peak, Exodus, Rust ve Dead by Daylight icin ayni/ad benzeri birden fazla kayit var. Ilk sonucu almak kapsami arttirsa bile guvenli degil.

## Onceki ek 40 neden dusuktu?

Bu haberler yeni ornekleme alinmadi ve yeniden egitim/veri seciminde kullanilmadi. Onceki Rules-3 kayitlari esas alindi; 40 haberin yeniden okunan metin hashleri eski kayitlarla ayni. Bu bolum yeni bir API tekrar testi degildir.

| Grup | Haber | Uygun | Dogru | Yanlis | Kacirilan uygun | Dogru kapsam | Motor HTTP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Onceki additional20 | 20 | 14 | 5 | 0 | 9 | %35,71 | 53 |
| Onceki additional20b | 20 | 14 | 5 | 0 | 9 | %35,71 | 56 |
| Onceki ek 40 toplam | 40 | 28 | 10 | 0 | 18 | %35,71 | 109 |
| Yeni bagimsiz 100 | 100 | 77 | 22 | 1 | 54 | %28,57 | 223 |

Eski 40'taki 30 bos kartin 12'si dogru cekimserlik, 18'i uygun haber kaybi. Orneklemde kart orani %25, uygun haber kapsami %35,71 idi. Yeni kapsam 7,14 yuzde puan daha dusuk, gozlenen kart dogrulugu %100'den %95,65'e indi. Gruplar rastgele ayni evrenden eslestirilmis deneyler degil; bu fark kodun geriledigini kanitlamaz. Her iki deney ayni Rules-3 ile yapildi.

Eski 18 kacagin aday izleri:

| Haberler | Izlerdeki engel |
| --- | --- |
| 4505 ARK, 4502 Valhalla, 4503 FFXIV Evercold | Bitisik/genel seri etiketi, eksik tam ad, guncelleme/tarih tasiyan sorgular; tam hedef sorgusu olusmuyor |
| 4496 ve 4477 Modern Warfare 4 | Yayinciyla baslayan baslik veya kisaltilmis ad; seri etiketi hedefi desteklemiyor |
| 4480 FFXIV | Baslik kisaltmasi ve giristeki uzun isim ayni alias kanitina birlesmiyor; genel seri sorgusu belirsiz |
| 4472 Crimson Desert, 4465 Farming Simulator | Tam genisleme yerine ana oyun/genel ad sorgulaniyor |
| 4491 Resonance, 4485 Rayman, 4483 Smalland 2, 4479 Gundam, 4476 FFVII, 4469 WoW Forever, 4470 Project Zomboid, 4462 Street Fighter V, 4458 Bleach | Hedefe yonelik aday `context_rejected`; diger kisa/seri sorgulari bulunamiyor veya belirsiz |
| 4461 Dark Messiah Community Edition | Eksik surum adi sorgulari bulunamiyor, ana oyun baglamdan reddediliyor |

Altinin nedeni her `context_rejected` icin tek bir sey degil. Alti eski haberde dogru hedefle ek cevrimdisi tani yapildi: 4469/4470 baslik ve giris var ama etiket baglami yok; 4472 tam genisleme adi baslikta yok; 4477/4496 tam MW4 adi baslikta yok ve seri etiketi yetersiz; 4480 FFXIV alias'inin giris kaniti yok. Diger satirlarda rapor yalniz kayitli aday durumunu bildirir; kanit olmadan daha kesin neden atamaz.

## Oneri, uygulama degisikligi degil

1. Once 4380 ornegindeki adlandirilmis remake/orijinal ayrimi icin koruma tasarla. Baslik kisaltilsa bile giristeki daha ozgul kimlik varken eski oyunu yayinlamama hedefi, genel kapsam artisindan once gelmeli.
2. Baglam destegi, rakamsiz hashtag ve alias kanitlarini birlestirme eksenlerini ayri deneylerle olc. Genel kelimelere kontrolsuz bitisik eslestirme ekleme; baslik baslangici sartini topluca kaldirma.
3. Ayni adli kayitlari gelistirici/yayinci, tur, tarih ve ust oyun iliskisiyle ayirabilecek aday kanitlarini incele. Cozulemeyenler yine bos kalsin. Arama ilk sayfasinda ana oyun yoksa sinirli tam-ad sorgusu alternatifini degerlendir.
4. Karsilastirma ve surum korumalarini ayri hata siniflari olarak izle; esik gevsetmek yerine yukaridaki tek oyun orneklerini ve gercek negatifleri birlikte dene.
5. Kart gerektirmeyen comparison/industry siniflarina paylastirilmis 47,5 API istegi gidiyor. Guvenli erken eleme olasiligi arastirilabilir; bunu motor sonucu bilinmeden verilen etiketleri runtime'da varmis gibi kabul ederek maliyet tasarrufu diye sunma.
6. Bu 100 artik testte kullanildi. Sonraki kural gelistirmesinden sonra yeni, dokunulmamis bir set ve mumkunse ikinci insan etiketleyici kullan. Bu sette gorulen hatayi duzeltip ayni seti bagimsiz dogrulama diye raporlama.

## Sinirlar ve dogrulama

Bu, mevcut kategori evrenindeki 115 kullanilmamis haberin rastgele 100'udur; tum eski arsive, diger kategorilere veya gelecekteki haberlere genellenemez. Haberler yakin tarihlerde ve tekrar eden oyunlar etrafinda kumeleniyor. DLC ve devam oyunu sayilari kucuk. Kaynak haberlerin gercek dunyadaki iddialarinin fact-check'i yapilmadi; olculen, yayindaki metnin hangi oyun kimligini konu edindigidir. Tek etiketleyici ve uc cozulmemis hedef nedeniyle referans etiketlerde de belirsizlik vardir. 22/23 dogruluk gelecek kullanim garantisi degildir.

Yeni olcum betikleri sozdizimi kontrolunden ve gercek calismadan gecti; ozetleyici sabit etiket hashini, motor hashini, kimlikleri, flag=0'i ve API dagilimi toplamlarini assert ediyor. Mevcut oyun regresyon testleri ayrica calistirildi: 31 testin 31'i gecti. Uygulama kodu degismedigi ve release yapilmadigi icin production build/deployment testleri yeniden calistirilmadi.

Kanita ait dosyalar:

- `game-discovery-independent100-labels.json`: onceden sabitlenmis tum kimlikler, siniflar, dislamalar ve metin hashleri.
- `game-discovery-independent100-metrics.json`: 100 haberin karar/aday/ret nedenleri, gercek API izleri ve sonradan yapilan ayri tani.
- `scripts/check-game-discovery-independent.mjs`: izole bos katalog calistiricisi.
- `scripts/summarize-game-discovery-independent.mjs`: sabit referans etiketlere gore hesaplama.

Tam gecici haber kopyalari, saglayici yanitlari ve test veritabanlari temizlenir; kalici veri veya ozel ortam dosyasi silinmez. Tekrar uretimde kayitli kimliklerin kaynak metin hashleri dogrulanmalidir; IGDB'nin zamanla degisebilecegi unutulmamalidir.
