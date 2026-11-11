import {retryDatabaseWrite} from './database-admission.mjs';
import {jobs} from './background-jobs.mjs';
export const maintenanceActions=[
 {id:'optimize',title:'Veritabanını optimize et',description:'Sorgu istatistiklerini kontrol eder, desteklenen boş sayfaları aşamalı geri kazanır. Önceki ve sonraki boyutu, kazanılan alanı gösterir.',button:'Optimize et'},
 {id:'check',title:'Hataları kontrol et',description:'Veritabanı ve kayıt ilişkilerindeki sorunları raporlar; kayıt silmez.',button:'Kontrol et'},
 {id:'rebuild-search',title:'Arama verilerini yeniden oluştur',description:'Haber başlığı ve içeriğine göre arama verilerini yeniler.',button:'Yeniden oluştur'},
 {id:'recount',title:'Toplamları yeniden hesapla',description:'Haber, yorum, üye ve kategori sayılarını yeniden hesaplar.',button:'Yeniden hesapla'},
 {id:'cleanup',title:'Gereksiz kayıtları temizle',description:'Geçici kayıtları ve 30 günden eski hataları siler. İçerikler korunur.',button:'Kayıtları temizle',confirm:true},
 {id:'clear-cache',title:'Uygulama önbelleğini temizle',description:'Medya ve sürüm kontrolü önbelleğini temizler. Tarayıcı ve Cloudinary hariç.',button:'Önbelleği temizle'},
];
export function createMaintenance({db}) {
 const counts=()=>Object.fromEntries([['Haberler',"SELECT COUNT(*) n FROM posts WHERE status='published'"],['Taslaklar',"SELECT COUNT(*) n FROM posts WHERE status='draft'"],['Onaylı yorumlar',"SELECT COUNT(*) n FROM comment_entries WHERE status='approved'"],['Bekleyen yorumlar',"SELECT COUNT(*) n FROM guest_comments WHERE status='pending'"],['Üyeler','SELECT COUNT(*) n FROM members'],['Kategoriler','SELECT COUNT(*) n FROM categories'],['Medya','SELECT COUNT(*) n FROM media']].map(([key,sql])=>[key,db.prepare(sql).get().n]));
 const last=()=>{try{return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='maintenance_last'").get()?.value||'null');}catch{return null;}};
 async function execute(id,{confirmed=false}={}) {
  const action=maintenanceActions.find(a=>a.id===id);
  if(!action)return {error:'Geçersiz bakım işlemi.',status:400};
  if(action.confirm&&!confirmed)return {error:'Kayıt temizliğini onaylayın.',status:400};
  try {
   const job=await retryDatabaseWrite(()=>jobs.transaction(()=>jobs.enqueue('maintenance',id)));
   return {ok:true,job,status:202,message:'Bakım işlemi sıraya alındı. İlerlemeyi aşağıdan takip edebilirsiniz.'};
  }catch(error){if(error.code==='QUEUE_FULL')return {error:error.message,status:503};throw error;}
 }
 return {execute,last,counts};
}
