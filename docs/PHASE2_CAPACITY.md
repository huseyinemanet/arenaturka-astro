# Faz 2D — HTML cache kapasitesi ve üretime hazırlık

Başlangıç `69e26ce`. Cache algoritması, güvenlik politikası, TTL/deadline davranışı, 8 MiB / 100 kayıt / 512 KiB tek yanıt varsayılanları ve `ARENA_HTML_CACHE=0` korundu. Compose, kaynak limitleri, Cloudflare ve canlı uygulama değiştirilmedi. Bu çalışma yerel ölçüm ve üretime hazırlık değerlendirmesidir; kapasite bir aylık ziyaretçi garantisine dönüştürülmez.

## Yapılan değişiklikler

- `html-invalidation.mjs` ve `request-performance.mjs`: `ARENA_PERFORMANCE=1` altında generation okuma sayısı ve toplam süresi, sabit route sınıflarına eklendi. SQL ölçümü korunur; generation süresi SQL süresini içerir, iki süre toplanmamalıdır. Token, URL, SQL/bind değeri veya kullanıcı verisi kaydedilmez.
- `benchmark-capacity.mjs`, `capacity-client.mjs`: Node 24 istemcisi ölçülen sunucu cgroup'undan ayrıldı; 384/512/768 MiB, URL kümesi, bütçe, TTL, ağ yolu ve worker senaryoları eklenmiştir. HTTP/network hatası veya bitmeyen/başarısız worker işi olan satır kapasite için geçerli sayılmaz; latency alanı boş bırakılır. Runtime/probe çökmesi de başarısız/incomplete kayıt bırakır.
- `capacity-observer.mjs`: yalnız benchmark'ın preload ettiği, production entrypoint'inin import etmediği gözlemci. 100 ms aralıkla RSS/heap, GC sayısı/süresi/en uzun duraklama, faza ait event-loop p95/p99, cgroup current/peak/stat/swap/events ve sayısal socket olaylarını ölçer. Server timeout veya HTTP hata davranışını değiştirmez. Worker çocuklarına aynı test gözlemcisini aktarır.
- HTTP testleri farklı byte/kayıt kapasitelerini kabul eder; yayınlama, yorum onayı/gizleme, büyük HTML reddi ve eviction sonrası kişisel bypass yeniden doğrulanır. Ölçüm istemcisinin hata içeren sonuçları reddetmesi ayrıca test edilir.

## Yöntem ve sınırlar

Node `24.22.2`, Linux arm64, production Astro build; aynı salt okunur online SQLite backup'ından her profile yeni yerel volume. Kaynak gerçekten çalışan `/opt/arenaturka-astro/data` mount'u ile doğrulandı: 3258 published haber, 3348 medya. Snapshot SHA-256: `4cdbf85ce0bf0831d507d80a2d4b2735cad9f4078f6ec8e504ef762a5429dc10`. Canlıda yalnız salt okunur metadata/host incelemesi ve online backup yapıldı; yük ve içerik değişikliklerinin tamamı yerel kopyalarda gerçekleşti.

Her sunucu 1 CPU quota, swap kapalı, read-only root, 128 PID sınırı kullanır. İstemci ayrı cgroup'da 1 CPU/256 MiB ile çalışır. Faz 2C ile karşılaştırılabilir ilk matris web heap'ini 256 MiB tutar; production supervisor worker'ları Node'un otomatik heap yönetimini kullanır. Ayrı `workers-auto` matrisi web dahil bütün süreçlerde production'ın varsayılan heap yönetimini kullanır. Üretim hostu 2 vCPU'dur; testte ortak 1 CPU quota konservatif bir sınırdır, birebir host simülasyonu değildir.

Döngüsel deneyde aynı 10/25/50/100/250 URL önce bir kez yüklenir, ardından iki tur ölçülür. URL sayısı ile eşzamanlılık ayrılmıştır: bu matrisin eşzamanlılığı 10'dur. Bellek büyümesinin aynı trafik üzerindeki etkisi böyle karşılaştırılır. p50/p95/p99 nearest-rank ve tüm body'nin tüketilme süresidir; 20–50 örnekli küçük kümelerde p99 fiilen maksimumdur. Bunlar tek koşu sonuçlarıdır, güven aralığı veya uzun süreli soak değildir.

Sıcak/soğuk karışım sabit seed ile üretilir: isteklerin nominal %80'i 10 sıcak URL'ye, %20'si kalan 240 URL'ye gider; 300 istek, 10 eşzamanlı. **Gerçek analytics dağılımından çıkarılmış değildir**; trafik benzeri bir duyarlılık senaryosudur. Worker aktif senaryosunda ayrıca istemci başına 100 ms aralık vardır; aktif/idle p95 doğrudan yalnız worker maliyeti farkı olarak yorumlanamaz. Off/on çiftlerinde aynı pace ve schedule kullanılır.

