# Faz 2A — Anonim HTML cache güvenlik sınırları

Başlangıç: `9c88229`. Tarih: 6 Kasım 2026. Kapsam: Astro SSR + Node.js + SQLite korunarak kişisel HTML/HTTP sınırlarının ayrılması. HTML cache, cache provider, CDN/Nginx kuralı, invalidation uygulaması, şema değişikliği ve canlı dağıtım yoktur.

## İnceleme ve test stratejisi

Önce `Site.astro`, `BaseLayout.astro`, haber/kategori render akışları, anket API/runtime, yorum formu/gönderimi, oturum middleware'i ve preview kontrolü incelendi. Önceki durumda `Site` anket cookie'si oluşturuyor, seçilmiş oyu ve anket sürümünü HTML'e yazıyordu. Yorum formu zamanlı HMAC token'ı HTML'e yazıyordu. Üye/admin menüleri isim, profil ve CSRF; üye yorum bildirme menüleri CSRF içeriyordu. Middleware'in geçerli oturuma dayanan no-store kontrolü geçersiz cookie'leri ve `next()` öncesi redirect/hataları kapsamıyordu.

Doğrulama katmanları: saf request/response politika matrisi; gerçek Astro bileşen render sözleşmeleri; özel endpoint yetki/token kontrolleri; tarayıcı scriptlerinin izole JavaScript runtime testleri; production build'e karşı ayrı, sentetik SQLite veritabanıyla gerçek HTTP testleri. Üretim verisi kullanılmadı. Yeni bağımlılık eklenmedi.

## Yapılan değişiklikler

| Dosya/alan | Değişiklik ve gerekçe |
| --- | --- |
| `src/lib/html-cache-safety.mjs`, `src/middleware.ts` | Cache lookup öncesinde kullanılabilecek saf `htmlRequestPolicy`; depolama öncesi ayrı `htmlResponsePolicy`. Dış middleware sonlandırıcısı erken redirect/hata dahil özel yanıtları `private, no-store` yapar. Astro'nun henüz response header'a aktarılmamış cookie kuyruğu da kontrol edilir. |
| `src/lib/polls.mjs`, `src/layouts/Site.astro`, `src/lib/poll-sidebar.mjs` | `sharedPoll` yalnız ortak bilgi üretir: `selected:null`, `version:''`. SSR cookie okumaz/oluşturmaz. Eski yardımcı render yolu da aynı sınırı kullanır. Anketli HTML'in mevcut `private, no-store` başlığı korunur. |
| `src/lib/poll-runtime.ts`, `src/pages/api/polls/[id]/*` | Cookie/oy/sürüm durumu mevcut private API üzerinden yüklenir. İlk API isteği ziyaretçi cookie'sini kurmadan sonraki anket istekleri başlamaz. Tüm okumalar no-store ve same-origin credentials kullanır. Silinmiş anket atlanır; yükleme başarısızsa ortak veriden kullanılabilir oy formu üretilmez. API erken hataları da no-store'dur. |
| `src/components/native/CommentForm.astro`, `src/lib/theme.mjs` | Ortak formun token alanı boştur. Eski render yardımcısında da token üretimi kaldırıldı. Üye formunun kimlik alanları ve yorum listesi/sırası değişmedi. |
| `src/pages/tema-servis/comment-token.ts` | Yalnız yayımlanmış haber ve mevcut yorum ayarları/üyelik koşullarında token veren `private, no-store`, noindex endpoint. Taslak, eksik haber ve kapalı yorumlarda token verilmez. |
| `public/tema/comments.js`, `Site.astro` asset sürümü | Token form açılınca alınır; çok hızlı gönderimde mevcut sunucu tarafı iki saniyelik anti-bot kontrolü korunur. Süresi dolan token yenilenir, ağ hatasında metin tutulur ve tekrar denenebilir. Başarı/analitik event sözleşmesi korunur. Statik script sürümü güncellendi. |
| `scripts/*cache-safety*`, `comment-token.test.mjs`, `comment-client.test.mjs`, `poll-client.test.mjs`, `producer-controls.test.ts` | Politika, DOM, script, token ve gerçek HTTP izolasyonu testleri. Anket sözleşmesi artık kişisel seçimin HTML'e girmediğini doğrular. |

