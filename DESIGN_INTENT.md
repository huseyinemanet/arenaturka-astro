# ArenaTurka Design Intent

Bu belge, ArenaTurka'da yeni bir özellik, ekran, bileşen veya mevcut davranış değişikliği yapılırken okunması gereken tasarım niyeti kaynağıdır. Amaç, okuyucunun içeriğe ulaşmasını ve editörün işini güvenle tamamlamasını kolaylaştırırken sitenin mevcut kimliğini korumaktır.

## Kapsam ve kararların durumu

Belge; halka açık siteyi, arama ve keşif akışlarını, üye alanlarını ve yönetim panelini kapsar. Görünür arayüzü olmayan işlerde de kullanıcıya yansıyan durum, hata, bekleme ve veri kaybı etkileri değerlendirilir.

Aşağıdaki ilkeler sonraki çalışmalar için çalışma kurallarıdır. Kaynak haritası mevcut koddan gözlenen başlangıç noktasını gösterir; bütün ekranların bu kurallara uyduğunu veya görsel denetimden geçtiğini iddia etmez. Belgenin eklenmesi uygulamanın görünümünü değiştirmez.

Kullanıcının güncel açık talebi önceliklidir. Bu belge AGENTS.md içindeki güvenlik, veri koruma ve yayın kurallarının yerine geçmez. Bir tasarım kararı değişirse gerekçesiyle birlikte bu belgeyi aynı değişiklikte güncelleyin. Tek bir ekrandaki geçici çözümü genel tasarım kuralına dönüştürmeyin.

## Haber otomasyonunda kaynak puanları

Kaynak okuma sayacı yalnızca ilgili sonuç görüldüğünde oluşur. Eksik sayaç sıfır sayılır. En az üç okuma denemesi olan kaynaklar puanlanır. Geçersiz istatistikler yalnızca ilgili kaynağın puanını devre dışı bırakır ve diğer haberlerin hazırlanmasını engellemez.

## Ürün ve bilgi hiyerarşisi

- ArenaTurka bir içerik ve keşif sitesidir. Haber, rehber ve ilgili içerik ekranın ana unsurudur; gezinme ve yardımcı araçlar bunlara hizmet eder.
- Her ekranda kullanıcının nerede olduğu, ne gördüğü ve sonraki anlamlı eylemi anlaşılır olmalıdır. Başlık, kategori, breadcrumb ve aktif gezinme birbiriyle tutarlı olmalıdır.
- Haber başlığı ve temel içerik dekorasyon uğruna gizlenmemelidir. Uzun Türkçe başlıklar, eksik görseller ve gerçek içerik yoğunluğu tasarımın parçasıdır.
- Yönetim ekranlarında içerik, durum ve yapılabilecek işlem birlikte anlaşılmalıdır. Kaydetmek, taslak oluşturmak ve yayımlamak birbirinden açıkça ayrılmalıdır.
- Yetki, üyelik durumu ve görünür unvan aynı kavram değildir. Arayüz gerçek izinleri doğru yansıtmalıdır.

## Görsel kimlik ve ortak bileşenler

Mevcut halka açık sayfa çerçevesini ve yönetim yüzeylerini kendi bağlamlarında koruyun. Ortak bileşenleri paylaşmak, bu iki yüzeyin bütün yerleşimlerini birbirine benzetmek anlamına gelmez.

- Yeni bir kontrol yazmadan önce mevcut Astro ve React bileşenlerini, ortak varyantları ve benzer ekranı inceleyin. Aynı görevi yapan kontroller aynı boyut, durum ve davranış sistemini kullanmalıdır.
- Renk, kenarlık, köşe ve kontrol ölçüleri için ortak değişkenleri kullanın. Tek bir ekran için yeni bir temel renk veya bağımsız buton sistemi oluşturmayın. Gerekli yeni varyantı ortak sistem içinde tanımlayın.
- Mevcut metin stillerini ve yazı karakteri özelliklerini koruyun. Tüm başlıkları, yazı gövdesini veya sayısal alanları tek tip fonta zorlayan genel kurallar eklemeyin.
- Vurguyu öncelikli eylem, seçili durum ve anlamlı geri bildirim için kullanın. Hata ve tehlike rengi dekoratif vurgu olarak kullanılmamalıdır.
- Bölümleri boşluk, hizalama ve gerektiğinde ayırıcılarla düzenleyin. Kart ve kutuları yalnızca gerçek bir içerik ya da işlem grubunu ayırdığında kullanın.
- Mevcut ikon sistemini kullanın. Yalnız ikon içeren eylemlerin erişilebilir adı olmalıdır; anlam yalnızca renge veya hover durumuna bağlı kalmamalıdır.

