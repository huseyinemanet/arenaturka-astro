type Context = {request: Request};

export function actionMessage(data: FormData) {
 const action = String(data.get('action') || '');
 switch (action) {
  case 'save-game-profile': return 'Oyun profili kaydedildi.';
  case 'save-album': return 'Albüm kaydedildi.';
  case 'delete-album': return 'Albüm silindi. Görseller kütüphanede korundu.';
  case 'save-poll': return 'Anket kaydedildi.';
  case 'copy-poll': return 'Anket yeni taslak olarak kopyalandı.';
  case 'reopen-poll': return 'Anket yeniden yayında.';
  case 'close-poll': return 'Anket bitirildi.';
  case 'trash-poll': return 'Anket çöpe taşındı.';
  case 'restore-poll': return 'Anket taslak olarak geri alındı.';
  case 'delete-game': return 'Oyun katalogdan silindi.';
  case 'delete-poll': return 'Anket kalıcı olarak silindi.';
  case 'trash-page': return 'Sayfa çöpe taşındı.';
  case 'restore-page': return 'Sayfa taslak olarak geri alındı.';
  case 'delete-page': return 'Sayfa kalıcı olarak silindi.';
  case 'restore-content-revision': return 'Önceki sürüm yeni taslak olarak geri yüklendi.';
  case 'set-page-footer': return data.get('footer_visible') === '1' ? 'Sayfa footer bağlantısı gösteriliyor.' : 'Sayfa footer bağlantısı gizlendi.';
  case 'save-page': return 'Sayfa kaydedildi.';
  case 'save-post': return data.get('status') === 'published' ? (data.get('id') ? 'Haber güncellendi ve yayında.' : 'Haber oluşturuldu ve yayınlandı.') : 'Taslak kaydedildi.';
  case 'delete-category': return 'Kategori silindi. Varsa haberleri seçilen kategoriye aktarıldı.';
  case 'delete-media': return 'Görsel kütüphaneden kaldırıldı. Cloudinary dosyası korundu.';
  case 'delete-comment': return 'Yorum çöp kutusuna taşındı. Detay ekranından geri alabilirsiniz.';
  case 'bulk-comments': return 'Seçilen yorumlar güncellendi.';
  case 'comment-note': return 'Yönetici notu kaydedildi.';
  case 'resolve-comment-reports': return 'Şikayetler incelendi olarak işaretlendi.';
  case 'delete-post': return 'Haber kalıcı olarak silindi.';
  case 'update-member': return 'Üye bilgileri güncellendi.';
  case 'create-member': return 'Üye eklendi.';
  case 'delete-member': return 'Üye silindi. Varsa yazı ve yorumları seçilen üyeye aktarıldı.';
  case 'publish-post': return 'Haber yayınlandı.';
  case 'archive-post': return 'Haber arşivlendi.';
  case 'restore-post': return 'Haber taslaklara geri alındı.';
  case 'moderate-comment': return 'Yorumun moderasyon durumu güncellendi.';
  case 'save-tag': return data.get('id') ? 'Etiket güncellendi.' : 'Etiket oluşturuldu.';
  case 'delete-tag': return 'Etiket silindi. Haberler korundu.';
  case 'delete-tags': return 'Seçilen etiketler silindi. Haberler korundu.';
  case 'save-category': return data.get('id') ? 'Kategori güncellendi.' : 'Kategori oluşturuldu.';
  case 'save-member-group': return data.get('id') ? 'Üye grubu güncellendi.' : 'Üye grubu oluşturuldu.';
  case 'delete-member-group': return 'Üye grubu silindi.';
  case 'assign-member-group': return 'Üyenin grup ataması güncellendi.';
  case 'save-media': return 'Görsel bilgileri kaydedildi.';
  case 'upload-media': return 'Görsel yüklendi.';
  case 'save-settings': return 'Ayarlar kaydedildi.';
  case 'retry-contact-mail':
  case 'retry-member-mail': return 'E-posta işlemi yeniden sıraya alındı.';
  case 'logout': return 'Çıkış yapıldı.';
  default: return 'İşlem tamamlandı.';
 }
}

// Add the negotiated JSON contract without changing the native form responses.
export async function withAdminResult(context: Context, handler: () => Promise<Response>) {
 const json = context.request.headers.get('accept')?.includes('application/json');
 if (!json) return handler();
 const data = await context.request.clone().formData();
 const response = await handler();
 const isJson = response.headers.get('content-type')?.includes('application/json');
 const decoded = isJson ? await response.json().catch(() => null) : {};
 const invalidPayload = !decoded || typeof decoded !== 'object' || Array.isArray(decoded);
 const payload = invalidPayload ? {} : decoded;
 const location = response.headers.get('location') || (data.get('action') === 'upload-media' && response.ok && payload.item ? '/admin/medya' : null);
 const ok = (response.ok || (response.status === 303 && !!location)) && !invalidPayload && payload.ok !== false && !payload.error;
 let message = typeof payload.message === 'string' ? payload.message : typeof payload.error === 'string' ? payload.error : '';
 if (!message && !ok) {
  const text = isJson ? '' : await response.text();
  message = text && text.length < 500 && !/<(?:html|!doctype)/i.test(text) ? text : 'İşlem tamamlanamadı. Lütfen tekrar deneyin.';
 }
 if (!message && data.get('action') === 'delete-errors' && location) message = `${Number(new URL(location, context.request.url).searchParams.get('silindi')) || 0} hata kaydı silindi.`;
 const headers = new Headers(response.headers); headers.delete('location'); headers.delete('content-length'); headers.delete('content-type');
 headers.set('Cache-Control', 'private, no-store');
 return Response.json({...payload, ok, message:message || actionMessage(data), ...(location ? {location} : {})}, {status:invalidPayload && response.ok ? 502 : response.status === 303 ? 200 : response.status, headers});
}
