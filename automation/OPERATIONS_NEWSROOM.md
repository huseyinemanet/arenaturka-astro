# Mac haber otomasyonu

Tek launchd ajanı 08.00 ve 10.00–18.00 saatlerinde ve beş dakikalık aralıklarla çalışır.
Süreç kilidi bütün taramayı ve modeli kapsar. Son 24 saatin eksik saatleri kalıcı telafi listesine alınır.
Güncel saat önce, ardından en eski eksik saat işlenir. Gece yayın başlatılmaz.
Başarısız turdan sonra 30 dakika beklenir. Önceki CMS kimlikleri ve iş listeleri korunur.

Tanı için newsroom.py health, catchup-plan, review-list ve summary komutlarını kullanın.
Bu komutlar model veya CMS çağırmaz. Durum dosyası sıfırlanmaz.
Günlük raporlar özel .editorial/reports klasörüne yazılır.
Yayın sayısı CMS makbuzu ve çerezsiz anonim doğrulama birlikte bulunduğunda hesaplanır.

Geçici bekleme kaydı pending durumunda transient engeliyle yapılır.
retry_after verilmezse 1, 3, 6 saat sonra tekrar denenir. Dördüncü hata incelemeye ayrılır.
Kaynak yayın tarihi veya ilk görülme tarihi 72 saati geçen adaylar inceleme listesindedir.
Belirsiz CMS yazıları önce uzlaştırılır. Eski kayıtlar silinmez.
Model sınırı 30 dakika, yeni aday başlatma sınırı 25 dakikadır.
Bölüm başına üç aday değerlendirilir. Boş kontenjan dönüşümlü paylaşılır.

Devreye almadan önce Python newsroom testleri ve medya testleri çalıştırılır.
install-macos.sh install aktif tur bittikten sonra çalıştırılır.
Geri dönüş önceki Git sürümüyle yapılır. Yayınlar ve çalışma kayıtları geri alınmaz.
İlk on normal tur ile yedi günlük karşılaştırma zaman içinde raporlardan doğrulanmalıdır.

## Doğrulanan kaynak ve medya sorunları

12 Aralık 2026 kontrolünde TechRadar ve Tom's Hardware HTTPS feeds.xml adresleri,
Tamindir ve The Hacker News için FeedBurner RSS alan adı, Jalopnik için www alan adı
doğrulandı. Makale adresi ve RSS alan adı ayrı doğrulanır.
Variety ve TechCrunch için farklı tarihli ikinci RSS sayfası doğrulandı.
Yalnız yayınevinin verdiği sonraki bağlantı veya doğrulanmış sayfa şablonu izlenir.
Sayfa sınırı dörttür. Tarama hazırlığı dört dakikayla sınırlandırılır.
Kapsanmayan zaman aralığı doğrulanmış gösterilmez.

Üretim indirme koduyla yapılan salt okunur kontrolde Android Authority, Teknoblog ve
Siliconera görselleri HTTP 403 döndürdü. Bu sonuç CMS'nin 502 yanıtının içindeki gerçek
kaynak reddidir. Aynı dosyanın boyut/kırpma varyantı tekrar denenmez.
Geçici hata bir turda en fazla iki gerçek isteğe yol açar. Kaynak reddi 24 saat saklanır.
Resmi alternatif kaynak aranır. Kapak zorunluluğu ve erişim politikaları korunur.

## Çalışma, rapor ve takip

Claude alt süreçleri ayrı süreç grubunda yönetilir. Zaman sınırı, gece sınırı veya
sinyal durumunda yalnız o çalışmaya ait grup sonlandırılır.
Claude 429 çıktısında yenilenme saati varsa İstanbul saatine göre ertelenir.
Saat yoksa 30 dakika beklenir. Bu bekleme model düzeyindedir.
Diğer teknik hataların beklemesi çalışma saatine aittir ve sonraki normal saati engellemez.

read-article, save-draft ve verify-anon sonuçları otomatik aşama kaydı oluşturur.
reconcile-event yalnız CMS okuması yapar. Kayıt bulunamazsa yeniden oluşturmaz.
Güncel kaynak/görsel kanıtı olmadan eski metin doğrudan yayımlanmaz.

daily-report --date YYYY-MM-DD günlük ölçümleri verir.
summary --slot YYYY-MM-DDTHH çalışma sayımlarını verir.
health, catchup-plan ve review-list salt okunur tanıdır.
Günlük raporlar bölüm dağılımı, bekleme nedenleri, kaynak sorunları, medya başarı oranı,
ortalama süre, model hataları ve telafi bilgilerini içerir.
Eski kayıtlarda eksik ölçümler unknown veya null görünür.
monitoring.json ilk on normal çalışmayı, önceki yedi günü ve yeni yedi günü takip eder.
Son saat için 24 saat telafi fırsatı dolmadan yedi günlük karşılaştırma tamamlanmış sayılmaz.
Bu sohbete bağlı saatlik takip, iki değerlendirme bildirilince kendini durdurur.

