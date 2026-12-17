# ArenaTurka

**ArenaTurka; oyun, teknoloji ve otomobil içeriklerini, oyun keşfini ve topluluk özelliklerini bir araya getiren Türkçe bir yayın platformudur.** Bu depo, [arenaturka.com](https://arenaturka.com) sitesinin ve siteyi yöneten içerik yönetim panelinin kaynak kodlarını içerir.

Haber hazırlama, görsel yönetimi, oyun kataloğu, üyelik ve yayın takibi aynı uygulama içinde yürütülür. Proje, ArenaTurka'nın ihtiyaçlarına göre geliştirilmiş bir Astro uygulamasıdır; çalışmak için WordPress kurulumu gerektirmez.

[Canlı site](https://arenaturka.com) · [Yerel önizleme](docs/LOCAL_PREVIEW.md) · [Yayın süreci](docs/GITHUB_DEPLOYMENTS.md) · [İşletim rehberi](OPERATIONS.md)

## Bu projede neler var?

### Haberler ve içerikler

- Oyun, teknoloji ve otomobil gibi farklı konularda kategorilere ayrılmış içerikler.
- Haber ve sayfa düzenleme, taslak hazırlama, yayınlama ve içerik geçmişi.
- Etiketler, ilgili içerikler ve oyunlarla ilişkilendirilmiş haberler.
- Site içi arama, arşiv, RSS ve arama motorları için site haritaları.
- Görsel albümleri, görsel açıklamaları ve ortak medya kütüphanesi.

### Oyun keşfi

- Oyunlara ait bilgiler, görseller ve ilgili haberleri bir araya getiren oyun profilleri.
- Oyun kataloğu ve oyun arama araçları.
- **Ne Oynasam?** ile platform, tür ve diğer tercihlere göre oyun önerileri.
- Oyun çıkış takvimi, platformlara göre tarihler ve oyun takip seçenekleri.
- Üyeler için kişisel takvim tercihleri ve takvim aboneliği.

Oyun önerileri, katalogdaki bilgiler ve belirli seçim kurallarıyla hazırlanır. Takvim görünürlüğü, veri taraması ve e-posta bildirimleri ayrı ayrı yönetilir; ilgili ayarlar ve bağlantılar etkinleştirildiğinde kullanılır.

### Üyelik ve etkileşim

- E-posta veya yapılandırılmış Google bağlantısı üzerinden üyelik ve giriş.
- Profil, parola ve hesap tercihlerini yönetme.
- Yorumlar, yorum moderasyonu, beğeniler ve anketler.
- Hesap değişiklikleri için doğrulama ve onay akışları.
- Ziyaretçilerin site ekibine ulaşabilmesi için iletişim formu.

### Yönetim ve iş birlikleri

- İçerik, medya, oyun, üye ve yorum yönetimi.
- Site sağlığı, arka plan işleri ve e-posta gönderim durumlarını takip etme.
- Yapılandırılmış bağlantılar üzerinden ziyaret ve arama performansını inceleme.
- İş birliği başvuruları, teklifler ve sponsorlu içerik süreçleri.

İş birliği ve ödeme özellikleri gerekli hesaplar ve yönetici ayarları tamamlandıktan sonra açılır. Kaynak kodun bulunması, bu hizmetlerin kendiliğinden etkin olduğu anlamına gelmez.

## İçerik nasıl hazırlanır?

Temel akış, içeriğin taslak olarak hazırlanması, görseller ve ilgili oyunlarla tamamlanması, kontrol edilmesi ve yetkili kişi tarafından yayınlanmasıdır. İçerik geçmişi sayesinde önceki sürümler incelenebilir. Aynı kaydı birden fazla kişi düzenlediğinde, eski bir ekranın daha yeni değişiklikleri ezmesini önleyen kontroller bulunur.

Depodaki `automation/` bölümü, kaynak takibi ve haber hazırlama süreçlerine yardımcı olan editoryal araçları içerir. Bu araçların çalışma kapsamı, taslak veya yayın davranışı ve kalite kontrolleri kendi ayarlarıyla belirlenir. Ayrıntılar için [editoryal otomasyon rehberine](automation/OVERVIEW.md) bakabilirsiniz.

## Kim, ne yapabilir?

| Rol | Genel kullanım |
| --- | --- |
| Üye | Hesabını ve kişisel tercihlerini yönetir; açık olan topluluk özelliklerini kullanır. |
| Yazar | Kendi taslaklarını hazırlar, düzenler ve incelemeye gönderir. |
| Editör | İçerikleri, medyayı ve yorumları yönetir; yayın sürecini yürütür. |
| Yönetici | Üye yetkileri, teknik ayarlar ve bağlantılar dahil yönetim işlerini yürütür. |

Grup veya rütbe adı tek başına yönetim yetkisi vermez. İçerik silme, çöpe taşıma ve arşivleme gibi bazı işlemler yalnızca kurucu hesaba ayrılmıştır. Ayrıntılı sınırlar [işletim rehberinde](OPERATIONS.md) açıklanır.

## Kullanılan temel yapı

| Bileşen | Ne için kullanılıyor? |
| --- | --- |
| Astro | Site sayfaları ve uygulamanın ana yapısı. |
| React | Etkileşimli arayüz bileşenleri. |
| Tailwind CSS | Görünüm, düzen ve ortak arayüz stilleri. |
| Node.js | Uygulamayı ve arka plan işlemlerini çalıştırma. |
| SQLite | İçerikleri, üyeleri ve uygulama kayıtlarını saklama. |
| Docker ve Nginx | Canlı uygulamayı çalıştırma ve internet trafiğini karşılama. |
| GitHub Actions | Değişiklikleri otomatik kontrol etme ve kontrollü yayın süreci. |

E-posta gönderimi ve uzun süren işler arka planda yürütülür. Böylece bu işlemler sayfa isteklerinden ayrı takip edilebilir. Kesin bağımlılık sürümleri için [package.json](package.json) ve [package-lock.json](package-lock.json) esas alınır.

## Yerel ortamda çalışmak

Bu depo, hazır örnek verilerle tek komutta kurulabilen genel amaçlı bir CMS paketi değildir. Çalışma kapsamına göre depo erişimi, uygun Node.js sürümü, yerel veri ve ilgili hizmetlerin özel ayarları gerekir. Node.js sürümünü [Dockerfile](Dockerfile) ve [GitHub iş akışı](.github/workflows/release.yml) ile uyumlu tutun. İkon paketleri için gerekli Nucleo lisans erişimi de hazırlanmalıdır.

Depoya erişimi olan geliştiriciler kaynak kodu şöyle alabilir:

```bash
git clone https://github.com/huseyinemanet/arenaturka-astro.git
cd arenaturka-astro
npm ci
```

**Mevcut ArenaTurka geliştirme ortamında**, gerekli sunucu erişimi hazırsa güncel içerikle önizleme için:

```bash
npm run dev:sync
```

Bu komut canlıdan tek yönlü bir veritabanı ve medya kopyası alır, doğrular ve yerel önizlemeyi `http://127.0.0.1:4345` adresinde başlatır. Yerelde yapılan içerik değişiklikleri canlıya gönderilmez. Canlı hizmetlerin gizli bağlantı bilgileri taşınmaz ve e-posta gönderimi kapalı tutulur.

Mevcut yerel kopyayla yeniden başlatmak için:

```bash
npm run dev:local
```

Yeni eşitleme, mevcut yerel çalışmayı önceki kopyaya taşır. Önceki kopyada saklamak istediğiniz taslaklar varsa bir sonraki eşitlemeden önce alın. İlk kurulum, erişim koşulları ve veri davranışı için [yerel önizleme rehberini](docs/LOCAL_PREVIEW.md) okuyun.

## Kontrol ve GitHub'a gönderme

Değişiklik yapmadan önce [AGENTS.md](AGENTS.md) dosyasını okuyun, GitHub'daki güncel değişiklikleri alın ve mevcut yerel çalışmaları koruyun. Değişiklikleri inceleyerek commit edin; özel ayarları veya canlı verileri commit kapsamına almayın.

Uygulama değişikliklerinin yayın öncesi temel kontrolleri:

```bash
npm run verify:release
python3 -m unittest discover -s deploy -p 'test_*.py'
```

İlk komut uygulama testlerini, tür kontrolünü ve üretim derlemesini çalıştırır. İkinci komut yayınlama ve kurtarma araçlarını kontrol eder. Bu kontroller için geliştirme bağımlılıkları ve gerekli lisans erişimi hazır olmalıdır.

GitHub, `main` dalına gönderilen değişikliklerde ve pull request'lerde otomatik kontrolleri çalıştırır. **GitHub'a kod göndermek canlı siteyi otomatik olarak güncellemez.**

## Canlıya yayınlama

Canlı yayın, [ArenaTurka CI and Release](https://github.com/huseyinemanet/arenaturka-astro/actions/workflows/release.yml) iş akışından `main` dalı ve `publish` seçeneğiyle ayrıca başlatılır. Sunucu, gerekli kontrollerin geçtiğini doğrular ve resmi yayınlama aracı olan `deploy/release.py` üzerinden yeni sürümü hazırlar.

Yayın sırasında uygulamanın çalışması, veri uyumluluğu ve temel site davranışları kontrol edilir. Mevcut veriler ile doğrulanmış önceki uygulama sürümü korunur. Bir sorun yaşandığında uygulama sürümünü geri almak, veritabanını eski bir tarihe döndürmekten ayrı ele alınır.

Yayın veya sunucu işlemleri yapmadan önce [GitHub yayın rehberini](docs/GITHUB_DEPLOYMENTS.md) ve [OPERATIONS.md](OPERATIONS.md) dosyasını okuyun. Ayrıntılı adımlar ve zorunlu kontroller bu belgelerde tutulur.

## Klasörler

| Yol | İçerik |
| --- | --- |
| `src/` | Site sayfaları, yönetim paneli, bileşenler ve uygulama işlevleri. |
| `public/` | Doğrudan sunulan statik dosyalar. |
| `scripts/` | Geliştirme, doğrulama, veri aktarımı ve bakım araçları. |
| `automation/` | Editoryal otomasyon ve kullanım rehberleri. |
| `deploy/` | Kontrollü yayın, sunucu işletimi ve kurtarma araçları. |
| `docs/` | Özelliklerin ve çalışma süreçlerinin ayrıntılı açıklamaları. |
| `.github/` | GitHub otomatik kontrol ve yayın iş akışları. |

Çalışma ortamında oluşan veritabanları, yüklenen dosyalar ve özel yapılandırmalar kaynak koddan ayrı tutulur.

## Veriler ve yedekler

GitHub kaynak kodun ana deposudur; canlı içeriklerin ve özel yapılandırmaların tam yedeği değildir. Veritabanları, kullanıcı verileri, hizmet anahtarları, özel ortam dosyaları ve kurtarma anahtarları Git'e eklenmez.

Kurtarma düzeninde şifreli Google Drive yedekleri ve bağımsız Mac yedekleri kullanılır. Yeni bir yedek doğrulanmadan önceki kurtarma kopyaları silinmez. Geri yükleme önce ayrı bir ortamda doğrulanır. Uygulama sürümünün geri alınması ve verilerin geri yüklenmesi farklı işlemlerdir.

Ayrıntılar: [yedekleme ve kurtarma rehberi](docs/ARENA_YEDEK_KURTARMA.md) · [Google Drive yedekleri](docs/DRIVE_BACKUPS.md).

## Daha fazla bilgi

| Konu | Rehber |
| --- | --- |
| Geliştirme kuralları | [AGENTS.md](AGENTS.md) |
| Sunucu ve canlı işletim | [OPERATIONS.md](OPERATIONS.md) |
| Yerel içerik önizlemesi | [LOCAL_PREVIEW.md](docs/LOCAL_PREVIEW.md) |
| GitHub ve canlı yayın | [GITHUB_DEPLOYMENTS.md](docs/GITHUB_DEPLOYMENTS.md) |
| Editoryal otomasyon | [OVERVIEW.md](automation/OVERVIEW.md) |
| Yazım kuralları | [WRITING_STYLE.md](docs/WRITING_STYLE.md) |
| İçerik geçmişi | [CONTENT_HISTORY.md](docs/CONTENT_HISTORY.md) |
| Medya albümleri | [MEDIA_ALBUMS.md](docs/MEDIA_ALBUMS.md) |
| Oyun önerileri | [GAME_ADVISOR.md](docs/GAME_ADVISOR.md) |
| Oyun çıkış takvimi | [RELEASE_CALENDAR.md](docs/RELEASE_CALENDAR.md) |
| İş birlikleri | [PARTNERSHIPS.md](docs/PARTNERSHIPS.md) |
| Yedekleme ve kurtarma | [ARENA_YEDEK_KURTARMA.md](docs/ARENA_YEDEK_KURTARMA.md) |

Bu README projeye genel bir giriş sunar. Belirli bir özelliği değiştirirken ilgili rehberi, canlı işlemlerde ise güncel işletim ve yayın kurallarını esas alın.