Worker-only gerçek content worker'ını; combined gerçek `start-production.mjs` supervisor, web, content, opportunity, mail ve password süreçlerini çalıştırır. Kontrollü aktif iş `rebuild-search`, 3258 haberi gerçek bounded chunk/SQLite transaction akışıyla işler. Kopyadaki eski kuyruklar çalıştırılmaz, otomatik game-cycle engellenir, üretim credentials aktarılmaz; worker test ağı dışa kapalıdır. SMTP/GA4/ağ sağlayıcı yükü ve yedekleme işi simüle edilmez. İsteklerden sonra işin başarıyla bitmesi beklenir; bellek gözlemi iş bitene kadar sürer.

Faz bazlı cgroup peak 100 ms örneklemenin maksimumudur; kernel peak ayrıca tutulur ve container başlangıcından itibaren birikimlidir. `memory.events.max` OOM değildir: limite çarpma/reclaim göstergesidir. Cgroup anon/file/kernel ayrımı SQLite ve WAL page cache'i hesaba katar. Süreç RSS'leri paylaşılan sayfaları tekrar saydığı için toplanıp host bellek tüketimi gibi sunulmaz. GC/event-loop ölçümü faz başında sıfırlanır. Gözlemci CPU/IO maliyeti deneyde mevcuttur; production'a otomatik açılmaz. Host ayrılmış laboratuvar değildir; GC/JIT/dosya cache'i/zaman kaynaklı sapmalar nedeniyle küçük farklardan hızlanma sonucu çıkarılmaz.

## Önceki bağlantı hataları

Faz 2C kaydı yalnız ECONNRESET sayısını içeriyordu; paket/iki uç socket yaşam döngüsü kaydı yoktu. Bu yüzden eski altı hatanın kesin kök nedeni geriye dönük belirlenemez. “Cache hatası”, “keep-alive düzeltildi” veya “Docker sorunu kesinleşti” denemez.

Yeni deney Mac loopback/port mapping yolunu ve ayrı Linux Node 24 container istemcisini karşılaştırır. Her yolda 250 eşzamanlı × 500 istek × 3 tekrar; cache off ve on ayrı ölçülür. Sunucuda request/finish, unfinished close, socket timeout/error ve clientError sayılır; client HTTP/response-abort/connection error ayrılır. Gerçek Astro server ayarları timeout=0, requestTimeout=300000 ms, headersTimeout=60000 ms, keepAliveTimeout=5000 ms'dir; ayarlar değiştirilmedi. Sonuçlar aşağıda verilir. Tekrarında hata görülmemesi eski nedenin kapandığı anlamına gelmez. Eski hatalı tur başarılı kapasite ölçümüne dahil edilmez.

## Ölçüm sonuçları

Tam sayısal kayıt: [phase2-capacity-20261106.json](verification/phase2-capacity-20261106.json). Bütün kayıtlı ölçüm fazlarında HTTP/network hata oranı **%0**, OOM/oom_kill **0**; worker işleri başarıyla tamamlandı. İlk matrislerde warmup hata sayacı tutulmuyordu; bu sınırlama nedeniyle 512 MiB production-auto birleşik profil warmup ve HTML Content-Type doğrulaması eklenerek ayrıca tekrarlandı. Bu tekrarın warmup hataları da sıfırdır. Hatalı warmup, 503 veya socket reset için istemcinin latency sonucunu geçersiz sayması otomatik testlidir.

### Döngüsel URL kümesi: cache kapalı / açık

8 MiB / 100 kayıt, 120 s üst TTL, web-only heap 256 MiB. Süreler ms; HIT/MISS ve eviction ölçüm fazının farkları, byte/kayıt faz sonundaki değerlerdir.