## Etkileşim ve güven

- Her akışın normal, boş, yükleniyor, başarılı ve hata durumlarını ihtiyaca göre tasarlayın. Yetkisiz erişim ve eşzamanlı düzenleme çatışması da ilgili akışın parçasıdır.
- Boş durum, henüz veri bulunmaması ile aramanın sonuç vermemesini ayırmalıdır. Hata mesajı işlemin sonucunu ve kullanıcının atabileceği adımı açıklamalıdır.
- Sunucu işlemi tamamlanmadan kalıcı başarı göstermeyin. Uzun işlerde kuyrukta, çalışıyor ve tamamlandı durumlarını ayırın; mevcut arka plan iş sistemini kullanın.
- Başarısız kayıtta girilen bilgileri mümkün olduğunca koruyun. Eski bir düzenlemeyi sessizce güncel verinin üzerine yazmayın; sürüm çatışmasını görünür ve anlaşılır kılın.
- Silme, geri yükleme ve yayımlama gibi sonuç doğuran işlemlerin kapsamını açıkça belirtin. Mevcut onay ve yetkilendirme korumalarını tasarım uğruna kaldırmayın.
- Animasyon geri bildirimi desteklemeli, okumayı veya işlemi geciktirmemelidir. Azaltılmış hareket tercihini koruyun.

## Mobil kullanım ve erişilebilirlik

- Yeni ekranları mevcut duyarlı yerleşimin içinde kurun; sayfaya özel rastgele kırılma noktaları eklemeden önce aynı yüzeyin mevcut davranışını inceleyin.
- Dar ekranda içerik ve temel işlemler erişilebilir kalmalıdır. Uzun metinler, menüler ve diyaloglar ekran dışına taşmamalı; veri tablolarında gerekiyorsa kaydırma tablo alanıyla sınırlı olmalıdır.
- Klavye kullanımı, görünür odak, form etiketleri, hata ilişkileri ve anlamlı HTML korunmalıdır. Link gezinme, buton işlem için kullanılmalıdır.
- Diyalog ve menülerde mevcut odak yönetimini, kapatma davranışını ve erişilebilir bileşenleri kullanın. Yeni bir özel etkileşim yazmadan önce ortak çözümü kontrol edin.
- Görsellere amacına uygun alternatif metin verin; dekoratif görselleri yardımcı teknolojilere gereksiz içerik olarak sunmayın. İçerik görsellerinin kaynak ve açıklamalarını koruyun.

## Metin dili

Arayüz sade ve doğal Türkçe kullanır. Eylem adları sonucu anlatır; kullanıcıya yararı olmayan teknik uygulama ayrıntıları ürün akışına taşınmaz. [Yazım kuralları](docs/WRITING_STYLE.md) tüm yeni metinler için geçerlidir. Şapkalı Latin harfleri kullanılmaz; diğer Türkçe harfler korunur.

## Mevcut uygulama kaynak haritası

Bu tablo 17 Aralık 2026 tarihinde incelenen kaynaklara dayanır. Kesin değerler için bağlantılı kodu okuyun; bu tabloyu ikinci bir stil tanımı olarak kullanmayın.

| Alan | Kaynak ve kullanım |
| --- | --- |
| Ortak sayfa çatısı | [BaseLayout.astro](src/layouts/BaseLayout.astro): halka açık ve yönetim sayfalarının belge, üye erişimi ve ortak çalışma zamanı |
| Kontroller | [controls](src/components/controls), [control-variants.ts](src/lib/control-variants.ts): ortak Astro kontrolleri ve varyantları |
| Renk ve ölçüler | [ui.css](src/styles/ui.css): semantik renkler, açık/koyu değişkenler, kontrol boyutları ve durumları; mevcut primary rengi `#c73c00` |
| Tipografi | [typography.css](src/styles/typography.css): ortak yazı karakteri özellikleri ve içerik istisnaları; kontrol fontu ui.css içinde tanımlanır |
| Halka açık sayfa görünümü | [layout.css](public/tema/layout.css), [site.css](public/tema/site.css): mevcut sayfa çerçevesi, gezinme ve duyarlı görünüm; buradaki bağlamsal vurguları tek bir renge indirgemeyin |
| Yönetim yüzeyleri | [admin.css](src/styles/admin.css): yönetim alanına kapsamlanmış yerleşim ve stiller |
| Tarayıcı doğrulaması | [BROWSER_RESOURCES.md](automation/BROWSER_RESOURCES.md): oturum, sekme ve kaynak kullanım kuralları |

