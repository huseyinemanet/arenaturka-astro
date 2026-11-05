# Faz 2C — sınırlı anonim haber HTML cache pilotu

Başlangıç: `633f601`. Feature flag **varsayılan kapalıdır**. SSR, SQLite migration 25, mevcut HTTP/CDN cache politikası ve release.py akışı korunur. Cloudflare kuralı, yeni bağımlılık, kalıcı HTML provider veya canlı deployment yoktur.

## Değişen dosyalar

| Dosya/grup | Neden |
| --- | --- |
| `src/lib/html-cache.mjs`, `html-cache-runtime.mjs` | Sınırlı depo, generation fence, single-flight ve haber uygunluğu/deadline bağlantısı. |
| `middleware.ts`, `Site.astro`, `ArticlePage.astro`, `env.d.ts`, `html-cache-safety.mjs` | İç cache sınırını gerçek route doğrulamasına bağlamak; dış gizlilik/oturum/SEO davranışını korumak. |
| `request-performance.mjs` | Cache sayaçları, cumulative SQL ve process bellek/CPU gözlemi. |
| `compose.yaml`, `deploy/release.py` | Varsayılan kapalı config ve mevcut release'e off/on HTTP güvenlik kapıları. |
| `scripts/html-cache*.test.mjs`, `check-cache-safety-http.mjs` | Politika, sınır, süreç, generation yarışı ve gerçek HTTP izolasyonu. |
| `scripts/benchmark-html-cache*.mjs` | Tekrarlanabilir yerel Docker yük testi ve sentetik supervisor canary. |
| Bu rapor ve `docs/verification/phase2-html-cache-20261106.json` | Yöntem, ölçümler, hata/riskler ve karar. |

## Uygulama ve güvenlik sınırı

`src/lib/html-cache.mjs` process-local, byte ve kayıt sayısı sınırlı LRU depodur. `html-cache-runtime.mjs` yalnız production canonical origin üzerindeki `/haber-slug` ilk sayfasını, gerçekten published post olduğunu okuyarak doğrular. Ana sayfa, arşiv/kategori, statik sayfa, legacy redirect ve yorum sayfalaması pilot dışında kalır. Page/slug-history çakışması varsa bypass edilir.

Merkezi `htmlRequestPolicy` **lookup öncesi** çalışır: bütün cookie başlıkları (boş, bilinmeyen, geçersiz, süresi dolmuş dahil), Authorization, her query (request URL içinde korunan boş `?` dahil; adapter öncesinde normalize edilen boş ayraç kişisel parametre taşımaz), private path, encode edilmiş/alternatif path ve Range bypass. Pilot ayrıca HEAD/POST, farklı origin/Host/X-Forwarded-Host/proto, Forwarded, conditional request ve istemcinin no-cache/no-store isteğini bypass eder. Route doğrulamasından önce generation alınır; üye/admin session çözümlemesini atlama ancak bu anonim sınırdan sonra mümkündür.

