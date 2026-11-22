# Araştırma aşaması

## Kaynak tarama ve gündem

sources.json başlangıç kaynak listesidir. IGN, GameSpot, PC Gamer, Eurogamer, GamesRadar+, VGC, Gematsu, Kotaku, Rock Paper Shotgun, Shacknews, GamesIndustry.biz, Windows Central Gaming, Siliconera, MP1st, Gameranx, Destructoid, Nintendo Everything, Game Developer ve DualShockers keşif kaynaklarıdır. Resmi geliştirici/yayıncı kanalları, Rockstar Newswire, PlayStation Blog, Xbox Wire, Steam ve ilgili oyunun resmi destek/yama notları doğrulama kaynaklarıdır. Adresler RSS uç noktası değildir; RSS varsa sayfadan keşfet ve doğrula. Bazı kaynakların doğrulanmış akış adresi sources.json içinde ayrıca belirtilir. Erişilemeyen kaynağı erişilmiş sayma; arama veya başka yayın üzerinden keşif yap, kapsam eksikliğini kaydet.

### Erişim yöntemi ve kapsam denetimi

`newsroom.py scan --token TOKEN` izinli kaynaklarda HTTP üzerinden RSS/Atom keşfeder. Başlık ve tarih yalnız aday keşfidir; asıl makaleyi ayrıca oku. HTTP boş/eski/JS kabuğuysa ve erişim reddi yoksa belgelenmiş tarayıcı yöntemine geç. `access_denied` sonucunu başka araçla aşma; kanıtı değerlendirip kaynak durumunu kaydet. Policy engelli kaynaklara HTTP/RSS isteği yapılmaz.

Tarayıcıda ilk boş görünümden sonra belgelenmiş locator beklemesiyle haber kartı/başlığı bekle (en fazla 30 saniye), ardından yeni DOM/erişilebilirlik görünümü oku. Rockstar haber bağlantılarını, GameSpot main içindeki haber bağlantılarını ve Steam haber kartlarını kullan. Listeyi son başarılı taramanın örtüşmeli zaman sınırına kadar incele; gerekiyorsa görünen More Stories/Load More/scroll ile devam et. Sınırına ulaşılmayan listeyi complete sayma. Haber açıldıktan sonra gövde ve gerçek yayın tarihini oku; göreli kart zamanı ve tarama önbelleği tarihi yeterli değildir. Steam kartları düğme olabilir ve haberi modal açabilir; görünen kartı açıp haber adresi, tarih, oyun/yayıncı kimliği ve gövdesini kaydet. Steam küratör içeriklerini resmi geliştirici açıklaması sayma.

Her kaynak için source_access.json kaydı tut: source, checked_at, method, status (ok/empty/stale/timeout/policy_blocked), article_urls, newest_article_at, window_covered, error ve fallback_result. Geçici teknik hatada bir tekrar yeterlidir; boş/eskimiş okuyucu sonucunda izinli canlı tarayıcıya geç. Başlık çubuğu veya HTTP 200 tek başına başarı değildir. Geçerli aralıkta haber yoksa bunu ancak okunmuş, tarihli listeye dayanarak söyle. Eksik kapsamda son başarılı tarama zamanını ilerletme.

**Kapsam tanımı:** Bir kaynağın kapsamı, zaman penceresindeki tarihli liste okunduğunda tamamdır (`ok`, `window_covered:true`). Listedeki her haberin tam metnini okumak gerekmez; tam metin yalnız seçilen veya değerlendirmesi metne bağlı adaylar için okunur. Okunamayan tam metin o adayın `full_text_required` engelidir, kaynağın değil. Kaynak düzeyinde `full_text_required` yalnız listenin kendisi okunamadıysa kullanılır ve bir saat sonra scan kaynağı yeniden tarar.

IGN ve Eurogamer, 21 Ekim 2026 kontrolünde bu ortamın tarayıcı site güvenliği kapısında engellendi. Aynı engelli içeriği farklı araç, proxy, ayna, RSS veya doğrudan istekle elde etmeye çalışma. Bu kaynakları policy_blocked olarak açıkça raporla; erişim politikası değişmeden tekrar tekrar deneme. Oyun/olay gündemini erişilebilir GameSpot, PC Gamer, GamesRadar+, VGC, Gematsu ve resmi geliştirici/yayıncı açıklamalarıyla araştır. Bu, IGN/Eurogamer tarandı anlamına gelmez; bunlara özel röportaj/araştırma doğrulanamıyorsa pending kalır. Tam kaynak kapsamı sağlanmış gibi raporlama.