## Her yeni çalışmada uygulanacak akış

1. Bu belgeyi ve AGENTS.md'yi okuyun; ilgili ekranın mevcut kaynaklarını ve benzer bileşenleri inceleyin.
2. Kullanıcının amacı, ana eylemi, gereken durumlar ve mobil etkisini belirleyin. Kapsam dışındaki ekranları yeniden tasarlamayın.
3. Ortak bileşen ve stilleri kullanarak değişikliği yapın. Yeni genel karar veya bilinçli istisna varsa gerekçesi ve kapsamıyla bu belgeye ekleyin.
4. Görünür değişiklikleri masaüstü ve dar ekranda, uzun/boş içerikle ve ilgili etkileşim durumlarıyla kontrol edin. Klavye ve odak davranışını doğrulayın. Ortak bileşen değiştiyse onu kullanan ilgili yüzeyleri de kontrol edin.
5. Sonuçta neyin değiştiğini, neyin doğrulandığını ve doğrulanamayan noktaları belirtin. Derleme/test başarısını görsel doğrulama yerine kullanmayın. Yalnız belge değişikliğinde bağlantı ve metin kontrolü yapın; projenin zorunlu Git kontrollerini ayrıca uygulayın.

## 17 Aralık 2026 uygulama kararları

- Oyunlar sayfasında katalog ana içeriktir; oyun haberleri mevcut yan sütunda sunulur.
- Kişisel takvimde hiç oyun takip edilmemesi, seçilen dönemde çıkış bulunmamasından ayrı anlatılır ve oyun keşfine yönlendirir.
- Arama sonuçları mevcut konu keşfi ve haber yan sütununu kullanır; genel içerikler oyun veya hile başlığı altında sunulmaz.
- Bilinen eski etiket yazımları ortak görünüm yardımcısıyla düzeltilir. Kayıtlı adlar, kimlikler ve bağlantı adresleri korunur; marka adlarına genel büyük harf veya sözcük bölme kuralı uygulanmaz.
- Menüdeki çatlak dokusu dekoratiftir ve boş alternatif metin taşır.
- Kullanıcının bu çalışma için açık kapsam kararı: öne çıkan haber kartlarının mevcut başlık kısaltması değiştirilmez. Bu, belgedeki okunabilirlik hedefinin genel olarak kaldırılması anlamına gelmez.

- Kullanıcının son kararıyla ana sayfada haftalık çıkış özeti gösterilmez; Son Haberler alanı haber akışına ayrılır. Bağımsız oyun çıkış takvimi ve oyun detaylarındaki çıkış bilgileri korunur.

- Takvim filtreleri kompakt iki sütun kullanır. Filtreler ortak outline butondur; liste/kapak seçimi 36 px yüksekliğinde, dış kenarlıksız ve azaltılmış hareket tercihine uyan kayan seçim grubudur.

- Ne Oynasam sayfasının tanıtımı kısa metin ve katalogdan üç dekoratif oyun kapağıyla sunulur. Alan masaüstünde yaklaşık 136 px yüksekliğindedir; mobilde kapaklar gizlenir ve seçim akışına öncelik verilir.

- Ne Oynasam hızlı önerileri, sonuç başlığında Tercihleri düzenle yanında ortak dropdown menüsünü kullanır. Aktif tercih menüde tikle ve tetikleyicide adıyla gösterilir; temizleme işlemi tercihleri sıfırlar. Dekoratif kapaklar oyun kataloğunun yayımlanmış içerik sayısına göre sıralamasından seçilir.

- Yönetim çıkış takvimi; ortak başlık, sekme, istatistik, tablo, durum rozeti ve Control bileşenlerini kullanır. Düzenleme alanları masaüstünde iki, mobilde tek sütundur; otomasyon ayrı sekmede kalır. Sayfaya özel kontrol renkleri ve boyutları tanımlanmaz.

- Kullanıcının görsel referansıyla çıkış takvimi, Haberler listesinin sayfa yapısını izler: sekmeler ve sayaçlar panelin table-toolbar satırında, arama/platform/durum filtreleri hemen altında, kapaklı oyun satırları ve Düzenle eylemi aynı tabloda yer alır. Üstteki ayrı istatistik kartları kaldırılır; sayfalama ortak AdminPagination bileşenidir.

- Oyun yönetiminden çıkış takvimine erişim, başlık üstünde bağımsız bağlantı yerine Tüm oyunlar ve Haber eşleşmeleri ile aynı gezinme satırında sunulur. Düzenleme/ekleme formlarının üstünde bu bağlantı tekrarlanmaz.

## 18 Aralık 2026 yedekleme kararı

