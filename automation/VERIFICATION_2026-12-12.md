# Mac haber otomasyonu doğrulaması

12 Aralık 2026 yerel doğrulamasında 150 Python newsroom testi, 5 anonim erişim testi
ve projenin tsx çalıştırıcısıyla 19 Node newsroom API testi geçti.
Zsh betikleri sözdizimi kontrolünden geçti. Üretim uygulaması değiştirilmedi.

Beş sorunlu kaynağın güncel HTTPS RSS adresleri okundu. TechRadar ve Tom's Hardware
feeds.xml, The Hacker News ve Tamindir FeedBurner, Jalopnik www/feed adresi doğrulandı.
Variety ve TechCrunch ikinci sayfaları farklı haber/tarih döndürdü.
Shacknews ve Jalopnik paged parametresini dikkate almadığı için bu kaynaklara sayfa şablonu eklenmedi.
RSS aralığı tam doğrulanamıyorsa sonuç discovery_only kalır.

Üretim konteynerindeki mevcut fetchRemoteImage yordamı, üç kaynak görselinde
HTTP 403 döndürdü. Medya kaydı veya yayın oluşturulmadı.
Bu erişim reddi tekrar denemeyle aşılmaz. Kaynak makalesi ve resmi alternatifler değerlendirilebilir.

5–11 Aralık durum dosyası değişmeden yeniden hesaplandı.
Günlük plan/tamamlanan sayıları sırasıyla 10/6, 10/2, 10/10, 10/8, 10/7, 10/7, 10/9.
Eski yayınların anonim kanıtı eksikse başarılı yayın sayısına eklenmez.
Yayını var fakat anonim kanıtı eksik kayıtlar ayrıca gösterilir.

İlk on normal çalışma ve yeni yedi günlük dönem gelecekte oluşacaktır.
monitoring.json ile sohbet takibi kuruldu. Yüzde 95 hedefine ulaşıldığı henüz iddia edilmez.

İlk gerçek 13.00 çalışması 9 dakika 51 saniyede kapandı.
Bir yayın, CMS makbuzu ve anonim public_response kanıtıyla doğrulandı.
Araştırma, medya, hazırlık, inceleme, kayıt ve anonim doğrulama aşamaları otomatik kaydedildi.
İki eski haber ve seçim öncesi kapak bekleyen iki yeni haber olmak üzere dört haber beklemedeydi.
Canlı kontrolde tespit edilen seçim öncesi bekleme sayacı düzeltildi ve regresyon testi eklendi.
