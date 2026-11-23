# Edge cache tasarimi (taslak, uygulanmadi)

23 Kasim 2026. Bu belge bir tasarim onerisidir. Kod, Cloudflare ayari veya canli sunucu degistirilmemistir. Mevcut kisitlar `PHASE2_CACHE_SAFETY.md`, `PHASE2_INVALIDATION.md`, `PHASE2_CAPACITY.md` icinden alinmistir.

## 1. Neden ve hedef

Olculenler (nginx logu 21-23 Kasim, canli TTFB, sunucu load):

- Anonim HTML her istekte origin SSR'a dusuyor (`cf-cache-status: DYNAMIC`, `private, no-store`). Haber TTFB 0,42-0,60 sn, ana sayfa ~0,57 sn, `/oyunlar` ~0,75 sn.
- Sunucu bos (load 0,27 / 2 CPU). Hedef kapasite degil, **ziyaretci TTFB'si**: hedef p50 < 80 ms (edge HIT), origin yuku sadece MISS kadar.
- Icerik trafigi uzun kuyruk: 2,5 gunde 2.568 farkli haber, ilk 100 haber %25, ilk 500 haber %56, 1.054 haber tek istek. Process ici 8 MiB cache ~37 haber tutar, bu yuzden tek basina yetersiz. Edge depolamasi bu siniri kaldirir.
- Haber isteklerinin ~%55'i bot. Bot trafigi de edge'den karsilanir.

Hedef olmayanlar: LCP'yi cozmek (gorsel/CSS agirligi ayri is), giris/kayit/auth trafigi, kisisel yanitlar.

## 2. Kapsam

Edge'de cache'lenebilir: `GET`, cerezsiz (asagidaki cerez kuralina bakin), sorgusuz, 200 HTML: haber detay, ana sayfa, `/haberler|hileler|incelemeler` ve sayfalama, kategori/platform, bilgi sayfalari. Kod: `htmlRequestPolicy` ve `candidatePath` zaten bu kumeyi tanimliyor.

Asla edge'de: `/admin`, `/api`, `/auth`, `/giris`, `/kayit`, `/hesabim`, `/parolami-unuttum`, `/yorum-*`, `/tema-servis`, `Set-Cookie` donen, 3xx/4xx/5xx, `?preview`, sorgu parametreli, `private`/`no-store` yanitlar. Bakim modu yanitlari cache'lenmez.

## 3. Bulgu: cerez kurali cache'i fiilen oldurur

`htmlRequestPolicy` herhangi bir `Cookie` basligini bypass sayar. GA4 yukleyicisi public hostta calistigindan (`PERFORMANCE.md`) tarayici `_ga*` cerezlerini her istekte gonderir. Bu cikarimdir, canli cerez dagilimi olculmedi. Sonuc: tekrar gelen gercek ziyaretcilerin cogu hem mevcut process ici pilotta hem de naif bir edge kuralinda her zaman bypass olur; yalniz cerezsiz botlar ve ilk ziyaretler HIT alir.

Cozum: kimlik/oturum cerezlerini **izin listesiyle** ayir.

- Uygulamanin cerezleri hep `arena_` onekli (`arena_member`, `arena_admin`, `arena_poll_visitor`, `arena_google_signup`, `arena_partnership*`, `arena_contact*`, `arena_auth_form`, `arena_oauth`). Bunlardan biri varsa bypass.
- Ucuncu taraf analitik/CDN cerezleri (`_ga`, `_ga_*`, `_gid`, `cf_clearance`, `__cf_bm`) sunucu HTML'ini etkilemez; edge anahtarinda ve origin politikasinda yok sayilir.
- Cloudflare Cache Rule: "cerez adi `arena_` iceriyorsa bypass, yoksa cache'e uygun". Origin tarafinda `htmlRequestPolicy`, `arena_*` disindaki cerezleri yok sayacak sekilde guncellenir; bu degisiklik `PHASE2_CACHE_SAFETY.md` testleriyle yeniden dogrulanmalidir.
- Onkosul: anonim HTML'in tum cerezsiz ve yalniz-analitik-cerezli ziyaretciler icin birebir ayni oldugunu kanitlamak (kisisel metin, token, CSRF, vote durumu yok). `Site.astro` ortak, secimsiz anket modeli kullaniyor; yorum token/formlari private uclarda. Bu bir test olarak eklenmeli.

## 4. Onbellek anahtari ve basliklar

- Anahtar: tam URL (host + yol), sorgu yok sayilmaz (sorgulu istek cache disi). `Vary` yok; `Accept-Encoding` sikistirmasi CDN'e birakilir.
- Origin yaniti (yalniz uygun anonim 200 HTML): `Cache-Control: public, max-age=0, s-maxage=60`. Tarayiciya `max-age=0` verilir; kullanici her seferinde edge'e gider, edge'den hizli doner.
- Diger her yanit mevcut `private, no-store` / `private, no-cache` davranisini korur. `enforceHtmlPrivacy` degismez; yalnizca dogrulanmis uygun yanit icin `public` basligi bu fonksiyonun disinda, ayri ve test edilmis bir kapidan verilir.
- `stale-while-revalidate` / `stale-if-error` yok (hard invalidation kurali).
- TTL bos kalmasin diye `route.expires` (anket bitisi, yorum kapanisi, dakika siniri) `s-maxage`'e yansitilir: `s-maxage = min(60, expires - now)`.

