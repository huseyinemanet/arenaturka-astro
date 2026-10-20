import {db,one,run} from './db.mjs';
import {jobs} from './background-jobs.mjs';
export function saveMediaMetadata(input){
 const id=Number(input.id);
 if(!Number.isSafeInteger(id)||id<1)return {error:'Geçersiz görsel.',status:400};
 if(!one('SELECT id FROM media WHERE id=?',id))return {error:'Görsel bulunamadı.',status:404};
 const fields={title:300,alt:300,caption:1000,description:5000},values={},errors={};
 for(const [field,max] of Object.entries(fields)){
  if(typeof input[field]!=='string'){errors[field]='Bu alan metin olmalı.';continue;}
  const value=input[field].trim();if(value.length>max)errors[field]='En fazla '+max+' karakter yazabilirsin.';values[field]=value;
 }
 if(Object.keys(errors).length)return {error:'Görsel bilgilerini kontrol et.',errors,status:400};
 try{return jobs.transaction(()=>{
  if(!one('SELECT id FROM media WHERE id=?',id))return {error:'Görsel bulunamadı.',status:404};
  const job=jobs.enqueue('media','propagate',values,id);
  run('UPDATE media SET title=?,alt=?,caption=?,description=? WHERE id=?',values.title,values.alt,values.caption,values.description,id);
  run('INSERT INTO media_metadata_versions VALUES(?,?) ON CONFLICT(media_id) DO UPDATE SET job_id=excluded.job_id',id,job.id);
  return {saved:true,id,job};
 });}catch(error){if(error.code==='QUEUE_FULL')return {error:error.message,status:503};throw error;}
}
