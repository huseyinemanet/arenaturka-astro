# ArenaTurka yedekleme ve agent kurtarma talimatı

Hazırlanma: 3 Kasım 2026. Bu belge sır içermez. Güncel teknik sözleşme:
[DRIVE_BACKUPS.md](DRIVE_BACKUPS.md). İşlem öncesinde [AGENTS.md](../AGENTS.md)
ve [OPERATIONS.md](../OPERATIONS.md) okunmalıdır. Eski ölçümler güncel durum
kanıtı değildir; çalışan kod, servisler ve yedek listesi yeniden kontrol edilir.

## Kullanıcı için kısa açıklama

- Her gün Türkiye saatiyle **03:00** sunucudan doğrudan şifreli Drive yedeği
  alınır. Mac'in açık olması gerekmez.
- Son **7 farklı başarılı gün** saklanır. Yeni yedek tamamen geri indirilip
  doğrulanmadan eski başarılı sürümler silinmez. Başarısız günler geçmişi
  azaltmaz; pazartesi toplu sıfırlama yapılmaz.
- Dosyalar, SQLite veritabanı, görseller, kalıcı uygulama verileri, kaynak/Git
  geçmişi, özel ortam ayarları ve yeniden kurulum bilgileri bulunur. Bu bir disk
  imajı değildir. Docker imajlarının kimlikleri kaydedilir; imaj dosyaları değil.
- Pazar 06:00'da tam depo kontrolü; Mac'te ayda bir izole geri yükleme testi
  yapılır. Mac kapalıysa test uygun açılışta telafi edilir.
- Hata ve 30 saati aşan yedek gecikmesi Brevo üzerinden `hsynemanet@gmail.com`
  adresine bildirilir; düzelince bir toparlanma bildirimi gönderilir. Tamamen
  kapalı sunucu kendi bildirimini gönderemez. SMTP kabulü teslim garantisi değildir.
- İlk kabul testinde işlem yaklaşık 4 dakika, en yüksek yaklaşık 1,4 GB RAM,
  depo ise 436.398.208 bayt kullandı. 4 GB RAM'li sunucu test sırasında sağlıklıydı.
  Bunlar 3 Kasım 2026 ölçümleridir. Gelecekte süre/alan/yük veriye göre değişir.
  İşlem düşük önceliklidir ve hazırlık için boş RAM kontrolü yapar; sıfır etki
  garantisi yoktur. Aynı veri tekrar saklanmaz; yedi gün, yedi tam kopya alanı
  demek değildir. Kullanıcının bildirdiği 2 TB kotada 345 GB kullanım da tarihseldir.

## Depo ve kurtarma anahtarı

