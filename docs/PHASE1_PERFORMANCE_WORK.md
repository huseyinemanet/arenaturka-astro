# Faz 1 — Ölçüm ve düşük riskli performans optimizasyonu

**Karar: Faz 1 yerel kapsamda tamamlandı. Canlıya dağıtım yapılmadı; Faz 2 başlamadı.**

Baseline: `1ba7518`. Önce baseline production build ve beş tur ölçüm alındı; aynı build daha sonra adayla dönüşümlü tekrar ölçüldü. Aşağıdaki karşılaştırma son dönüşümlü seridir. Mevcut ölçüm katmanı, SSR ve cache politikası korundu. Yeni bağımlılık, kalıcı şema değişikliği, HTML cache veya invalidation sistemi eklenmedi.

## Değişiklikler

- `src/lib/media-lookup.mjs`: en fazla 60 URL’lik gruplarla mevcut filename/original/cloudinary indekslerinden toplu eşleştirme; request kapsamında metadata paylaşımı. Exact eşleşmede en büyük ID, normalize eşleşmede en küçük ID önceliği korundu.
- Normalize eşleşmede eski `SELECT * FROM media` fallback’i kaldırıldı. Gerektiğinde yalnız `id/filename/original_url/cloudinary_url` projeksiyonu bir kez yükleniyor, artımlı Map indeksi kurularak hedef metadata primary key üzerinden toplu okunuyor. Bu kalıcı SQL alias indeksi değildir; eşleşmeyen URL, dar referans kataloğunun tamamını taratabilir.
- `src/lib/db.mjs`, `card-summary.mjs`: ayrı kart projection’ı. Hafif kayıtlar önce sıralanıp sayfalanıyor; yalnız seçilmiş ID’lerin özet/kelime sayısı aynı SQLite read snapshot içinde hesaplanıyor. Tam gövde dış sorgu sonucuna taşınmıyor. Sıralama ordinal ile korunuyor.
- Türetilmiş değerler kalıcı tutulmuyor. Request memo anahtarı içerik/özet hash’ini içeriyor; aynı request içinde değişen içerik eski özetle eşleşmiyor. Gövdenin veritabanından hiç okunmadığı iddia edilmiyor: tam özet eşdeğerliği için seçilen kayıtların gövdesi okunup geçici olarak işleniyor.
- `public-page-data.ts`, `public-archive-data.mjs`, `article-sidebar.ts`, `native-page-data.ts` ve native-news fragment’i kart projection’ına geçti. Detay/SEO sorgusu tam haber modelini koruyor. `db-types.ts` ve `render-models.ts` liste/detay tiplerini ayırıyor.
- `NativePage.astro`: gerçekten sidebar gösterilen ana sayfa/kategoride kullanılmayan games/cheats sorguları kapatıldı; fallback görünümde korunuyor. Görünür kartların medyası toplu yükleniyor.
- `ArticlePage.astro`: her zaman gösterilen discovery sidebar’ın yerine geçtiği legacy talking sorgusu yalnız bu çağrıda kapatıldı. Diğer çağrılarda varsayılan davranış aynı. Öneri seçimi/sıralaması değiştirilmedi.
- `theme.mjs` ve medya re-export’u eski API’leri koruyor. URL, canonical, sitemap, JSON-LD, görünürlük ve yorum davranışı korunuyor.

## Ölçüm yöntemi ve sınırlar

