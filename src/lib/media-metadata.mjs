import {db,one,run} from './db.mjs';
import {jobs} from './background-jobs.mjs';
import {mediaVersion,mediaCounter,mediaSnapshot,mediaContext,mediaConflict,recordMediaChange,pruneMediaReceipts} from './media-history.mjs';
export function saveMediaMetadata(input,{actor='admin',operation='save'}={}){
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
  if(!input.version||input.version!==mediaVersion(id))return mediaConflict();
  const before=mediaSnapshot(one('SELECT * FROM media WHERE id=?',id));
  const job=jobs.enqueue('media','propagate',values,id);
  mediaContext(actor,operation,()=>run('UPDATE media SET title=?,alt=?,caption=?,description=? WHERE id=?',values.title,values.alt,values.caption,values.description,id));
  run('UPDATE background_jobs SET payload=? WHERE id=?',JSON.stringify({...values,rootVersion:mediaCounter(id)}),job.id);
  recordMediaChange(db,job.id,'media',id,before,mediaCounter(id));
  pruneMediaReceipts(id);
  run('INSERT INTO media_metadata_versions VALUES(?,?) ON CONFLICT(media_id) DO UPDATE SET job_id=excluded.job_id',id,job.id);
  return {saved:true,id,job,version:mediaVersion(id)};
 });}catch(error){if(error.code==='QUEUE_FULL')return {error:error.message,status:503};throw error;}
}

export function rollbackMediaPropagation(input){
 const id=Number(input.id),jobId=Number(input.job_id);
 if(!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(jobId)||jobId<1)return {error:'Geçersiz işlem.',status:400};
 try{return jobs.transaction(()=>{
  if(!mediaCounter(id))return {error:'Görsel bulunamadı.',status:404};
  if(!input.version||input.version!==mediaVersion(id))return mediaConflict();
  const source=jobs.get(jobId);
  if(!source||source.kind!=='media'||source.operation!=='propagate'||source.resource_id!==id||!one("SELECT 1 FROM media_job_changes WHERE job_id=? AND kind='media' AND entity_id=?",jobId,id))return {error:'Bu yayılım için geri alma kaydı bulunamadı.',status:404};
  if(one('SELECT job_id FROM media_metadata_versions WHERE media_id=?',id)?.job_id!==jobId)return mediaConflict();
  const job=jobs.enqueue('media','rollback',{sourceJob:jobId},id);
  // Older images fail safely on this unknown stage rather than interpreting undo as propagation.
  run("UPDATE background_jobs SET checkpoint=?,total=(SELECT COUNT(*) FROM media_job_changes WHERE job_id=?) WHERE id=?",JSON.stringify({stage:'media-rollback',after:0,kind:'media'}),jobId,job.id);
  run('INSERT INTO media_metadata_versions VALUES(?,?) ON CONFLICT(media_id) DO UPDATE SET job_id=excluded.job_id',id,job.id);
  return {saved:true,id,job,version:mediaVersion(id)};
 });}catch(error){if(error.code==='QUEUE_FULL')return {error:error.message,status:503};throw error;}
}
