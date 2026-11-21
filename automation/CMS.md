# CMS kaydı ve doğrulama

## Taslak kaydı: önce save-draft

Taslak oluşturma ve güncelleme için önce `python3 automation/newsroom.py save-draft --token TOKEN --event DRAFT.json` kullan. DRAFT.json: `event_key`, `reason`, güncellemede `cms_id` (ve gerekirse incelenmiş `version`), `draft` içinde `title`, `content_file` (özel .editorial dosyası), `category_id`, `author_id`, `cover`, `tag_ids` veya `new_tags` (en az bir etiket) ve `game_id` (yeni haberde zorunlu; güncellemede verilmezse mevcut oyun korunur); isteğe bağlı `slug`, `excerpt`. Bunlardan biri boşsa araç hiçbir şey yazmadan hata verir. `status` verilmezse haber doğrudan Yayında (`published`) kaydedilir; Taslak kaydetme. Yalnız kullanıcı açıkça isterse `draft` içine `status: draft` yaz. Oturumu kullanıcı `.editorial/cms-cookie` (chmod 600) dosyasına veya `ARENATURKA_CMS_COOKIE` değişkenine koyar; model tarayıcıdan çerez çıkarmaz, dosyayı okumaz veya yazdırmaz. Araç save_intent kaydını yazımdan önce, taslak makbuzunu yalnız doğrulanmış yeniden okumadan sonra yazar. Taslak veya yayın kaydeder; tarih planlama ve yayımlanmış kaydın değiştirilmesi reddedilir. Sonuçlar:

- `ok: true`: makbuz kaydedildi. Önizlemeyi (`preview_path`) tarayıcıda aşağıdaki kontrollerle doğrula.
- `uncertain`: aynı komutu aynı DRAFT.json ile bir kez daha çalıştır; CMS event_key ile tekrar oluşturmaz.
- `rejected` (ör. `conflict`, `not_draft`, `deleted`): kayıt yazılmadı, olay `pending`/`human_action` oldu. Güncel taslağı incele; güncel sürümü körlemesine kullanma.
- `no write attempted` / `cms_session_required`: kayıt denenmedi; aşağıdaki tarayıcı akışına geç veya oturum gerektiğini bildir.

## Astro CMS tarayıcı akışı (yedek ve önizleme)

Mevcut oturumlu tarayıcı üzerinden https://arenaturka.com/admin/haberler ve yeni kayıt için /admin/duzenle/yeni kullan. Editörde HTML modu, başlık, kısa açıklama, kategori, etiket, yazar, kapak ve taslak/yayında durumları bulunur. Arayüzü gözleyerek doldur, mevcut araçlarının belgelenmiş UI yöntemlerini kullan. Oturum yoksa kullanıcıdan giriş gerektiğini bildir; kimlik bilgisi/oturum üretme veya doğrudan veritabanı yazımıyla aşma.

Önce bütün yayın ve taslaklarda olay/başlık/oyun/slug tekrarını kontrol et. Yazım ve inceleme kayıtlarını tamamla. Kaydetmeden önce save_intent kaydet, mevcut form üzerinden Taslak durumunda kaydet. Dönen CMS kimliğini, tüm alanları ve kaydedilmiş gövdeyi yeniden oku; gerçek önizlemede başlık, biçimlendirme, kapak, bağlantılar ve mobil okunabilirliği kontrol et. Taslak makbuzunu kaydet. İnceleme başarısızsa yayına geçme. Galeri/video/X için kaydedilmiş önizlemede gerçek yükleme davranışını, alternatif bağlantıyı ve mobil görünümü doğrula. Cloudinary dosyasının medya kütüphanesinde bulunduğunu, içerikteki görsellerin doğru kayıtlara ait olduğunu, iç bağlantıların ve etiketlerin korunduğunu kontrol et.

Haber doğrudan yayınlanır; önceden Taslak kaydetme. Kaydetmeden önce yazım, kaynak, kapak, etiket ve oyun kontrollerini bitir, çünkü yayın anında herkese açıktır. Yayın sonrası canonical URL'nin herkese açık olduğunu `verify-anon` dışında gerçek sayfa okumasıyla doğrula. Mevcut yayımlanmış haberi otomatik değiştirme; gerekli düzeltmeyi özel raporda bekleyen iş olarak belirt. Kaydedilen kaydın CMS kimliğini, durumunu ve gerçek önizlemesini doğrula; Taslaksa canonical URL oturumsuz erişimde yayımlanmamış olmalıdır.