- Drive yedeklemesinde başarı, tüm uzak dosyaların geri okunup hash/metadata ve SQLite kontrollerinden geçmesinden sonra bildirilir. Görseller salt okunur kaynaktan alınır ve geri okuma sınırlı boyutlu gruplarla doğrulanır; RAM ihtiyacı görsel arşivinin toplam boyutuna bağlı tutulmaz. Hata durumunda mevcut doğrulanmış yedekler korunur.

## 19 Aralık 2026 oyun kataloğu ve erişilebilirlik

- Yeni oyun eklendiğinde yalnızca eşleşmesi etkilenebilecek yazılar yeniden değerlendirilir. Elle atanan ve gizlenen oyunlar korunur. Eksik değişiklik geçmişinde tam tarama devam eder.
- Katalog ve takvimde kişisel seçimler paylaşılan sonuçlara girmez. Öneri aramasında doğrudan eşleşmeler tüm dizinde aranır. Yazım hatası toleransı en fazla altı sözcük ve 48 karakter için sınırlı işlem bütçesiyle uygulanır.
- Yoğunlukta anonim oyun sayfaları ve öneri API'si ayrı kotalar kullanır. Geçici 429 yanıtı iki saniye sonra yeniden deneme bilgisi taşır. Ana sayfa ve oturum açmış üyeler bu kotalara dahil edilmez.

## 19 Aralık 2026 çıkış takvimi

- Herkese açık takvim ilk açılışta en fazla 24 oyun kartı gösterir. Daha fazla düğmesi ve betiksiz sayfa bağlantısı sıradaki en fazla 60 oyunu getirir. Dönem toplamı, bugün başlangıcı, filtre seçenekleri ve yan listeler ilk 24 oyunla sınırlandırılmaz. Kişisel takvimin sayfa boyutu korunur.
- Filtresiz tarih görünümünde yalnız seçilen dönem ve küçük takvim için gereken çıkış ayrıntıları hazırlanır. Boş bir dönemde sonraki çıkış bağlantısı, dönem dışındaki oyunlara da ulaşır.

## 19 Aralık 2026 servis ayrımı

- Teknik sağlık ekranında ayrı çalışan SEO veri toplama servisi kendi satırında gösterilir. SEO kesintisi web sitesinin sağlık durumunu değiştirmez. Mevcut durum stilleri korunur.

## 19 Aralık 2026 bağımsız servisler

- Teknik sağlık ekranı arka plan, e-posta ve ödeme kontrollerini ayrıldıkları aşamadan itibaren ayrı satırlarda gösterir. Her satır kendi servisinin durumunu bildirir. Ziyaretçi sayfaları ve mevcut yönetim paneli bileşenleri korunur.

## 19 Aralık 2026 kesintisiz web yayını

- Yeni web sürümü hazır olana kadar istekler çalışan sürümde kalır. Geçişten önce açılan sayfaların JavaScript ve CSS dosyaları bir sonraki başarılı yayına kadar korunur. Giriş oturumları ortak veritabanından okunur.
- Yönetim panelinin teknik sağlık kontrolü trafiği alan web sürümünü izler. Ziyaretçi arayüzü ve ödeme dönüş adresi değişmez.

## 19 Aralık 2026 yayın sırasında bellek kullanımı

- Ne Oynasam girişinde önceki katalog sırasındaki ilk üç kapak ve editör tercihleri korunur. Yalnızca kapaklar okunur. Katalog, takvim ve önerilerde sıralama ve içerik değişmeden büyük sorgular satır satır işlenir.

### Yönetim panelinde ilk açılış
Genel bakış ve menü, dış sürüm kaynaklarını ve SQLite bütünlük taramasını beklemeden açılır. Güncel sonuç yokken mevcut bilinmeyen durum gösterilir. Ayrıntılı teknik ekran güncel denetimi bekler. Bütünlük sonucu aynı web sürecinde en fazla beş dakika paylaşılır.

## 19 Aralık 2026 Node.js 26 LTS

- Derleme, test ve canlı servisler Node.js 26.15.1 kullanır. Arayüz, veri şeması ve kullanıcı akışları korunur.

### Teknik ekran ve güvenlik
Güvenlik taraması, yazılım güncellemelerinden ayrı bir kartta mevcut teknik ekranın simgelerini ve kontrol listesini kullanır. Ham paket sayıları ilk bakışta görünür. Açılır ayrıntılar aynı CVE ve değerlendirmeye sahip paketleri gruplar, Debian kaynağına bağlar ve kullanım koşullarını açıklar. Süresi geçmiş veya eksik kanıt sağlıklı gösterilmez.

