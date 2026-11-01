# Haber bazında dayanıklı çalışma

Zamanlama ve koşu sınırları için tek kaynak [RUNBOOK.md](RUNBOOK.md). Bu belge yalnız checkpoint/engellenmiş iş/karantina uzlaştırması gerektiğinde yüklenir. Erken tetiklemede bekleme yoktur.

## Kalıcı haber aşamaları

Her haberin event_key/yazar/CMS kimliği değişmez. Her somut aşama bitince `checkpoint --token TOKEN --event /absolute/checkpoint.json` kullan. Girdi:

```json
{"event_key":"game:actual-development:date","stage":"media","artifact":"/absolute/.editorial/runs/SLOT/media-manifest.json","reason":"Gerçek görsel okundu, mevcut medya kimliği ve hash doğrulandı"}
```

Sıra: `research`, `media`, `prepared`, `reviewed`, `saved`, `preview`, `anonymous`. İlgili dosya gerçekten var olmalı; araç yolunu ve SHA-256 değerini tutar. `prepared` son metin ve bütün metaveriyi, `reviewed` bu metne bağlı gerçek editoryal okumayı gösteren dosyadır. Otomatik toplu onay yok. `saved`, belirsiz save_intent gerçek CMS'de uzlaştırılıp record ile çözüldükten sonra kullanılabilir. `draft` makbuzundan sonra olay terminaldir; checkpoint gerekmiyor.

Plan önceki dosyaları hash ile kontrol eder ve ilk eksik/değişmiş aşamayı döndürür. Önceki aşama dosyası değişmişse sonraki onayları kullanma. İçerik değişince tam son metni yeniden oku. Geçerli medya manifestindeki media_id/hash yeniden kullanılır; aynı dosyayı veya haberi yeniden oluşturma. Eski kayıtta aşama yoksa kimliği koruyarak saklı dosyaları gerçekten incele; yalnız kanıtlanan aşamaları checkpoint'e taşı. Oturum, çerez, CSRF veya sürüm tokenini checkpoint'e koyma.

Kaydetmeden önce her zamanki `record` ile save_intent zorunlu. Sonuç belirsizse planın `reconcile` listesine gider: gerçek CMS'de başlık/slug/event/kimlik ile arayıp gövde ve durumunu oku. Yeni haber oluşturma, yazar değiştirme, 409 aşma. O haber uzlaştırılamazsa intenti koru ve bağımsız diğer haberleri işle. Belirsiz intent varken complete reddedilir; diğer haberlerin ilerlemesini koruyarak fail ile kapat. Taslak/yayın mevcut kayıtlar planın terminal listesine alınır ve yeniden üretilmez. Yayımlanmış haberlerde otomatik değişiklik yok. Yeni `publish_intent`/`published` makbuzlarını araç artık reddeder; eski tarihsel kayıtlar korunur.

## Kaynak engelini ayırma

Kalıcı `record` içine `blocker` ekle: `policy_blocked`, `full_text_required`, `human_action`, `transient`; çözüldüğünü gerçekten doğrulayınca null. Teknik/geçici engelde saat dilimli `retry_after` kullan. Kaynak ya da insan onayı bekleyen olay yerine bağımsız başka habere geç. Kullanıcı onayı, eksik asıl kaynak veya kaynak erişim politikasının yerine geçmez.

`source --token TOKEN --event /absolute/source.json` ile kaynak sonucunu ayrı tut:

```json
{"source":"GameSpot","status":"transient","reason":"Canlı liste zaman aşımı; tek tekrar da başarısız","artifact":"/absolute/.editorial/runs/SLOT/source-access.json"}
```

Durumlar `ok`, `transient`, `policy_blocked`, `full_text_required`. Bir geçici hata için en fazla bir izinli tekrar; sonra bir saat soğuma ve diğer kaynağa geç. Kaynak düzeyindeki `full_text_required` da bir saat soğuma alır; yalnız `policy_blocked` keşfi kalıcı durdurur. Policy engelinde başka araç/domain/ayna veya aynı özel röportajın kopyasıyla aşma yok. Policy statüsünü kaldırmak için gerçek değişikliği gösteren özel `policy_change_evidence` dosyası gerekir; zaman geçmesi tek başına izin değildir. sources.json içindeki mevcut policy engellerini ilk koşudan itibaren uygula.