- Üretim SQLite bağlantısı salt okunur açıldı; tutarlı backup yalnız belleğe ve yerel geçici alana aktarıldı. Üretim veritabanına yazı/DDL uygulanmadı.
- Aynı içerik kopyası: 3.258 yayımlanmış haber, 3.347 medya. Yalnız izole kopyaya benchmark admin oturumları eklendi; gerçek kullanıcı token’ları kullanılmadı/loglanmadı.
- Aynı Mac arm64, Node 26.13.0 / SQLite 3.54.1, `--max-old-space-size=256`, tek web süreci, concurrency 1; worker yok. Bu 2 vCPU/384 MiB üretim konteynerinin yük testi değildir. Üretimdeki Node 24 image için release gate’leri daha sonra ayrıca zorunludur.
- Beş route: ana sayfa, en çok haberi olan kategori, en yeni haber, en çok onaylı yorumu olan haber, en çok img işareti içeren haber.
- Sürüm/route başına 5 process restart + her restart sonrası 25 sıcak istek. Her sürümde 650 ölçülen GET; hata 0/650. Hazır olma kontrolü TCP ile, sayfayı ısıtmadan yapıldı.
- “Soğuk” yeni Node/SQLite süreci demek; işletim sistemi disk cache’i temizlenmedi. Beş soğuk örnek güvenilir kuyruk kapasitesi tahmini için yetersiz.
- Sıcak HTTP p50/p95 aşağıda beş turun kendi p50/p95 değerlerinin medyanıdır; SQL/CPU değerleri sıcak örneklerin medyanıdır. RSS sıcak örneklerde görülen en büyük süreç RSS’idir.
- Event-loop p95 process histogramıdır; soğuk isteği de içerir, tek SQL sorgusuna nedensel atıf değildir. CPU süreç CPU’sudur; concurrency 1’de raporlandı. SQL süresi yeni scalar özet fonksiyonunun CPU maliyetini de içerir.

## Sıcak HTTP ve SQL

| Route | SQL sayısı önce → sonra | SQL ms önce → sonra | HTTP p50 ms önce → sonra | HTTP p95 ms önce → sonra |
|---|---:|---:|---:|---:|
| Ana sayfa | 97 → 76 | 17.20 → 12.04 | 27.73 → 20.10 | 31.13 → 23.59 |
| Kategori | 66 → 60 | 21.99 → 14.44 | 32.30 → 22.48 | 36.31 → 25.86 |
| Haber | 108 → 91 | 37.90 → 35.96 | 48.67 → 45.77 | 52.85 → 49.67 |
| Yorumlu haber | 134 → 123 | 41.66 → 38.88 | 57.96 → 49.59 | 64.40 → 57.25 |
| Medya yoğun haber | 110 → 108 | 39.23 → 37.01 | 53.22 → 49.98 | 63.67 → 57.34 |

## Soğuk HTTP, CPU, bellek ve event-loop

| Route | Soğuk p50 ms önce → sonra | Soğuk p95 ms önce → sonra | Sıcak CPU ms önce → sonra | RSS MiB önce → sonra | Event-loop p95 ms önce → sonra |
|---|---:|---:|---:|---:|---:|
| Ana sayfa | 328.4 → 315.9 | 447.3 → 501.1 | 30.04 → 22.10 | 197.4 → 194.7 | 34.87 → 39.22 |
| Kategori | 313.3 → 302.4 | 330.2 → 487.3 | 34.16 → 23.22 | 190.4 → 191.4 | 41.25 → 26.74 |
| Haber | 341.2 → 327.5 | 496.5 → 737.3 | 52.33 → 49.85 | 196.8 → 198.2 | 58.00 → 54.98 |
| Yorumlu haber | 400.2 → 334.3 | 434.1 → 376.0 | 59.59 → 53.02 | 190.0 → 197.4 | 67.44 → 58.59 |
| Medya yoğun haber | 376.9 → 344.7 | 400.7 → 353.5 | 61.00 → 55.33 | 194.1 → 199.1 | 66.09 → 58.92 |

Sıcak HTTP/CPU kazanımı ölçüldü; her metrikte iyileşme yok. Özellikle ilk üç route’un soğuk p95 değerleri kötüleşti; RSS ve ana sayfa event-loop p95 için genel düşüş iddia edilemez. Bu küçük sıralı örneklem kapasite/aylık ziyaretçi garantisi sağlamaz.

## İndeks değerlendirmesi

Node SQLite 3.54.1 ile backup’ın ikinci, disposable kopyasında 300 tekrar; sonuç ID/sıralaması eşit. Bunlar sayfalama anahtar seçimi mikrobenchmark’larıdır, HTTP kazancı değildir.

| Sorgu | Mevcut p50/p95 ms | Aday p50/p95 ms | Karar |
|---|---:|---:|---|
| Ana sayfa | 0.01358 / 0.01800 | 0.00900 / 0.02067 | Küçük mutlak fark; şimdilik ekleme önerilmiyor. |
| Kategori | 1.16787 / 1.57800 | 0.02121 / 0.02996 | Bileşik indeks faydalı; ayrı migration/release incelemesine aday. |