Her kaynak için checked_at, erişim sonucu, bulunan gerçek makale URL'leri ve yayın/değişiklik zamanını sakla. Arama indeksinin zamanı ve önbellekteki “2 saat önce” ifadeleri tek başına güncellik kanıtı değildir. İlk koşuda son 24–48 saat, sonraki koşuda son başarılı taramadan itibaren örtüşmeli pencere kullan; daha eski olay ancak bugün doğrulanmış yeni gelişmesi varsa haber adayıdır. Kaynak hatasında o kaynağın başarılı tarama zamanını ilerletme.

Gündemi oyun bazında özetle: yeni gelişmeler, gerçekten bağımsız haber kaynakları, resmi açıklama, yaklaşan doğrulanmış etkinlik/çıkış ve gözlenen oyuncu soruları. Aynı ajans/röportajın tekrarlarını bağımsız doğrulama sayma. Sosyal paylaşım, Reddit ve Steam toplulukları soru/ilgi keşfi içindir; söylenti olgusal kanıt değildir. Ölçmediğin arama hacmi veya sosyal trend sayısı uydurma. GTA 6 başlangıç izleme konusu; tarih, platform ve fiyat her koşuda güncel asıl kaynaktan doğrulanır. Diğer önemli oyunları dışlama.

## Haber seçimi

Her olay için 0–2 arasında gerekçeli beş editoryal değerlendirme kaydet: güncellik, oyuncuya etkisi, gözlenen ilgi, Türkiye açısından önem, somut yeni bilgi. Bu bir editoryal öncelik puanıdır, SEO/arama hacmi ölçümü değildir. 8–10 öncelikli, 5–7 normal; 0–4 genellikle beklet/ele. İstisnayı gerekçelendir. Kaynak doğruluğu, tekrar kontrolü ve somut yeni bilgi zorunludur; yüksek puan bunları aşmaz.

İptal/erteleme, yeni oyun/oynanış, büyük güncelleme, erişimi etkileyen sorunlar, mağaza/platform değişiklikleri ve Türkiye fiyat/erişim haberlerini önemine göre değerlendir. Her kaynak başlığını haber yapma. Haber, analiz, rehber ve doğrulanmamış iddiayı ayır. Özel röportaj/araştırma haberi resmi açıklama olmasa da özgün yayını gerçekten okuyup iddiayı sahibine atfederek işlenebilir. Söylentiyi kesinleşmiş duyuruya dönüştürme; zayıf anonim iddiayı beklet.

Üretim hedefi yok. Koşu başına en fazla 10 yeni ve 3 devam işi işlenir; kalanlar kalıcı kuyrukta sonraki saate kalır. Her işlenen adaya selected/rejected/pending ve gerekçe ver. Bir haberden sonra bırakma; sırf sayı için üretme. Erişim sorunu ve eksik araştırma “haber yok” sayılmaz. Zaman yetmezse bekleyen işleri kalıcı kaydet ve sonraki koşuda güncelliğini yeniden değerlendir.

## Xbox Wire tarihli liste yolu

11 Kasım 2026 doğrulamasında ana sayfanın “Browse the archive” bağlantısı eski `recent-news` içeriğine açıldı; arşivin ilk sayfası 30 Ekim'de kalırken resmi RSS 10 Kasım haberlerini taşıyordu. Arşivi tekrar tekrar açıp yeni haber yok sonucu çıkarma.

`scan` ana sayfada ilan edilen resmi `/en-us/feed/` adresini ve doğrulanmış `?paged=2`, `?paged=3` biçimini kullanır. En fazla 8 sayfayı son başarılı kapsamın iki saat öncesine kadar okur. Tarihler, sayfalar arası sıralama, tekrar eden kayıtlar, ana sayfadaki ilgili bağlantılar ve tarama sonunda ilk sayfanın değişmediği denetlenir. Yalnız sınır gerçekten geçildiyse `listing_verified` ve `window_covered:true` kaydedilir. Bu tarihli liste kanıtıdır; haberlerin tam metni veya editoryal onayı değildir. Seçilen her haberin asıl metnini ve CMS tekrar durumunu ayrıca kontrol et.

Eksik/değişen liste veya sayfa bütçesi tükenmesinde watermark ilerlemez. `listing_incomplete`/hata nedenini kaydet; eski HTML arşivini başarılı yedek sayma. Erişim reddinde yöntem değiştirme. Kamuya açık WP REST keşfi 401 döndü; bu API kullanılmaz. Kaynak engeli diğer uygun haberlerin hazırlanmasını durdurmaz. Politika engelli kaynaklar her raporda ayrı tutulur; bütün internet kaynakları tarandı iddiası kurulmaz.

Bolumler: oyun disi (teknoloji, otomobil, eglence) kaynaklar ve kurallar icin SECTIONS.md. Bu belgedeki oyun odakli puanlama ve GTA 6 izleme yalniz oyun bolumune uygulanir.