Başarılı kaynak için `window_covered:true`, saat dilimli `covered_through` ve gerçek okuma kanıtı gerekir. Yalnız o kaynağın başarılı zaman sınırı ilerler; hata diğer kaynakların ilerlemesini silmez. Kaynak aralıklarını ayrı ayrı örtüşmeli sürdür. Özet/RSS/kart/200 yanıtını asıl makale gövdesi yerine kabul etme. Abonelikli bölüm okunmadıysa bunu açıkça belirt.

## Tarayıcı karantinası ve devam

İlk envanterde kapatılamayan kayıtlı sahipli bir sekme varsa, kapanmış gibi gösterme. Aynı engelli handle'a tekrar tekrar erişme. URL'ye yeniden gitmeden envanterdeki kimliği, eski sahiplik dosyasını ve gerçek kapatma hatasını karantina olarak kaydet. Kaynak politikası engeli CMS için ayrı güvenli çalışma sekmesi kullanmayı yasaklamaz.

`resources --token TOKEN --event /absolute/resources.json` mevcut tam envanteri değerlendirir:

```json
{"artifact":"/absolute/.editorial/runs/SLOT/inventory.json","browser_available":true,"pages":[{"browser_id":"2","tab_id":"3","owned":true,"quarantined":true,"ownership_evidence":"/absolute/.editorial/runs/OLD/browser_resources.json","close_failure_evidence":"/absolute/.editorial/runs/OLD/close-error.json"}]}
```

Kullanıcı sekmelerini owned=false kaydet; görev için kullanılıyorsa automation_used=true. Kayıtlı karantina sayfaları da üç sayfalık limite dahildir. Araç `remaining_capacity` ve `can_open_one_work_tab` döndürür. Mevcut kullanılabilir çalışma sekmesini tercih et; kapasite varsa en fazla bir tane aç. Karantina var diye otomatik bütün işi durdurma. Kapasite doluysa yeni sekme açma; tarayıcıya bağlı işi beklet, izinli tarayıcı dışı araştırma/yerel hazırlığı sürdür. Browser bütünüyle erişilemiyorsa, oturum yoksa veya bellek baskısı sürüyorsa CMS yazımını durdur ve somut müdahaleyi bildir. Kullanıcı sekmesini kapatma veya süreç öldürerek çözme yok.

Her çıkışta erişilebilir kendi geçici sekmelerini kapat ve son envanteri kaydet. Kapatılamayanların kimliği, sebebi ve kapasite etkisini raporla; bunları yok sayma. Süreç aracı yoksa süreç temizliği doğrulandı deme.

## Bitiş ve rapor

Bir kaynağın erişilememesi diğer haberleri kaydetmeyi durdurmaz. Buna rağmen eksik kaynak kapsamını tam tarama sayma: kalan bütün işler checkpoint/blocker ile kaydedildikten sonra kapsam eksikse fail, tamamlanan kapsam ve kararlarla complete. Koşu limiti yüzünden sonraki tetiklemeye kalan işler fail gerekçesi değildir. Rapor yeni taslak, kaynak açığı, teknik kesinti, gerçek kullanıcı müdahalesi ve tamamlanmış alt işleri ayrı gösterir. Fail, kaydedilmiş taslakların kaybolduğu anlamına gelmez. GitHub teslim hatası sadece aynı raporun yeniden teslimidir; haber üretimini tekrarlatmaz.

Asıl engeller değişmedikçe onları her saat sıfırdan araştırma. Yeni günlük başlangıç ve önemli kesinti hemen bildirilir; değişmeyen editoryal bekleyenler rutin bildirim üretmez. Tüm kayıtlar mevcut atomik state.json kilidindedir; dosyayı sıfırlama, eski makbuzları silme.
