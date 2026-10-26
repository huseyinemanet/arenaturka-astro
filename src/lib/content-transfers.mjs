import {randomBytes} from 'node:crypto';
import {mkdir,link,unlink,open,rm,stat} from 'node:fs/promises';
import {join} from 'node:path';
import {db,DATA_DIR} from './db.mjs';
import {jobs} from './background-jobs.mjs';
import {writeDatabase} from './db-write.mjs';
import {safeEqual} from './core.mjs';
import {MAX_PACKAGE,UPLOAD_CHUNK,ensureSpace,transferPath,transferRoot,hash,safeName} from './content-package.mjs';
/** @typedef {{id:string,direction:string,status:string,filename:string,size:number,received:number,version:number,options:string,summary:string,job_id:number|null,actor:string,created_at:number,updated_at:number}} TransferRow */
/** @returns {TransferRow|undefined} */
export const getTransfer=id=>/^[a-f0-9]{32}$/.test(String(id))?/** @type {TransferRow|undefined} */(db.prepare('SELECT * FROM content_transfers WHERE id=?').get(id)):undefined;
export function transferView(row){if(!row)return null;const job=row.job_id?jobs.view(jobs.get(row.job_id)):null;const status=job?.status==='failed'&&['queued','checking','importing','exporting'].includes(row.status)?'failed':row.status;return {...row,status,options:JSON.parse(row.options),summary:JSON.parse(row.summary),job};}
export function transferList(){return db.prepare('SELECT * FROM content_transfers ORDER BY created_at DESC LIMIT 20').all().map(transferView);}
export const transferIssues=id=>db.prepare("SELECT kind,source_id,detail,label FROM content_transfer_items WHERE transfer_id=? AND state IN ('invalid','error') ORDER BY seq LIMIT 20").all(id);
export function authorizeTransfer(locals,request){if(!locals.admin||!safeEqual(request.headers.get('x-csrf-token')||'',locals.admin.csrf))throw Object.assign(new Error('Oturum doğrulaması başarısız.'),{status:403});}
export async function readLimited(request,max){const reader=request.body?.getReader();if(!reader)return Buffer.alloc(0);const buffers=[];let size=0;try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Object.assign(new Error('İstek boyutu sınırı aşıldı.'),{status:413});buffers.push(Buffer.from(value));}return Buffer.concat(buffers,size);}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}}
function enqueue(row,operation,payload={}){const job=jobs.enqueue('maintenance',operation,{transferId:row.id,...payload});db.prepare('UPDATE content_transfers SET job_id=?,status=?,updated_at=?,version=version+1 WHERE id=?').run(job.id,operation==='content-export'?'queued':operation==='content-check'?'checking':'importing',Date.now(),row.id);return job;}
export async function createTransfer(body,admin){
 const importing=body.action==='upload',id=randomBytes(16).toString('hex'),now=Date.now();
 const options=importing?{}:{posts:body.posts===true,pages:body.pages===true,files:body.files===true};
 if(!importing&&!options.posts&&!options.pages&&!options.files)throw new Error('Aktarılacak en az bir içerik türü seçin.');
 if(importing&&(!Number.isSafeInteger(body.size)||body.size<512||body.size>MAX_PACKAGE||!safeName(body.filename)||!body.filename.endsWith('.arena')))throw new Error('En fazla 500 MB boyutunda bir .arena dosyası seçin.');
 if(db.prepare("SELECT COUNT(*) n FROM content_transfers WHERE status IN ('uploading','queued','checking','importing','exporting')").get().n>=3)throw new Error('Önce devam eden aktarımların tamamlanmasını bekleyin.');
 const estimate=importing?body.size:(options.files?db.prepare('SELECT coalesce(sum(size),0) n FROM media').get().n:0)+(await stat(join(DATA_DIR,'arena.sqlite'))).size;
 const required=Math.max(estimate*3,64*1024*1024),free=await ensureSpace(DATA_DIR,required);
 await mkdir(transferPath(DATA_DIR,id).replace('/package.arena',''),{recursive:true,mode:0o700});
 try{await writeDatabase(()=>{
  const reserved=db.prepare("SELECT COALESCE(SUM(CASE WHEN direction='import' THEN size*2 ELSE ? END),0) n FROM content_transfers WHERE status IN ('uploading','queued','checking','preview','importing','exporting')").get(MAX_PACKAGE).n;
  if(free<reserved+required+64*1024*1024)throw new Error('Devam eden işlemler için disk alanı ayrılmış. Önce tamamlanmalarını bekleyin.');
  if(db.prepare("SELECT COUNT(*) n FROM content_transfers WHERE status IN ('uploading','queued','checking','importing','exporting')").get().n>=3)throw new Error('Devam eden aktarım sınırına ulaşıldı.');
  db.prepare('INSERT INTO content_transfers(id,direction,status,filename,size,options,actor,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id,importing?'import':'export',importing?'uploading':'queued',importing?body.filename:'arenaturka-'+id.slice(0,8)+'.arena',importing?body.size:0,JSON.stringify(options),String(admin.username||'Yönetici').slice(0,150),now,now);
  if(!importing)enqueue(getTransfer(id),'content-export');
 });}catch(error){await rm(transferPath(DATA_DIR,id).replace('/package.arena',''),{recursive:true,force:true});throw error;}
 return transferView(getTransfer(id));
}
export async function acceptChunk(id,offset,sha,bytes){
 const row=getTransfer(id);if(!row||row.status!=='uploading')throw new Error('Bu yükleme açık değil.');
 if(!Number.isSafeInteger(offset)||offset<0||offset>=row.size||bytes.length<1||offset%UPLOAD_CHUNK!==0||!/^[a-f0-9]{64}$/.test(sha)||bytes.length!==Math.min(UPLOAD_CHUNK,row.size-offset)||hash(bytes)!==sha)throw new Error('Dosya parçası doğrulanamadı.');
 const old=db.prepare('SELECT * FROM content_transfer_chunks WHERE transfer_id=? AND offset=?').get(id,offset);
 if(old){if(old.sha!==sha||old.size!==bytes.length)throw new Error('Devam etmek için aynı dosyayı seçin.');return row.received;}
 if(row.received!==offset)throw Object.assign(new Error('Yükleme konumu değişti. Yenileyip devam edin.'),{status:409});
 const path=transferPath(DATA_DIR,id,`upload-${offset}-${sha}`);
 // Atomic chunk names plus a DB checkpoint prevent parallel/retried uploads
 // from overwriting a previously accepted part.
 const temporary=path+'.'+randomBytes(8).toString('hex')+'.pending',handle=await open(temporary,'wx',0o600);
 try{await handle.writeFile(bytes);await handle.sync();}finally{await handle.close();}
 try{await link(temporary,path);}catch(error){if(error.code!=='EEXIST')throw error;}finally{await unlink(temporary).catch(()=>{});}
 return writeDatabase(()=>{
  const current=getTransfer(id),previous=db.prepare('SELECT * FROM content_transfer_chunks WHERE transfer_id=? AND offset=?').get(id,offset);
  if(previous){if(previous.sha!==sha)throw new Error('Dosya parçası çakıştı.');return current.received;}
  if(current?.status!=='uploading'||current.received!==offset)throw new Error('Yükleme artık açık değil.');
  db.prepare('INSERT INTO content_transfer_chunks VALUES(?,?,?,?)').run(id,offset,bytes.length,sha);
  db.prepare('UPDATE content_transfers SET received=received+?,updated_at=?,version=version+1 WHERE id=?').run(bytes.length,Date.now(),id);return offset+bytes.length;
 });
}
export async function changeTransfer(body){
 const result=await writeDatabase(()=>{
  const row=getTransfer(body.id);if(!row)throw new Error('Aktarım bulunamadı.');
  if(body.action==='finish'){
   if(row.status!=='uploading'||row.received!==row.size)throw new Error('Dosyanın yüklenmesi tamamlanmadı.');enqueue(row,'content-check');
  }else if(body.action==='import'){
   if(row.status!=='preview'||row.version!==body.version||body.confirm!==true)throw Object.assign(new Error('Önizleme değişti. Listeyi yenileyip tekrar kontrol edin.'),{status:409});
   if(JSON.parse(row.summary).kinds?.posts?.new>0&&(!Number.isSafeInteger(body.authorId)||!db.prepare('SELECT id FROM members WHERE id=?').get(body.authorId)))throw new Error('Yeni haberler için geçerli bir yazar seçin.');
   enqueue(row,'content-import',{authorId:Number.isSafeInteger(body.authorId)?body.authorId:0});
  }else if(body.action==='cancel'){
   if(['ready','completed','expired'].includes(row.status))throw new Error('Tamamlanmış işlem durdurulamaz.');db.prepare("UPDATE content_transfers SET status='cancelled',updated_at=?,version=version+1 WHERE id=?").run(Date.now(),row.id);
  }else if(body.action==='retry'){
   const job=jobs.get(row.job_id);if(!['failed','queued','checking','importing','exporting'].includes(row.status)||job?.status!=='failed')throw new Error('Yalnız başarısız işler yeniden denenebilir.');
   db.prepare("UPDATE background_jobs SET status='queued',owner='',lease_until=0,attempts=0,error_code='',updated_at=? WHERE id=?").run(Date.now(),job.id);
   db.prepare("UPDATE content_transfers SET status=?,updated_at=?,version=version+1 WHERE id=?").run(job.operation==='content-export'?'queued':job.operation==='content-check'?'checking':'importing',Date.now(),row.id);
  }else throw new Error('Geçersiz işlem.');
  return transferView(getTransfer(row.id));
 });
 if(body.action==='cancel')await rm(transferPath(DATA_DIR,body.id).replace('/package.arena',''),{recursive:true,force:true}).catch(()=>{});
 return result;
}
export async function cleanExpiredTransfers(queue=jobs){
 const rows=queue.db.prepare("SELECT id FROM content_transfers WHERE updated_at<? AND status!='expired' AND (job_id IS NULL OR job_id NOT IN (SELECT id FROM background_jobs WHERE status='running' AND lease_until>?)) ORDER BY updated_at LIMIT 2").all(Date.now()-86400000,Date.now());
 for(const row of rows){await rm(transferPath(DATA_DIR,row.id).replace('/package.arena',''),{recursive:true,force:true});queue.db.prepare("UPDATE content_transfers SET status='expired',summary='{}',options='{}',version=version+1 WHERE id=?").run(row.id);queue.db.prepare('DELETE FROM content_transfer_chunks WHERE transfer_id=?').run(row.id);}
 queue.db.prepare("DELETE FROM content_transfer_items WHERE rowid IN (SELECT i.rowid FROM content_transfer_items i JOIN content_transfers t ON t.id=i.transfer_id WHERE t.status='expired' LIMIT 100)").run();
}
