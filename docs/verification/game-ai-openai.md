# OpenAI destekli oyun kesfi

2 Kasim 2026. Model: GPT-6 Luna, Responses API, yapilandirilmis JSON,
`store:false`, dusuk reasoning, 700 cikis tokeni ust siniri. Model ve fiyatlar
[resmi model sayfasindan](https://developers.openai.com/api/docs/models/gpt-6-luna)
ve [fiyatlandirmadan](https://developers.openai.com/api/docs/pricing) kontrol edildi;
hesapta gercek cagri basarili. Nihai istekler standart faturalama katmanina sabit.

## Ayni 100 haberde gercek API karsilastirmasi

| Olcum | Rules-5 | Rules-5 + OpenAI |
| --- | ---: | ---: |
| Uygun haber | 59 | 59 |
| Dogru kart | 10 | 12 |
| Yanlis / gereksiz kart | 0 | 0 |
| Kapsama | %16,95 | %20,34 |
| Kacirilan uygun haber | 49 | 47 |
| Kesfedilen oyun | 10 | 12 |
| IGDB HTTP | 511 | 503 |
| OpenAI HTTP | 0 | 100 |
| Model kullanim tahmini | $0 | $0,011917 |

Iki kosu da bos katalogdan basladi. Kaynak snapshot hashleri ayni. Yeni kazanimlar:
775 Factorio ve 2718 Warframe. Daha once dogru olan kart kaybi yok.
AI 49 haberde kanitli tek aday, 41 haberde oyun disi sonuc, 10 haberde belirsiz sonuc
uretti. Bunlar aday sonuclaridir; 49 dogru kart anlamina gelmez. Kart icin IGDB
ve ortak kimlik kontrolleri zorunludur. 100 AI yaniti tamamlandi, kayitli API/output
hatasi yok. Dört kucuk baglanti/format kontrolu bu tablo disindadir; standart token
hesabiyla toplam yaklasik $0,000120. Faturadan alinmis tutar degil, kullanim
sayaclarindan hesaplanan vergisiz tahmindir.

Kalan 47 uygun haber: 18 kimlik/ek icerik engeli, 17 dogrulanmis isim yok,
8 karsilastirma/cok konu engeli, 4 baglam engeli. Sistem ucuz calisiyor ancak
kapsama artisi sinirli. Bu sonuc arastirmasiz yeni guvenlik esikleri veya daha
pahali modele otomatik gecis icin gerekce sayilmadi.

## Yontem ve sinirlar

Onceki Rules-5 bagimsiz orneklemi bu calismada gelistirme/regresyon setidir.
Beklenen kimlikler onceki kayittan alindi; modele veya worker'a verilmedi.
Ikinci insan degerlendirici yok. 12/12 dogru kart, uretimde %98 veya %100
dogruluk garantisi degildir. Orneklem tum arsivin agirlikli kapsama tahmini degildir.

Model once yerel katalogla cozulmeyen yayinlanmis habere bakar. Bu bos-katalog
pilotunda tum 100 haber AI'dan gecti. Sicak uretim katalogunda zaten eslesen
haberlere AI cagrisi yapilmaz. Okuyucu trafigi AI maliyeti olusturmaz.

Eslesen aday adi baslikta ve giriste gercekten bulunmali; alintilar birebir
kontrol edilir. AI yeni dogrulanmis alias olusturamaz, ID/metadata/card yazamaz.
Yalniz benzersiz tam provider alias icin kategori/etiket baglamini destekleyebilir.
Mevcut devam oyunu, remake, DLC, kelime siniri, cakisma ve karsilastirma korumalari
korundu. Model ciktilari bu engelleri kaldirmaz. Pilot sirasindaki standart katman
varsayimi son kaynakta acik `service_tier:default` ile sabitlendi; bu tasima ayari
eslestirme mantigini degistirmedi ve ayri gercek API kontrolunden gecti.

## Isletim ve dogrulama

Migration 24 ek tablolar ekler; eski runtime okunabilirligi korunur. Varsayilan
AI kapali; pilot toplam $1, surekli mod UTC takvim ayinda $5 yerel ust sinir.
Her cagridan once atomik butce rezervasyonu yapilir. Icerik surumu ve fingerprint
ayni girdinin katalog taramalari veya idari guncellemelerle yeniden ucretlenmesini
engeller. Manuel kararlar, silme, lease kaybi ve eszamanli duzenleme korunur.
Belirsiz teslim/timeout durumunda rezervasyon tutulur; ayni surum korlemesine
tekrar cagrilmaz. Bu kayitlar operasyonel inceleme gerektirir; normal otomatik
tekrar deneme ozelligi bu teslimde yoktur.

12 AI testi: butce, aylik sinir, cache, gecersiz alinti/JSON, coklu konu, kimlik
engeli, cakisma, silme, eszamanli duzenleme, lease kaybi, credential izolasyonu,
admin/CSRF/surum kontrolleri. Son yerel tam paket 593 uygulama testi; deployment
paketi 45 test. Typecheck 0 hata/0 uyari, uretim derlemesi ve canonical origin
kontrolu basarili. Ilk sunucu build'i Compose dosyasi image build ortaminda
olmadigi icin yeni dosya-kontrol testinde durdu; bu test uygun deployment
paketine tasindi, herhangi bir gate atlanmadi. Canli runtime bu hatada degismedi.

Anahtar Git ve Docker build disinda; Compose read-only secret dosyasi, yalniz
content worker ortam degiskeni. Image rollback eski web ortamina anahtar tasimaz.
Mevcut offsite kurtarma exporter'i OpenAI ve IGDB ozel dosyalarini da kapsar.
Gercek yayin kimligi/gate kaydi deploy/release-state.json ve yerel
`data/game-ai-release-verification.json` ile ayrica kaydedilir. Kod yayinlanmasi
ile AI'nin etkinlestirilmesi ayri islemlerdir. Gecici haber snapshotlari,
veritabanlari, anahtar-kurulum dosyalari ve build worktree'si temizlenir.