| Limit MiB | URL | Off p50/p95/p99 | On p50/p95/p99 | On H/M | Eviction | Kayıt / MiB | SQL off/on |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 384 | 10 | 603.8/633.7/634.0 | 16.9/22.2/24.0 | 20/0 | 0 | 10 / 2.15 | 1864/120 |
| 384 | 25 | 470.2/554.0/560.5 | 16.0/23.8/24.6 | 50/0 | 0 | 25 / 5.31 | 4585/300 |
| 384 | 50 | 435.2/496.1/510.7 | 552.8/774.4/829.1 | 0/100 | 62 | 37 / 7.91 | 9120/10000 |
| 384 | 100 | 430.3/505.6/521.9 | 490.3/597.5/720.6 | 0/200 | 201 | 37 / 7.81 | 18188/19838 |
| 384 | 250 | 430.6/492.3/505.1 | 467.3/574.0/626.0 | 0/500 | 492 | 9 / 1.82 | 45942/49920 |
| 512 | 10 | 441.8/505.1/542.2 | 15.3/19.6/20.4 | 20/0 | 0 | 10 / 2.15 | 1856/120 |
| 512 | 25 | 445.3/496.2/506.4 | 11.4/14.4/15.5 | 50/0 | 0 | 25 / 5.32 | 4589/300 |
| 512 | 50 | 436.1/506.2/526.7 | 478.7/571.1/576.5 | 0/100 | 100 | 37 / 7.87 | 9205/9921 |
| 512 | 100 | 464.4/604.0/730.1 | 500.6/629.2/690.1 | 0/200 | 200 | 37 / 7.82 | 18179/19813 |
| 512 | 250 | 460.2/615.4/722.9 | 439.7/509.2/530.4 | 0/500 | 500 | 35 / 7.83 | 45989/49895 |
| 768 | 10 | 367.2/474.0/500.3 | 12.5/16.9/16.9 | 20/0 | 0 | 10 / 2.15 | 1865/120 |
| 768 | 25 | 385.9/412.7/413.2 | 11.3/14.1/14.2 | 50/0 | 0 | 25 / 5.31 | 4567/300 |
| 768 | 50 | 394.9/494.4/518.5 | 380.1/449.1/457.7 | 0/100 | 100 | 37 / 7.92 | 9173/9946 |
| 768 | 100 | 375.6/450.9/466.8 | 388.5/503.4/536.9 | 0/200 | 201 | 37 / 7.80 | 18219/19786 |
| 768 | 250 | 375.3/445.0/488.0 | 380.0/450.2/491.3 | 0/500 | 461 | 35 / 7.83 | 45911/50002 |

### Sıcak/soğuk karışım ve worker etkisi

Web-only ile combined aynı şey değildir. Aşağıdaki combined satırları web dahil otomatik heap kullanır; idle/aktif satırların pacing farkı vardır. SQL ms toplamı route aggregate farkıdır; CPU yalnız faz farkı kaydedilmiş satırlarda gösterilir.

| Profil | MiB | Worker | Cache | p50/p95/p99 ms | H/M | SQL adet/ms | Cgroup peak MiB | Web EL p95 ms | CPU ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| web | 384 | idle | off | 455.2/576.0/712.7 | 0/0 | 27649 / 9559 | 275.9 | 110.2 | — |
| web | 384 | idle | on | 108.9/220.9/356.7 | 230/70 | 8374 / 2173 | 289.4 | 103.7 | — |
| web | 512 | idle | off | 424.1/499.3/529.4 | 0/0 | 27692 / 8901 | 276.0 | 103.5 | — |
| web | 512 | idle | on | 106.3/312.9/381.7 | 230/70 | 8405 / 2230 | 285.5 | 81.7 | — |
| web | 768 | idle | off | 376.5/452.3/474.1 | 0/0 | 27600 / 8152 | 316.0 | 101.9 | — |
| web | 768 | idle | on | 96.0/219.4/289.0 | 230/70 | 8335 / 2027 | 321.8 | 77.5 | — |
| combined | 384 | idle | off | 516.0/613.4/635.0 | 0/0 | 27681 / 10538 | 384.0 | 113.4 | 15690.9 |
| combined | 384 | aktif | off | 446.6/733.5/878.4 | 0/0 | 27525 / 11773 | 384.0 | 103.2 | 18240.8 |
| combined | 384 | idle | on | 134.9/360.6/444.6 | 230/70 | 8385 / 2670 | 383.8 | 93.5 | 4444.1 |
| combined | 384 | aktif | on | 116.2/813.9/862.4 | 143/156 | 16461 / 7353 | 384.0 | 114.9 | 11654.6 |
| combined | 512 | idle | off | 481.4/571.1/609.7 | 0/0 | 27667 / 10001 | 390.0 | 110.2 | 14538.5 |
| combined | 512 | aktif | off | 393.8/651.9/687.8 | 0/0 | 27652 / 10934 | 448.6 | 118.0 | 16177.2 |
| combined | 512 | idle | on | 120.2/299.9/373.0 | 230/70 | 8389 / 2472 | 403.0 | 94.1 | 4286.8 |
| combined | 512 | aktif | on | 154.8/773.4/776.4 | 129/170 | 17753 / 7909 | 456.2 | 115.3 | 11902.1 |
| combined | 768 | idle | off | 417.9/546.8/672.8 | 0/0 | 27661 / 9194 | 455.8 | 100.1 | 12983.6 |
| combined | 768 | aktif | off | 463.5/822.7/1116.1 | 0/0 | 27530 / 12935 | 559.2 | 157.2 | 18212.4 |
| combined | 768 | idle | on | 125.0/285.0/396.4 | 230/70 | 8357 / 2668 | 468.1 | 100.5 | 4189.9 |
| combined | 768 | aktif | on | 142.8/672.1/726.6 | 129/171 | 17828 / 7048 | 578.4 | 124.8 | 10254.6 |
| combined tekrar | 512 | idle | off | 492.8/595.2/639.6 | 0/0 | 27692 / 10032 | 392.6 | 112.0 | 14989.7 |
| combined tekrar | 512 | aktif | off | 461.5/701.1/802.6 | 0/0 | 27498 / 11844 | 441.1 | 122.7 | 17721.5 |
| combined tekrar | 512 | idle | on | 132.0/331.8/423.0 | 230/70 | 8378 / 2486 | 400.5 | 106.4 | 4283.3 |
| combined tekrar | 512 | aktif | on | 102.9/888.8/1005.5 | 143/155 | 16405 / 7958 | 451.8 | 141.8 | 12066.3 |