## İkinci kalite aşaması

Okuyucu gzip ve deflate yanıtlarını açılmış boyutu da iki MiB ile sınırlayarak çözer.
Ana article/main gövdesi veya aynı URL'ye ait yayımlanmış JSON-LD articleBody kullanılır.
Steam'de yalnız mevcut herkese açık sayfanın data-partnereventstore verisi okunur.
Duyuru kimliği ve varsa uygulama kimliği eşleşmelidir; gizli/yayımlanmamış veri kullanılmaz.
Grup veya küratör kaydı resmi oyun yayıncısı duyurusu sayılmaz; kimlik ayrıca değerlendirilir.
Özel API, oturum taklidi veya erişim engelini aşan yöntem eklenmemiştir.

Uzun makalenin tamamı özel kaynak kanıtında saklanır. CLI sekiz bin karakterlik bölümler verir.
read-part URL --part N --token TOKEN bütün parçaların okunma durumunu aynı kanıta kaydeder.
Son bölümden sonra verilen kanıt özeti claim_review içine alınır.
Metin önizlemesinin truncated olması ham HTML/medya kesilmesiyle aynı değildir.
Ham yanıt veya medya kesilmişse yayın yapılmaz.

Yeni otomatik yayınlar claim_review ve media_review.asset_usage ister.
Makine, iddianın son metinde bulunmasını, pasajın güncel kaynak kanıtında yer almasını,
bütün kaynak bölümlerinin okunmasını ve görseller için değerlendirme bulunmasını denetler.
Anlamın doğruluğu ve kullanım değerlendirmesi editoryal model incelemesidir.
Resmi alan adı veya başarılı indirme kullanım izni yerine geçmez.

Yayın makbuzu sonrası postcheck işi kalıcı kuyruğa eklenir.
verify-anon sırasında ilk sayfa kontrolü yapılır. Kalan kontroller mevcut ajanla sürer.
Her tur en fazla üç iş ve on kaynak isteği işler. Geçici hatalar en fazla üç defa denenir.
İsteklerde CMS kimliği/çerezi dış kaynaklara gönderilmez.
CMS sürümü değişmişse eski beklenen sürüm güncellenmez; sonuç changed olur.
Başlık, gövde, kapak, görsel alt metinleri/açıklamaları, bağlantılar ve oyun ilişkisi kontrol edilir.
Sorunlarda yerel rapor ve tek seferlik masaüstü bildirimi oluşur; yazı değiştirilmez.

review-report yerel HTML/JSON raporunu üretir. Çıktı .editorial/review/index.html yolundadır.
postcheck komutu CMS'ye yalnız GET yaparak bekleyen kontrol işlerini işler.
official-sources TERM --token TOKEN kayıtlı resmi sayfaları listeler.
source-registry.json içindeki public_page yalnız erişim sonucudur, görsel izni değildir.
review_required kayıtlar otomatik alternatif yöntemle zorlanmaz.

update-proposal --event FILE --token TOKEN mevcut yazının sürümünü okuyarak öneri oluşturur.
Önerilen son metin kaynak kontrolünden geçer; aynı paragraf belirsiz biçimde iki kez eşleşemez.
Önerilerdeki yakalanmış sürüm sabit kalır. Düzenlenmiş yazının önerisi stale görünür.
Önerilerin sırayla kontrolünde en eski kontrol zamanı önce gelir. CMS POST kullanılmaz.

Yerel rapor bölüm, sorun, durum ve yaş filtreleri içerir.
Hazır metin mevcut aşama kanıtından veya aynı olayın kaydedilmiş taslak dosyasından gösterilir.
Kaynak HTML çalıştırılmaz. Bilinen kimlik bilgisi kalıpları rapordan çıkarılır.
Eski kayıtta bölüm/başlık yoksa bilinmeyen alan uydurulmaz.

quality-pilot.json ikinci aşamanın başlangıç ölçümünü korur.
İlk yedi gün kaynak ölçümleri yalnız raporlanır. Sonra benzer haberlerin kaynak seçiminde
okunabilirlik kullanılabilir. Birincil kaynak önceliği ve bölüm kontenjanları korunur.
Kaynak erişimi ve editoryal sonuçlar ayrı sayılır; erişim başarısı doğruluk puanı değildir.
Mevcut ilk on çalışma ve yedi günlük takip sıfırlanmaz.
Yeni kalite pilotunun son gözlemleri için 24 saatlik telafi payı vardır.
Hasarlı türetilmiş ölçüm dosyası kaynak sıralamasını etkinleştirmez ve otomatik yayını engellemez.