ArticlePage sadece public, previewsiz ve oturumsuz ilk haber sayfasını işaretler. Yalnız doğrulanmış **200 HTML GET** saklanır. Set-Cookie (Astro'nun bekleyen cookie koleksiyonu dahil), Vary, private/no-cache/no-store, redirect, hata ve kişisel response saklanmaz. Anket HTML'i Faz 2A'daki ortak, seçimsiz/tokensız modeldir; oy durumu ve yorum token/formları private endpointlerde kalır. JavaScript kapalıyken mevcut query'li yorum formu bypass/no-store ile çalışır; anketin mevcut no-JS bilgilendirmesi değişmez.

İç depolama kontrolü, dış HTTP gizlilik başlıklarından önce yapılır. Doğrulanmış pilot haberlerde Site'ın anket private başlığı dış middleware aşamasına taşınır. Dış yanıtta önceki `private, no-store` (anket varsa), aksi durumda `private, no-cache` politikası korunur. Explicit private yanıtlar temizlenerek cache'e sokulmaz. Güvenlik başlıkları ve request ID her yanıt için dış aşamada uygulanır; request ID, Server-Timing, Date ve transfer başlıkları entry'de tutulmaz. HTML post-processing yalnız SSR'da çalışır; HIT işlenmiş HTML'i kullanır.

## Sınırlar ve config

Compose interpolation ve uygulama environment'ı aynı varsayılanları kullanır. Geçersiz sayısal config startup'ı durdurur; sessizce sınırsız moda geçmez.

| Environment | Varsayılan | Üst sınır |
| --- | ---: | ---: |
| ARENA_HTML_CACHE | 0; yalnız `1` etkin | — |
| ARENA_HTML_CACHE_TTL_SECONDS | 120 | 3600 |
| ARENA_HTML_CACHE_BYTES | 8388608 | 33554432 |
| ARENA_HTML_CACHE_ENTRIES | 100 | 1000 |
| ARENA_HTML_CACHE_ENTRY_BYTES | 524288 | 1048576 |
| ARENA_HTML_CACHE_FLIGHTS | 8 | 32 |
| ARENA_HTML_CACHE_WAITERS | 128 | 512 |
| ARENA_HTML_CACHE_WAIT_MS | 1500 | 10000 |

TTL 120 saniyelik **üst sınırdır**; anket bitişi ve yorum kapanma deadline'ı daha erken expiry oluşturur. Göreli SSR zaman etiketlerinin gecikmesini sınırlamak için bir sonraki dakika sınırı da expiry'yi kısaltır (pratikte en fazla 60 saniye). Bu, her göreli zaman ifadesinin saniyesinde değiştiği garantisi değildir; mevcut tarayıcı zaman güncellemeleri korunur. İçeriğin kendisi generation ile anında geçersiz olur. SWR ve stale-if-error yoktur. Öneri aday havuzu, ilgi sıralaması ve render başına shuffle algoritması değişmedi; HIT sırasında aynı render'ın rastgele seçimi expiry/invalidation'a kadar tekrar kullanılır. Her ziyarette yeni rastgele öneri seçimi garantisi verilmez.

Saklanan body/header Buffer byte'ları ve key UTF-16 byte miktarı birlikte 8 MiB bütçeden düşülür; sayaç gerçek saklanan veri miktarıdır. Map/Response/V8 nesne overhead'i, SSR geçici tahsisleri ve ağda taşınan yanıt kopyaları bu rakamdan ayrı RSS/heap ölçülür. Büyük body, tee/clone kuyruğu oluşturmadan sınırda depolamadan vazgeçer ve eksiksiz SSR yanıtı olarak devam eder.

Aynı generation+URL için bir lider render vardır. Bekleyenler sadece güvenli depoya başarıyla yazılmış entry'yi yeniden fence ederek kullanır; liderin private/error/oversized cevabı paylaşılmaz. En fazla 8 farklı fill ve toplam 128 bekleyici vardır. Timeout/abort dinleyicisi Set'ten çıkarılır; bitmeyen lider Promise'ına sınırsız `.then` zinciri eklenmez. 1500 ms'den uzun fill saklanmaz. Kapasite dolması/timeout normal SSR'a döner; yeni cache kuyruğu veya yeni 503 davranışı eklenmez. **Bu fallback toplam SSR eşzamanlılığını sınırlamaz**; yoğun farklı URL trafiğinde CPU/heap yükü baseline'a yaklaşabilir. Cache, genel trafik admission/rate limit yerine geçmez.

## Generation, hard invalidation ve yarış sözleşmesi

1. İstek uygunluğu → kalıcı epoch/generation autocommit okuması → public route/deadline SQL → fresh kontrolü.
2. HIT: yalnız aynı epoch/generation+canonical URL entry'si; TTL ve taze kalıcı generation tekrar doğrulanır. Sayaç/okuma hatası bütün process-local entry'leri siler; eski HTML fallback olmaz.
3. MISS: SSR başlamadan önce fence tekrar doğrulanır. HTML tamamlandıktan ve body Buffer oluşturulduktan sonra gerçek response güvenliği ve generation tekrar kontrol edilir. Eski render yeni generation namespace'ine yazılmaz.
4. Check sonrası başka process mutation commit ederse, entry eski namespace'te kalır ve sonraki HIT fence'ini geçemez. Map put synchronous'tur; asenkron provider aralığı yoktur.
5. Cache yalnız process belleğindedir; process/build restart veya image rollback map'i boşaltır. Build namespace process ömrüyle izoledir; iki farklı build cache paylaşmaz. Ortak SQLite dosyasını kullanan process'ler ayrı cache'leri olsa da **her HIT'te DB generation** okur; generation TTL/memo yoktur. Outbox acknowledge edilmez: yerel cache kullanımı gelecekteki dış purge teslimatı değildir.
6. Halihazırda başlayan SSR cevabı mutation anında geri çağrılmaz; fence değişmişse cache'e yazılmaz. Commit'ten sonra fence alan HIT eski içerik sunmaz. Silme/yayından kaldırma/slug değişikliğinde stale fallback yasaktır. Açık transaction rollback generation'ı değiştirmez. DB backup restore hâlâ tüm web process'lerinin restartını gerektirir; eski epoch+generation'ı canlı map ile yeniden kullanmak güvenli değildir.

## Ölçüm

`ARENA_PERFORMANCE=1` ve admin korumalı `/api/database-capacity` üzerinden:

- `htmlCache`: HIT, MISS (lider fill), BYPASS, EXPIRED, EVICTED, generationMismatch, readError, oversized, saturated; waitCount/waitMs/waitMaxMs/waitTimeout; anlık entries/storedBytes/storedBodyBytes/flights/waiters.
- İstek telemetry: SSR/SQL/HTML ms, SQL sayısı, SQLITE_BUSY; bounded son 128 örnek ve sabit route sınıflarında cumulative SQL/request toplamları.
- Süreç RSS, heapUsed/heapTotal, external/arrayBuffers, cumulative CPU; process ömrü boyunca event-loop p50/p95/max.

Metriklerde URL/cache key, cookie, token, SQL veya bind parametreleri yoktur. Sayaçlar worker restartında sıfırlanır; generation SQLite'ta kalıcıdır. Cache counters flag açıkken operasyonel görünürlük sağlar; pahalı request/event-loop örneklemesi performance flag'ine bağlıdır.

## Doğrulama ve performans sonuçları

Doğrulama kaydı: [`verification/phase2-html-cache-20261106.json`](verification/phase2-html-cache-20261106.json). Docker `node:24.22.2-bookworm-slim`, Linux arm64 / SQLite 3.53.4, 1 CPU quota, 384 MiB cgroup, swap kapalı; web heap üst sınırı 256 MiB. Yük testi yalnız yerel Docker portlarında çalıştı. Salt okunur online backup'ın 3258 published post / 3348 media / 5 poll içeriği her koşu için yeni volume'a kopyalandı; üretime mutation yapılmadı. `633f601` ayrı geçici checkout'ta yeniden build edilip aynı snapshot/Node/sınırlar ile ölçüldü. Eski Faz 1 Node 26/macOS sayıları doğrudan hız karşılaştırmasına katılmadı.

Her mode × concurrency × URL grubu için yeni process. Her burst `max(100, 2×concurrency)` istek; “farklı URL” grubunda 10/50/100/250 son haber döngüsel okunur. Cold burst ilk istekte boş cache/process ile başlar; kalan istekler HIT olabilir. Warm burst çalışma kümesinin sığacağını varsaymaz. Invalidation burst'ünden önce izole DB'de bir settings transaction'ı commit edilir. HTTP p50/p95/p99 nearest-rank; süre bütün response body tüketilene kadar ölçülür. İstemci her istekte yeni socket açar.

Ayrı tek istek testi beş off/on alternasyonuyla cold MISS, sıcak HIT ve invalidation sonrası MISS'i ayırır. N=5 olduğundan p95/p99 maksimum örnektir; güçlü istatistiksel kapasite kanıtı değildir.

| Cache | Tek istek aşaması | N | p50 / p95 / p99 ms | Medyan SQL |
| --- | --- | ---: | --- | ---: |
| off | cold | 5 | 511.8 / 671.7 / 671.7 | 91 |
| off | warm | 5 | 49.1 / 52.2 / 52.2 | 91 |
| off | invalidated | 5 | 46.3 / 52.0 / 52.0 | 91 |
| on | cold | 5 | 509.7 / 568.7 / 568.7 | 99 |
| on | warm | 5 | 3.5 / 4.9 / 4.9 | 6 |
| on | invalidated | 5 | 50.2 / 74.0 / 74.0 | 99 |

Sıcak burst karşılaştırması (CPU: cgroup ms/denenen istek; telemetry/probe exec maliyeti dahil):

| Eşzamanlı | URL grubu | Sürüm | p50 / p95 / p99 ms | SQL/istek | CPU ms/istek | RSS MiB | Hata |
| ---: | --- | --- | --- | ---: | ---: | ---: | ---: |
| 10 | aynı | baseline | 468.6 / 577.5 / 637.8 | 90.0 | 48.3 | 157.3 | 0/100 |
| 10 | aynı | off | 435.0 / 506.6 / 519.0 | 90.0 | 44.4 | 158.1 | 0/100 |
| 10 | aynı | on | 14.3 / 22.3 / 22.6 | 6.0 | 1.9 | 135.1 | 0/100 |
| 10 | farklı | baseline | 482.6 / 563.2 / 566.5 | 92.3 | 49.1 | 160.3 | 0/100 |
| 10 | farklı | off | 447.6 / 495.7 / 525.9 | 92.3 | 45.6 | 156.8 | 0/100 |
| 10 | farklı | on | 16.9 / 31.2 / 32.4 | 6.0 | 2.2 | 142.7 | 0/100 |
| 50 | aynı | baseline | 2109.9 / 2477.9 / 2512.4 | 90.1 | 48.2 | 155.9 | 0/100 |
| 50 | aynı | off | 2069.1 / 2249.2 / 2278.6 | 90.3 | 44.6 | 157.5 | 0/100 |
| 50 | aynı | on | 65.6 / 93.2 / 94.9 | 6.0 | 2.4 | 130.5 | 0/100 |
| 50 | farklı | baseline | 2453.0 / 2606.5 / 2752.8 | 91.5 | 50.8 | 159.4 | 0/100 |
| 50 | farklı | off | 1789.0 / 2316.0 / 2334.4 | 91.2 | 45.8 | 160.6 | 0/100 |
| 50 | farklı | on | 1962.9 / 2552.5 / 2601.1 | 100.1 | 51.2 | 167.5 | 0/100 |
| 100 | aynı | baseline | 3600.1 / 4392.5 / 4428.3 | 90.2 | 43.8 | 162.3 | 0/200 |
| 100 | aynı | off | 3752.4 / 4384.0 / 4404.0 | 90.4 | 43.6 | 156.7 | 0/200 |
| 100 | aynı | on | 135.9 / 242.9 / 244.3 | 6.0 | 2.3 | 147.6 | 0/200 |
| 100 | farklı | baseline | 3761.6 / 4615.1 / 4637.4 | 90.7 | 45.1 | 159.1 | 0/200 |
| 100 | farklı | off | 3738.6 / 4476.5 / 4497.3 | 91.4 | 44.3 | 159.9 | 0/200 |
| 100 | farklı | on | 3920.0 / 4611.2 / 4645.0 | 99.0 | 46.1 | 170.8 | 0/200 |
| 250 | aynı | baseline | 9135.5 / 11430.9 / 11467.7 | 90.1 | 44.1 | 187.8 | 6/500 |
| 250 | aynı | off | 8684.8 / 11085.5 / 11124.0 | 90.4 | 43.6 | 196.0 | 0/500 |
| 250 | aynı | on | 376.7 / 475.9 / 481.3 | 6.0 | 1.9 | 157.4 | 0/500 |
| 250 | farklı | baseline | 9660.6 / 11478.0 / 11514.1 | 92.9 | 45.6 | 182.5 | 0/500 |
| 250 | farklı | off | 10343.5 / 11710.3 / 11782.3 | 91.8 | 46.1 | 168.1 | 0/500 |
| 250 | farklı | on | 10738.7 / 11611.8 / 11667.4 | 99.9 | 46.5 | 181.9 | 0/500 |

Cache açık cold/invalidation burst ayrımı:

| Eşzamanlı | URL grubu | Cold p95 ms / HIT / MISS | Warm HIT oranı | Invalidation p95 ms / HIT / MISS |
| ---: | --- | --- | --- | --- |
| 10 | aynı | 728.2 / 99 / 1 | 100/100 | 70.1 / 99 / 1 |
| 10 | farklı | 1027.1 / 90 / 10 | 100/100 | 428.2 / 90 / 10 |
| 50 | aynı | 691.3 / 99 / 1 | 100/100 | 150.7 / 99 / 1 |
| 50 | farklı | 3169.8 / 3 / 97 | 0/100 | 2526.1 / 2 / 98 |
| 100 | aynı | 747.4 / 199 / 1 | 200/200 | 268.4 / 199 / 1 |
| 100 | farklı | 5563.2 / 0 / 200 | 0/200 | 4941.0 / 0 / 200 |
| 250 | aynı | 1085.8 / 499 / 1 | 500/500 | 485.0 / 499 / 1 |
| 250 | farklı | 11924.9 / 0 / 500 | 0/500 | 11552.6 / 0 / 500 |

**Yorum:** sıcak tek URL yükünde CPU/SQL ve HTTP gecikmesi azalıyor; cold veya invalidation sonrası tek SSR daha ucuz değil (91→99 SQL). 50/100/250 farklı URL döngüsünde 8 MiB yaklaşık 37–38 HTML tutuyor, LRU sürekli entry çıkarıyor ve sıcak burst HIT oranı 0 oluyor. 50 farklı URL'de cache açık CPU/istek 45.8→51.2 ms ve p95 2316→2553 ms ile kötüleşti. Genel trafik için tek hızlanma oranı veya ziyaretçi kapasitesi iddia edilemez. Rastgele öneri seçimi nedeniyle aynı route'un HTML boyutu koşular arasında küçük farklar gösterebilir; veri/sıralama algoritması değiştirilmedi.

Yeni sürüm off ve on matrisleri ayrı ayrı 5400/5400 başarılı yanıt verdi. İlk baseline 250/aynı/warm turunda 6/500 ECONNRESET (%1.2) görüldü; uygulama exception veya OOM kaydı yoktu. Tekrar edilen aynı baseline grubunun üç aşaması 1500/1500 başarılıydı. İlk hata sonucu korunmuştur; ilk harness'in erken kesip atladığı baseline invalidation aşaması bu tekrardan tamamlandı. Kök neden doğrulanmadı; Docker loopback/host/Node yük davranışı olasılıkları ayrıştırılmadı. Önceki keep-alive denemesindeki 10 bağlantı hatası ana karşılaştırmadan ayrıldı; taze socket testi de baseline'da hata gördüğü için “keep-alive düzeltildi, problem çözüldü” sonucu çıkarılmadı.

Host ayrılmış bir benchmark makinesi değildir; ayrı quota'lı doğrulama işlemleri aynı Docker VM'de çalışabildi. Sıralı mode koşuları, JIT, GC ve host dalgalanması tekrar belirsizliği taşır. Baseline SQL sayısı son 128 örnekten; yeni sürüm SQL sayısı cumulative delta'dan gelir. CPU ölçümü probe overhead'i içerir. `BYPASS` delta'sına faz sonundaki private ölçüm isteği de girer; HIT oranı yalnız yük isteği sayısıyla hesaplanmıştır. Event-loop histogramı fazlar arasında sıfırlanmaz, process başlangıcından itibaren birikimlidir. Burada gerçek HTTP single-flight beklemesi oluşmadı (waitCount=0); bekleyenlerin birleştirilmesi, timeout/saturation/abort ve hata ayrışması kontrollü async bariyer testleriyle doğrulandı.

### Bellek, event-loop ve operasyon

| Sürüm | En yüksek web RSS MiB | En yüksek cgroup peak MiB | En yüksek örneklenmiş heap MiB | Event-loop p95 aralığı ms |
| --- | ---: | ---: | ---: | --- |
| baseline | 199.3 | 354.9 | önceki API sunmuyor | 80.2–125.3 |
| off | 199.7 | 298.7 | 53.4 | 75.5–106.6 |
| on | 229.1 | 334.8 | 53.3 | 36.6–117.2 |

Bütün matrix örneklerinde entries≤100, storedBytes≤8388608, son flights/waiters=0 ve oom/oom_kill=0 doğrulandı. 8 MiB byte bütçesi dolunca kayıt sayısından önce eviction devreye girdi. Cgroup peak SQLite dosya/page cache ve geçici ölçüm Node process'lerini de kapsar; web RSS ile aynı metrik değildir. Cache açık en yüksek peak 334.8 MiB: 384 MiB limitine yaklaşık 49 MiB pay bırakır, **ağır worker işleriyle birlikte güvenli kapasite kanıtı değildir**.

`scripts/benchmark-html-cache-supervised.mjs` ile network=none, tmpfs ve aynı 384 MiB/1 CPU sınırında gerçek `start-production.mjs` supervisor + web/opportunity/content/mail/password süreçleri ayrıca çalıştırıldı. Bir sentetik haber, 100 istek/10 eşzamanlı ve boş iş kuyruklarında off/on sırasıyla 222.3/191.4 MiB cgroup peak; her ikisinde 0 hata ve 0 OOM. Bu küçük canary tam veri/aktif worker yükü yerine geçmez. Süreç RSS'lerini toplamak paylaşılan sayfaları iki kez sayar; limit değerlendirmesinde cgroup kullanıldı.

Node 24/1 CPU instrumentation mikro-testinde, sentetik 10 SELECT'li istek için medyan off 33.07 µs, on 43.29 µs; ek 10.22 µs. Bu ölçüm HTTP hızlanması veya monitoring'in bütün yüklerdeki maliyeti değildir.

### Son doğrulama kapıları

| Kontrol | Sonuç |
| --- | --- |
| `npm run verify:release` | 642/642 test; typecheck 0 error / 0 warning / 216 hint; production build/origin kontrolü başarılı. |
| Python deployment testleri | 68/68 başarılı. Release.py'ye izole cache off/on HTTP kapıları eklendi; release çalıştırılmadı. |
| Node 24 / 384 MiB / network=none | 12/12 cache politika, process ve çekirdek testi; cache off/on gerçek HTTP kontrolleri başarılı. |
| HTTP güvenlik/semantik | Anonim/üye/admin SEO eşdeğerliği, tam HIT HTML byte eşitliği, aynı URL burst, private/no-JS yorum POST, anket oy/token izolasyonu; expired/invalid cookie, query, Authorization, farklı host/proto, conditional request; preview/draft, redirect/status, sitemap/RSS başarılı. |
| Invalidation | Gerçek SQLite rollback, slug-history 301, unpublish/delete 404; iki ayrı process cache'i ve SIGKILL/restart; render ve body-read sırasında generation değişimi; read error; açık transaction/kalıcı generation yarışları; anket/yorum wall-clock deadline HTTP kontrolü başarılı. |
| Sınırlar | Entry byte cap, tam oversized body teslimi, TTL/LRU, bounded flights/waiters, abort/timeout ve başarısız/private lider paylaşmama başarılı. |
| Compose / diff | `config --quiet --no-env-resolution` ve `git diff --check` başarılı. Yerel production env dosyaları bulunmadığından normal env-resolution burada çalıştırılamadı; canlı env dosyaları değiştirilmedi. |

**Karar: Faz 2C'nin varsayılan kapalı pilot uygulaması ve yerel doğrulaması tamamlandı.** Bu karar canlıda flag açma veya 250 eşzamanlı genel trafiği destekleme onayı değildir. Çalışma kümesi cache bütçesine sığmayan yükte kazanç yoktur; ağır worker yükü altında toplam bellek ve yüksek eşzamanlılıktaki bağlantı sıfırlamalarının kaynağı ilerideki yetkili aktivasyon öncesi değerlendirilmelidir. Faz 3'e geçilmedi.

## Rollback ve kalan riskler

- Flag'i `ARENA_HTML_CACHE=0` yapıp mevcut yetkili release/restart akışıyla process'i yenilemek depoyu boşaltır ve eski SSR yoluna döner. Bu görev canlı flag değiştirmez/deploy yapmaz. Şema değişmediği için migration rollback gerekmez; önceki verified image mevcut upgrade edilmiş DB ile kullanılabilir.
- Her HIT public route ve deadline doğrulaması için ek SQL okur. Slug/pages/history lookup mevcut UNIQUE indeksleri kullanır; generation ve settings PK okumasıdır. Aktif anket deadline/count sorgusu polls tablosunu tarar (bu snapshot: 5 satır); anket arşivi büyürse ölçülerek indeks veya generation-fenced metadata tasarlanmalıdır.
- Geniş global invalidation, oy/yorum/settings/worker güncellemelerinde hit oranını düşürür. Tag bağımlılıkları veya Cloudflare purge bu aşamaya eklenmedi.
- 8 MiB storage bütçesi 384 MiB container içinde bütün süreçler/SSR/SQLite page cache için bellek garantisi değildir. Web dışındaki job/mail/password/reporting worker'lar ve yoğun işler ayrıca ölçülmelidir. Tek web yük testi aylık ziyaretçi kapasitesi kanıtı değildir.
- Gelecek kişiselleştirme başlığı, SSR alanı veya tablo bağımlılığı merkezi güvenlik/generation matrisine eklenmeden pilot kapsamı genişletilemez. API/auth/preview/admin, oturumlu kullanıcılar ve query'li sayfalar kapsam dışıdır.
- Birden fazla host/SQLite replica veya dış cache bu process-local sözleşmeye dahil değildir. Her HIT'te otoritatif generation doğrulamayan CDN cache açılamaz.
