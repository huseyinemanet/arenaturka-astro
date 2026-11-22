# Teknoloji, otomobil ve eglence genislemesi

Durum: site tarafi yayinda (133f6c5). Otomasyon bolum destegi bu belgeyle birlikte eklendi.

## Yapi
- Bolumler `src/lib/sections.mjs` icinde tanimlidir: teknoloji, otomobil, eglence. Oyun varsayilan bolumdur. Veritabani semasi degismedi; bolum, kategori adlariyla eslenir.
- `/bolum/<bolum>` arsivleri, ana menude Teknoloji ve Otomobil, bolume gore degisen alt menu, ana sayfa bolum bloklari ve tum ana menu sayfalarinda ortak one cikan haberler grid'i.
- Yeni bir kategori eklemek icin `/admin/kategoriler` icinde ayni adla olustur ve adini `sections.mjs` icindeki ilgili listeye ekle.

## Acik isler
- Sitede henuz olmayan kategoriler: Teknoloji Haberleri, Sosyal Medya, Giyilebilir Teknoloji, Akilli Ev, Otomobil Haberleri, Elektrikli Araclar. Admin panelinden acilmali. Otomobil Haberleri acilana kadar Otomobil bolumu bos kalir.
- Eglence bolumu icin ana menu ogesi yok.
- Mevcut icerik denetimi (22 Kasim 2026): kategorilendirme buyuk olcude tutarli. Acik hata: "General Mobile GM 26 One 5G tanitildi" Donanim yerine Mobil Teknoloji olmali. Yapay zeka donanimi haberleri Donanim'da kalabilir.

## Otomasyon
Bolum kurallari, kategori eslesmesi ve hacim sinirlari icin automation/SECTIONS.md. Kaynaklar `automation/sources.json` (v6) icinde `section` ile tutulur.
