import {siteSetting} from './site-settings.mjs';
import {db,one,run} from './db.mjs';
const validId=value=>Number.isSafeInteger(value)&&value>0;

// Related records are removed together. Shared media, tags and categories stay.
export function deletePost(id,{transaction=true}={}){
 if(!validId(id))return {error:'Geçersiz haber.',status:400};
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  if(!one('SELECT id FROM posts WHERE id=?',id)){if(transaction)db.exec('ROLLBACK');return {error:'Haber bulunamadı.',status:404};}
  run('DELETE FROM comments WHERE post_id=?',id);
  run('DELETE FROM guest_comments WHERE post_id=?',id);
  run('DELETE FROM post_tags WHERE post_id=?',id);
  run('DELETE FROM source_hashtag_relations WHERE post_id=?',id);
  run('DELETE FROM post_slug_history WHERE post_id=?',id);
  run('DELETE FROM posts WHERE id=?',id);
  if(transaction)db.exec('COMMIT');return {deleted:true};
 }catch(error){if(transaction)db.exec('ROLLBACK');throw error;}
}

export function deleteMember(id,transferTo=0,{transaction=true}={}){
 if(!validId(id)||!Number.isSafeInteger(transferTo)||transferTo<0||id===transferTo)return {error:'Geçerli bir üye ve farklı bir aktarım hedefi seçin.',status:400};
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  if(!one('SELECT id FROM members WHERE id=?',id)){if(transaction)db.exec('ROLLBACK');return {error:'Üye bulunamadı.',status:404};}
  if(one("SELECT 1 FROM members WHERE id=? AND role='admin' AND source_active=1",id)&&one("SELECT COUNT(*) n FROM members WHERE role='admin' AND source_active=1").n<=1){if(transaction)db.exec('ROLLBACK');return {error:'Son aktif yönetici silinemez.',status:409};}
  const content=one('SELECT (SELECT COUNT(*) FROM posts WHERE author_id=?)+(SELECT COUNT(*) FROM comments WHERE author_id=?)+(SELECT COUNT(*) FROM guest_comments WHERE member_id=?) n',id,id,id).n;
  const target=transferTo?one('SELECT id,display_name,email FROM members WHERE id=?',transferTo):null;
  if((content&&!target)||(transferTo&&!target)){if(transaction)db.exec('ROLLBACK');return {error:'Yazı ve yorumları aktaracağınız mevcut bir üye seçin.',status:400};}
  if(target){
   run('UPDATE posts SET author_id=? WHERE author_id=?',target.id,id);
   run('UPDATE comments SET author_id=?,author_name=? WHERE author_id=?',target.id,target.display_name,id);
   run('UPDATE guest_comments SET member_id=?,author_name=?,author_email=? WHERE member_id=?',target.id,target.display_name,target.email,id);
  }
  run('DELETE FROM member_sessions WHERE member_id=?',id);
  run('DELETE FROM google_accounts WHERE member_id=?',id);
  run('DELETE FROM member_account_actions WHERE member_id=?',id);
  run('DELETE FROM members WHERE id=?',id);
  if(transaction)db.exec('COMMIT');return {deleted:true};
 }catch(error){if(transaction)db.exec('ROLLBACK');throw error;}
}

// Imported and guest comments can share the same numeric ID. Origin is required.
export function deleteComment(id,origin){
 if(!Number.isSafeInteger(id)||!id||!['source','guest'].includes(origin)||(origin==='source'&&id<0))return {error:'Geçersiz yorum.',status:400};
 const table=origin==='guest'?'guest_comments':'comments';
 const result=run('DELETE FROM '+table+' WHERE id=?',Math.abs(id));
 return result.changes?{deleted:true}:{error:'Yorum bulunamadı.',status:404};
}

// Move every status of article and update the default in the same transaction.
export function deleteCategory(id,transferTo=0){
 if(!validId(id)||!Number.isSafeInteger(transferTo)||transferTo<0||id===transferTo)return {error:'Farklı ve geçerli bir hedef kategori seçin.',status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  const reject=(error,status)=>{db.exec('ROLLBACK');return {error,status};};
  if(!one('SELECT id FROM categories WHERE id=?',id))return reject('Kategori bulunamadı.',404);
  if(one('SELECT COUNT(*) n FROM categories').n<2)return reject('Son kategori silinemez. Önce başka bir kategori oluşturun.',409);
  const isDefault=Number(siteSetting('default_category_id'))===id;
  const used=one('SELECT COUNT(*) n FROM posts WHERE category_id=?',id).n;
  const target=transferTo?one('SELECT id FROM categories WHERE id=?',transferTo):null;
  if(((used||isDefault)&&!target)||(transferTo&&!target))return reject('Haberleri aktaracağınız mevcut bir kategori seçin.',400);
  if(target)run('UPDATE posts SET category_id=? WHERE category_id=?',target.id,id);
  if(isDefault)run("INSERT INTO settings(key,value) VALUES('default_category_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",String(target.id));
  run('DELETE FROM categories WHERE id=?',id);
  db.exec('COMMIT');return {deleted:true};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