Worker aktifken geniş generation artışları HIT oranını düşürür. Bu beklenen güvenli invalidation maliyetidir; cache aktif worker altında p95/p99 için her koşulda hızlanma sağlamadı. 512 MiB tekrarında on aktif p95/p99 yaklaşık 889/1005 ms; cache-off kontrolüyle birlikte değerlendirilmelidir.

### Bellek, heap ve GC

| Limit MiB | Cache | Faz peak MiB | Kernel peak MiB | events.max | Web RSS max MiB | Web heap max MiB | GC adet/toplam ms/max ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 384 | off | 384.0 | 384.0 | 249 | 175.3 | 69.9 | 2151 / 1355 / 57.2 |
| 384 | on | 384.0 | 384.0 | 300 | 191.7 | 60.4 | 1247 / 1081 / 65.1 |
| 512 | off | 448.6 | 448.9 | 0 | 174.2 | 64.5 | 2198 / 1222 / 56.1 |
| 512 | on | 456.2 | 457.5 | 0 | 187.6 | 58.0 | 1347 / 828 / 72.0 |
| 768 | off | 559.2 | 559.2 | 0 | 212.6 | 72.1 | 164 / 447 / 45.0 |
| 768 | on | 578.4 | 579.0 | 0 | 232.1 | 71.6 | 94 / 362 / 50.9 |

| Yalnız worker limit MiB | İş süresi ms | Cgroup peak MiB | Haber | Sonuç |
| --- | --- | --- | --- | --- |
| 384 | 6629.7 | 224.6 | 3258 | succeeded |
| 512 | 6413.4 | 221.5 | 3258 | succeeded |
| 768 | 6332.2 | 261.1 | 3258 | succeeded |

Cgroup file tüketimine SQLite/WAL yanında salt okunur fixture kopyasının dosya cache’i de dahildir; bu laboratuvar maliyeti üretimle birebir eşit değildir. 384 MiB’de reclaim görülmesi tek başına uygulamanın zorunlu minimum RAM ihtiyacını kanıtlamaz. Ancak canlıdaki mevcut limit baskısı da ayrı gözlemle doğrulanmıştır. 512 MiB tekrarında max/oom olayları sıfırdır; 768 MiB daha çok belleği elde tutmuş ve tutarlı latency avantajı göstermemiştir.

### Cache bütçesi ve TTL

