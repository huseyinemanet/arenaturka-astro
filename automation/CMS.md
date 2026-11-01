# CMS kaydı ve doğrulama

## Taslak kaydı: önce save-draft

Taslak oluşturma ve güncelleme için önce `python3 automation/newsroom.py save-draft --token TOKEN --event DRAFT.json` kullan. DRAFT.json: `event_key`, `reason`, güncellemede `cms_id` (ve gerekirse incelenmiş `version`), `draft` içinde `title`, `content_file` (özel .editorial dosyası), `category_id`, `author_id`, isteğe bağlı `slug`, `excerpt`, `cover`, `tag_ids`, `new_tags`. Oturumu kullanıcı `.editorial/cms-cookie` (chmod 600) dosyasına veya `ARENATURKA_CMS_COOKIE` değişkenine koyar; model tarayıcıdan çerez çıkarmaz, dosyayı okumaz veya yazdırmaz. Araç save_intent kaydını yazımdan önce, taslak makbuzunu yalnız doğrulanmış yeniden okumadan sonra yazar. Yalnız Taslak kaydeder; yayın, tarih planlama ve yayımlanmış kayıt reddedilir. Sonuçlar:

- `ok: true`: makbuz kaydedildi. Önizlemeyi (`preview_path`) tarayıcıda aşağıdaki kontrollerle doğrula.
- `uncertain`: aynı komutu aynı DRAFT.json ile bir kez daha çalıştır; CMS event_key ile tekrar oluşturmaz.
- `rejected` (ör. `conflict`, `not_draft`, `deleted`): kayıt yazılmadı, olay `pending`/`human_action` oldu. Güncel taslağı incele; güncel sürümü körlemesine kullanma.
- `no write attempted` / `cms_session_required`: kayıt denenmedi; aşağıdaki tarayıcı akışına geç veya oturum gerektiğini bildir.

## Astro CMS tarayıcı akışı (yedek ve önizleme)

Mevcut oturumlu tarayıcı üzerinden https://arenaturka.com/admin/haberler ve yeni kayıt için /admin/duzenle/yeni kullan. Editörde HTML modu, başlık, kısa açıklama, kategori, etiket, yazar, kapak ve taslak/yayında durumları bulunur. Arayüzü gözleyerek doldur, mevcut araçlarının belgelenmiş UI yöntemlerini kullan. Oturum yoksa kullanıcıdan giriş gerektiğini bildir; kimlik bilgisi/oturum üretme veya doğrudan veritabanı yazımıyla aşma.

Önce bütün yayın ve taslaklarda olay/başlık/oyun/slug tekrarını kontrol et. Yazım ve inceleme kayıtlarını tamamla. Kaydetmeden önce save_intent kaydet, mevcut form üzerinden Taslak durumunda kaydet. Dönen CMS kimliğini, tüm alanları ve kaydedilmiş gövdeyi yeniden oku; gerçek önizlemede başlık, biçimlendirme, kapak, bağlantılar ve mobil okunabilirliği kontrol et. Taslak makbuzunu kaydet. İnceleme başarısızsa yayına geçme. Galeri/video/X için kaydedilmiş önizlemede gerçek yükleme davranışını, alternatif bağlantıyı ve mobil görünümü doğrula. Cloudinary dosyasının medya kütüphanesinde bulunduğunu, içerikteki görsellerin doğru kayıtlara ait olduğunu, iç bağlantıların ve etiketlerin korunduğunu kontrol et.

Kontrolleri geçen kayıt Taslak durumunda kalır. publish_intent/published adımına geçme ve Yayında durumunu seçme. Önceki otomatik yayın yetkisi bu taslak modu için geçerli değildir. Mevcut yayımlanmış haberi otomatik değiştirme; gerekli düzeltmeyi özel raporda bekleyen iş olarak belirt. Kaydedilen taslağın CMS kimliğini, Taslak durumunu ve gerçek önizlemesini doğrula; yeni canonical URL oturumsuz erişimde yayımlanmamış olmalıdır. Taslak makbuzuyla tamamla, yayın makbuzu üretme.

CSRF ve editörün yakaladığı version değerini koru. 409 veya eşzamanlı değişiklikte dur, farkları uzlaştır; güncel sürümü körlemesine kullanarak üzerine yazma. Belirsiz kayıtta ikinci oluşturma yok. Kullanıcının sonradan yaptığı değişiklikleri ezme. Bu akış için uygulama deploy'u gerekmez.

Varsayılan Python istemcisi Cloudflare Browser Integrity Check tarafından HTTP 403 / error code 1010 ile uygulamaya ulaşmadan engelleniyor. Canonical erişimini `python3 automation/newsroom.py verify-anon CANONICAL_URL --token TOKEN` ile kontrol et. Araç kendisini açıkça ArenaTurkaNewsroom olarak tanıtır; çerez, kimlik bilgisi veya tarayıcı taklidi kullanmaz. `not_public` yalnız uygulamanın gerçek 404 başlığı ve noindex yanıtıyla doğrulanır. `public_response` yayımlanmamışlık kanıtı değildir; CMS durumuyla uzlaştır. `edge_blocked`/`unverified` başarısız kontroldür. Güvenlik ayarlarını kapatma, origin adresiyle Cloudflare'ı atlama veya 403'ü 404 sayma. Mevcut kaynak sitelerinin erişim politikaları bu araçla değişmez; araç yalnız ArenaTurka canonical adreslerini kabul eder.

## Tarayıcı erişim kurtarması

`cms_session_required` yalnız API istemcisinde oturum bulunmadığını veya yenilenmesi gerektiğini gösterir; tarayıcı CMS oturumunun da kapalı olduğunun kanıtı değildir. Kaynak bütçesini kontrol ederek mevcut IAB oturumunda sahipliği kayıtlı tek çalışma sekmesiyle `/admin/haberler` sayfasını aç. Chrome eklentisinin etkin sekme hatası CMS oturum hatası sayılmaz; aynı başarısız handle tekrar tekrar kullanılmaz. Kullanıcı sekmelerine dokunma.

`/admin/dogrula` yönlendirmesinde mevcut hesabın normal Google doğrulama akışını kullan; yönlendirme sonrası yeni sayfa durumunu oku. Bir tıklama zaman aşımı sonrası yeniden tıklamadan önce güncel URL/DOM ile başarılı yönlendirme olup olmadığını kontrol et. Yönetici paneli ve yeni haber editörü açılıp Durum=Taslak doğrulanırsa tarayıcı yedeği kullanılabilir. Gerçek giriş/hesap seçimi kullanıcı müdahalesi gerektiriyorsa açıkça bildir. Çerez çıkarma, oturum süresini uzatan kod değişikliği veya güvenlik kontrolünü kapatma yoktur. API oturumu ayrıca sağlanmadıysa API düzeldi diye raporlama.