### 19 Aralık 2026 bağımlılık bakımı
HTML karakterleri, Türkçe metin, kod örnekleri ve bağlantılar aynı görünümü korur. Uygulama entities 9 kullanır. htmlparser2 kendi desteklediği 8 sürümünde kalır. Node tipleri çalışan 26 LTS ile eşleştirilir. Arayüz ve veri şeması değişmez.

## 19 Aralık 2026 katalog ve profil okumaları

- Oyunlar sayfasında mevcut 48 kart, sayfa bağlantıları ve sıralama korunur. Editörün başlığı ve kapağı kartta görünür. Çakışan oyun adresleri kaynak ad ve kimlik sırasıyla üretilmeye devam eder.
- Tek oyun ve yönetim önizlemesi yalnız istenen profilleri okur. Benzer oyunlar aynı puanlama ve seri sınırını korur. Eşleştirme dizininde tam profil yerine yalnız karşılaştırılan özellikler tutulur.

### Filtreli ve kişisel takvim

- Filtreli, ertelenen ve tarihi belirsiz görünümlerde kart ayrıntıları yalnız gösterilecek satırlar ve yan listeler için hazırlanır. Toplamlar, küçük takvim, sonraki çıkış, platform birleştirmesi ve filtre seçenekleri önceki kapsamlarını korur. Kişisel listeler ve öneriler kullanıcıya özel kalır.

### Ne Oynasam sonuçları

- Tek bir oyun seçildiğinde yalnız o kaydın uygunluğu ve özellikleri okunur. Oynanabilir ve yaklaşan öneriler aynı zaman ve platform seçimiyle hesaplanır. Seçilen platformlar arasında zaten oynanabilen bir oyun yaklaşanlara da eklenmez. Editör özeti ve doğrulanmış çeviri önceliği korunur.

### Güncel takvim filtreleri

- Güncel ve gelecekteki dönemlerde önceki yılın başından itibaren çıkışlar dizine eklenir. Tarih seçimi, ocak ızgarası, sonraki çıkış bağlantısı ve yan listeler korunur. Filtre seçenekleri bütün dönemlerden gelir. Eski dönemler, kişisel takvim, ertelenen ve tarihi belirsiz oyunlar geniş kapsamı kullanır.

### Oyun önerilerinin ayrı süreçte hesaplanması

- Benzer oyunlar, oyun araması ve öneri sıralaması salt okunur ayrı bir süreçte çalışır. Tercihler ortak önbellekte saklanmaz. Oyun sayfası öneri servisi kullanılamadığında ana içerikle açılır. Öneri API'si geçici yoğunlukta yeniden deneme yanıtı verir. Sonuç sırası ve kart görünümü korunur.

### Oyun dizini ve kalıcı adresler

- Liste önce görünür yazı sayısı ve güncelliğe, sonra kaynak adına ve kimliğe göre sıralanır. Adres çakışmalarında eski kimlik sırası korunur. Arka planda hazırlanan dizin eksikken okuyucu mevcut hesaplamayı kullanır. Kısmi sonuç gösterilmez.

### Eşzamanlı haber ve oyun okumaları

- Anonim oyun sayfaları, aynı anda gelen haberlerin işlenmesine öncelik verir. Oyun sayfalarının öncelik nedeniyle beklemesi 120 ms ile sınırlıdır. API çağrıları bağımsız çalışır. Üyelerin kişisel içerikleri, oturumlar ve önbellek kuralları korunur. İlgili yazılarda ortak etiket sayısı, kategori önceliği ve eşit adaylar arasındaki rastgele seçim değişmez.

### Oyun listesinde sayfa sınırları

- Dizin tamamlandığında toplam oyun sayısı da aynı işlemde yayımlanır. Listenin sonuna yakın sayfalar sondan okunup mevcut sırada gösterilir. Sayfa sayısı, çakışan adlar ve yazı önceliği aynı kalır.

### Yoğun okuma sırasında yönetim kaydı

- Yazma sırası boşsa yetkili ilk kayıt, yeni bir web isteği işlenmeden önce başlar. Bekleyen kayıtların sırası korunur. Her denemede süre, iptal ve yetki tekrar kontrol edilir. Başarısız bir işlem kullanıcıya başarılı gösterilmez.

## 23 Aralık 2026 bağımlılık bakımı

Astro 7.5.3, Node ve React bağdaştırıcıları ile TanStack Table 9.3.7 bakım güncellemeleridir. SVG iyileştirme zincirinde güvenlik yaması için css-select 7 kullanılır. Arayüz, veri şeması ve kullanıcı akışları değiştirilmez.
