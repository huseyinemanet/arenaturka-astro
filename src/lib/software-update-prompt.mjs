export const pendingUpdates = rows => rows.filter(row => row.state === 'warning' && row.installed && row.latest);
export function buildSoftwareUpdatePrompt(rows) {
 const updates=pendingUpdates(rows);
 if(!updates.length)return '';
 return `ArenaTurka Astro sitesindeki aşağıdaki yazılım güncellemelerini uygula.

Proje: /Users/huseyinemanet/Documents/ChatGPT/arenaturka-wordpress/astro-cms
Sunucu: arenaturka SSH bağlantısı, /opt/arenaturka-astro
Teknik ekran: https://arenaturka.com/admin/teknik

Son kontrolde bulunan güncellemeler:
${updates.map(row=>`- ${row.label}: ${row.installed} → ${row.targetVersion || row.latest}\n  Resmi kaynak: ${row.source}\n  Son başarılı kontrol: ${row.checkedAt || 'Bilinmiyor'}${row.reason?`\n  Uygulama yolu: ${row.reason}`:''}${row.note?`\n  Not: ${row.note}`:''}`).join('\n')}

İşe başlamadan önce canlı kurulu sürümleri ve resmi kaynaklardaki hedef sürümleri yeniden doğrula. Bu liste bir tespittir; uyumluluk kararı değildir. Sürüm notlarını, desteklenen Node.js aralığını ve ana sürüm geçişlerini incele. Nginx için Ubuntu paket kanalı ve geri taşınan güvenlik yamalarını kontrol et; upstream sürüm numarasına bakarak dağıtım paketini değiştirme. SQLite Node.js ile gelir; ayrı bir SQLite kurulumu uygulamanın kullandığı sürümü değiştirmez. Desteklenen Node.js imajı üzerinden ilerle, uygun sürüm henüz yoksa bunu belirt.

Güncel sunucu kaynaklarını ve eşzamanlı değişiklikleri koru. Değiştireceğin kaynaklar, Compose ayarları ve çalışan imaj için geri dönüş kopyası al; veri değişikliği gerekiyorsa önce veritabanını yedekle. Yalnız gerekli bağımlılıkları, kilit dosyasını ve ilgili imajları güncelle. Canlı Astro sitesini ve üretim indeksleme politikasını koru.

İlgili testleri ve üretim derlemesini çalıştır. Uygun güncellemeleri Astro üretim sunucusuna dağıt; giriş, yönetim paneli, teknik ekran ve herkese açık sayfaları canlı olarak doğrula. Teknik ekrandaki kurulu sürümlerin gerçekten değiştiğini kontrol et; eski önbelleği güncel sonuç gibi kullanma. Uygulanan, bekleyen ve uyumsuz güncellemeleri nedenleriyle, doğrulama sonuçları ve geri dönüş bilgileriyle raporla.`;
}
