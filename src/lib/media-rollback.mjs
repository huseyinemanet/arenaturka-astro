import {plain,searchable} from './core.mjs';
export function rollbackMediaChunk(job,{db,batchSize,commit}){
 const c=job.checkpoint,kind=c.kind||'media';
 const rows=db.prepare('SELECT * FROM media_job_changes WHERE job_id=? AND kind=? AND entity_id>? ORDER BY entity_id LIMIT ?').all(job.payload.sourceJob,kind,c.after||0,batchSize);
 if(!rows.length){
  if(kind==='media')return commit({checkpoint:{stage:'media-rollback',kind:'post',after:0},phase:'Haberlerdeki yayılım geri alınıyor'});
  const result={...job.result,ok:true};
  result.details=[`Geri alınan haber: ${result.restoredPosts||0}`,`Sonradan değiştiği veya silindiği için atlanan haber: ${result.skippedPosts||0}`,`Geri alınan medya kaydı: ${result.restoredMedia||0}`,`Sonradan değiştiği veya silindiği için atlanan medya: ${result.skippedMedia||0}`];
  return commit({done:true,phase:'Yayılım geri alma tamamlandı',result});
 }
 const changes={checkpoint:{...c,kind,after:rows.at(-1).entity_id},processed:job.processed+rows.length,result:{...job.result},phase:'Güvenli geri alma uygulanıyor'};
 return commit(changes,()=>{
  for(const row of rows){
   if(row.outcome)continue;
   const before=JSON.parse(row.before_snapshot),id=row.entity_id;
   let restored=false;
   if(kind==='post'){
    const current=db.prepare('SELECT p.*,v.version FROM posts p JOIN content_versions v ON v.kind=\'post\' AND v.entity_id=p.id WHERE p.id=?').get(id);
    if(current&&current.version===row.after_version){
     db.prepare('UPDATE posts SET content=?,search_text=? WHERE id=?').run(before.content,searchable(current.title+' '+plain(before.content)),id);restored=true;
    }
   }else{
    const current=db.prepare('SELECT m.*,v.version,coalesce(j.job_id,0) job_id FROM media m JOIN media_versions v ON v.media_id=m.id LEFT JOIN media_metadata_versions j ON j.media_id=m.id WHERE m.id=?').get(id);
    if(current&&current.version===row.after_version&&[job.payload.sourceJob,job.id].includes(current.job_id)){
     db.prepare("INSERT INTO media_write_context VALUES(1,'worker','rollback')").run();
     db.prepare('UPDATE media SET title=?,alt=?,caption=?,description=? WHERE id=?').run(before.title,before.alt,before.caption,before.description,id);
     db.prepare('DELETE FROM media_write_context').run();
     db.prepare('INSERT INTO media_metadata_versions VALUES(?,?) ON CONFLICT(media_id) DO UPDATE SET job_id=excluded.job_id').run(id,job.id);restored=true;
    }
   }
   const key=(restored?'restored':'skipped')+(kind==='post'?'Posts':'Media');changes.result[key]=(changes.result[key]||0)+1;
   db.prepare('UPDATE media_job_changes SET outcome=? WHERE job_id=? AND kind=? AND entity_id=?').run(restored?'restored':'skipped',row.job_id,kind,id);
  }
 });
}
