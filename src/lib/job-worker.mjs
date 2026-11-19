import {optimizationSnapshot,optimizationResult} from './database-optimization.mjs';
import {runGameChunk} from './games/worker.mjs';
import {runContentTransferChunk} from './content-transfer-worker.mjs';
import {cleanExpiredTransfers} from './content-transfers.mjs';
import {recordMediaChange,mediaSnapshot} from './media-history.mjs';
import {rollbackMediaChunk} from './media-rollback.mjs';
import {jobs} from './background-jobs.mjs';
import {plain,searchable} from './core.mjs';
import {mediaReferenceKey} from './asset-identity.mjs';
import {propagateMediaHtml} from './media-propagation.mjs';
import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA_DIR} from './db.mjs';

const identity=row=>['/media/'+row.filename,row.original_url,row.cloudinary_url].filter(Boolean).map(mediaReferenceKey);
const cleanupRules=[['Yönetici oturumu','sessions','expires_at<=?'],['Üye oturumu','member_sessions','expires_at<>0 AND expires_at<=?'],['Doğrulama kaydı','oauth_states','expires_at<=?'],['Giriş denemesi','login_attempts','window_start<?'],['Yorum hız sınırı','comment_limits','last_at<?'],['Eski hata kaydı','error_logs','created_at<?']];
const countRules=[['Haberler',"SELECT COUNT(*) n FROM posts WHERE status='published'"],['Taslaklar',"SELECT COUNT(*) n FROM posts WHERE status='draft'"],['Onaylı yorumlar',"SELECT COUNT(*) n FROM comment_entries WHERE status='approved'"],['Bekleyen yorumlar',"SELECT COUNT(*) n FROM guest_comments WHERE status='pending'"],['Üyeler','SELECT COUNT(*) n FROM members'],['Kategoriler','SELECT COUNT(*) n FROM categories'],['Medya','SELECT COUNT(*) n FROM media']];

