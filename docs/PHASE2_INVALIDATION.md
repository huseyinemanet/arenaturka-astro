# Faz 2B — Kalıcı HTML invalidation

Başlangıç commit'i: `f979714`. Tarih: 6 Kasım 2026. Bu çalışma **HTML cache'i açmaz**. Yeni provider, Cloudflare/Nginx kuralı, cache lookup/store, per-request generation sorgusu veya canlı dağıtım yoktur. Faz 2A'nın cookie, Authorization, özel route, query, preview, Set-Cookie ve private response sınırları korunur. Faz 2C başlatılmadı.

## Tasarım ve kod

- `0025-html-invalidation.mjs`: yalnız eklemeli migration, SHA-256 manifest kaydı, minimumReaderVersion **15**. Önceki SQL tabanlı yazıcılarla uyumludur; yeni trigger'lar JS fonksiyonu gerektirmez. Önceki migration dosyaları değişmedi. Mevcut içerik ve ledger satırları yeniden yazılmaz.
- `html_invalidation`: `id=1` integer primary key üzerinden tek satır. Rastgele, kalıcı `epoch` + güvenli tamsayı `generation` veri namespace'ini oluşturur. İlgili tablo INSERT/UPDATE/DELETE trigger'ları aynı SQLite statement/transaction içinde generation artırır. Rollback/savepoint rollback artışı da geri alır. Generation bir iş olayı sayacı değildir: bir işlem birkaç bağımlılığı değiştirirse birkaç artış oluşabilir; yalnız eşitlik ve monotonluk anlamlıdır.
- Aynı satır **birleştirilmiş kalıcı outbox** olarak çalışır: `generation > acknowledged` ise global purge bekler. Her olay için yeni satır veya payload eklenmez. Yeni değişiklikler hedef generation'ı yükseltir; aynı purge/ack tekrar uygulanabilir. `acknowledge(g)` sadece g'ye kadar ilerler; purge sırasında g+1 commit olursa beklemeye devam eder. Eski/tekrarlanan/farklı epoch ack generation'ı değiştirmez. İlk sürümde tek mantıksal dış hedef vardır; henüz tüketici yoktur.
- `src/lib/html-invalidation.mjs`: DB enjeksiyonlu `createHtmlInvalidation`, taze autocommit `token/current`, güvenlik politikasına bağlı `begin/canStore`, `status`, `acknowledge/failed`. Uzun read transaction içinden fence okuması hata verir; eski WAL snapshot'ının “güncel” sanılması engellenir. Okuma hatası veya eksik şema stale cache fallback'ine çevrilemez. Uygulama henüz bu modülü HTTP cache için çağırmaz.
- `scripts/html-invalidation-status.mjs`: açıkça belirtilmiş DATA_DIR üzerinde read-only durum incelemesi; migration çalıştırmaz, ack/purge yapmaz. Örnek: `DATA_DIR=/izole/veri node scripts/html-invalidation-status.mjs`.
- `deploy/release.py`: mevcut release akışı korunur; aday editor testlerinden ve önceki image'ın gerçek haber/sayfa yazmalarından sonra generation artışı da zorunlu kontrol edilir. Upgrade-preservation, önceki image ve 384 MiB aday container kapıları atlanmaz. Bu görevde release.py ile dağıtım çalıştırılmadı.

Kayıtlara sadece epoch, sayaçlar, saniye zamanları, sabit tablo/işlem adları ve sınırlı hata kodları yazılır. URL, içerik, ID, kullanıcı adı/e-posta, cookie, CSRF, oturum, SQL parametresi veya serbest hata mesajı yoktur. `failed` yalnız `busy/timeout/unavailable/rejected` kabul eder.

## Mutation → HTML bağımlılık matrisi

İlk sürümde aşağıdaki her değişiklik **tüm ileride cache'lenebilir public HTML namespace'ini** geçersiz kılar. Sayfa listeleri bağımlılığı açıklar; henüz tag bazlı purge yoktur.

