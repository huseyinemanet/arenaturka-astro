# ArenaTurka yazım kuralı

Site metinlerinde şapkalı Latin harfleri kullanılmaz. Düz karşılıkları kullanılır: a, i, u, e, o, w, y ve büyük harfleri. Diğer Türkçe karakterler (ç, ğ, ı, ö, ş, ü ve büyük harfleri) korunur. Bu kural başlık, haber, sayfa, alıntı, kısa açıklama, etiket, medya açıklaması, alternatif metin, arayüz ve gelecekteki tüm içerik üretimi için geçerlidir.

HTML yanıtlarında görünen metinler ve erişilebilirlik/arama metaverileri sunucuda düzleştirilir. Haber ve sayfa yazımları, içeri aktarma ve geçmişten geri yükleme dahil, içerik yazma işleminin içinde aynı kurala uyar. URL, slug, dosya adı, hesap kimliği, şifre, token, script ve stil kodu değiştirilmez. Değişmez migration ve geçmiş revizyonları kanıt olarak korunur; yeniden görüntülendiklerinde aynı görünüm kuralı uygulanır.

Kayıtlı içerik temizliği: scripts/normalize-writing-style.mjs varsayılan olarak önizleme verir. --include-originals özel kurtarma verilerini verir; sadece Mac üzerinde korumalı bir dosyaya aktar. --apply mevcut metin alanlarını tek işlemde karşılaştırarak günceller. Yayın durumu, tarih, adres ve kimlikler korunur; mevcut tarihçe tetikleyicileri değişiklikleri kaydeder. Temizlikten sonra önizlemede sıfır değişiklik beklenir.