Yorum POST'unun Origin, token geçerliliği/yaşı, honeypot, hız sınırı, oturumun transaction içinde tekrar doğrulanması ve moderasyon kontrolleri değiştirilmedi. Anketin Origin, sürüm, seçenek, açık/kapalı durum, tek oy ve hız sınırı kontrolleri değiştirilmedi. Paylaşılan HTML'e CSRF taşıyan üye/admin menüleri dahil edilmez: bunlar yalnız cookie nedeniyle bypass edilen özel HTML'de kalır.

### JavaScript kapalıyken

- Anketler önceden de JavaScript gerektiriyordu. İlk soru ve JavaScript gerektiğini açıklayan SSR metni korunur. Yeni bir no-JS oy verme desteği iddia edilmez.
- Yorumda normal sayfa token taşımaz ve gönder düğmesi devre dışıdır. “JavaScript kullanmadan yorum formunu aç” bağlantısı aynı haberin `?comment_form=1#yorumlar` görünümünü açar. Bu görünüm her zaman `private, no-store` olup token'ı SSR üretir; normal HTML form POST'u ve üye/misafir kimliği korunur. Canonical ve JSON-LD ana haberle aynıdır.
- No-JS yorum için bir ek sayfa açılışı gerekir; normal formda önceden girilmiş metin bu bağlantıyla taşınmaz. Bağlantı form doldurulmadan kullanılmalıdır. JavaScript/API hatasında aynı bağlantı görünür kalır. No-JS görünümü ortak cache'e hiçbir zaman alınamaz.

## Merkezi politika ve route matrisi

`candidate` yalnız ön elemedir, “cache açıldı” veya yetkilendirme sonucu değildir. Mevcut HTML yanıtları `private` kalır; **bugün cache'e depolanabilecek HTML route yoktur**. `htmlResponsePolicy` bu başlıkları reddeder. Faz 2B ayrıca güvenilir public route doğrulaması (`publicRouteVerified`, varsayılan false), cache key/origin ve invalidation sözleşmesini kurmadan lookup/store bağlayamaz.