| Mutation / mevcut yol | Kalıcı bağımlılık | Etkilenen HTML / davranış |
| --- | --- | --- |
| Admin haber oluşturma/düzenleme, newsroom draft, publish/archive/restore, toplu publish; `management-actions/content.ts`, `withContentWrite` | posts, content_versions | Detay, ana sayfa, kategori/platform/arşiv/sayfalama, ilgili/sonraki içerik, kartlar, başlık/özet/JSON-LD. Taslak değişiklikleri de muhafazakar biçimde invalidate eder. |
| Slug değişimi ve eski URL kaydı; `post-slugs.mjs` | posts, post_slug_history | Yeni detay, eski URL redirect'i, tüm haber linkleri/canonical. Redirect cache'lenmez. |
| Kalıcı silme, kategori/yazar aktarımı; `delete-content.mjs` | posts, comments, guest_comments, post_tags, source_hashtag_relations, slug history ve cascade bağımlılıkları | Detay/yorum sayfaları artık 404; liste/sayı/sidebar/linkler yenilenir. **Hard invalidation.** |
| Bilgi sayfası içerik/durum/slug/footer sırası; `pages.mjs`, admin pages | pages, page_slug_history | Sayfa ve bütün public footer/menu çıktıları. Yayından kaldırma/silmede hard invalidation. |
| Kategori/tag oluşturma, silme, ad/açıklama/sıra; `management-actions/taxonomy.ts`, `tags.mjs` | categories, category_order, tags, post_tags, source_hashtag_relations | Menü, arşiv, kategori/sayfalama, etiket/ilgili haber algoritması, kartlar. |
| Misafir/üye yorum POST'u, onay/gizleme/çöp/silme, üye aktarımı; `yorum-gonder.ts`, comment moderation | comments, guest_comments | Onaylı liste ve sırası, sayaçlar, sayfalama, kartlar, üye rozetleri. Bekleyen kayıtlar da geniş invalidation yapar. Moderasyon notu/audit/report tek başına public HTML bağımlılığı değildir. |
| Medya upload/metadata/revision restore; `media-metadata.mjs`, admin media | media | Görsel URL/alt/caption, kartlar, galeriler, avatarlar, schema image. |
| Medya propagation/undo; `job-worker.mjs`, `media-rollback.mjs` | media, posts/pages ve content_versions | Her başarılı bounded chunk kendi içerik ve checkpoint transaction'ında invalidation üretir. Stale owner/compare-and-swap tarafından atlanan içerik değişmez. |
| Albüm oluşturma/düzenleme/sıra/bağlantı; `albums.mjs` | media_albums, media_album_items; kullanım değişince posts/pages | Albüm/galeri çıktısı ve bağlı haberler. media_album_usage yalnız kullanım/history korumasıdır. |
| Üye profil/kimlik kapatma/isim/avatar/grup, source identity sync | members, member_login_history, member_groups, member_avatars, member_avatar_presets | Public yazar adı/login/profil linki, avatar, rozet, sayaçlar. Auth session tabloları kapsam dışıdır. |
| Site/SEO/emoji/görünürlük/yorum/menü ayarları ve clear-cache | settings | Bütün public HTML. İlk sürüm tüm settings değişikliklerini kapsar; private ayar değerleri hiçbir event'e kopyalanmaz. maintenance_last gibi ayarlar da fazla invalidation üretebilir. |
| Anket yayın/düzenleme/kapatma/silme/oy; `polls.mjs` | polls, poll_options, poll_votes | Sidebar varlığı, soru, seçenekler ve public toplamlar. Oy cookie/token durumu yine private API'dedir. |
| Oyun worker eşleştirmesi, gizleme/manual atama, oyun metadata | games, post_games, game_match_state (post_id/mode/generation/status), content_versions | Oyun kartı ve o oyuna bağlı diğer haber/sayaçları. Kuyruk priority/next_at gibi alanlar tek başına invalidate etmez. |
| SEO modified sidecar | discovery_modified | Detay modified zamanı ve JSON-LD. |
| Paket import, legacy `scripts/import.mjs`, bulk/editor geçmiş geri yükleme | Yukarıdaki gerçek hedef tablolar | Aynı trigger'lar doğrudan SQL, önceki image ve import yazmalarını da kapsar; uygulama wrapper'ına bağlı değildir. History restore mevcut kuralla taslak oluşturur. |
| Worker heartbeat/lease/checkpoint, mail, session/OAuth, rate limit, hata/analitik audit | Bağımsız operational tablolar | Public HTML etkisi yok; generation artırmaz. İş content veya settings yazarsa ilgili trigger çalışır. |
| Saatin ilerlemesi: anket bitişi, yorum kapanış günü, göreli zaman; kod/static template değişimi | SQL mutation yok | Generation tek başına yetmez. Gelecek cache için expiry/deadline ve build namespace zorunludur; aşağıdaki sınırlara bakın. |

