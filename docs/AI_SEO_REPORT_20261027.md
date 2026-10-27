# ArenaTurka AI crawler, GEO, AEO ve teknik SEO raporu

27 Ekim 2026. Uygulama temeli: `9d2daf3`. Durum: geliştirmede uygulandı ve test edildi; production'a deploy edilmedi. Kaynaklar ve ölçüm ayrıntıları [verification/geo-20261027.json](verification/geo-20261027.json), işletim sözleşmesi [AI_DISCOVERY.md](AI_DISCOVERY.md).

## 27 Ekim ek doğrulama

Cloudflare uyuşmazlığına ilişkin ilk genelleme düzeltildi: açıklayıcı denetim/curl/tarayıcı kimliğinde public robots yanıtı origin kurallarını ve sitemap'i birebir içeriyor. Eksik yanıt yalnız varsayılan Python istemcisi kontrolünde, sitemap için 403/1010 ile birlikte tekrarlandı. Bütün 32 eğitim/diğer named opt-out iki varyantta da aynı. Güvenlik kuralları veya uygulama production sürümü değiştirilmedi. Ayrıntılar ve kalan istemciye özgü fark: [Cloudflare ek inceleme](CLOUDFLARE_ROBOTS_20261027.md). Aşağıdaki ilk koşu bulguları tarihsel ölçümdür; site genelinde güncel robots kaybı olarak yorumlanmamalı.

## 1. Executive Summary

Astro SSR, Node, SQLite, Nginx ve Cloudflare mimarisi korunmuştur. Site halihazırda JavaScript olmadan ana içeriği, başlıkları, yazar/tarih ve gezinme bağlantılarını sunuyor. Origin üzerinden 16 gerçek public örnekte canonical, indexability ve JSON-LD incelendi; arama ve 404 noindex davranışı doğru.

En önemli açık Cloudflare ile origin robots.txt çıktılarının uyuşmaması. Dış yanıt origin özel alan kurallarını ve sitemap adresini içermiyor. Bu çalışmada origin politikası birleştirildi; edge değişmediği için canlı sorun çözülmüş sayılmaz. Standart denetim istemcileri edge'de 403/1010 alıyor; gerçek Googlebot, Bingbot ve OAI-SearchBot origin'e ulaşmış ve 200 almış. Genel bir güvenlik muafiyeti gerekli olduğuna dair kanıt yok.

Yerelde RSS, deneysel llms.txt, sınırlandırılmış sitemap parçalama, gerçek değişiklik tarihi kaydı ve varsayılan kapalı IndexNow outbox eklendi. Mevcut URL'ler, taslak iş akışı ve yayıncı eğitim tercihleri korundu. Yeni dependency veya client JavaScript eklenmedi.

## 2. Findings

| Öncelik | Kanıt ve etki | İlgili alan | Durum |
| --- | --- | --- | --- |
| Yüksek | Dış robots.txt sitemap ve origin özel alan kurallarını içermiyor | `src/pages/robots.txt.ts`, Cloudflare managed robots | Origin düzeltildi; canlı edge açık |
| Yüksek | Edge 403/1010, gerçek bot erişimiyle aynı sonuç değil | Cloudflare, Nginx | Salt okunur doğrulandı; WAF kuralı değişmedi |
| Orta | Her makale için iki ek metadata sorgusu | `src/lib/seo.mjs`, Site/ArticlePage | Yüklenmiş model yeniden kullanılıyor |
| Orta | Tek tip BlogPosting; içerik türü güvenilir biçimde kayıtlı değil | SEO/veri modeli | Açık editoryal kategoriler desteklendi; belirsiz kayıtlar korunuyor |
| Orta | Sitemap parçalaması ve timestamp-only değişiklik ayrımı yok | `src/lib/sitemap.mjs`, migration 0017 | Uygulandı |
| Orta | RSS, llms.txt, IndexNow yok | Yeni public uçlar ve worker | Uygulandı; IndexNow kapalı |
| Orta | İki teknik destek bağlantısının hedefi içerik envanterinde bulunamadı | `/minecraft-teknik-destek`, `/valorant-teknik-destek` | Editoryal hedef seçimi gerekli; otomatik alakasız yönlendirme yapılmadı |
| Düşük | Makale gövdesi bağlantıları seyrek | 3.174 yayımlanmış içerikte 81 dahili gövde bağlantısı | Öneri; bu veri tek başına yetim sayfa kanıtı değil |