// One bounded chunk per invocation. Parsing happens outside write transactions;
// compare-and-swap protects edits made by the web process during that work.
export async function runJobChunk(job,{queue=jobs,batchSize=20,beforeWrite=(_job)=>{}}={}){
 if(job.kind==='maintenance'&&job.operation==='game-cycle')return runGameChunk(job,{queue,batchSize,beforeWrite});
 if(job.kind==='maintenance'&&job.operation.startsWith('content-'))return runContentTransferChunk(job,{queue,batchSize,beforeWrite});
 const db=queue.db,c={...job.checkpoint};
 const commit=(changes,write=()=>{})=>{
  beforeWrite(job);
  return queue.commit(job,changes,()=>{
   if(job.kind==='media'&&(db.prepare('SELECT job_id FROM media_metadata_versions WHERE media_id=?').get(job.resource_id)?.job_id!==job.id||(job.operation==='propagate'&&job.payload.rootVersion&&db.prepare('SELECT version FROM media_versions WHERE media_id=?').get(job.resource_id)?.version!==job.payload.rootVersion))){
    changes.done=true;changes.phase='Daha yeni görsel bilgileri kullanılacak';changes.result={...job.result,superseded:true};return;
   }
   write();
   if(changes.done&&job.kind==='maintenance')db.prepare("INSERT INTO settings(key,value) VALUES('maintenance_last',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify({id:job.operation,ok:changes.result?.ok!==false,message:changes.phase,details:changes.result?.details||[],at:Math.floor(Date.now()/1000),jobId:job.id}));
  });
 };
 if(job.kind==='media'&&job.operation==='rollback')return rollbackMediaChunk(job,{db,batchSize,commit});
 if(!c.stage){
  if(job.kind==='media'){
   const media=db.prepare('SELECT * FROM media WHERE id=?').get(job.resource_id);
   if(!media)return commit({done:true,phase:'Görsel artık kütüphanede bulunmuyor',result:{removed:true}});
   return commit({checkpoint:{stage:'discover',keys:identity(media),after:0,changed:false,maxMedia:db.prepare('SELECT COALESCE(MAX(id),0) n FROM media').get().n,maxPost:db.prepare('SELECT COALESCE(MAX(id),0) n FROM posts').get().n},phase:'Görsel bağlantıları bulunuyor'});
  }
  if(job.operation==='rebuild-search')return commit({checkpoint:{stage:'posts',after:0,maxPost:db.prepare('SELECT COALESCE(MAX(id),0) n FROM posts').get().n},total:db.prepare('SELECT COUNT(*) n FROM posts').get().n,phase:'Arama verileri yenileniyor'});
  if(job.operation==='check'){
   const tables=db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row=>row.name);
   return commit({checkpoint:{stage:'tables',tables,index:0},total:tables.length,phase:'Veritabanı kontrol ediliyor',result:{ok:true,violations:0,details:[]}});
  }
  if(job.operation==='cleanup')return commit({checkpoint:{stage:'cleanup',index:0,cutoff:Math.floor(Date.now()/1000)},total:cleanupRules.length,phase:'Geçici kayıtlar temizleniyor',result:{details:[],deleted:0}});
  if(job.operation==='recount')return commit({checkpoint:{stage:'counts',index:0},total:countRules.length,phase:'Toplamlar hesaplanıyor',result:{details:[]}});
  if(job.operation==='optimize')return commit({checkpoint:{stage:'optimize',index:0},total:9,phase:'Veritabanı düzenleniyor'});
  if(job.operation==='clear-cache'){
   await rm(join(DATA_DIR,'software-versions.json'),{force:true});
   return commit({done:true,phase:'Uygulama önbelleği temizlendi',processed:1,total:1},()=>db.prepare("INSERT INTO settings(key,value) VALUES('background_cache_generation',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(job.id)));
  }
  throw new Error('Unsupported background operation');
 }
 if(c.stage==='discover'){
  const rows=db.prepare('SELECT id,filename,original_url,cloudinary_url FROM media WHERE id>? AND id<=? ORDER BY id LIMIT ?').all(c.after,c.maxMedia,batchSize);
  const keys=new Set(c.keys);let changed=c.changed;const versions={...c.versions};
  for(const row of rows){if(versions[row.id]===undefined)versions[row.id]=db.prepare('SELECT version FROM media_versions WHERE media_id=?').get(row.id)?.version;const aliases=identity(row);if(aliases.some(key=>keys.has(key)))for(const key of aliases)if(!keys.has(key)){keys.add(key);changed=true;}}
  const next=rows.length?{...c,versions,keys:[...keys],changed,after:rows.at(-1).id}:changed?{...c,versions,keys:[...keys],changed:false,after:0}:{...c,versions,stage:'aliases',after:0};
  return commit({checkpoint:next,phase:'Görsel bağlantıları bulunuyor'});
 }
 if(c.stage==='aliases'){
  const rows=db.prepare('SELECT id,filename,original_url,cloudinary_url FROM media WHERE id>? AND id<=? ORDER BY id LIMIT ?').all(c.after,c.maxMedia,batchSize),keys=new Set(c.keys);
  const aliases=rows.filter(row=>identity(row).some(key=>keys.has(key)));
  return commit({checkpoint:rows.length?{...c,after:rows.at(-1).id}:{...c,stage:'posts',after:0},phase:'Görsel bilgileri yayılıyor',total:db.prepare('SELECT COUNT(*) n FROM posts WHERE id<=?').get(c.maxPost).n},()=>{
   for(const row of aliases){
    if((db.prepare('SELECT job_id FROM media_metadata_versions WHERE media_id=?').get(row.id)?.job_id||0)>job.id)continue;
    const current=db.prepare('SELECT m.*,v.version FROM media m JOIN media_versions v ON v.media_id=m.id WHERE m.id=?').get(row.id);
    if(!current||(c.versions?.[row.id]!==undefined&&current.version!==c.versions[row.id]))continue;
    db.prepare("INSERT INTO media_write_context VALUES(1,'worker','propagate')").run();
    db.prepare('UPDATE media SET alt=?,caption=? WHERE id=?').run(job.payload.alt,job.payload.caption,row.id);
    db.prepare('DELETE FROM media_write_context').run();
    recordMediaChange(db,job.id,'media',row.id,mediaSnapshot(current),db.prepare('SELECT version FROM media_versions WHERE media_id=?').get(row.id).version);
    db.prepare('INSERT INTO media_metadata_versions VALUES(?,?) ON CONFLICT(media_id) DO UPDATE SET job_id=excluded.job_id').run(row.id,job.id);
   }
  });
 }
 if(c.stage==='posts'){
  const rows=db.prepare('SELECT id,title,content FROM posts WHERE id>? AND id<=? ORDER BY id LIMIT ?').all(c.after,c.maxPost,batchSize);
  if(!rows.length)return commit({done:true,total:job.processed,phase:job.kind==='media'?'Haberlerdeki görsel bilgileri güncellendi':'Arama verileri yenilendi',result:{...job.result,ok:true}});
  const keys=new Set(c.keys||[]);
  const computed=rows.map(row=>{
   const next=job.kind==='media'?propagateMediaHtml(row.content,keys,job.payload):row.content;
   const search=job.kind!=='media'||next!==row.content?searchable(row.title+' '+plain(next)):undefined;
   return {...row,next,search};
  });
  const changes={checkpoint:{...c},processed:job.processed,result:{...job.result},phase:job.kind==='media'?'Haberler güncelleniyor':'Arama verileri yenileniyor'};
  return commit(changes,()=>{
   for(const row of computed){
    const current=db.prepare('SELECT content,title FROM posts WHERE id=?').get(row.id);
    if(current&&(current.content!==row.content||current.title!==row.title))break;
    if(current&&(job.kind!=='media'||row.next!==row.content)){
     db.prepare('UPDATE posts SET content=?,search_text=? WHERE id=? AND content=? AND title=?').run(row.next,row.search,row.id,row.content,row.title);
     if(job.kind==='media')recordMediaChange(db,job.id,'post',row.id,{content:row.content},db.prepare("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?").get(row.id).version);
     changes.result.updatedPosts=(changes.result.updatedPosts||0)+1;
    }
    changes.checkpoint.after=row.id;changes.processed++;
   }
  });
 }
 if(c.stage==='tables'){
  if(c.index>=c.tables.length)return commit({done:true,phase:job.result.ok?'Veritabanı kontrolü tamamlandı':'Veritabanı kontrolünde sorun bulundu',result:job.result});
  const table=c.tables[c.index],quoted='"'+table.replaceAll('"','""')+'"';
  const integrity=db.prepare('PRAGMA integrity_check('+quoted+')').all().flatMap(row=>Object.values(row));
  const violations=db.prepare('SELECT COUNT(*) n FROM pragma_foreign_key_check(?)').get(table).n;
  const ok=integrity.length===1&&integrity[0]==='ok'&&violations===0;
  const result={ok:job.result.ok&&ok,violations:job.result.violations+violations,details:[...(job.result.details||[]),...(ok?[]:[table+': bütünlük veya ilişki sorunu'])].slice(0,20)};
  return commit({checkpoint:{...c,index:c.index+1},processed:c.index+1,result});
 }
 if(c.stage==='cleanup'){
  if(c.index>=cleanupRules.length)return commit({done:true,phase:'Geçici kayıtlar temizlendi',result:job.result});
  const [label,table,where]=cleanupRules[c.index],cutoff=c.cutoff-(c.index===5?30*86400:c.index>=3?86400:0);
  const changes={checkpoint:{...c},processed:c.index,result:{...job.result,details:[...(job.result.details||[])]}};
  return commit(changes,()=>{
   const deleted=Number(db.prepare(`DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT ?)`).run(cutoff,100).changes);
   changes.result.deleted=(changes.result.deleted||0)+deleted;
   const count=(c.count||0)+deleted;
   if(deleted<100){changes.checkpoint={...c,index:c.index+1,count:0};changes.processed=c.index+1;changes.result.details.push(label+': '+count);}else changes.checkpoint.count=count;
  });
 }
 if(c.stage==='counts'){
  if(c.index>=countRules.length)return commit({done:true,phase:'Toplamlar hesaplandı',result:job.result});
  const [label,sql]=countRules[c.index];return commit({checkpoint:{...c,index:c.index+1},processed:c.index+1,result:{details:[...job.result.details,label+': '+db.prepare(sql).get().n]}});
 }
 if(c.stage==='optimize'){
  // Every bounded operation and its measurement/checkpoint share the lease-checked
  // transaction. A crash or stale worker cannot reclaim unrecorded pages.
  const changes={checkpoint:{...c,index:c.index+1},processed:c.index+1,result:{...job.result}};
  return commit(changes,()=>{
   const before=optimizationSnapshot(db);
   changes.result.before??=before;
   if(c.index===0){db.exec('PRAGMA analysis_limit=400; PRAGMA optimize;');return;}
   if(before.autoVacuum===2&&before.freePages>0&&c.index<9){
    db.exec('PRAGMA incremental_vacuum(64)');
    const after=optimizationSnapshot(db);
    changes.result.reclaimedBytes=(changes.result.reclaimedBytes||0)+Math.max(0,before.bytes-after.bytes);
    if(after.freePages>0&&c.index<8)return;
   }
   changes.done=true;changes.processed=9;changes.phase='Veritabanı optimizasyonu tamamlandı';
   changes.result=optimizationResult(changes.result,optimizationSnapshot(db));
  });
 }
 throw new Error('Invalid background checkpoint');
}

let lastTransferCleanup=0;
export async function processWorkerTick(owner,{queue=jobs,batchSize=/** @type {number | undefined} */ (undefined),beforeWrite=(_job)=>{}}={}){
 if(Date.now()-lastTransferCleanup>60000){lastTransferCleanup=Date.now();if(queue.db.prepare("SELECT 1 FROM sqlite_master WHERE name='content_transfers'").get())await cleanExpiredTransfers(queue);}
 const job=queue.claim(owner);if(!job)return false;
 // Propagation scans the entire library. Larger bounded chunks amortize lease and checkpoint writes.
 const chunkSize=batchSize??(job.kind==='media'&&job.operation==='propagate'?100:20);
 try{await runJobChunk(job,{queue,batchSize:chunkSize,beforeWrite});}
 catch(error){
  if(/(?:BUSY|LOCKED)/.test(String(error.code))||/database is locked/i.test(error.message)){queue.release(owner);return false;}
  if(job.operation.startsWith('content-'))queue.db.prepare("UPDATE content_transfers SET status='failed',summary=?,updated_at=?,version=version+1 WHERE id=? AND status NOT IN ('cancelled','expired') AND job_id IN (SELECT id FROM background_jobs WHERE id=? AND owner=? AND status='running' AND lease_until>=?)").run(JSON.stringify({error:error.publicMessage||'Paket işlenemedi. Dosya biçimini ve disk alanını kontrol edin.'}),Date.now(),job.payload.transferId,job.id,job.owner,Date.now());
  queue.fail(job,'job-failed');
  console.error('Background job failed:',job.id,'job-failed');
 }
 return true;
}
