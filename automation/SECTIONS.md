# Bolumler ve kategori kurallari

ArenaTurka dort bolumde yayin yapar: oyun, teknoloji, otomobil, eglence. Her kaynak `sources.json` icinde bir `section` tasir ve tarama adayi bu degeri `section` alani olarak getirir. Bolum ve kategori listesi `sources.json` icindeki `sections` ile `src/lib/sections.mjs` ayni olmalidir.

## Kurallar
- Haberin bolumu kaynagin bolumudur. Kaynak baska bolume ait bir haber verirse (ornek: Verge'de bir oyun haberi) haberi kendi konusuna gore ilgili bolume yaz ve DRAFT.json icine o bolumu `section` olarak ver.
- `section` DRAFT.json icinde `spec` seviyesindedir (`draft` icinde degil). Verilmezse `oyun` sayilir. Gecerli degerler: oyun, teknoloji, otomobil, eglence, rehber.
- `game_id` yalniz `oyun` bolumunde zorunludur. Diger bolumlerde oyun bagi kurma.
- Kategori, bolumun listesindeki mevcut bir kategoridir. Listede olup sitede henuz acilmamis kategori (Teknoloji Haberleri, Sosyal Medya, Giyilebilir Teknoloji, Akilli Ev, Otomobil Haberleri, Elektrikli Araclar) icin haberi bekletme. En yakin mevcut kategoriyi kullan, eksik kategoriyi raporda belirt, kendi basina kategori olusturma. Otomobil icin mevcut uygun kategori yoksa Otomobil Haberleri acilana kadar haberi yazma ve raporla.
- Telefon haberleri Mobil Teknoloji, yapay zeka urunleri Yapay Zeka, yapay zeka altyapisi donanimi Donanim, isletim sistemi ve uygulama surumleri Yazilim ve Isletim Sistemleri, guvenlik acigi ve saldirilar Siber Guvenlik, platform ve sosyal medya olaylari Internet Kulturu kategorisine girer.
- Dizi ve film: duyuru ve sektor haberi Dizi ve Film Haberleri, yeni cikan yapimlar icin oneri Dizi ve Film Onerileri, inceleme Dizi ve Film Incelemeleri.

## Hacim
Bolum basina gunluk haber tavani `sources.json` icindeki `daily_limit` alanindadir (oyun icin tavan yok). Tavana ulasan bolumde yeni haber yazma, adaylari bekleyen olarak birak. Kaynak adaylari kaynak bazinda sirayla secildigi icin yeni bolumler oyun adaylarini bastirmaz, ama koşu basina sinir (RUNBOOK) degismez.

## Puanlama
RESEARCH.md'deki bes olcut bolum disinda da gecerlidir. "Oyuncuya etkisi" teknoloji, otomobil ve eglencede "okura etkisi" olarak okunur. Fiyat, Turkiye'de erisim, guvenlik ve gundelik kullanima etki puani yukseltir. Basin bulteninin yeniden yazimi, fiyatsiz ve tarihsiz urun tanitimi ve tekrar eden haber puanlanmaz. Aynı kaynak metni kopyalanmaz, ozgun Turkce haber yazilir ve kaynak atfedilir.

## Tekrar kontrolu
Teknoloji ve otomobil kaynaklari ayni basin bultenini yayimlar. Yazmadan once sitede ayni urun, model veya olay icin arama yap (CMS.md tekrar korumasi bolumlere de uygulanir). Ayni olay icin ikinci haber yalniz somut yeni bilgi varsa yazilir.
