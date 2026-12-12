# İkinci kalite aşaması doğrulaması

12 Aralık 2026 tarihinde 187 Python otomasyon testi ve 19 tsx CMS testi geçti.
Python sayısı 179 newsroom, 5 anonim erişim ve 3 kaynak yapılandırma testini kapsar.
Otomasyon testleri mevcut Recovery CI kapısına eklendi; önceki kapılar korunur.
Yeni regresyonlar kaynak/iddia bağını, eksik okuma parçalarını, medya kullanım kapsamını,
gzip boyut sınırını, Steam duyuru kimliğini, kuyruk bütçesini, eskiyen önerileri ve HTML güvenliğini kapsar.

DonanımHaber örneğinde gzip yanıtı açılmadığı için boş kalan metin yeni okuyucuda 906 karakter döndü.
Steam örneğinde mevcut public HTML içindeki duyuru verisinden 330 karakter elde edildi.
Steam kaydının app_id değeri 0 olduğu için resmi oyun yayıncısı duyurusu olarak onaylanmadı.
Yalnız görünür/yayımlanmış ve URL kimliği eşleşen duyuru verisi kullanılır.

On bir marka/yayıncı sayfası kayda alındı. Dokuzu public_page, Samsung ve Lucid review_required.
Bu kayıtlar görsel kullanım izni sağlamaz. Her kullanılan görselin bağlam/atıf değerlendirmesi gerekir.

Yerel inceleme sayfası tarayıcıda açıldı. Arama tek Lucid kaydına süzdü.
72 saat filtresi 48 güncel kaydı gösterdi. JavaScript hatası görülmedi.
Test sekmesi ve yalnız yerel görsel kontrol için açılan HTTP sunucusu kapatıldı.

Mevcut CMS 5229 sayfası salt okunur kontrolde başlık/gövde/kapak/açıklama/bağlantı denetimini geçti.
İki görsel HTTP 200 image/jpeg döndürdü. CMS içerik değişikliği yapılmadı.

İlk on çalışma ve önceki yedi günlük takip korunur. Ayrı kalite pilotu başlangıç ölçümünü saklar.
Yüzde 50 bekleme azalması ve yüzde 100 yeni kalite kontrol kapsamı gelecekte ölçülecektir.
Anlamsal doğruluk ve kullanım değerlendirmesi editoryal incelemedir; mekanik kanıt bağı bunu tek başına kanıtlamaz.

Canlı 14.00 denemesinde erken complete ve başsız alt görevin manual-start çağırması yakalandı.
Yönetilen başsız süreçler artık yeni koşu açamaz. complete/fail yalnız kapanış isteği kaydeder;
sahipliği model ve araçlar çıktıktan sonra yönetici kapatır. Agent/Task araçları kapatıldı.
Hazırlanmış metinler, medya makbuzları ve CMS kimlikleri korunarak çalışma yeniden ele alındı.
Atıf başlıkta olmak zorunda değildir; son makalede kaynak/belirsizlik ifadesinin bulunması denetlenir.
Doğrulama hataları olayın inceleme kaydında korunur. Kapak tekrarı denetimi gevşetilmedi.

Geçerli iddia/görsel incelemesiyle tek CMS POST, yayın makbuzu ve postcheck kuyruğu oluşturma yolu da izole testte doğrulandı.

Collider örneğinde ham HTML 539781 bayttı; sınır sorunu taşımadan kaynaklanmıyordu.
Aynı fotoğrafın w/h/q varyantları ayrı aday sayılıyordu.
Makale metniyle aynı DOM kapsamı kullanılıp teslim varyantları varlık kimliğiyle birleştirildi.
Bütün 67 teslim adresi korundu; 16 farklı görsel adayı kaldı ve truncated=false oldu.
Ayrı 65 dosyalık kaynakta 60 aday sınırı ve truncated denetimi korunur.