Başsız model kendi start/manual-start çağrısını yapamaz.
Yönetilen modelde complete/fail gerçek kapanış yerine kapanış isteğini kaydeder.
Yalnız yönetici, model ve araç işlemleri bittikten sonra koşuyu kapatır.
Böylece devam eden haberlerin sahipliği erken kapanışla düşmez.
Modelin Agent/Task araçları kapalıdır. Doğrulama hata nedeni yerel inceleme kaydında korunur.

Görseller mümkünse metinle aynı article/articleBody DOM kapsamından çıkarılır.
Boyut/kalite/kırpma varyantları aynı varlık altında toplanır; kaynak adresleri kaybedilmez.
Sınır farklı görsel varlıkları üzerinde uygulanır. Gerçekten 60'tan fazla farklı adayda
truncated=true korunur. Bu işlem görselleri incelemeden listeden silme yetkisi vermez.

## Claude kotasi ve ChatGPT Codex yedegi

Ana model Claude'dur. Yalniz kota/429 yanitinda Codex'e gecilir; CMS, kaynak veya
kalite hatalari model degistirerek asilmaz. Claude'un yenilenme saati saklanir;
sure dolana kadar sonraki kosular Codex kullanir. Sure dolduktan sonraki kosu
Claude'u tekrar dener. Tarihli haftalik reset de okunur; saat bilinmiyorsa 30
dakika sonra yeniden denenir. Calisan Codex isi reset aninda kesilmez.

Codex CLI mevcut ChatGPT oturumunu kullanir. API anahtarlari ve ozel OpenAI
endpoint ortam degiskenleri alt surecten cikarilir; forced_login_method=chatgpt
ve model_provider=openai zorlanir. Her cagri oncesi login status kontrol edilir.
ChatGPT girisi yoksa is korunur ve codex_chatgpt_login_required kaydedilir;
API'ye gecilmez. Codex de sinirliysa iki saglayicinin beklemesi ayri tutulur.
Eski model_retry_after kaydi yalniz Claude beklemesi olarak okunur, silinmez.

CLI once PATH, sonra ChatGPT.app icindeki paketlenmis yoldan bulunur.
ARENA_NEWSROOM_CODEX yalniz CLI yolunu belirleyebilir. Kullanici Codex ayarlari,
eklentileri, kabuk, web aramasi ve alt ajanlar yuklenmez/etkinlestirilmez.
Gecici bos calisma dizini read-only sandbox kullanir. Yalniz newsroom stdio MCP
sunucusunun read/write/command araclari onaylidir: mevcut haber komutlari aynen
cagrilir; yazma sadece mevcut kosunun inputs/ dizinine yapilir. Kanitlar,
state.json, kimlik bilgileri, kaynak kod ve diger kosular model tarafindan
yazilamaz. Bu araclarin onayi genel kabuk veya diger MCP sunucularina verilmez.

Gecis ayni token, slot, is listesi, CMS kimlikleri ve ilk modelin 30 dakikalik
siniri icindedir; yeni haber icin 25 dakika siniri sifirlanmaz. Claude surec grubu
ve araclari bittikten sonra brief yenilenir; belirsiz CMS yazilari once mevcut
uzlastirma yoluyla okunur. Kaydedilmis/yayimlanmis haberler yeniden uretilmez.
Kaynak/iddia/gorsel incelemesi, yazar, bolum, medya ve anonim yayin dogrulamasi
ayni Python/CMS denetimlerinden gecer. Her iki modelin complete/fail komutlari
yalniz kapanis istegidir; gercek kapanis yonetici surece aittir.

health cikti modeli, iki bekleme saatini ve chatgpt_only bilgisini gosterir.
Kosudaki model_attempts listesi iki denemeyi de korur; model_result son denemedir.
Gunluk raporda model_attempts_by_provider ve model_quota_by_provider vardir.
Ham model ciktilari .editorial/scheduled/SLOT.model.claude.json veya
SLOT.model.codex.json dosyalarindadir (Codex JSONL). Gizli kayitlari Git'e eklemeyin.

Dogrulama: python3 -B -m unittest discover -s automation -p 'test_*.py'.
Degisiklik Mac launchd giris noktasinda etkindir; web sunucusu surumu gerekmez.
Geri donuste once etkin turun bitmesini bekleyin, sonra onceki Git kodunu geri
alin; haberleri, calisma kayitlarini ve iki saglayicinin bekleme kanitini silmeyin.

17 Aralik 2026 dogrulamasi: 205 Python haber otomasyonu testi, 790 uygulama testi,
typecheck, production build ve 115 deployment/recovery testi gecti. Gercek ChatGPT
Codex oturumunda belge okuma; ayri gecici test alaninda dosya yazma/okuma, renew
ve yonetilen complete cagrilari dogrulandi. Test CMS'ye yazmadi; gecici alan silindi.
Claude'un gercek reset anini beklemek yerine ileri saatli testle geri donus denetlendi.