Canlı içerik envanteri: 3.174 public kayıt, 3.058 legacy source_message_id. Kalan 116 kaydın haber/rehber ayrımı oyun kategorisinden güvenle çıkarılamıyor. Bu nedenle toplu NewsArticle/DiscussionForumPosting dönüşümü yapılmadı. Yeni sınıflandırıcı yalnız açık haber/rehber kategori etiketlerinde, legacy olmayan kayıtlarda tür değiştirir. Gerçek Q&A modeli, acceptedAnswer ve doğrulanmış AI provenance bulunmadığından QAPage/digitalSourceType eklenmedi. Alt kategori hiyerarşisi mevcut veri modelinde yok; oluşturulmadı. Canlıda 30'dan fazla onaylı cevabı olan konu bulunmadı; sayfalama sentetik fixture ile sınandı.

Oyun merkezleri zaten mevcut: ARC Raiders 45, Battlefield 6 71, GTA 6 25, Pokémon Legends Z-A 80, Minecraft 303, Roblox 55 yayımlanmış kayıt. Kategori/etiket temelli mevcut öneri sistemi korunmuştur. 3.153 içeriğin gövdeden gelen bağlantısı yok; navigasyon, kategori, profil ve ilgili içerik bağlantıları bu sayıya dahil değildir. Bu içeriklere “yetim” denmemiştir.

### Crawler matrisi ve kaynaklar

| Bot / kontrol token'i | Amaç | Politika ve doğrulama |
| --- | --- | --- |
| OAI-SearchBot | ChatGPT arama | Genel public erişim; OpenAI resmî IP listesi |
| ChatGPT-User | Kullanıcı isteğiyle erişim | Arama crawler'ı değildir; robots her durumda uygulanmayabilir; ayrı IP listesi |
| GPTBot | Model eğitimi | Mevcut Disallow korunur; ayrı IP listesi |
| Claude-SearchBot / Claude-User | Arama / kullanıcı isteği | Genel public erişim; Anthropic resmî bots.json ile sağlayıcı doğrulaması |
| ClaudeBot | Eğitim | Mevcut Disallow korunur |
| PerplexityBot / Perplexity-User | Arama / kullanıcı isteği | Genel public erişim; sağlayıcının ayrı resmî IP listeleri |
| Googlebot, Smartphone varyantı | Google Search tarama | Aynı Googlebot robots token'i; resmî IP aralıkları veya çift yönlü DNS |
| Google-Extended | Gemini eğitim ve belirli grounding kullanımları | Ayrı HTTP User-Agent değildir; mevcut engel korunur; Google Search sıralama kontrolü değildir |
| Bingbot | Bing tarama | Resmî IP listesi / sağlayıcı doğrulaması; Copilot atfının kanıtı sayılmaz |
| Applebot / Applebot-Extended | Apple arama / eğitim kontrolü | Arama ayrı; mevcut Extended engeli korunur; Apple resmî CIDR veya çift yönlü DNS |