## 5. Gecersiz kilma: edge SQLite'i okuyamaz

Mevcut sistem: tek global `generation`, 90'dan fazla trigger. Canlida sayac 653.029; oy, giris gecmisi, oyun durumu ve ayar yazimlari da sayaci artiriyor. Edge'e dogrudan baglarsak her yazim `purge_everything` demek olur ve hit orani cokar. Iki katman gerekir.

**Katman A, nedenli (dirty) kume.** Mevcut trigger'lar yerinde kalir (origin process cache'i icin guvenlik siniri). Yanina `html_dirty` tablosu eklenir (yeni numarali migration, SHA-256 kayitli): `(entity_type, entity_id, op, at)`. Trigger'lar yalniz public HTML'i etkileyen tablolar icin yazar (posts, pages, categories, tags, post_tags, comments, media, polls, settings, vb.). Operasyonel tablolar (login history, game_match_state kuyruk alanlari, worker durumu) yazmaz; boylece generation gurultusu edge'e tasinmaz.

**Katman B, URL eslemesi.** Bir worker gorevi (job-worker uzerinde, HTTP handler disinda) `html_dirty` satirlarini toplu okur ve etkilenen URL'ler kumesine cevirir:

| Degisen | Etkilenen URL'ler |
| --- | --- |
| Haber olustur/duzenle/yayinla/kaldir | haber URL'i, eski slug, ana sayfa, kategori + platform + sayfalama (ilk N sayfa), liste sayfalari, ilgili haberler |
| Yorum onay/gizle | haber URL'i ve yorum sayfalari |
| Kategori/etiket/menu/ayar | `settings` ve menu degisirse **tum site**: tam purge yapilmaz, `s-maxage` (en fazla 60 sn) dolmasi beklenir |
| Medya metadata | medyayi kullanan haberler (mevcut kullanim sorgusu) |
| Anket yayin/bitis | anketin gorundugu sayfalar |
| Bilgi sayfasi | sayfa URL'i + footer degistiyse tum site |

**Plan: Free veya Pro (kullanici karari, 23 Kasim 2026).** Etiket (`Cache-Tag`), onek ve hostname purge bu planlarda yoktur; yalnizca URL ile purge ve "hepsini purge et" vardir. Bu yuzden tasarim:

- `Cache-Tag` basligi kullanilmaz. Gecersiz kilma yalniz yukaridaki URL esleme tablosuyla, URL listesi purge'u uzerinden yapilir. URL basina purge'u toplu cagrilarda (cagri basina en fazla 30 URL) gonderilir; ayni anda cikan degisiklikler birlestirilir (coalesce).
- Cloudflare'in plana bagli purge hiz sinirlari vardir (Free ve Pro icin farkli). Dogrulanmamis rakam yazilmaz: uygulamadan once guncel sinirlar Cloudflare belgesinden okunmali ve tuketici bu sinirin altinda kalacak sekilde hiz sinirlamali olmalidir. Sinira takilan purge `failed('busy')` olarak kaydedilir ve geri cekilmeli tekrar denenir.
- **Tam purge neredeyse hic kullanilmaz.** Menu/ayar/footer gibi site geneli degisiklikler icin tam purge yerine TTL beklenir (en fazla 60 sn). Tam purge yalniz admin'in "acil purge" eylemi icindir (silme/hukuki kaldirma). Bu hem hiz sinirina hem hit oranina karsi korur.
- Edge cache'i etkinlestirmek icin Cache Rule gerekir (HTML varsayilan olarak cache'lenmez): "uygun, kenar TTL = origin basligini kullan (`s-maxage`)", ve `arena_` cerezi varsa bypass. Free planda Cache Rule sayisi sinirlidir; kurallar tek bir ifadede birlestirilmelidir.
- Her veri merkezi (POP) kendi kopyasini tutar. Bolgesel dagilim yuzunden uzun kuyruk sayfalari cok sayida POP'ta ayri ayri MISS verir. Tiered Cache (tum planlarda ucretsiz) bu MISS'leri tek ust kademede toplar ve origin yukunu azaltir; etkinlestirilmesi onerilir ve olculmelidir.

**Outbox tuketicisi.** `html_invalidation.generation/acknowledged` satiri zaten birlestirilmis outbox: tuketici token okur, purge'u tamamlar, yalniz okudugu token'i `acknowledge` eder; basarisizlikta `failed(code)` kaydeder ve geri cekilmeli tekrar dener. Tam purge yalniz admin acil eyleminde yapilir. Su an `acknowledged=0` ve `pending_since` ~17 gun once: hic tuketici yok, yani bu tarafin hepsi yazilacak.