- Google hesabı: `hsynemanet@gmail.com`.
- [ArenaTurka Backups klasörünü aç](https://drive.google.com/drive/folders/1BX5-VkFTskljxuKT4LK0IB7Euzv9Beey).
- Bu klasörün `restic` alt dizini şifreli depodur. Dosyaları elle silme,
  yeniden adlandırma veya birleştirme; Drive'ın genel çöp kutusunu boşaltma.
- Depo kimliği: `338be74bf32b747444b7b6971f043410cb55d2b95d386d69e82f4c7dcb298340`.
- Apple Parolalar'daki **ArenaTurka Yedek Kurtarma** kaydının Parola alanı
  kurtarma anahtarıdır. Google/site parolası değildir. iPhone'da kayıt ve
  parolanın açıldığı 3 Kasım 2026'da kullanıcı tarafından doğrulandı.
- Mac otomasyonu ayrıca Anahtar Zinciri'nde `arenaturka-drive-restic` servisini,
  `hsynemanet@gmail.com` hesabını kullanır. Sunucudaki korumalı dosya:
  `/root/.config/arenaturka-drive-backup/password`.
- Anahtarı sohbete, Markdown'a, Git'e, shell argümanına/loga veya ekran
  görüntüsüne koyma. Güvenli parola girdisi ya da 0600 izinli geçici dosya kullan;
  işlem sonunda bu geçici dosyayı kaldır. UI parola alanlarını gözlemlerken
  çıktıyı bastır ve hassas değerleri araç sonucundan önce maskele.
- Parolalar kaydı özel kalmalı. Kullanıcıdan parola veya doğrulama kodunu
  sohbete göndermesini isteme; gereken Apple/Google girişini kullanıcı cihazda yapar.

## Agent'a verilebilecek istek

> ArenaTurka için docs/ARENA_YEDEK_KURTARMA.md, docs/DRIVE_BACKUPS.md,
> AGENTS.md ve OPERATIONS.md dosyalarını oku. Sorunu incele; uygun doğrulanmış
> yedeği önce izole alana geri yükleyip kontrol et. Canlı veriyi koru, anahtarı
> sohbete veya loglara yazma. Veri kaybı kapsamını açıkla ve verilen yetki
> dahilinde kontrollü kurtarma yap.

Bu belge tek başına canlı veriyi değiştirme emri değildir. Kullanıcının o
günkü isteğini uygula. Hangi günün/verinin kurtarılacağı belirsizse önce
inceleme ve izole doğrulamayı yap; canlı üzerine yazmadan önce kapsamı netleştir.
Kullanıcının açıkça verdiği yetkiyi gereksiz yere tekrar isteme.

## 1. Durumu incele, çalışan veriyi koru

1. Sorun tek dosya kaybı mı, uygulama sürümü mü, veritabanı mı, yoksa tüm
   sunucu kaybı mı belirle. Uygulama imajı geri alma ile veritabanı geri alma
   aynı işlem değildir. Sağlam güncel veritabanını gereksiz yere eskiye döndürme.
2. Git origin `https://github.com/huseyinemanet/arenaturka-astro.git`; Mac çalışma dizini
   `/Users/huseyinemanet/Documents/ChatGPT/arenaturka-wordpress/astro-cms`;
   sunucu çalışma dizini `/opt/arenaturka-astro`. Fetch et; eşzamanlı commit ve
   çalışma değişikliklerini koru. Canlı checkout yalnızca temizken fast-forward edilir.
3. SSH erişimi varsa aşağıdaki salt okunur kontrollerle başla. Çıktılardan sır
   içerebilen özel ortam dosyalarını, Docker inspect ortamını veya rclone config'i
   sohbete dökme.

```sh
ssh arenaturka 'sudo -n systemctl list-timers --all "arenaturka-drive*"'
ssh arenaturka 'sudo -n cat /var/lib/arenaturka-drive-backup/last-success.json'
ssh arenaturka 'sudo -n cat /var/lib/arenaturka-drive-backup/last-check.json'
ssh arenaturka 'sudo -n cat /var/lib/arenaturka-drive-backup/last-drill.json'
```

4. Hayatta kalan veriyi, özel ayarları ve mevcut/önceki doğrulanmış imajları
   koru. Hasarlı son durumu bile inceleme/kısmi veri kurtarma için ayrı korumak
   gerekebilir. Mevcut iki Mac kurtarma arşivini veya bağımsız eski GitHub
   kurtarma arşivini silme. Sunucuda kalıcı büyük arşiv biriktirme.

## 2. Mac ve sunucu yoksa da depoya eriş

Mevcut rclone OAuth ayarları varsa korumalı yapılandırmadan kullan. Yoksa
kullanıcı Google hesabına yeni cihazda giriş yapabilir: Drive klasöründeki
`restic` dizinini **bütün alt dizinleriyle** indir. İndirme ZIP parçalarına
bölünürse yapı kaybı/çakışma olmadan yeniden birleştir; Restic kontrolü geçmeden
tam indirme sayma. Alternatif olarak yetkili bir Drive istemcisi kullan.

Yeni bir `drive.file` OAuth istemcisinin eski istemcinin oluşturduğu klasöre
kendiliğinden erişebileceğini varsayma. Eski istemciyle yeniden yetkilendirme
veya kullanıcının Drive üzerinden tam indirmesi ayrı yollardır. Eski Mac'in
OAuth dosyası, indirilmiş yerel depoyu açmak için zorunlu değildir; doğru anahtar
ve eksiksiz şifreli depo gerekir. **Mevcut depoda `restic init` çalıştırma.**

## 3. Yedeği seç ve boş alana geri yükle

Aşağıdaki yer tutucular agent tarafından doğrulanmış gerçek yollar ve tam
snapshot kimliğiyle değiştirilmelidir. Komutlar indirilmiş yerel depo içindir;
korumalı rclone yapılandırmasıyla aynı Restic işlemleri uzaktan da yapılabilir.
Parola belirtilmediğinde Restic'in etkileşimli parola istemini kullan; anahtarı
komut satırına yazma. Otomasyonda korumalı `RESTIC_PASSWORD_FILE` kullan.

```sh
restic -r /SECURE/restic cat config
restic -r /SECURE/restic snapshots --host arenaturka --tag arenaturka-recovery-v1 --json
restic -r /SECURE/restic check --read-data
restic -r /SECURE/restic restore FULL_VERIFIED_SNAPSHOT_ID --target /EMPTY_ISOLATED_RESTORE
python3 deploy/drive-backup.py verify --target /EMPTY_ISOLATED_RESTORE/recovery
```

- `cat config` sonucundaki depo ID'sini yukarıdaki sabit kimlikle karşılaştır.
- Snapshot listesinde hem `arenaturka-recovery-v1` hem `verified` etiketlerini
  ve `arenaturka` hostunu doğrula. `pending` denemeyi başarılı yedek sayma.
  Sorundan önceki tarihi **Europe/Istanbul** saatine çevirerek kullanıcıya açıkla.
- `FULL_VERIFIED_SNAPSHOT_ID` gerçek tam kimliktir; körlemesine `latest` kullanma.
- İzole alan yeterli kapasiteli, özel erişimli olmalı; aktif uygulama dizini
  hedef olamaz. Canlı sunucuda kullanılıyorsa RAM-only hazırlık kuralını koru;
  RAM yetmezse ayrı kurtarma makinesi kullan.
- Doğrulayıcıyı güvenilir Git kaynağından kullan. Mac'te otomatik drill ayrıca
  `scripts/drive-restore-drill.py --force` ile denenebilir; bu komut en yeni
  doğrulanmış sürümü test eder, seçilmiş tarih yerine geçmez.
- Manifest/hash'ler, SQLite integrity ve foreign key sonuçları, medya dosyaları,
  sayımlar, private env dosyaları ve Git bundle kontrol edilmelidir. Kurtarılan
  kodu çalıştırmadan önce incele. Bozuk/eksik veri varsa canlıya geçme; sağlam
  başka sürümü dene ve kapsamı bildir. Depoyu onarmak için körlemesine prune,
  forget veya zorla unlock uygulama.

## 4. Kısmi veya tam kurtarma

**Tek dosya:** İzole kopyada doğrula, mevcut hedefi koru, izinleri ve uygulama
referanslarını kontrol ederek yalnızca gereken dosyayı yerleştir. Bir medya
dosyası için tüm veritabanını geri alma. İçerik kaybında uygulamanın sürüm
geçmişinden kurtarma olanağını da değerlendir.

**Veritabanı:** Seçilen tarihten sonraki üyeler, yorumlar, içerik ve diğer
işlemler kaybolabilir. Kapsamı açıkça belirt. Güncel veriyi ayrı koru; kontrollü
bakım sırasında tüm yazan süreçleri durdur. Standalone yedek SQLite dosyasını
eski canlı WAL/SHM ile karıştırma; sahiplik/izinleri düzelt ve açılış testlerini yap.

**Tam sunucu:** `DRIVE_BACKUPS.md` içindeki temiz Ubuntu kurtarma sırasını uygula:

1. Ubuntu, SSH, Python, Git, Docker/Compose, Nginx, Restic/Rclone kur.
2. `recovery/host` içinden yapılandırmaları inceleyerek seç. Yeni sunucunun
   ağ, fstab, SSH host anahtarı ve makine kimliğinin üzerine körlemesine yazma.
3. `source.bundle` içinden bare origin ve temiz checkout kur. Kaynak commitini
   envanterle karşılaştır; korunmuş kaynak farklarını Git ile uzlaştır.
   Kopyalanmış kaynak görüntüsünden doğrudan yayın yapma.
4. `app/data`, özel env ve gerekli yapılandırmaları yerleştir. Manifestteki
   orijinal UID/GID ve modları bilinçli uygula; RAM hazırlığındaki root sahipliğini
   uygulama kullanıcısı için doğru varsayma. `MEMBER_MAIL_QUEUE_KEY` korunmalı.
5. Gerçek dış ağ/e-posta/iş üretimini izole et. Yalnızca env bayrağına güvenme;
   doğrulanmış ağ izolasyonu ve kontrollü süreç başlangıcı kullan. Eski kuyrukların
   yeniden işlenmesini incele; test e-postasını üretim alıcılarına gönderme.
6. Bağımsız kaynak derlemesi ve zorunlu kontrollerle
   `python3 /opt/arenaturka-astro/deploy/release.py` üzerinden yayınla. Eski imajı
   yeni imajın FROM tabanı yapma; hiçbir yayın kapısını atlama. Temiz sunucuda
   önceki imaj/çalışan container gibi release önkoşulları yoksa mevcut scripti
   inceleyip gereken bootstrap düzenlemesini Git ve testlerle hazırla; tam sunucu
   kurulumunun tek komutla sınandığını iddia etme. İlk kabul testi izole Mac
   geri yükleme/uygulama açılışıydı, sıfır sunucu kurulumu değildi.
7. HTTPS, girişler, görseller, kayıt sayıları ve web/worker sağlığı doğrulanınca
   trafiği aç. Gerekiyorsa DNS'i yeni IP'ye geçir; önceki hedefi ve geri dönüş
   yolunu kaydet. Dış işlerin devamını kontrollü aç.

## 5. Kabul, tekrar yedekleme ve temizlik

- Seçilen tarih/kimlik, hangi verilerin geri geldiği ve hangi sonraki verilerin
  kaybolabileceği kullanıcıya açıklanır. “İndirildi”, “doğrulandı” ve “canlıya
  alındı” durumları ayrı raporlanır.
- Manifest/SQLite/medya doğrulaması ve izole uygulama testi geçmeden başarılı
  kurtarma denmez. Canlıya geçiş sonrası gerçek sağlık kontrolleri ayrıca gerekir.
- Yeni sunucuda zamanlayıcıları ancak yeni başarılı yedek ve bağımsız geri
  yükleme testi geçince etkinleştir. `SERVER_BACKUPS=off` korunur. Aynı gün
  rutin backup yeni sürüm oluşturmayabilir; gerekiyorsa ayrı kurtarma kopyası
  planla, üretim saklama mantığını test için değiştirme.
- Sadece bu işe ait geçici veri, parola dosyası, bağımlılık ve build kopyalarını
  başarılı doğrulamadan sonra temizle. Sır içermeyen kısa doğrulama kaydı tut.
  Başarısız denemede tek sağlam kopyayı veya mevcut kurtarma geçmişini silme.
- Bu belge üretim checkout'una ulaştıktan sonraki başarılı yedeklerde
  `recovery/app/docs/ARENA_YEDEK_KURTARMA.md` olarak bulunur. Önceki yedeklerde
  yeni belgenin var olduğunu varsayma. Apple Parolalar notları ayrı erişim yoludur.