| Bütçe MiB | URL | H/M | Eviction | Kayıt | Saklanan MiB | p50/p95/p99 ms |
| --- | --- | --- | --- | --- | --- | --- |
| 8 | 10 | 20/0 | 0 | 10 | 2.1 | 18.7/20.4/21.5 |
| 8 | 25 | 50/0 | 0 | 25 | 5.3 | 11.5/18.1/21.9 |
| 8 | 50 | 0/100 | 100 | 37 | 7.9 | 543.1/632.2/660.5 |
| 8 | 100 | 0/200 | 200 | 38 | 8.0 | 561.9/678.2/707.8 |
| 8 | 250 | 0/500 | 466 | 35 | 7.8 | 498.5/614.9/679.0 |
| 8 | 250 mix | 230/70 | 68 | 37 | 7.9 | 108.0/262.9/308.2 |
| 16 | 10 | 20/0 | 0 | 10 | 2.1 | 14.9/19.1/20.5 |
| 16 | 25 | 50/0 | 0 | 25 | 5.3 | 15.2/21.9/22.9 |
| 16 | 50 | 100/0 | 0 | 50 | 10.7 | 11.5/20.0/20.2 |
| 16 | 100 | 0/200 | 200 | 75 | 15.8 | 493.6/626.1/677.9 |
| 16 | 250 | 0/500 | 500 | 71 | 15.9 | 544.3/685.0/772.1 |
| 16 | 250 mix | 240/60 | 57 | 74 | 15.9 | 97.0/217.2/415.2 |
| 32 | 10 | 20/0 | 0 | 10 | 2.2 | 11.6/16.2/17.5 |
| 32 | 25 | 50/0 | 0 | 25 | 5.3 | 10.7/14.9/15.4 |
| 32 | 50 | 99/1 | 0 | 50 | 10.7 | 7.8/58.4/59.2 |
| 32 | 100 | 200/0 | 0 | 100 | 21.2 | 7.0/48.0/68.4 |
| 32 | 250 | 0/500 | 500 | 100 | 21.9 | 463.1/559.0/582.1 |
| 32 | 250 mix | 245/55 | 55 | 100 | 21.8 | 84.7/191.9/308.2 |

| TTL saniye | Bekleme saniye | H/M | Expired | p50/p95/p99 ms |
| --- | --- | --- | --- | --- |
| 1 | 1.6 | 10/10 | 10 | 16.6/533.1/534.2 |
| 15 | 16 | 10/10 | 10 | 84.0/534.4/534.9 |
| 120 | 16 | 20/0 | 0 | 18.4/26.0/28.2 |
| 300 | 16 | 20/0 | 0 | 14.7/18.7/19.0 |

8 MiB yaklaşık 37–38 haber, 16 MiB yaklaşık 75 haber tutuyor; 32 MiB profilinde 100 kayıt sınırı devreye giriyor. Döngüsel 250 URL bütün bütçelerde thrash oluşturuyor. Sentetik karışımda 32 MiB’nin HIT kazancı küçük: varsayılan bütçeyi büyütmek için yeterli gerekçe yok. TTL, sonraki dakika ve içerik deadline’ı ile ayrıca sınırlandığından 120 → 300 saniye artırımı 300 saniye saklama sağlamaz.

| Cache | İstemci yolu | İstek (c250) | Hata | Üç tekrar p95 ms |
| --- | --- | --- | --- | --- |
| off | host | 1500 | 0 | 11227.4/11188.6/11056.4 |
| off | docker-node24 | 1500 | 0 | 10910.7/10686.1/10690.6 |
| on | host | 1500 | 0 | 670.0/725.9/584.0 |
| on | docker-node24 | 1500 | 0 | 386.7/301.1/310.3 |

Sunucu tarafında unfinishedClose/socketTimeout/clientError/socketError sıfırdır. Bu 6000 başarılı istek önceki altı ECONNRESET için kök neden kanıtı değildir; yeniden ortaya çıkarsa iki uç yaşam döngüsü kaydı korunmalıdır.

### HTML boyutu ve generation maliyeti

| Cache | Benzersiz gerçek URL | Min byte | p50 byte | p95 byte | Max byte |
| --- | --- | --- | --- | --- | --- |
| off | 651 | 199720 | 216731 | 237773 | 279384 |
| on | 651 | 200729 | 215902 | 237543 | 282363 |

Generation: web-only açık matrisinde 15747 kontrol / 148.59 ms, kontrol başına ortalama 0.0094 ms. Bu indeksli tek satır kontrolüdür; gen/SQL süreleri iç içe olduğundan toplanmaz. Ayrıntılı sayılar her senaryonun kaydında vardır.

651 URL; en yeni, yorum yoğun, gövdesi uzun ve deterministik eski haber örneklerinin birleşimidir. 512 KiB sınırını aşan gerçek örnek görülmedi. Sentetik 600 KB gövdeli haber HTTP testinde tam sunulur fakat cache’e yazılmaz. 651 soğuk URL testinde her iki sürüm de HIT sağlamaz; farklı p95 değerleri cache kazancı sayılamaz. Eski/heterojen soğuk route’larda saniyeler seviyesinde yanıt gecikmesi gözlendi; bu küme için sıcak rota SLO’su genellenmez.


## Üretim hostu ve kaynak önerisinin sınırı