## 6. Sicak yol ve guvenlik protokolu

- Silme/yayindan kaldirma (hard): origin'de DB commit edildigi anda process cache'i ve (varsa) edge'in eski kopyasi gecersiz sayilmali. Edge icin guvence: commit'ten sonra purge tamamlanana kadar **s-maxage en fazla 60 sn** ve Cloudflare purge tipik olarak saniyeler icinde yayilir. Yani yayindan kaldirilan icerik en kotu ihtimalle purge gecikmesi + (purge basarisizsa) 60 sn gorunur kalabilir. `PHASE2_CAPACITY.md`'deki "yalniz TTL veya asenkron purge yeterli degildir" kosulu **karsilanmaz**; bunu kabul etmek urun karari gerektirir. Hukuki/hassas kaldirma icin kullanilabilir bir "acil tam purge" yolu (admin eylemi) sart.
- Bypass-until-ack alternatifi: yayindan kaldirma islemlerinde etkilenen URL'ler icin origin, purge ack gelene kadar `private, no-store` ile yanit verir. Edge'deki mevcut kopyayi bu engellemez; bu yuzden tek basina yeterli degil.
- Mutlak "ucustaki istek hic gorunmesin" garantisi yoktur (`PHASE2_INVALIDATION.md` ile ayni sinir).
- Origin acik kalirsa dogrudan IP/`14321` erisimi edge'i atlar; nginx zaten Cloudflare real-ip kullaniyor. Cache poisoning'e karsi `Host`/`X-Forwarded-Host` dogrulamasi (`pilotRequest`'teki kontroller) edge modunda da korunur.

## 7. Origin tarafi ek isler

1. Process ici cache'i **sikistirilmis** saklamak (216 KB HTML ~28 KB gzip). Ayni 8 MiB'a ~37 yerine kabaca ~250 haber. Edge cache'in onunde ikinci kademe olur ve edge MISS yukunu azaltir. Bu, edge'den bagimsiz ve dusuk riskli ilk adimdir.
2. `pilotRequest` kapsamini ana sayfa, kategori ve listeleme sayfalarina genisletmek (once ana sayfanin neden `private, no-store` verdigi ayristirilmali: anket veya oturumlu menu).
3. Origin'de stale-while-revalidate yok; yalniz single-flight korunur.

## 8. Asamali uygulama ve geri alma

0. Olcum: GA cerezi etkisini ve ana sayfa `no-store` nedenini dogrula; edge'den onceki basal TTFB/MISS oranini kaydet.
1. `html_dirty` migration + testler. Canli etkisi yok.
2. Cerez izin listesi + origin sikistirilmis cache. Flag arkasinda, release.py kapilariyla.
3. Purge tuketicisi (job-worker), cache-off iken yalniz **kuru calistirma** (hangi URL'leri purge edecegini kaydeder, Cloudflare'e cagri yapmaz). Hedefi dogrula.
4. Tek yolla canary: yalniz `/haberler` listeleme veya tek kategori icin Cloudflare Cache Rule + `s-maxage=60`. Izleme: edge HIT orani, MISS origin p95, purge gecikmesi, stale gorunme olayi.
5. Genisletme: haber detay, ana sayfa.
6. **Geri alma:** Cloudflare Cache Rule'u kapat (saniyeler) ve origin'de `public` basligini kapatan flag. Veri/migration geri alma gerekmez.

Release icin mevcut `release.py` akisi aynen kullanilir; "ayni image'da hizli cache-off" yolu (`PHASE2_CAPACITY.md`'deki acik) bu isten once kapatilmalidir.

## 9. Acik sorular (kararimi etkiliyor)

1. ~~Cloudflare plani~~ Free veya Pro olarak cevaplandi: URL purge tasarimi (bolum 5). Kalan: hangisi (Free/Pro) ve guncel purge/Cache Rule sinirlari dogrulanmali; purge icin kapsami yalniz bu zone'un cache purge'u ile sinirli bir API token'i gerekir (bu belgede hicbir kimlik bilgisi yok, token uygulama ortam degiskeninde yalniz job-worker'a verilmeli, web sürecine degil).
2. **Gecikme toleransi:** yayindan kaldirilan haber purge gecikmesi + 60 sn gorunebilirse kabul mu? Degilse edge cache yalniz listeleme/ana sayfa ile baslamali.
3. **Ana sayfa neden `no-store`?** Anket mi, oturumlu menu mu? Cevap ana sayfa kapsamini belirler.
4. **GA cerezi dagilimi:** gercek ziyaretcilerin yuzde kaci `arena_*` disi cerez tasiyor? Ucuzu: Cloudflare analytics veya nginx loguna cerez adi sayaci.
5. **Beklenen kazanc** bu maddelerin cevabina baglidir. Olcum oncesi bir hit orani vaadi verilmez.