| Route / istek | Faz 2B ön eleme | Bugünkü davranış |
| --- | --- | --- |
| `/`, `/haberler`, `/hileler`, `/incelemeler`, bunların `/sayfa/N` yolları | Cookie'siz, Authorization'sız, query'siz GET/HEAD aday | SSR; normalde private/no-cache, aktif anket varsa private/no-store |
| `/kategori/:slug`, `/platform/:slug`, bunların `/sayfa/N` yolları | Aynı koşullarla aday | Aynı özel SSR başlıkları |
| `/:slug`, `/:slug/yorumlar/sayfa/N` | Yayımlanmış haber/bilgi sayfası olduğu ayrıca doğrulanmalı | Görünürlük/sayfalama kontrolü aynen korunur; bulunamayan 404 no-store |
| `/arama/*`, `/profil/*`, etiket/diğer çok parçalı yollar | Şimdilik kapsam dışı | HTML no-store; ayrıca incelenmeden cache'e eklenmez |
| `/admin/*`, `/api/*`, `/auth/*`, `/hesabim/*`, giriş/kayıt/parola/e-posta doğrulama | Uygun değil | private/no-store; mevcut yetki kontrolleri sürer |
| `/iletisim`, `/is-birligi/*` (path içinde teklif token'ı dahil) | Uygun değil | Form cookie/token/notice nedeniyle private/no-store |
| `/yorum-gonder`, `/yorum-bildir`, `/tema-servis/*` | Uygun değil | private/no-store; yorum token API'si ve feed/search fragment'ları dahil |
| `?preview`, `?token=...`, `?comment_form=1`, tracking dahil **tüm query'ler** | Uygun değil | HTML private/no-store; preview hala admin yetkisi gerektirir ve noindex'tir |
| Cookie başlığı olan her istek (boş/geçersiz/süresi dolmuş dahil) | Uygun değil | HTML private/no-store; oturum doğrulamasından bağımsız |
| Authorization başlığı (boş/geçersiz dahil), Range, kodlanmış/alternatif path | Uygun değil | HTML private/no-store |
| GET/HEAD dışı; 200 dışı yanıt; Set-Cookie; HTML olmayan veya Vary/private/no-store/no-cache yanıt | Depolamaya uygun değil | Hata/redirect ve cookie yanıtları no-store; public statik dosya başlıkları korunur |

Cookie envanteri: `arena_member`, `arena_admin`, `arena_poll_visitor`, `arena_oauth`, `arena_google_signup`, `arena_auth_form`, `arena_contact`, `arena_contact_notice`, `arena_partnership`, `arena_partnership_notice`. Bilinmeyen cookie'ler de bypass edilir; değerleri incelenmez veya loglanmaz. Header menüsü, üye yorum kimliği/bildirme yetkisi ve admin preview yalnız özel isteklerde bulunur. OAuth/reset/approval/teklif URL'leri özel path veya query nedeniyle dışlanır.

## Doğrulama sonuçları

| Kontrol | Sonuç |
| --- | --- |
| `npm run verify:release` | Başarılı: 622/622 test, 0 başarısız; typecheck 0 error / 0 warning (216 hint); production build ve origin/build kontrolü başarılı. |
| `python3 -m unittest discover -s deploy -p 'test_*.py'` | 67/67 başarılı. |
| `node scripts/check-cache-safety-http.mjs` | Başarılı. Disposable SQLite + loopback production runtime; süreç ve DB her çıkışta temizlenir. |
| `git diff --check`, comments script syntax | Başarılı. |

HTTP route örnekleri: `/`, `/haberler`, `/haberler/sayfa/2`, `/kategori/test`, `/fixture-34`, `/fixture-34/yorumlar/sayfa/2`. Her birinde anonim → üye/admin → yeniden anonim yanıtları karşılaştırıldı. İsim, e-posta ve CSRF sentinel'leri anonim HTML'de yok; ortak yorum token'ı boş, anket seçimi null/sürümü boş ve anonim SSR'de Set-Cookie yok. Title, description, robots, canonical ve JSON-LD üç oturum durumunda eşdeğer.

Geçerli, geçersiz ve veritabanında süresi dolmuş üye/admin oturumları; bilinmeyen cookie; Authorization; preview/token/tracking query; 301/303/404 ve özel API yanıtları kontrol edildi. Anonim taslak 404, admin preview 200/noindex/no-store. Saf politika testleri ayrıca 500/503, diğer hata/redirect durumları, boş cookie/Authorization, pending Set-Cookie, Vary, yöntem ve content-type sınırlarını kapsar; canlı sunucuda hata enjeksiyonu yapılmadı.

Özel no-JS görünümün token'ı ile hem misafir hem üye gerçek HTML form POST'u 202 döndürdü; kayıtlar `pending` kaldı ve üye kimliği sunucudan alındı. Anket API cookie kurulumu → oy → aynı ziyaretçi seçimi → başka anonim ziyaretçide seçimsiz durum doğrulandı. Yorum sırası/görünürlüğü, moderasyon/CSRF ve native DOM sözleşmeleri tam test paketinde geçti. Sitemap/RSS HTTP 200; mevcut SEO/URL testleri de başarılı. JavaScript runtime testleri minimum token yaşı, yenileme, hata/yeniden deneme, başarı event'leri, sıralı anket hydration ve özel state yüklenmeden oy formu açılmamasını doğrular.

## Kalan riskler ve Faz 2B bağımlılıkları

1. Tüm cookie'leri dışlamak bilinçli olarak muhafazakardır. Anket ziyaretçi ve analitik cookie'leri cache hit oranını düşürür. Faz 2B'de bir cookie allowlist ancak tüm SSR tüketicileri ve çapraz kullanıcı testleri tekrar incelenerek düşünülebilir; auth cookie'sinin geçersizliği bypass'ı kaldırmamalıdır.
2. Üye/admin menüleri ve yorum bildirme CSRF'si özel HTML'de kalır. Gelecekte cookie bypass veya cache key hatası bu alanları sızdırabilir. Yalnız URI regex'i yeterli güvenlik kanıtı değildir. Private endpoint'ler ve no-JS form her katmanda bypass edilmelidir.
3. Yeni kişiselleştirme kaynağı/header veya yeni route eklendiğinde matris ve testler güncellenmeli. Encoded path, Vary, query ve Range şimdilik fail-closed. CDN/Nginx'in request'i farklı normalize etmesi ve header override kuralları burada canlıda test edilmedi.
4. Tarayıcıda aynı sekme açıkken başka sekmeden giriş/çıkış ve bfcache dönüşü mevcut form/üye menüsünü eski bırakabilir. Sunucu gönderimde oturumu yeniden okur; token güvenliği değişmedi. Cookie kaldırılması veya üçüncü taraf script davranışı cihaz seviyesinde ayrıca test edilmelidir.
5. Yorum token'ı önceki gibi haber ve zaman için imzalıdır, tek kullanımlık veya ziyaretçiye bağlı değildir. Origin, yaş, honeypot, hız sınırı ve moderasyon hala gereklidir; no-store bunların yerine geçmez. Token endpoint'inin ek GET maliyeti ve bot trafiği Faz 2B yük testine dahil edilmelidir.
6. Poll API başlangıç yüklemesi anket sayısı kadar sıralı özel istek ekler; cookie kurulum yarışı böyle önlenir. API erişilemezse oy formu yerine yeniden yükleme mesajı gösterilir. Toplu endpoint/performans iyileştirmesi bu kapsamda eklenmedi.
7. Bu çalışma yeni performans/kapasite ölçümü yapmaz ve cache hit oranı veya ziyaretçi kapasitesi iddia etmez. Tarayıcı scriptleri izole runtime'da, HTML gerçek Astro/HTTP katmanında doğrulandı; bu sonuçlar canlı CDN veya tüm tarayıcıların görsel onayı değildir.

Faz 2B invalidation gereksinimleri (henüz uygulanmadı):

- Haber yayınlama/düzenleme/silme/taslağa alma, slug geçmişi, görünürlük ve kategori değişimi: detay, eski/yeni URL, ana sayfa, kategori/platform/arşiv sayfaları, sayfalama, sidebar, related/next, JSON-LD, sitemap/RSS bağımlılıkları.
- Yorum onayı/gizleme/silme/düzenleme: görünür liste, sıra, sayaç, yorum sayfaları ve bu sayaçları kullanan kartlar. Yorum ayarları, üyelik gereksinimi ve kapanış günü: form görünürlüğü ve zamanla kapanma sınırı.
- Anket yayınlama/düzenleme/kapatma/silme/süre bitimi: sidebar varlığı/soru/agregalar. Oy değişimlerinde ortak aggregate verinin kabul edilebilir tazeliği tanımlanmalı; private API ve vote yanıtları cache'lenmemeli.
- Medya metadata/album propagation, yazar kimliği/avatar/rozet, kategori sırası/etiket/oyun kartları, site/SEO/emoji/menü ayarları: bunları kullanan public HTML.
- Commit sonrası invalidation, worker işlemleri, rollback, çok süreçli generation tutarlılığı, purge başarısızlığı ve yayınla-cache doldur yarışları tanımlanmalı. Sadece TTL ile yayından kaldırılmış içeriğin sunulmasına izin verilmemeli.

**Karar: Faz 2A tamamlandı.** Yerel doğrulama başarılı; HTML cache kapalı, mevcut özel cache başlıkları korunuyor. Faz 2B başlatılmadı ve canlıya dağıtım yapılmadı. Yukarıdaki invalidation ve altyapı doğrulamaları Faz 2B için ön koşuldur.
