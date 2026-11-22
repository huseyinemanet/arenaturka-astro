# Teknoloji ve otomobil genislemesi: uygulama plani

Durum: taslak plan. Henuz kod, veri veya kaynak degisikligi yapilmadi.

## Incelemede bulunan engeller

1. `automation/newsroom_draft.py` yeni haberde `game_id` ister (satir 142). Oyun disi haber kaydedilemez. Oyun alani yalniz `section=oyun` icin zorunlu olmali.
2. `automation/sources.json` (v5) yalnizca oyun kaynaklari icerir; kaynaklarda `section` alani yok. RESEARCH.md ve WRITING.md oyun odakli (puanlama, "oyun kategorisi", GTA 6 izleme).
3. Menu: `/haberler`, `/oyunlar`, `/incelemeler`, `/hileler`, `/platform/*` oyun agirlikli. Kategoriler `categories` + `category_order` tablolarinda, yonetim `/admin/kategoriler`. Alt kategori (ust-alt iliskisi) destegi dogrulanmadi; ilk is bunu kontrol etmek.
4. Kategori listesi canli veritabaninda; yerel `data/arena.sqlite` bu oturumda acilamadi. Mevcut kategori adlari admin panelinden dogrulanmali.

## Hedef bilgi mimarisi

| Bolum | Alt kategoriler |
|---|---|
| Oyun (mevcut) | Mevcut kategoriler, platformlar degismez |
| Teknoloji | Cep Telefonu, Donanim, Yazilim, Yapay Zeka, Sosyal Medya, Giyilebilir, Akilli Ev |
| Otomobil | Elektrikli Araclar, Otomobil Sektoru |
| Eglence | Sinema, Dizi |
| Rehber ve Urun | Rehberler, Urun incelemeleri (mevcut `/incelemeler` ile birlestirme karari gerekir) |

Kurallar: mevcut slug ve URL degismez; tasinan kategori icin 301. Metinlerde sapkali harf kullanilmaz (docs/WRITING_STYLE.md).

## Asamalar

### Asama 1: Altyapi (kod, sirali)
1. Kategori modelini incele: ust kategori destegi var mi. Yoksa yeni numarali migration ile `categories.parent_id` veya ayri `sections` tablosu (src/lib/migrations, SHA-256 kayitli, geriye uyumlu).
2. Admin kategoriler sayfasinda bolum secimi.
3. Ust menu: bolum listesi, alt kategoriler acilir menude. Ana sayfa bolum bloklari. Bolum arsiv sayfalari (baslik, aciklama).
4. Otomasyon: `game_id` yalniz oyun bolumunde zorunlu; `section` alani ekle; testleri guncelle (test_newsroom_draft.py).
5. `sources.json` v6: her kaynaga `section`, `category_slug`, `feed_url`, gunluk tavan. Oyun kaynaklari `section=oyun`.
6. Bolum basina ayri RESEARCH/WRITING belgeleri: ton, puanlama olcutu (oyun puanlamasi teknolojiye uygulanmaz), kopya haber tespiti.

### Asama 2: Icerik acilisi (veri)
1. Kategorileri ve bos bolum sayfalarini olustur (yayina acik ama menude gizli).
2. Teknoloji ve Otomobil kaynaklarini ekle, kategori basina 4-6, gunde 3-5 haber tavani.
3. 2-3 gun yalnizca taslak modunda calistir; kaliteyi gozden gecir.
4. Kalite uygunsa dogrudan yayina gec, menuyu ac. Sonra Eglence.

### Asama 3: Surekli
Haftalik trafik ve yayin dagilimi kontrolu; zayif kategori kaynaklari azaltilir.

## Onerilen ilk kaynak havuzu (dogrulanacak; RSS ve erisim sources.json kurallarina gore test edilir)
- Telefon/donanim/yazilim/YZ: The Verge, Engadget, Ars Technica, GSMArena, Tom's Hardware, Android Authority, TechCrunch (YZ), 9to5Mac/9to5Google. Turkce: Webrazzi, ShiftDelete, Donanimhaber.
- Otomobil/EV: Electrek, InsideEVs, Autoblog, Motor1, Car and Driver, Autocar. Turkce: Otomobil dergisi sitelerinden uygun olanlar.
- Sinema/dizi: Variety, Deadline, The Hollywood Reporter, IndieWire.
- Giyilebilir/akilli ev: The Verge, Wareable, The Smart Home Hub.
Telif: kaynak metni kopyalanmaz, ozgun Turkce haber yazilir, kaynak atfi yapilir.

## Acik kararlar
- Alt kategori icin migration mi, mevcut yapi mi yetiyor.
- `/incelemeler` ve `/hileler` konumu.
- Site adi/logo "oyun" cagrisimi yapiyorsa sonraki donemde alt baslik.
