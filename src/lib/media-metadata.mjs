import {mediaReferenceKey} from './asset-identity.mjs';
import {mediaAliases,propagateMediaHtml} from './media-propagation.mjs';
import {searchable,plain} from './core.mjs';
import {db,all,one,run} from './db.mjs';
export function saveMediaMetadata(input){
 const id=Number(input.id);
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçersiz görsel.',status:400};
 if(!one('SELECT id FROM media WHERE id=?',id))return {error:'Görsel bulunamadı.',status:404};
 const fields={title:300,alt:300,caption:1000,description:5000},values={},errors={};
 for(const [field,max] of Object.entries(fields)){
  if(typeof input[field]!=='string'){errors[field]='Bu alan metin olmalı.';continue;}
  const value=input[field].trim();
  if(value.length>max)errors[field]='En fazla '+max+' karakter yazabilirsin.';
  values[field]=value;
 }
 if(Object.keys(errors).length)return {error:'Görsel bilgilerini kontrol et.',errors,status:400};
 db.exec('BEGIN IMMEDIATE');
 try{
  const media=one('SELECT * FROM media WHERE id=?',id);
  if(!media){db.exec('ROLLBACK');return {error:'Görsel bulunamadı.',status:404};}
  const library=all('SELECT * FROM media'),keys=mediaAliases(media,library);
  let updatedPosts=0;
  for(const post of all('SELECT id,title,content FROM posts')){
   const content=propagateMediaHtml(post.content,keys,values);
   if(content!==post.content){run('UPDATE posts SET content=?,search_text=? WHERE id=?',content,searchable(post.title+' '+plain(content)),post.id);updatedPosts++;}
  }
  // Keep duplicate library aliases consistent as they identify the same file.
  for(const alias of library)if(keys.has(mediaReferenceKey('/media/'+alias.filename)))run('UPDATE media SET alt=?,caption=? WHERE id=?',values.alt,values.caption,alias.id);
  run('UPDATE media SET title=?,alt=?,caption=?,description=? WHERE id=?',values.title,values.alt,values.caption,values.description,id);
  db.exec('COMMIT');return {saved:true,id,updatedPosts};
 }catch(error){db.exec('ROLLBACK');throw error;}
}