Salt okunur anlık gözlem: 3819 MiB RAM, 2626–2635 MiB MemAvailable, 2047 MiB swap; kullanılan swap yaklaşık 40–43.8 MiB. Kısa vmstat örneklerinde swap-in/out sıfır, memory PSI avg10 sıfırdı. Yalnız bir çalışan Docker uygulama konteyneri görüldü. Docker daemon RSS yaklaşık 299 MiB, containerd 26 MiB, fail2ban 44 MiB, Nginx 14 MiB; OS/kernel/dosya cache'i ayrıca vardır. Bunlar pik rezervasyonu değildir.

Mevcut production revision `7de8599`, ölçülen adaydan farklıdır. Uygulamanın working set'i 346.4 MiB, cgroup current yaklaşık 363.8 MiB, tarihsel peak 384 MiB, `memory.events.max=176`, oom/oom_kill=0 ve cgroup swap yaklaşık 3.0 MiB idi. Production'da MemorySwap toplam limiti 768 MiB'dir: mevcut 384 MiB memory sınırına ek swap izni vardır. Yerel deneyler swap'ı kapatır; bu fark gizlenmez.

512/768 MiB limitleri yalnız yerel konteynerlerde denendi. Hosttaki anlık 2.6 GiB kullanılabilir alan, +128/+384 MiB artışı aritmetik olarak karşılayabilir; **gelecekte swap veya host OOM olmayacağını doğrulamaz**. Günlük tepe, yedekleme ve diğer servislerin değişimi ölçülmeden böyle bir garanti verilemez. Ön koşul: en az bir tam iş/backup döngüsü boyunca host MemAvailable, swap-in/out, PSI, tüm container ve OS tüketimi izlenmeli. Önerilen host alt sınırı MemAvailable ≥1 GiB; swap aktivitesi/PSI kalıcı artarsa canary durur. Host/servisler için en az 1 GiB ve geçici işler için ayrıca 512 MiB operasyonel pay bir **politika rezervidir**, ölçülmüş pik değildir.

## Canary ve rollback planı — bu görevde uygulanmadı

1. Önce release.py'nin normal Git, source hash, migration/previous-image, worker ve güvenlik kapılarıyla aday flag kapalı doğrulanır. Mevcut source/image drift korunur; production checkout ancak temiz ve fast-forward uygunsa ilerletilir. Resource limit önerisi ayrıca incelenmiş Compose değişikliği gerektirir; `docker update` ile geçici bir ayar kalıcıymış gibi kabul edilmez.
2. Üretimdeki gerçek heap/env ile host ve uygulama için cache-off kontrol penceresi kaydedilir. OOM, artan swap/reclaim, sürekli memory pressure veya bağlantı hatası varsa aktivasyon yapılmaz. Bu rapor bu pencerenin yerine geçmez.
3. Bayrak process başlangıcında okunur; açma/kapatma restart gerektirir. Önce yalnız kısa, düşük trafik penceresi (ör. 10 dakika), ardından sorun yoksa 30 dakika/2 saat gözlem önerilir. Mevcut flag tüm uygun anonim haberleri kapsar; yüzde bazlı trafik rollout'u yoktur, “%5 canary” iddia edilmez. Diğer route'lar/cookie/query/auth/preview kapsam dışı kalır.
4. Gözlem: origin HTML p95/p99, HTTP 5xx/ECONNRESET, HIT/MISS/EXPIRED/EVICTED, readError/generationMismatch, saturated/waitTimeout, storedBytes/entries; SQL ve generation süreleri; cgroup current/events/swap, RSS/heap/GC, event-loop; worker health/iş tamamlama. API private/admin kalır. H/(H+M) bir cache sayaç oranıdır; bütün site trafiği HIT oranı değildir, bypass/saturation ayrıca değerlendirilir.
5. Değerlendirme eşikleri aşağıdaki ölçüm tablosundan türetilir. Herhangi bir kişisel veri sızıntısı, eski generation ile HIT, yanlış yayın görünürlüğü veya OOM derhal rollback sebebidir. Genel hata/latency eşiği için hem cache-off kontrolü hem yük karışımı dikkate alınır; büyük çalışan küme yüksek eviction nedeniyle hiçbir kazanım sağlamayabilir.
6. Rollback veri restore etmez: `ARENA_HTML_CACHE=0` ile doğrulanmış runtime restart edilir ve cache boşalır; gerekirse mevcut/önceki verified immutable image'a dönülür. Generation/DB korunur; Cloudflare purge gerekmemektedir.