Sitemap/RSS ve diğer HTML olmayan response'lar bu cache'in kapsamına alınmadı. Bunların kendi mevcut dinamik üretimi/etag politikası korunur; ilgili HTML linkleri ve JSON-LD global invalidation kapsamındadır.

## HIT/MISS ve render sözleşmesi (henüz bağlanmadı)

1. Faz 2A request politikasını **lookup'tan ve route çözümleme SQL'inden önce** uygula. Admin/auth/API, preview, cookie/Authorization, query ve private fragment'lar lookup'a giremez. Regex adaylığı yetki kontrolü değildir.
2. `g = begin(request)` ile **herhangi bir route/görünürlük/içerik SQL okumasından önce, taze autocommit** DB fence al. Bu yalnız başlangıç fence'idir; cache lookup izni değildir. Bundan sonra route'un yayımlanmış public route olduğunu doğrula. Route kontrolü için daha önce okunan/memoize edilmiş içerik kullanma; kontrol sırasında değişiklik olursa final fence bunu reddetmelidir. Process-local TTL/memo veya replica'da gecikmiş generation kullanma. Namespace: en az canonical origin + build/release kimliği + DB epoch + generation + kanonik route. HEAD/GET body davranışı ayrıca tanımlanmalıdır.
3. HIT: yalnız g namespace'indeki entry'yi oku. Asenkron cache lookup sonrası `current(g)` ile tekrar doğrula, entry'nin kendi generation/expiry/güvenlik metadata'sını kontrol et; uyuşmazlık/okuma hatasında eski body'yi sunma. Yeni namespace'ten yeniden dene veya normal SSR kullan. Stale-while-revalidate / stale-if-error hard invalidation için yasaktır.
4. MISS: içerik SQL okumalarından **önce** alınan g ile render başlat. Render bitince gerçek response için `canStore(request,response,g,{publicRouteVerified:true,setCookie:pendingCookie})` kontrolü yap. Private/no-store/no-cache, Set-Cookie, Vary, hata ve redirect zaten reddedilir; bugün bütün gerçek HTML private kaldığı için canStore false olur.
5. Check ile provider put arasında başka process yazabilir. Bu nedenle put **yalnız g namespace'ine** yapılır; “güncel generation” key'ine eski body yazılmaz. Geç tamamlanan eski put'lar sonraki fresh HIT kontrolünü geçemez. Provider async ise put sonrası fence kontrolü/obsolete entry temizliği de yapılmalı; temizlik güvenliğin tek mekanizması olamaz.
6. Son fence başarılı olduktan sonra başlayan bir mutation, daha önce başlamış HTTP cevabını geri çağıramaz. Garanti: mutation commit'inden sonra fence alan HIT eski generation'ı sunmaz; render/store yarışında eski HTML yeni namespace'i kirletemez. Mutlak “halihazırda uçuşta olan response hiç görünmesin” garantisi verilmez. Generation değişmiş SSR yanıtını cache'e koymama bu altyapının kararıdır; özel bir tekrar-render/yanıt iptal stratejisi Faz 2C'de belirlenmelidir.

**Silme/yayından kaldırma hard invalidation:** içerik transaction'ı commit olur olmaz eski namespace geçersizdir; outbox tüketicisi veya worker çalışmasını beklemek gerekmez. Generation okunamıyorsa eski HTML kullanılamaz. Aynı ID/slug yeniden kullanılsa da monoton sayaç eski entry'yi diriltemez. DB epoch farklı veritabanlarının aynı sayaçla çakışmasını önler.

## Outbox, WAL ve operasyon

`status` şunları verir: generation, acknowledged, pending, pending_since/pendingAgeSeconds, changed_at, attempts, failures, last_attempt_at, last_error ve son sabit source/operation. Pending yaş ilk teslim edilmemiş aralığın konservatif yaşıdır; eski generation ack edilip daha yenisi beklerken olduğundan büyük görünebilir. Sayaç farkı iş olayı adedi değildir. Güncelleme ve generation aynı commit olduğundan yerel invalidation gecikmesi ayrı bir worker kuyruğuna bağlı değildir.