CSRF ve editörün yakaladığı version değerini koru. 409 veya eşzamanlı değişiklikte dur, farkları uzlaştır; güncel sürümü körlemesine kullanarak üzerine yazma. Belirsiz kayıtta ikinci oluşturma yok. Kullanıcının sonradan yaptığı değişiklikleri ezme. Bu akış için uygulama deploy'u gerekmez.

Varsayılan Python istemcisi Cloudflare Browser Integrity Check tarafından HTTP 403 / error code 1010 ile uygulamaya ulaşmadan engelleniyor. Canonical erişimini `python3 automation/newsroom.py verify-anon CANONICAL_URL --token TOKEN` ile kontrol et. Araç kendisini açıkça ArenaTurkaNewsroom olarak tanıtır; çerez, kimlik bilgisi veya tarayıcı taklidi kullanmaz. `not_public` yalnız uygulamanın gerçek 404 başlığı ve noindex yanıtıyla doğrulanır. `public_response` yayımlanmamışlık kanıtı değildir; CMS durumuyla uzlaştır. `edge_blocked`/`unverified` başarısız kontroldür. Güvenlik ayarlarını kapatma, origin adresiyle Cloudflare'ı atlama veya 403'ü 404 sayma. Mevcut kaynak sitelerinin erişim politikaları bu araçla değişmez; araç yalnız ArenaTurka canonical adreslerini kabul eder.

## Tarayıcı erişim kurtarması

`cms_session_required` yalnız API istemcisinde oturum bulunmadığını veya yenilenmesi gerektiğini gösterir; tarayıcı CMS oturumunun da kapalı olduğunun kanıtı değildir. Kaynak bütçesini kontrol ederek mevcut IAB oturumunda sahipliği kayıtlı tek çalışma sekmesiyle `/admin/haberler` sayfasını aç. Chrome eklentisinin etkin sekme hatası CMS oturum hatası sayılmaz; aynı başarısız handle tekrar tekrar kullanılmaz. Kullanıcı sekmelerine dokunma.

`/admin/dogrula` yönlendirmesinde mevcut hesabın normal Google doğrulama akışını kullan; yönlendirme sonrası yeni sayfa durumunu oku. Bir tıklama zaman aşımı sonrası yeniden tıklamadan önce güncel URL/DOM ile başarılı yönlendirme olup olmadığını kontrol et. Yönetici paneli ve yeni haber editörü açılıp Durum=Taslak doğrulanırsa tarayıcı yedeği kullanılabilir. Gerçek giriş/hesap seçimi kullanıcı müdahalesi gerektiriyorsa açıkça bildir. Çerez çıkarma, oturum süresini uzatan kod değişikliği veya güvenlik kontrolünü kapatma yoktur. API oturumu ayrıca sağlanmadıysa API düzeldi diye raporlama.


## Eksik oyun (ilgili oyun alanı boş kalamaz)

Her haberde `game_id` dolu olmalı. Tarayıcı gerekmez; başsız koşuda da çalışan komutlar:

1. `python3 automation/newsroom.py game-find 'OYUN ADI' --token TOKEN`: katalogda arar. Doğru oyun varsa `id` değerini `game_id` olarak kullan.
2. Yoksa `game-add 'OYUN ADI' --token TOKEN`: IGDB'de arar ve adayları listeler (içe aktarmaz). Ad, yıl ve platformu habere göre doğrulayıp tek bir aday seç.
3. `game-add 'OYUN ADI' --igdb-id IGDB_ID --token TOKEN`: seçilen oyunu kataloğa ekler. Çıktıdaki `game_id` haberin `game_id` değeridir; `game.source.summary` ve `game.source.storyline` İngilizce kaynak metindir.
4. Kaynak metinleri Türkçeye çevir (ArenaTurka yazım kuralları geçerli: ç, ğ, ı, ö, ş, ü ve İ kullan, circumflex yok) ve `.editorial/runs/SLOT/` altına yaz. `game-profile --game-id ID --summary-file SUMMARY.txt --storyline-file STORY.txt --token TOKEN` ile kaydet. Komut taze okunan profil sürümüyle yazar; 409 alırsan körlemesine tekrarlama.
5. Çeviri kaydedilmeden haberde bu oyunu kullanma. Sonra haberi `game_id` ile kaydet ve yeniden okunan `draft.game` değerinin eşleştiğini doğrula.

IGDB kullanılamıyorsa (`provider_unavailable`) veya oyun bulunamıyorsa tahmin etme: haberi kaydetme, olayı `pending`/`human_action` olarak kaydet. Tarayıcı akışı (`/admin/oyunlar?yeni=1`) yalnız komutlar çalışmadığında ve oturumlu tarayıcı varsa yedek yöntemdir.