Resmî belgeler: [OpenAI](https://developers.openai.com/api/docs/bots), [Anthropic](https://privacy.claude.com/en/articles/8896518-does-anthropic-crawl-data-from-the-web-and-how-can-site-owners-block-the-crawler), [Anthropic IP listesi](https://claude.com/crawling/bots.json), [Perplexity](https://docs.perplexity.ai/docs/resources/perplexity-crawlers), [Google crawler'ları](https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers), [Bing doğrulama](https://www.bing.com/webmasters/help/how-to-verify-bingbot-3905dc26), [Applebot](https://support.apple.com/en-us/119829).

Cloudflare Content-Signal normal robots erişim kurallarının yerine geçmez. `search=yes,ai-train=no,use=reference` gözlenen yayıncı tercihi olarak korundu; bütün botların bunu desteklediği veya AI özetlerine izin verdiği varsayılmadı. Google-Extended değişikliği Gemini grounding tercihini de etkileyebileceği için yapılmadı. Mevcut historical token'ler politika koruması için tutuldu, aktif bot envanteri olarak sunulmadı. [Cloudflare resmî açıklaması](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/).

## 3. Changes Implemented

- Origin robots politikasında yayıncı opt-out'ları, özel alanlar ve sitemap bir arada korunur. Bot adına dayalı güvenlik istisnası eklenmez.
- Makale schema ve paylaşım görseli zaten yüklenmiş modeli kullanır. Kategori breadcrumb'ı, canonical article URL ve dil alanı eklenir. Makale ve yorum sayfalarının mevcut self canonical davranışı korunur.
- Yeni `discovery_modified` tablosu mevcut tarihleri benimser, gerçek içerik değişikliklerini kaydeder. No-op/timestamp-only güncellemeler lastmod'u ilerletmez. Makalede aynı gerçek değişiklik tarihi görünür `time` olarak gösterilir.
- Sitemap SQL sorguları sayfa başına 5.000 kayıtla sınırlanır. Draft/archived/noindex URL'ler hariç tutulur; eski sitemap adresleri ilk parçayı sunar.
- RSS son 50 public kaydı, güvenli düz metin özetini, yazarı, yayın tarihini ve kararlı kimliği sunar. llms.txt mevcut public içerik merkezlerinden üretilir. ETag/304 ve beş dakikalık cache eklenir.
- IndexNow outbox transaction içinde yazılır, mevcut ayrı worker tarafından gönderilir. URL bazında dedupe, generation kontrolü, lease, batch/queue sınırları, backoff, Retry-After, hata sınıfları ve sınırlı saklama vardır. Yayın HTTP işlemi ağ yanıtına bağımlı değildir. Etkinleştirme, key ve gerçek gönderim yapılmadı.

Schema kararları [Google Article](https://developers.google.com/search/docs/appearance/structured-data/article), [DiscussionForumPosting](https://developers.google.com/search/docs/appearance/structured-data/discussion-forum) ve [Schema.org digitalSourceType](https://schema.org/digitalSourceType) tanımlarıyla kontrol edildi. Bildirim davranışı [IndexNow protokolüne](https://www.indexnow.org/documentation) dayanır.

## 4. Validation Results

- **Geçti:** `npm run verify:release`: 475/475 test, Astro typecheck 0 hata/0 warning (162 hint), canonical production build.
- **Geçti:** Python deployment testleri 38/38. Release komutu çalıştırılmadı.
- **Geçti:** Yeni/ilgili odaklı testler 30/30: schema, robots, sitemap parçalama, lastmod, RSS escaping/cache, IndexNow kapalı durum, atomic rollback, rename/unpublish, retry/network/429, kalıcı hata, worker yarışması, concurrent edit.
- **Geçti:** İzole standalone production build üzerinde 9 HTML rota: ana sayfa, arşiv/sayfalama, makale, ikinci yorum sayfası, kategori, profil, arama, 404; ayrıca 5 discovery ucu, 304 koşullu yanıt, kapalı IndexNow key 404 ve geçersiz üçüncü yorum sayfası 404.
- **Geçti:** Python ElementTree ile RSS/sitemap index/topics/static XML parse; sahte Host başlığında RSS canonical origin koruması; ayrı süreçte kalıcı IndexNow kuyruğunun sahte sağlayıcıyla devam etmesi.
- **Geçti:** Origin'de 16 gerçek örneğin SSR, canonical, JSON-LD ve indexability incelemesi. Özel erişim ve mevcut release güvenlik testleri korundu.
- **Doğrulandı:** Son 30.000 origin log satırında resmî sağlayıcı ağlarıyla eşleşen 106 Googlebot, 288 Bingbot, 3 OAI-SearchBot isteği. Başarılı 200 sayıları sırasıyla 34, 78, 1. OAI ayrıca bir 301 ve bir 404 aldı. Bu örneklemde eşleşen botlarda 403/429/5xx yok. Edge'de kesilen trafik bu loglarda bulunmaz; IP listeleri kontrol anındaki listelerdir.
- **Doğrulanamadı:** Cloudflare dashboard/API WAF olayları ve gerçek kural eşleşmesi. Dış standart istemcide 403/1010 görülmesi tek başına bot engeli kanıtı değildir. Nginx HTTP→HTTPS ve WWW→ana host yönlendirmeleri yapılandırmada görüldü; edge istemcisi 403 aldığı için bu istemciyle public zincir tamamlanamadı.
- **Doğrulanamadı:** Google Rich Results Test / Schema.org uzaktan validator sonucu; yerel JSON ve semantik kontroller bunlarla aynı iddia değildir.
- **Doğrulanamadı:** GA4 AI referral oturumları. GSC Wizard `subscription_required`, alternatif Windsor bağlantısı yeniden kimlik doğrulama gereksinimi döndürdü; tekrar denenmedi ve ücretli servis eklenmedi. Nginx aynı pencerede tanınan AI referrer göstermedi; oturum/kişi/atıf sayısı olarak sunulmadı.
- **Doğrulanamadı:** Son sürümün tarayıcı görsel/CWV karşılaştırması. Temel sürüm DOM kontrolü yapıldı; standalone sonrası yerel browser bağlantı/URL politikası engeli nedeniyle LCP/CLS sonucu üretilmedi. Kullanıcının mevcut 4345 dev sunucusu durdurulmadı.

## 5. Performance Impact

Aynı 50 makale/31 yorum fixture, aynı port, aynı Node 26.5.0, ayrı standalone production build'ler. Her rota 3 warmup ve 10 ölçüm; TTFB medyanı. Bunlar laboratuvar verisidir, CDN/production veya saha CWV tahmini değildir.

| Rota | Önce TTFB | Sonra TTFB | HTML/XML önce → sonra |
| --- | ---: | ---: | ---: |
| Ana sayfa | 20,98 ms | 17,90 ms | 164.815 → 164.903 B |
| Makale | 25,54 ms | 17,01 ms | 189.165 → 189.609 B |
| Haber arşivi | 17,81 ms | 13,97 ms | 162.376 → 162.464 B |
| 50 URL sitemap | 2,48 ms | 1,53 ms | 5.300 → 5.300 B |

Tek koşu zamanlamaları warmup, OS cache ve sistem yükünden etkilenir; yüzde performans kazanımı veya neden-sonuç iddiası yapılmaz. Kesin sorgu farkı makale metadata yolunda iki daha az SELECT'tir; son değişiklik zamanı aynı yükleme sorgusunda alt sorguyla alınır.

Ayrı 3.174 kayıt mikro benchmark: schema üretimi 0,072 → 0,019 ms; örnek JSON 992 → 1.145 B. Sitemap üretimi 9,406 → 12,429 ms; çıktı 316.402 B olarak aynı. Son değişiklik JOIN'i ve güvenli filtreleme mikro maliyeti yaklaşık 3 ms artırdı; HTTP fixture'da bir yavaşlama gözlenmedi. Bu maliyet kaydedildi, gizlenmedi. RSS sorgusu 50, llms kategori çıktısı 100, sitemap SQL sayfası 5.000, IndexNow batch'i 100 ile sınırlı. Client JavaScript transferi eklenmedi.

LCP, CLS, INP, production cache hit oranı ve uzun süreli CPU/bellek profili bu koşuda doğrulanmadı. Özellikle INP saha ölçümü gerektirir. Yayın öncesinde mevcut Lighthouse bütçeleri ve saha takibi gereklidir.

## 6. Security Considerations

Yeni uçlar yalnız public kayıtları gösterir; HTML'den kırılgan regex ile Markdown türetmez. RSS XML-escape edilmiş düz metin kullanır. Canonical/provider/keyLocation sabit yapılandırma origin'inden gelir; gelen Host hedef seçmez. IndexNow redirect takip etmez, private/search yollarını reddeder, provider yanıt gövdesini ve exception mesajını kaydetmez. Mevcut kimlik doğrulama, CSRF, CSP, IP güven zinciri ve auth rate limit korunmuştur.

Migration yalnız yeni tablolar/trigger'lar ekler; mevcut veriyi veya ledger geçmişini yeniden yazmaz. Yerel eski okuyucu testleri geçti; gerçek previous-image/live-copy release kapısının yerine geçmez. Yeni DDL feature import'unda veya HTTP request'inde çalışmaz.

Nginx logrotate yapılandırması daily/rotate 7/compress; yeni oluşturulan dosyalar 0640 www-data:adm. Bu yaklaşık yedi rotasyonluk ayardır, hukuki yeterlilik veya tam yedi günlük kesin saklama garantisi değildir. Mevcut loglar IP ve User-Agent içerebilir. Yeni kanıt dosyasına ham IP/referrer/özel istek URL'si alınmadı; toplulaştırılmış sayılar tutuldu. Yeni çerez veya kişisel veri analitiği eklenmedi. KVKK hukuki uygunluğu ayrıca değerlendirilmelidir.

## 7. Remaining Recommendations

1. Cloudflare olaylarında gerçek bot, rule ID ve action eşleşmesini incele. Robots cevabının origin kurallarını kaybetmesinin nedenini belirle; dar kapsamlı düzeltmeyi ayrıca onaya sun.
2. `/minecraft-teknik-destek` ve `/valorant-teknik-destek` için editoryal olarak doğru hedefi seç; envanterde bulunamama HTTP 404 ile aynı kanıt değildir. Alakasız kategori yönlendirmesi ekleme.
3. Haber/rehber/forum niteliği için editör onaylı açık veri modeli tasarla. Oyun kategorisi veya legacy kaydı tek başına içerik türünü kanıtlamaz. Doğrulanmış provenance olmadan digitalSourceType ekleme.
4. GA4 erişimi sağlandığında referrer oturumlarını, mevcut çerez/KVKK politikasını koruyarak ayrı raporla. AI Overviews/AI Mode trafiğini google/organic içinden güvenilir biçimde ayırabildiğini varsayma.
5. IndexNow'a production runtime env aktarımını ve key erişimini ayrıca yapılandır; etkinleştirme öncesi gerçek previous-image kontrolü ve gözlem planı tamamla.
6. Markdown ve yeni yönetim paneli seçilen kapsam gereği ertelendi. Yeni akışlar/şablonlar ancak içerik ve ölçüm ihtiyacıyla eklenmeli.

## 8. Production Deployment Checklist

Bu liste izin değildir; bu görevde deploy yapılmadı.

- Canonical origin fetch; eşzamanlı source ve uncommitted değişiklikleri koru. Production checkout yalnız temizse reviewed origin/main'e fast-forward edilmeli.
- Migration 0017 live-copy veri koruma ve gerçek önceki immutable image ile read/write/worker uyumluluğu dahil mevcut tüm release kapıları çalışmalı. Yerel makine Node 26, production Node 24.22.1 farkını candidate image kapıları doğrulamalı.
- Yayın yalnız `python3 /opt/arenaturka-astro/deploy/release.py` ile; image katmanlama, snapshot deploy ve gate bypass yok.
- Dış robots.txt içinde sitemap, private disallow ve yayıncı opt-out'larının birlikte bulunduğunu doğrula. WAF kuralı değişecekse yalnız doğrulanmış kimliğe ve kanıtlanan kurala dar kapsamlı öneri için ayrıca onay al; auth/API/diğer korumaları muaf tutma.
- Canonical/noindex matrisi, sitemap parçaları, RSS/llms cache/ETag, JSON-LD ve gerçek crawler logları yeniden doğrulansın. Rich Results/Schema validator ve Lighthouse mobile/desktop kontrolleri tamamlansın.
- IndexNow ilk yayında kapalı kalabilir. Etkinleştirilecekse public key dosyası, iki switch, env aktarımı, queue counts/dropped ve 200/202 ile indekslenme ayrımı kontrol edilsin.
- Kalıcı veri, private env ve mevcut/önceki doğrulanmış runtime image korunsun. Geçici source/test/build dosyaları doğrulama sonrası temizlensin.

## 9. AI Visibility Roadmap

- İlk yayın: edge/origin robots tutarlılığı, discovery uçları ve gerçek bot erişim olaylarını doğrula; IndexNow'ı ayrı gözlemlenebilir adım olarak etkinleştir.
- Sonraki dönem: GA4 referral oturumları, doğrulanmış crawler hata oranları, son başarılı tarama ve en çok taranan public URL'leri ayrı veri kaynaklarıyla raporla. Edge engelleri için origin logundan çıkarım yapma.
- Editoryal gelişim: önemli rehberlerde gerçek sürüm/tarih, kısa cevap, açık adımlar ve resmî kaynak bağlantıları; zorunlu tek şablon veya otomatik doğrulanmamış metin yok.
- Atıf değerlendirmesi: sabit ve sürümlenmiş soru kümesiyle tarih/model/ürün, cevap içindeki gerçek kaynak URL'si ve ekran/çıktı kanıtı kaydet. Tarama veya referral sayısını atıf ölçümü olarak gösterme. Ücretli izleme veya yeni veri toplama bu çalışmada kurulmadı.