Tüketici yokken pending=true olması beklenir; başarı gibi gösterilmez veya otomatik ack yapılmaz. Gelecek global purge tüketicisi token okur, idempotent purge tamamlandıktan sonra sadece okuduğu token'ı ack eder. Crash sonrası aynı purge tekrar edilebilir. Timeout/başarısız purge ack edilemez; sınırlı kodla failed kaydedilir. Bu API bir teslimat kanıtlayıcısı değildir; provider'ın doğru başarı semantiği ve retry/backoff/lease politikası sonraki entegrasyonda şarttır. Birden fazla provider için bağımsız teslim watermark'ları gerekir; mevcut tek acknowledged değeri iki provider için paylaşılamaz.

Web SQLite `busy_timeout=0`, mevcut bounded admission ve WAL ayarları değiştirilmedi. Trigger'lar aynı writer transaction'ının parçasıdır; ayrı lock/commit açmaz. Failed write, transaction rollback ve constraint hatası artış bırakmaz. Gelecek ack/failed yazmaları tek SQL UPDATE'tir; `retryDatabaseWrite` içinde tekrar denenebilir, açık read transaction içinde çağrılmamalıdır. Bir HTTP isteği veya çok parçalı worker işi sonradan hata verse bile daha önce commit edilmiş içerik parçaları geçerli invalidation olarak kalır; hata status kodu nedeniyle generation geri sarılmaz. Retry aşamasında body/network/side effect yeniden çalıştırılmamalı. DB busy olduğu için hata sayacı yazılamazsa mevcut SQLITE_BUSY/admission telemetrisi kullanılmalı; cache güvenliği her durumda fail-closed kalır.

Outbox tek satırdır; haber/yorum adedi kadar event belleği/disk kuyruğu oluşturmaz. Bounded worker chunk'ları korunur. İlgili row update'leri ilave trigger maliyeti getirir, özellikle bulk import ve tüm settings invalidation'ı write amplification üretir. Legacy import tek uzun transaction kullanır ve dosya kopyaları SQLite rollback'inin parçası değildir; bu görev bunu yeniden tasarlamadı. 384 MiB container için yeni RAM cache/timer/process eklenmedi; gerçek container RSS/load doğrulaması release.py'nin mevcut kapısında kalır.

## Ölçüm ve doğrulama

Sentetik benchmark: `node --max-old-space-size=128 scripts/benchmark-html-invalidation.mjs`. Aynı Mac/Node v26.13.0, 1000 haber, WAL, v24→v25→v25→v24 sırası; her turda 200 transaction × 20 haber güncellemesi. Üretim verisi/HTTP veya 384 MiB cgroup testi değildir. Önceki bütün revision/game trigger'ları iki sürümde de etkin. Sonuç: `docs/verification/phase2-invalidation-benchmark.json`.

| Şema / tur | 20 update transaction p50 / p95 (ms) | CPU, 200 transaction (ms) | Süreç RSS (MiB) |
| --- | --- | --- | --- |
| v24 / 1 | 0.484 / 0.615 | 97.7 | 20.58 |
| v25 / 2 | 0.546 / 0.875 | 113.6 | 23.35 |
| v25 / 3 | 0.554 / 0.821 | 114.6 | 25.30 |
| v24 / 4 | 0.441 / 0.609 | 89.6 | 26.33 |

v25 generation okuması: iki tur × 10.000 sıcak prepared read, p50 0.0021–0.0023 ms, p95 0.0027–0.0028 ms. `EXPLAIN QUERY PLAN`: `SEARCH html_invalidation USING INTEGER PRIMARY KEY (rowid=?)`; tam tablo taraması yok. Outbox 1 satır kaldı. WAL dosyaları yaklaşık 4.15–4.16 MB; karşılaştırma default checkpoint davranışı dahil. RSS aynı süreçte ardışık turların ölçümüdür, migration'a ait net bellek artışı olarak yorumlanamaz. Yazma maliyeti artmıştır; performans kazancı veya kesin ziyaretçi kapasitesi iddia edilmez. Cache kapalıyken public request'lere ek generation sorgusu yoktur.

