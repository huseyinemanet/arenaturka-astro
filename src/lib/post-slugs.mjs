import {db,one,run} from './db.mjs';
// Resolve aliases through the post ID so repeated renames never create chains.
export function slugOwner(slug){
 return one('SELECT id FROM posts WHERE slug=?',slug)?.id??one('SELECT post_id FROM post_slug_history WHERE slug=?',slug)?.post_id;
}
export function savePostWithHistory(existing,slug,save,now=Math.floor(Date.now()/1000),{transaction=true}={}){
 if(transaction)db.exec('BEGIN IMMEDIATE');
 try{
  const owner=slugOwner(slug);
  if(owner!==undefined&&owner!==existing?.id){if(transaction)db.exec('ROLLBACK');return false;}
  if(existing&&existing.slug!==slug)run('INSERT OR IGNORE INTO post_slug_history(slug,post_id,created_at) VALUES(?,?,?)',existing.slug,existing.id,now);
  save();if(transaction)db.exec('COMMIT');return true;
 }catch(error){if(transaction)db.exec('ROLLBACK');throw error;}
}
