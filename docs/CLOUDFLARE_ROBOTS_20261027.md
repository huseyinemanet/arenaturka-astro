# Cloudflare robots.txt ek incelemesi

27 Ekim 2026. Sonuç: normal public erişimde origin kuralları kaybolmuyor. Önceki rapordaki genel uyuşmazlık teşhisi daraltıldı ve denetim aracı düzeltildi. Cloudflare/WAF/AI bot politikası değiştirilmedi; uygulama production'a deploy edilmedi.

## Kanıt

[Makine tarafından okunabilir kayıt](verification/robots-edge-20261027.json).

| İstemci | robots.txt | Origin kuralları ve Sitemap | sitemap.xml |
| --- | --- | --- | --- |
| Açıklayıcı ArenaTurkaTechnicalAudit/1.0 | 200 | Tam, origin metni birebir sonda | 200, sitemap index |
| curl / normal tarayıcı kimliği | 200 | Tam | 200 |
| Varsayılan Python-urllib/3.14 kontrolü | 200 | Yalnız Cloudflare yönetimli bölüm | 403 / 1010 |

Aynı Python HTTP kütüphanesi ve aynı bağlantı ortamında yalnız User-Agent değiştirilerek fark tekrarlandı. Yeni denetim kimliği uygulamayı açıkça tanımlar; Googlebot/OpenAI veya tarayıcı kimliğine bürünmez. Arama botu adlarıyla yapılan önceki yardımcı testler yalnız yanıt farkını gösterir, gerçek crawler kimliğini kanıtlamaz.

Origin robots.txt: 200, 137 bayt. Açıklayıcı kimlikle alınan 2.813 baytlık public yanıt, Cloudflare Content Signal ve bot engellerinden sonra bu 137 baytı birebir içeriyor. `/is-birligi`, `/admin`, `/api/`, `/tema-servis/` kısıtları ve `https://arenaturka.com/sitemap.xml` korunuyor. Bu katmanların farklı uzunlukta olması beklenen prepend davranışı; byte eşitliği beklenmemeli.

İki public varyantta kökten engellenen 32 named token kümesi aynı. GPTBot, ClaudeBot, Google-Extended, Applebot-Extended ve diğer mevcut opt-out'lar korunuyor. Content-Signal tercihi de değişmedi. Tekrarlanan `User-agent: *` grupları birleştirilerek değerlendirilir; yönetimli bölümün `Allow: /` satırı daha özel `/admin` kısıtını kaldırmış sayılmaz.

Cloudflare panelinde ArenaTurka AI Crawl Control / Signals salt okunur incelendi. Son 7 günde apex robots.txt için 201 başarılı, 0 başarısız istek ve Cloudflare Managed durumu görüntülendi. Bu sayaç içerik bütünlüğü veya bütün crawler'ların erişimi için tek başına kanıt değildir. Güvenlik olayında tam rule ID eşleşmesi alınmadı; 1010 imza tabanlı ret olarak doğrulandı, belirli bir özel WAF kuralına atfedilmedi.

## Güvenliği koruyan düzeltme

`python3 scripts/audit-robots.py --json` artık açıklayıcı, kuruma ait denetim kimliğini kullanır. Varsayılan kütüphane kimliği ayrı kontrol olarak tutulur; bunun sonucu bütün ziyaretçilere/crawler'lara genellenmez. Araç robots + sitemap durumunu, özel yol kısıtlarını, eğitim opt-out'larını ve Content Signal'ı ayrı raporlar. Çerez, kimlik doğrulama veya botlara güvenlik istisnası kullanmaz. Yalnız iki sabit public URL'ye dört GET gönderir; yönlendirme izlemez ve yanıt boyutu sınırlıdır.

Üç izole test, birleştirilmiş wildcard gruplarını, named bot gruplarının önceliğini ve eksik yönetimli fallback'in yanlışlıkla tam kabul edilmemesini doğruladı. Canlı denetim başarılı; bütün eğitim token kümeleri aynı ve origin kuralları birebir mevcut.

Varsayılan Python kimliğinin aldığı eksik fallback **canlıda değiştirilmedi**. Bu kimliğe de tam yanıt vermek adına Browser Integrity Check kapatılmadı, Skip/Allow kuralı eklenmedi veya AI eğitim koruması kaldırılmadı. Dolayısıyla bütün istemcilerin yanıtı eşitlendiği iddia edilmiyor. Mevcut arama/ziyaretçi erişimi için kanıtlanan bir origin robots kaybı olmadığından bu değişiklikler gerekli görülmedi.

Yeni uygulama özellikleri halen yalnız Git origin'de; önceki görevin application commit'i bu çalışmada production'a alınmadı. Yapılan değişiklikler denetim betiği, testleri ve rapor düzeltmesidir.

## Resmî açıklamalar

- [Cloudflare managed robots](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/): origin 200 yanıtında yönetimli metni mevcut dosyanın önüne ekler.
- [Cloudflare Error 1010](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1010/): istemci tarayıcı imzasına göre ret; açıklayıcı uygulama User-Agent kullanımı belgelenmiştir.
- [Browser Integrity Check](https://developers.cloudflare.com/waf/tools/browser-integrity-check/): standart dışı/şüpheli istemci başlıkları için koruma; bu çalışmada devre dışı bırakılmadı.