| Doğrulama | Sonuç |
| --- | --- |
| `npm run verify:release` (son koşu) | **633/633 test başarılı**; typecheck 0 error / 0 warning, 216 hint; production build ve canonical origin/build kontrolü başarılı. |
| `python3 -m unittest discover -s deploy -p 'test_*.py'` | **68/68 başarılı**, yeni generation release kapısının eksik/değişmemiş state reddi dahil. |
| `node scripts/check-cache-safety-http.mjs` | Migration 25 ile altı gerçek public route'ta anonim/üye/admin izolasyonu, SEO eşdeğerliği, private form, misafir/üye yorum POST, anket state izolasyonu, preview, geçersiz/süresi dolmuş cookie, Authorization, query, redirect/hata ve sitemap/RSS başarılı. |
| Salt okunur status CLI | İzole DB'de pending görünür; state değişmedi, fixture private değeri çıktıya girmedi. |
| `git diff --check` | Başarılı. |

Yeni transaction/yarış testleri: gerçek asynchronous render sırasında başka connection update'i; store kontrolünden sonra geç tamamlanan eski entry; iki process'te SQLITE_BUSY ve kayıpsız serialized artış; açık transaction'da SIGKILL rollback; commit sonrası SIGKILL/reopen dayanıklılığı; slug history redirect'i; draft/silme/ID tekrar kullanımında eski fence reddi; savepoint/constraint/iş hatası rollback; duplicate/out-of-order/yanlış epoch ack; purge sırasında yeni generation; özel response reddi. Gerçek `withContentWrite`, `writeDatabase`, medya metadata/worker propagation/undo ve stale job owner akışları da doğrulandı. Mevcut import testine içerik+checkpoint rollback ve retry ile generation kontrolü eklendi.

Migration testinde v24 fixture'ın bütün mevcut tablo satırları upgrade öncesi/sonrası eşit kaldı; v24 reader ve doğrudan önceki-writer SQL'i yeni şemada çalıştı ve generation artırdı. Mevcut v15/v21 uyumluluk testleri de geçti. Bunlar yerel sentetik testlerdir: üretim DB kopyası veya gerçek önceki Docker image bu görevde çalıştırılmadı. Gerçek live-copy upgrade/previous-image/384 MiB runtime doğrulaması, genişletilen mevcut `release.py` kapılarında ilerideki yetkili release sırasında zorunlu kalır.

## Kalan riskler / Faz 2C ön koşulları

- Global invalidation basit ve güvenlidir ancak yorum/oy/worker/settings trafiğinde cache hit oranını düşürebilir. Önce gerçek metriklerle değerlendirin; erken tag grafiği eklenmedi.
- Gelecek şema/SSR bağımlılığı yeni migration ve matrise eklenmeli. Trigger'ların UPDATE alanları migration sırasında sabittir. Aynı tabloya sonradan eklenen public alan otomatik olarak kapsanmış sayılmaz.
- Saat kaynaklı değişimlerde generation kendiliğinden artmaz. Anket bitişi/yorum kapanışı gibi kesin deadline'lar entry expiry'yi sınırlandırmalı; göreli zaman ve cache TTL sözleşmesi tamamlanmadan HTML cache açılamaz. Site kodu/static şablon değişimi için build namespace zorunludur.
- Birden fazla Node süreci aynı SQLite dosyasını okursa taze fence ortak doğruluk sağlar; process-local generation TTL kabul edilmez. Farklı host/replica veya Cloudflare edge, SQLite'ı doğrudan doğrulayamaz. Asenkron purge tek başına hard invalidation değildir; edge generation doğrulaması veya purge tamamlanana kadar bypass protokolü ayrıca tasarlanıp test edilmelidir.
- Image rollback aynı DB epoch/generation'ı korur; eski SQL yazıcılar trigger'ları çalıştırır. **Veritabanı yedeğine dönüş** eski epoch/generation'ı da geri getirebilir: restore operasyonu tüm dış cache'i temizlemeli/yeni namespace seçmelidir. Bu task DB restore/deploy çalıştırmadı.
- Gelecekte dış cache dolumu ve HIT kodu bu sözleşmeye uymadan bu altyapı tek başına güvenli cache sağlamaz. Provider hataları/temizlik/TTL/key/HTML boyutu/bellek sınırı testleri Faz 2C'ye aittir.

**Karar: Faz 2B tamamlandı.** Kalıcı global generation ve birleştirilmiş outbox, transaction/yarış sözleşmesi ve yerel doğrulamalar hazır. HTML cache kapalıdır; provider/CDN kuralı eklenmedi, canlıya dağıtım yapılmadı ve Faz 2C başlatılmadı.