**Mevcut operasyonel açık:** `deploy/runtime.env` yalnız image referansı kabul eder. Flag Compose tarafından process environment'dan alınır; runtime.env'ye eklenemez. `release.py` CLI bugün full release yapar, ayrı “aynı verified image'da cache-off/restart” komutu yoktur. `ARENA_HTML_CACHE=0 python3 /opt/arenaturka-astro/deploy/release.py` normal kapıları yeniden çalıştırır; 60 saniyelik acil kapatma garantisi vermez. Canary öncesi mevcut release aracı içinde kilit/source-state/image doğrulaması ve testleri olan hızlı kapatma yolu hazırlanıp süresi ölçülmelidir. Bu görev ad hoc Compose komutu veya gate atlatma yolu eklemedi. Pipeline içindeki otomatik image rollback, canary sonrasında ayrı hızlı flag rollback'i kanıtlamaz.

## Cloudflare edge için sonraki ön koşullar

- Origin pilotu ve canary sonucu başarılı olmalı; cache key canonical host/build/DB epoch/generation ile ayrılmalı.
- Cookie/Authorization/query/preview ve private API/form/token yanıtları lookup öncesi bypass edilmeli; Set-Cookie/private/no-store/redirect/error asla paylaşılmamalı.
- Edge her HIT'te SQLite generation'ı okuyamaz. Hard invalidation için otoritatif version kontrolü veya purge tamamlanana kadar bypass protokolü gerekir; yalnız 120 saniye TTL ya da asenkron purge yeterli değildir.
- Outbox idempotent teslim/ack, ayrı provider watermark, retry/backoff ve purge hatası izlenmeli; unpublish/delete/slug yarışları edge dahil yeniden test edilmelidir. SWR/stale-if-error kapalı kalmalı.
- Private anket/yorum/CSRF uçları, zaman deadline'ları, host poisoning, çok süreç/deploy/rollback ve restore namespace değişimi ayrıca doğrulanmalıdır. Bu aşamada edge uygulaması veya kuralı yoktur.

## Önerilen bütçe ve gözlem eşikleri

**Cache varsayılanı değişmedi:** kapalı, 8 MiB / 100 kayıt, tek yanıt 512 KiB, TTL üst sınırı 120 saniye. 100 kayıt bir garantili kapasite değildir; önce byte sınırı dolabilir. 512 MiB konteyner limiti yalnız gelecekteki kontrollü canary için adaydır. 384 MiB birleşik yükte baskı gördü; 768 MiB için maliyetini haklı çıkaran tutarlı kazanım görülmedi. Bu görev Compose veya canlı limitleri değiştirmedi.

512 MiB production-auto tekrarındaki 300 istekli karışımlar esas alınarak aşağıdaki **başlangıç politikası** önerilir; uzun süreli üretim SLO'su olarak kanıtlanmış değildir:

| Sinyal | Uyarı / durdurma önerisi | Ölçüm dayanağı |
| --- | --- | --- |
| Idle worker, benzer sıcak/soğuk karışım | p95 >500 ms veya p99 >750 ms, iki ardışık 5 dakika | On tekrar 332/423 ms |
| Aktif rebuild, aynı pace/karışım | p95 >1000 ms veya p99 >1250 ms, iki ardışık pencere | On tekrar 889/1005 ms; worker yokkenki hedef kullanılmaz |
| Eşdeğer cache-off kontrolüne göre | p95/p99 >%25 kötüleşirse ilerlemeyi durdur, yük/generation/GC nedenini incele | Aktif worker'da her koşulda kazanım yok; son tekrar bu göreli eşiği aşar |
| Cgroup bellek | >%85 uyarı; >%95 (486 MiB) 30 s veya artan max/swap olayları varsa kapat | 512 MiB on aktif peak 452–456 MiB; yalnız yaklaşık 56 MiB pay |
| Event-loop p95 | Benzer yükte >200 ms iki pencere inceleme/durdurma | 512 MiB on aktif 115–142 ms |
| HTTP/network hata | Hedef sıfır; yeni reset/5xx canary ilerlemesini durdurur | Kayıtlı ölçüm fazlarında hata yok |
| OOM, güvenlik/görünürlük ihlali | Tek olayda derhal kapat | Yerel testte sıfır; tolerans verilmez |
| Cache | readError, waitTimeout, saturated hedef 0; byte/kayıt sınırı aşımı derhal kapat | Sonuç kayıtlarındaki sayaçlarla izlenebilir |

GenerationMismatch içerik değişirken normaldir; tek başına alarm değildir. Eviction/HIT oranı çalışma kümesine bağlıdır; 50+ döngüsel URL'de düşük HIT bir sızıntı kanıtı değildir. 651 heterojen soğuk URL ve c250 burst sonuçları ayrı baseline olarak tutulmalıdır; düşük eşzamanlı sıcak rota hedefi bunlara uygulanmaz. Sabit eşik kadar aynı yükteki off/on karşılaştırması ve worker ilerlemesi önemlidir.