Mevcut `posts_date` planında son sıralama terimi için, `posts_category` planında ORDER BY için TEMP B-TREE var. `(status,created_at DESC,id DESC)` ve `(category_id,status,created_at DESC,id DESC)` adayları bunu kaldırdı. Kategori adayı öneriliyor; hiçbir indeks uygulama şemasına veya üretime eklenmedi.

## Ölçüm overhead’i

İzole in-memory microbenchmark: 5 dönüşümlü off/on turu, tur başına 100 ısınma + 1.000 request, request başına 10 prepare/get. Medyan 29.00 → 35.09 µs/request; ek maliyet 6.09 µs. Bu toplam HTTP maliyeti değildir; 90 sorguya doğrusal kapasite tahmini yapılmamalı.

HTTP on/off kontrolü de yapıldı; tek off turunda sistem gürültüsü baskındı (off değerleri bazı sayfalarda daha yavaştı). Bu turdan kesin HTTP overhead yüzdesi çıkarılmadı. Ölçüm varsayılan olarak kapalı; `ARENA_PERFORMANCE=1` ile açılır.

## Doğrulama

- `npm run verify:release`: 612/612 test; typecheck 0 hata; production build ve canonical manifest kontrolü başarılı.
- Python deployment testleri: 67/67.
- Odak testleri: 15/15; exact/normalized medya, duplicate ID önceliği, eksik URL, mutation sonrası memo, özet/kelime sayısı, sayfalama sonrası sınırlı türetme ve DOM eşdeğerliği.
- İzole üretim korpusundaki 3.258 yayımlanmış kartın eski/yeni özet, kelime sayısı, metadata ve ID sırası aynı.
- Beş gerçek route’un baseline/adayı için head başına 18 metadata kaydı, canonical, title ve JSON-LD eşit. Mevcut sitemap, görünürlük, yorum ve URL testleri tam pakette geçti.

## Kalan riskler / Faz 2 öncesi notlar

- Normalize medya fallback’i artık tüm metadata satırlarını yüklemiyor fakat eksik referansta dar kimlik kataloğu taraması kalabilir. Çok büyüyen medya kataloğunda ayrı, migration ile yönetilen alias indeksi değerlendirilmeli.
- Öneri puanlaması ve yorum sayısı alt sorguları değiştirilmedi; detail maliyetinin büyük kısmı kalıyor.
- Kalıcı türetilmiş kart alanları eklenmedi; seçilen gövdeler her request’te işlenir. Daha ileri değişiklik, worker/eski image yazıları için kapsamlı uyumluluk gerektirir.
- Soğuk p95/RSS regresyonları gizlenmedi. Uzun süreli ve eşzamanlı yük testi yapılmadı; OOM sınırı veya 100.000 ziyaretçi kapasitesi kanıtlanmış değil.
- HTML cache güvenliği, anket/CSRF ayrımı ve invalidation bu işin dışında; henüz uygulanmadı.

## Tekrar çalıştırma

`scripts/benchmark-phase1.py LABEL 0|1`: `ARENA_PHASE1_WORKDIR` altında `ISOLATED_COPY` işareti ve `data/arena.sqlite` bulunan geçici kopya ister. `ARENA_BENCH_ENTRY` ile korunmuş baseline build seçilebilir; varsayılan mevcut dist. Canlı data dizinini kullanmayın.

`node scripts/benchmark-phase1-index.mjs ISOLATED_SQLITE RESULT_JSON`: kaynağı salt okunur açıp ikinci disposable backup üzerinde indeksleri dener ve temizler.

`node scripts/benchmark-phase1-overhead.mjs`: yalnız in-memory sentetik ölçüm.

Ayrıntılı sayısal kayıt: [phase1-performance-20261106.json](verification/phase1-performance-20261106.json). Geçici DB, baseline build, HTTP gövdeleri ve özel oturumlar doğrulama sonunda silinir; yalnız bu kısa kayıtlar tutulur.
