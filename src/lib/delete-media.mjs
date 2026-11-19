import './pages.mjs';
import {db,all,one,run} from './db.mjs';
import {all as pageRows} from './db.mjs';

import {mediaReferenceKey,referencedMedia} from './asset-identity.mjs';
export {mediaReferenceKey,referencedMedia} from './asset-identity.mjs';
export function deleteMedia(id){
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçersiz görsel.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  const reject=(error,status)=>{db.exec('ROLLBACK');return {error,status};};
  const media=one('SELECT * FROM media WHERE id=?',id);
  if(!media)return reject('Görsel bulunamadı.',404);
  if(one('SELECT 1 FROM media_album_items WHERE media_id=?',id))return reject('Görsel bir albümde kullanılıyor. Önce albümden çıkarın.',409);
  if(one('SELECT 1 FROM category_covers WHERE media_id=?',id))return reject('Görsel kategori kapağı olarak kullanılıyor. Önce kapağı kaldırın.',409);
  const keys=new Set(['/media/'+media.filename,media.original_url,media.cloudinary_url].filter(Boolean).map(mediaReferenceKey));
  // Different library records can resolve to the same delivery asset.
  for(const alias of all('SELECT filename,original_url,cloudinary_url FROM media')){
   if([alias.original_url,alias.cloudinary_url].some(url=>url&&keys.has(mediaReferenceKey(url))))keys.add(mediaReferenceKey('/media/'+alias.filename));
  }
  const used=text=>referencedMedia(text,keys);
  for(const post of all('SELECT title,cover,content FROM posts'))if(used(post.cover)||used(post.content))return reject('Görsel “'+post.title+'” haberinde kullanılıyor. Önce içerikteki kullanımını kaldırın.',409);
  for(const table of ['comments','guest_comments'])for(const comment of all('SELECT content FROM '+table))if(used(comment.content))return reject('Görsel bir yorumda kullanılıyor. Önce yorumdaki kullanımını kaldırın.',409);
  if(used(JSON.stringify(pageRows('SELECT content FROM pages')))||all('SELECT value FROM settings').some(setting=>used(setting.value)))return reject('Görsel site içeriğinde kullanılıyor. Önce içerikteki kullanımını kaldırın.',409);
  // Library-only deletion: Cloudinary and local files are deliberately retained.
  run('DELETE FROM media WHERE id=?',id);db.exec('COMMIT');return {deleted:true};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