## Doğrulama ve tekrar üretme

- `npm run verify:release`: **644/644 test**, typecheck **0 hata / 0 warning** (216 hint), production build başarılı.
- Python deployment/release testleri: **68/68** başarılı. Canlı release çalıştırılmadı; candidate-image canlı-copy/previous-image kapıları gelecekteki gerçek release sırasında ayrıca zorunludur.
- Node 24 / 384 MiB izole container: cache/safety/performance/istemci odaklı **15/15 test** başarılı.
- Gerçek production-build HTTP güvenlik paketi **5/5 profil**: cache off; varsayılan 8 MiB/100; 1 MiB/1 (eviction); 16 MiB/50; 32 MiB/100. Üye/admin/anonim, invalid/expired cookie, Authorization, host/proto/query/preview, anket oyu, yorum token/CSRF/no-JS, SEO/canonical/JSON-LD, sitemap/RSS, redirect/hata, yayınlama/gizleme/silme/slug/rollback ve büyük HTML reddi başarılı. Test geliştirilirken yorum fixture'ının desteklenmeyen `pending` statüsü kısıta takıldı; uygulamanın gerçek `hidden` statüsüyle düzeltilip beş profil yeniden geçti.
- Mevcut generation transaction/rollback/çok bağlantılı yarış ve cache fill/read/deadline testleri tam pakette korundu. Cache algoritması veya güvenlik politikası değişmedi.
- **134 senaryo kaydı, 26.343 ölçülen HTTP isteği**, kayıtlarda invalid/incomplete yok. Bu sayı warmup/probe/private metrik çağrılarını içermez. Hatasız olması uzun süreli kapasite garantisi değildir. Yeni warmup doğrulaması yalnız son 512 MiB tekrarında kayıtlıdır; önceki matrisler için geriye dönük warmup başarı iddiası yapılmaz.

Yerel tekrar (üretim URL'si kabul edilmez):

```sh
npm run build
ARENA_CAPACITY_SUITE=capacity node scripts/benchmark-capacity.mjs /absolute/offline-copy.sqlite /tmp/capacity.json
ARENA_CAPACITY_SUITE=workers ARENA_CAPACITY_HEAP=auto node scripts/benchmark-capacity.mjs /absolute/offline-copy.sqlite /tmp/workers.json
# Diğer suite adları: worker-only, budgets, ttl, sizes, diagnostic, diagnostic-on.
# ARENA_CAPACITY_MEMORY=512 yalnız bir limit profilini seçer.
```

Fixture hassas bir üretim kopyasıdır: özel geçici konumda tutulmalı, paylaşılmamalı ve iş sonunda silinmelidir. Script her profile ayrı DB volume açar, owned container/network/volume/scratch kaynaklarını finally ile temizler. Build/dependency mount'ları salt okunur, üretim credentials aktarılmaz. Kalıcı doğrulama kaydı URL, cookie, token ve içerik taşımaz. Gözlemci preload'u yalnız laboratuvar içindir; uygulama varsayılanına eklenmemiştir.

## Karar: canlı cache aktivasyonu için NO-GO

Faz 2D ölçüm ve değerlendirme teslimi tamamlandı; **canlı aktivasyon onayı verilmedi**. Şu kapılar açık kaldı:

1. Mevcut 384 MiB birleşik yükte sınıra dayanıyor. 512 MiB adayının host backup/günlük tepe döngüsü ve mevcut production revision ile doğrulanması gerekiyor; gelecekte swap/host OOM olmayacağı henüz kanıtlanmadı.
2. Mevcut release akışı içinde aynı verified image'a hızlı, testli cache-off restart ve ölçülmüş rollback süresi gerekiyor.
3. Aktif worker altında tail latency her tekrarda iyileşmedi; production benzeri kontrol penceresi ve göreli regresyon eşiği sağlanmadan canary genişletilmemeli.
4. Eski altı ECONNRESET'in kök nedeni mevcut kanıttan çıkarılamıyor. Yeni 6000 istekte tekrarlanmadı; tekrarında iki uç kaydıyla kapatılmalı.
5. Uzun soak, gerçek analytics sıcaklık dağılımı, gerçek backup/provider iş yükü ve gözlemci overhead'inin ayrı ölçümü bu kapasite kaydında yoktur. Bu sınırlamalar aylık ziyaretçi veya kesin host kapasitesi iddiasını engeller.

Kod, rapor ve yerel doğrulama commit/push için uygundur. Cache kapalı kaldı; canlı dağıtım, Cloudflare HTML cache, üretim DB yazması veya kalıcı limit artışı yapılmadı.

