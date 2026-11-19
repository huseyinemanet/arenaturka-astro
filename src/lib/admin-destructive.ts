export type DestructiveConfirmation = {title:string; description:string; actionLabel:string};

// Resolve the exact submitted scope before freezing the request payload.
export function destructiveConfirmation(data:FormData, resource?:string):DestructiveConfirmation|null {
 const action=String(data.get('action')||'');
 if(action==='restore-media-revision')return {title:'Görsel bilgileri geri yüklensin mi?',description:'Seçilen bilgiler yeni sürüm olarak kaydedilir ve haberlerde yayılır. Bu sekmedeki kaydedilmemiş değişiklikler bırakılır.',actionLabel:'Geri yükle'};
 if(action==='rollback-media-propagation')return {title:'Bu yayılım geri alınsın mı?',description:'İşlemin değiştirdiği kayıtlar eski haline döner. Sonradan düzenlenen haber ve medya kayıtları korunur ve atlananlar sonuçta gösterilir.',actionLabel:'Yayılımı geri al'};
 if(action==='restore-content-revision')return {title:'Bu sürüm taslak olarak geri yüklensin mi?',description:'Mevcut kayıt geçmişte korunur. Bu sekmedeki kaydedilmemiş düzenlemeler bırakılır. Seçilen sürüm yeni taslak olur; otomatik yayımlanmaz.',actionLabel:'Taslak olarak geri yükle'};
 if(action==='delete-errors') {
  const all=data.get('scope')==='all',count=data.getAll('ids').length;
  if(!all&&!count)return null;
  return {title:all?'Tüm hata kayıtları silinsin mi?':`${count} hata kaydı silinsin mi?`,description:(all?'Filtrelerden bağımsız olarak mevcut tüm hata kayıtları silinecek. Yeni gelen kayıtlar korunur.':'Seçilen hata kayıtları kalıcı olarak silinecek.')+' Bu işlem geri alınamaz.',actionLabel:all?'Tümünü sil':'Seçilenleri sil'};
 }
 if(action==='delete-tag'||action==='delete-tags')return {title:action==='delete-tags'?`${data.getAll('ids').length} etiket silinsin mi?`:`${resource||'Etiket'} silinsin mi?`,description:'Etiketler ve haberlerle olan bağlantıları kalıcı olarak silinir. Haberler ve yorumlar korunur. Bu işlem geri alınamaz.',actionLabel:action==='delete-tags'?'Seçilenleri sil':'Etiketi sil'};
 if(action==='delete-game')return {title:`${resource||'Oyun'} silinsin mi?`,description:'Oyun profili ve haber eşleşmeleri kaldırılır. Haberler korunur. Bu işlem geri alınamaz.',actionLabel:'Oyunu sil'};
 if(action==='delete-poll')return {title:`${resource||'Anket'} kalıcı olarak silinsin mi?`,description:'Anket, seçenekler ve tüm oylar kalıcı olarak silinecek. Bu işlem geri alınamaz.',actionLabel:'Anketi sil'};
 if(action==='delete-comment'||(action==='bulk-comments'&&data.get('status')==='trash'))return {title:'Yorumlar çöp kutusuna taşınsın mı?',description:'Seçilen yorumlar yayından kaldırılır. Yorum detayından incelemeye geri alabilirsiniz.',actionLabel:'Çöp kutusuna taşı'};
 if(action==='delete-post')return {title:`${resource||'Haber'} kalıcı olarak silinsin mi?`,description:'Bu haber, bağlı tüm yorumları ve eski adres yönlendirmeleri kalıcı olarak silinecek. Medya dosyaları kütüphanede kalır. Bu işlem geri alınamaz.',actionLabel:'Haberi sil'};
 if(action==='delete-member')return {title:`${resource||'Üye'} silinsin mi?`,description:'Üyelik, Google bağlantısı ve açık oturumlar kalıcı olarak silinecek. Yazı ve yorumlar seçtiğin üyeye aktarılacak. Bu işlem geri alınamaz.',actionLabel:'Üyeyi sil'};
 if(action==='delete-category')return {title:`${resource||'Kategori'} silinsin mi?`,description:'Kategori kalıcı olarak silinecek. Varsa haberleri seçtiğin kategoriye aktarılacak. Son kategori silinemez. Bu işlem geri alınamaz.',actionLabel:'Kategoriyi sil'};
 if(action==='delete-media')return {title:'Görsel kütüphaneden kaldırılsın mı?',description:`${resource||'Seçilen görsel'} medya kütüphanesinden kaldırılacak. Cloudinary dosyası korunur. İçerikte kullanılan görseller kaldırılamaz. Bu işlem panelden geri alınamaz.`,actionLabel:'Kütüphaneden kaldır'};
 if(action==='delete-member-group')return {title:`${resource||'Üye grubu'} silinsin mi?`,description:'Bu grup kalıcı olarak silinecek. Üyeler ve yorumlar korunur; üyelerin rütbeleri yeniden hesaplanır. Bu işlem geri alınamaz.',actionLabel:'Grubu sil'};
 if(data.get('operation')==='cleanup')return {title:'Gereksiz kayıtlar temizlensin mi?',description:'Süresi dolan oturum, giriş denemesi, doğrulama ve hız sınırı kayıtları ile 30 günden eski hata kayıtları silinecek. Haberler, yorumlar ve medya korunur. İşlem arka planda yürütülür; silinen kayıtlar panelden geri alınamaz.',actionLabel:'Kayıtları temizle'};
 // Future permanent-delete forms automatically use the same confirmation gate.
 if(/^(delete|purge|destroy)-/.test(action))return {title:'Kalıcı silme işlemi onaylansın mı?',description:`${resource||'Seçilen kayıt'} kalıcı olarak silinecek. Bu işlem geri alınamaz.`,actionLabel:'Kalıcı olarak sil'};
 return null;
}
