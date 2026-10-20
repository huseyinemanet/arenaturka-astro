import {backup} from 'node:sqlite';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {plain,searchable} from './core.mjs';

export const maintenanceActions=[
 {id:'optimize',title:'Veritabanını optimize et',description:'Boş alanı geri kazanır. Yazma işlemleri kısa süre bekleyebilir.',button:'Optimize et',backup:true},
 {id:'check',title:'Hataları kontrol et',description:'Veritabanı ve kayıt ilişkilerindeki sorunları raporlar; kayıt silmez.',button:'Kontrol et'},
 {id:'rebuild-search',title:'Arama verilerini yeniden oluştur',description:'Haber başlığı ve içeriğine göre arama verilerini yeniler.',button:'Yeniden oluştur',backup:true},
 {id:'recount',title:'Toplamları yeniden hesapla',description:'Haber, yorum, üye ve kategori sayılarını yeniden hesaplar.',button:'Yeniden hesapla'},
 {id:'cleanup',title:'Gereksiz kayıtları temizle',description:'Geçici kayıtları ve 30 günden eski hataları siler. İçerikler korunur.',button:'Kayıtları temizle',backup:true,confirm:true},
 {id:'clear-cache',title:'Uygulama önbelleğini temizle',description:'Medya ve sürüm kontrolü önbelleğini temizler. Tarayıcı ve Cloudinary hariç.',button:'Önbelleği temizle'},
];
export function createMaintenance({db,dataDir,clearCache}) {
 let busy=false;
 const counts=()=>Object.fromEntries([['Haberler',"SELECT COUNT(*) n FROM posts WHERE status='published'"],['Taslaklar',"SELECT COUNT(*) n FROM posts WHERE status='draft'"],['Onaylı yorumlar',"SELECT COUNT(*) n FROM comment_entries WHERE status='approved'"],['Bekleyen yorumlar',"SELECT COUNT(*) n FROM guest_comments WHERE status='pending'"],['Üyeler','SELECT COUNT(*) n FROM members'],['Kategoriler','SELECT COUNT(*) n FROM categories'],['Medya','SELECT COUNT(*) n FROM media']].map(([key,sql])=>[key,db.prepare(sql).get().n]));
 const last=()=>{try{return JSON.parse(db.prepare("SELECT value FROM settings WHERE key='maintenance_last'").get()?.value||'null');}catch{return null;}};
 async function execute(id,{confirmed=false}={}) {
  const action=maintenanceActions.find(a=>a.id===id);
  if(!action)return {error:'Geçersiz bakım işlemi.',status:400};
  if(action.confirm&&!confirmed)return {error:'Kayıt temizliğini onaylayın.',status:400};
  if(busy)return {error:'Başka bir bakım işlemi sürüyor. Tamamlanınca tekrar deneyin.',status:409};
  busy=true;
  let snapshot=null;
  try {
   if(action.backup&&process.env.SERVER_BACKUPS!=='off'){
    const dir=join(dataDir,'maintenance-backups');await mkdir(dir,{recursive:true,mode:0o700});
    snapshot=`${new Date().toISOString().replace(/[:.]/g,'-')}-${randomUUID()}.sqlite`;
    await backup(db,join(dir,snapshot));
   }
   let message,details=[],ok=true;
   if(id==='optimize'){
    db.exec('VACUUM; ANALYZE; PRAGMA optimize;');
    message='Veritabanı optimizasyonu tamamlandı.';
   } else if(id==='check'){
    const integrity=db.prepare('PRAGMA integrity_check').all().flatMap(row=>Object.values(row));
    const violations=db.prepare('PRAGMA foreign_key_check').all();
    ok=integrity.length===1&&integrity[0]==='ok'&&violations.length===0;
    message=ok?'Veritabanı bütünlüğü ve kayıt ilişkileri kontrol edildi. Sorun bulunamadı.':'Veritabanında sorun bulundu. Yedekten kurtarma veya teknik inceleme gerekiyor.';
    details=[`Bütünlük: ${integrity.slice(0,20).join('; ')}`,`İlişki ihlali: ${violations.length}`,...violations.slice(0,20).map(v=>`Tablo: ${v.table}, kayıt: ${v.rowid}, hedef: ${v.parent}`)];
   } else if(id==='rebuild-search'){
    db.exec('BEGIN IMMEDIATE');
    try{
     const rows=db.prepare('SELECT id,title,content FROM posts').all(),update=db.prepare('UPDATE posts SET search_text=? WHERE id=?');
     for(const row of rows)update.run(searchable(row.title+' '+plain(row.content)),row.id);
     db.exec('COMMIT');message=`${rows.length} haberin arama verisi yenilendi.`;
    }catch(error){db.exec('ROLLBACK');throw error;}
   } else if(id==='recount'){
    details=Object.entries(counts()).map(([key,value])=>`${key}: ${value}`);
    message='Toplamlar güncel kayıtlardan yeniden hesaplandı.';
   } else if(id==='cleanup'){
    const now=Math.floor(Date.now()/1000);
    const queries=[['Yönetici oturumu','DELETE FROM sessions WHERE expires_at<=?',now],['Üye oturumu','DELETE FROM member_sessions WHERE expires_at<>0 AND expires_at<=?',now],['Doğrulama kaydı','DELETE FROM oauth_states WHERE expires_at<=?',now],['Giriş denemesi','DELETE FROM login_attempts WHERE window_start<?',now-86400],['Yorum hız sınırı','DELETE FROM comment_limits WHERE last_at<?',now-86400],['Eski hata kaydı','DELETE FROM error_logs WHERE created_at<?',now-30*86400]];
    db.exec('BEGIN IMMEDIATE');
    try{details=queries.map(([label,sql,cutoff])=>`${label}: ${db.prepare(sql).run(cutoff).changes}`);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
    message='Süresi dolan kayıtlar temizlendi.';
   } else {
    await clearCache();message='Medya adresi ve yazılım sürüm kontrolü önbellekleri temizlendi.';
   }
   const result={id,ok,message,details,snapshot,at:Math.floor(Date.now()/1000)};
   db.prepare("INSERT INTO settings(key,value) VALUES('maintenance_last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(result));
   return result;
  }finally{busy=false;}
 }
 return {execute,last,counts};
}
