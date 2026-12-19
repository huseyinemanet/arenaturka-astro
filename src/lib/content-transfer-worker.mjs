import {DatabaseSync,backup} from 'node:sqlite';
import {randomBytes} from 'node:crypto';
import {open,mkdir,rm,stat,lstat,link,copyFile,unlink,chmod,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DATA_DIR} from './db.mjs';
import {KINDS,MAX_PACKAGE,MAX_RECORD,FILE_CHUNK,hash,safeName,transferPath,createPackage,openPackage,readRecord,fileHash,packageSize,ensureSpace} from './content-package.mjs';
import {inspectRecord,recordKey,applyRecord,imageTypes,imageSignature} from './content-transfer-records.mjs';
const failure=message=>{throw Object.assign(new Error(message),{publicMessage:message});};
const get=(db,id)=>db.prepare('SELECT * FROM content_transfers WHERE id=?').get(id);
const set=(db,id,status,summary={})=>db.prepare('UPDATE content_transfers SET status=?,summary=?,version=version+1,updated_at=? WHERE id=?').run(status,JSON.stringify(summary),Date.now(),id);
function summary(db,id){const result={new:0,existing:0,invalid:0,created:0,error:0,kinds:{}};for(const r of db.prepare('SELECT kind,state,COUNT(*) n FROM content_transfer_items WHERE transfer_id=? GROUP BY kind,state').all(id)){result[r.state]=(result[r.state]||0)+r.n;result.kinds[r.kind]??={};result.kinds[r.kind][r.state]=r.n;}return result;}
function exportRows(source,kind,after,limit,options){
 if(kind==='posts'&&!options.posts||kind==='pages'&&!options.pages)return [];
 const table={albums:'media_albums'}[kind]||kind;
 const rows=source.prepare(`SELECT * FROM ${table} WHERE id>? ORDER BY id LIMIT ?`).all(after,limit);
 return rows.map(row=>{
  let p;
  if(kind==='posts')p={id:row.id,title:row.title,slug:row.slug,content:row.content,excerpt:row.excerpt,category_id:row.category_id,cover:row.cover,created_at:row.created_at,tags:source.prepare('SELECT tag_id FROM post_tags WHERE post_id=? ORDER BY tag_id').all(row.id).map(r=>r.tag_id),sponsored:!!source.prepare('SELECT 1 FROM partnership_publications WHERE post_id=?').get(row.id)};
  if(kind==='pages')p={id:row.id,title:row.title,slug:row.slug,content:row.content,created_at:row.created_at};
  if(kind==='categories')p={id:row.id,name:row.name,description:row.description,slug:row.slug};
  if(kind==='tags')p={id:row.id,name:row.name,normalized:row.normalized,description:row.description};
  if(kind==='media')p={id:row.id,filename:row.filename,sha256:row.sha256,mime:row.mime,alt:row.alt,title:row.title,caption:row.caption,description:row.description};
  if(kind==='albums')p={id:row.id,name:row.name,items:source.prepare('SELECT media_id FROM media_album_items WHERE album_id=? ORDER BY position').all(row.id).map(r=>r.media_id)};
  const payload=JSON.stringify(p);if(Buffer.byteLength(payload)>MAX_RECORD)failure('Bir içerik kaydı 2 MB sınırını aşıyor. Bu içeriği ayrı aktarın.');return {id:row.id,payload};
 });
}
async function prepareLocalMedia(pkg,record,transferId){
 if(record.kind!=='media')return;
 const p=record.payload,file=pkg.prepare('SELECT * FROM files WHERE name=?').get(p.filename);if(!file||!imageTypes[p.mime])return;
 const verified=join(transferPath(DATA_DIR,transferId,'media'),p.filename),target=join(DATA_DIR,'media',file.sha.slice(0,24)+'.'+imageTypes[p.mime]);
 try{const existing=await lstat(target);if(!existing.isFile()||await fileHash(target)!==file.sha)failure('Görsel dosya adı çakışıyor. Mevcut dosya korunuyor.');return;}catch(error){if(error.code!=='ENOENT')throw error;}
 await mkdir(join(DATA_DIR,'media'),{recursive:true});
 const temp=target+'.'+transferId+'.pending';await copyFile(verified,temp);await chmod(temp,0o600);
 const handle=await open(temp,'r');try{await handle.sync();}finally{await handle.close();}
 try{await link(temp,target);}catch(error){if(error.code!=='EEXIST')throw error;if(await fileHash(target)!==file.sha)failure('Mevcut görsel korunuyor; dosya adı çakıştı.');}finally{await unlink(temp).catch(()=>{});}
}
// The sole background worker can get the same PID after container replacement.
// Distinguish that case from another lease within this same running process.
const workerInstance=randomBytes(16).toString('hex');
// A process lock complements the DB lease for private package files: an old
// process cannot keep writing the same file after another worker takes its lease.
export async function runContentTransferChunk(job,options){
 const row=get(options.queue.db,job.payload.transferId);
 if(!row||['cancelled','expired'].includes(row.status))return runChunk(job,options);
 const path=transferPath(DATA_DIR,row.id).replace('/package.arena','/worker.lock'),temporary=path+'.'+randomBytes(8).toString('hex')+'.pending';
 const handle=await open(temporary,'wx',0o600);try{await handle.writeFile(JSON.stringify({pid:process.pid,owner:job.owner,instance:workerInstance}));await handle.sync();}finally{await handle.close();}
 try{await link(temporary,path);}
 catch(error){
  if(error.code!=='EEXIST')throw error;
  let previous;try{previous=JSON.parse(await readFile(path,'utf8'));}catch{return false;}
  if(!Number.isSafeInteger(previous.pid)||previous.pid<1)return false;
  const reused=previous.pid===process.pid&&/^[a-f0-9]{32}$/.test(previous.instance)&&previous.instance!==workerInstance;
  if(!reused){
   try{process.kill(previous.pid,0);return false;}catch(error){if(error.code!=='ESRCH')return false;}
  }
  await rm(path,{force:true});return false;
 }finally{await rm(temporary,{force:true}).catch(()=>{});}
 try{return await runChunk(job,options);}finally{await rm(path,{force:true}).catch(()=>{});}
}
async function runChunk(job,{queue,batchSize=20,beforeWrite=()=>{}}){
 const db=queue.db,id=job.payload.transferId,row=get(db,id);if(!row)return queue.commit(job,{done:true,phase:'Aktarım bulunamadı'});
 const c=job.checkpoint,packagePath=transferPath(DATA_DIR,id),snapshot=transferPath(DATA_DIR,id,'snapshot.sqlite'),options=JSON.parse(row.options);
 const commit=(changes,status,details,write=()=>{})=>{beforeWrite(job);return queue.commit(job,changes,()=>{
  const current=get(db,id);if(!current||['cancelled','expired'].includes(current.status))throw new Error('Transfer stopped');write();if(status)set(db,id,status,details??JSON.parse(current.summary));
 });};
 if(['cancelled','expired'].includes(row.status)){await rm(packagePath,{force:true});await rm(snapshot,{force:true});return queue.commit(job,{done:true,phase:'Aktarım durduruldu'},()=>db.prepare('UPDATE content_transfers SET summary=? WHERE id=?').run(JSON.stringify(summary(db,id)),id));}
 if(job.operation==='content-export'){
  if(!c.stage){
   await rm(snapshot,{force:true});await rm(packagePath,{force:true});
   let touched=0;const started=Date.now();
   await backup(db,snapshot,{rate:256,progress:()=>{if(Date.now()-started>60000)failure('Anlık görüntü alınamadı. Daha sakin bir zamanda yeniden deneyin.');if(Date.now()-touched>1000){if(get(db,id)?.status==='cancelled')throw new Error('Transfer stopped');queue.heartbeat();if(!queue.commit(job,{phase:'Tutarlı içerik görüntüsü hazırlanıyor'}))throw new Error('Lease lost');touched=Date.now();}}});await chmod(snapshot,0o600);
   const source=new DatabaseSync(snapshot,{readOnly:true});let total=0;try{for(const kind of KINDS){if(kind==='posts'&&!options.posts||kind==='pages'&&!options.pages)continue;total+=source.prepare('SELECT COUNT(*) n FROM '+(kind==='albums'?'media_albums':kind)).get().n;}}finally{source.close();}
   if(total>200000)failure('Bu pakette çok fazla kayıt var. İçerik türlerini ayrı dışa aktarın.');
   const pkg=createPackage(packagePath,{format:'arenaturka-content-v2',id,createdAt:new Date().toISOString(),kinds:KINDS,files:options.files});pkg.close();await chmod(packagePath,0o600);
   return commit({checkpoint:{stage:'export-records',kind:0,after:0,seq:0},total,phase:'İçerikler pakete yazılıyor'},'exporting');
  }
  if(c.stage==='export-records'){
   if(c.kind>=KINDS.length)return commit({checkpoint:{stage:'export-files',after:0,offset:0},phase:options.files?'Görseller paketleniyor':'Paket tamamlanıyor'},'exporting');
   const source=new DatabaseSync(snapshot,{readOnly:true}),pkg=new DatabaseSync(packagePath);let rows;
   try{rows=exportRows(source,KINDS[c.kind],c.after,batchSize,options);pkg.exec('BEGIN');for(let i=0;i<rows.length;i++)pkg.prepare('INSERT OR REPLACE INTO records VALUES(?,?,?,?,?)').run(c.seq+i+1,KINDS[c.kind],String(rows[i].id),rows[i].payload,hash(rows[i].payload));pkg.exec('COMMIT');}finally{source.close();pkg.close();}
   await packageSize(packagePath);
   return commit({checkpoint:rows.length?{...c,after:rows.at(-1).id,seq:c.seq+rows.length}:{...c,kind:c.kind+1,after:c.kind+1===3?'':0},processed:c.seq+rows.length,phase:'İçerikler pakete yazılıyor'},'exporting');
  }
  if(c.stage==='export-finalize'){const size=await packageSize(packagePath);await rm(snapshot,{force:true});return commit({done:true,phase:'Paket indirilmeye hazır',processed:job.total,result:{bytes:size}},'ready',{bytes:size},()=>db.prepare('UPDATE content_transfers SET size=? WHERE id=?').run(size,id));}
  if(c.stage==='export-files'){
   const source=new DatabaseSync(snapshot,{readOnly:true});let media;try{media=options.files?source.prepare('SELECT id,filename FROM media WHERE id>? ORDER BY id LIMIT 1').get(c.after):null;}finally{source.close();}
   if(!media)return commit({checkpoint:{stage:'export-finalize'},phase:'Paket tamamlanıyor'},'exporting');
   if(!safeName(media.filename))failure('Görsel dosya adı geçersiz.');
   const path=join(DATA_DIR,'media',media.filename),info=await lstat(path);if(!info.isFile()||info.size>100*1024*1024)failure('Bir görsel okunamıyor veya 100 MB sınırını aşıyor.');
   const input=await open(path,'r'),pkg=new DatabaseSync(packagePath);let offset=c.offset;
   try{pkg.exec('BEGIN');for(let i=0;i<batchSize&&offset<info.size;i++){const bytes=Buffer.alloc(Math.min(FILE_CHUNK,info.size-offset));const result=await input.read(bytes,0,bytes.length,offset);if(result.bytesRead!==bytes.length)failure('Görsel dosyası işlem sırasında değişti.');pkg.prepare('INSERT OR REPLACE INTO chunks VALUES(?,?,?,?)').run(media.filename,offset,bytes,hash(bytes));offset+=bytes.length;}pkg.exec('COMMIT');}finally{await input.close();pkg.close();}
   await packageSize(packagePath);
   if(offset>=info.size){const sha=await fileHash(path),p=new DatabaseSync(packagePath);try{p.prepare('INSERT OR REPLACE INTO files VALUES(?,?,?)').run(media.filename,info.size,sha);}finally{p.close();}return commit({checkpoint:{...c,after:media.id,offset:0},phase:'Görseller paketleniyor'},'exporting');}
   return commit({checkpoint:{...c,offset},phase:'Görseller paketleniyor'},'exporting');
  }
 }
 if(job.operation==='content-check'){
  if(!c.stage||c.stage==='assemble'){
   const offset=c.offset||0,chunk=db.prepare('SELECT * FROM content_transfer_chunks WHERE transfer_id=? AND offset=?').get(id,offset);
   if(!chunk){if(offset!==row.size)failure('Dosya yüklemesi eksik.');return commit({checkpoint:{stage:'check-header'},phase:'Paket yapısı kontrol ediliyor'},'checking');}
   const input=await open(transferPath(DATA_DIR,id,`upload-${offset}-${chunk.sha}`),'r'),output=await open(packagePath,offset?'r+':'w',0o600);
   try{let at=0;while(at<chunk.size){const bytes=Buffer.alloc(Math.min(FILE_CHUNK,chunk.size-at));const result=await input.read(bytes,0,bytes.length,at);if(result.bytesRead!==bytes.length)failure('Dosya parçası eksik.');await output.write(bytes,0,bytes.length,offset+at);at+=bytes.length;}await output.sync();}finally{await input.close();await output.close();}
   const committed=commit({checkpoint:{stage:'assemble',offset:offset+chunk.size},processed:offset+chunk.size,total:row.size,phase:'Yüklenen parçalar birleştiriliyor'},'checking');
   if(committed)await rm(transferPath(DATA_DIR,id,`upload-${offset}-${chunk.sha}`),{force:true});return committed;
  }
  const {db:pkg}=openPackage(packagePath);
  try{
   if(c.stage==='check-header'){
    const pageBytes=pkg.prepare('PRAGMA page_count').get().page_count*pkg.prepare('PRAGMA page_size').get().page_size;if(pageBytes!==(await stat(packagePath)).size)failure('Paket dosya boyutu yapısıyla uyuşmuyor.');
    const n=pkg.prepare('SELECT COUNT(*) n,COALESCE(MIN(seq),1) first,COALESCE(MAX(seq),0) last FROM records').get();
    if(n.n>200000||n.first!==1||n.last!==n.n)failure('Paket kayıt sırası veya sayısı geçersiz.');
    const files=pkg.prepare('SELECT COUNT(*) n,COALESCE(SUM(size),0) bytes,COALESCE(MAX(size),0) largest,COALESCE(MIN(size),0) smallest FROM files').get();
    if(files.n>20000||files.bytes>MAX_PACKAGE||files.largest>100*1024*1024||files.smallest<0)failure('Görsel boyutu sınırı aşıldı.');
    if(pkg.prepare('SELECT 1 FROM chunks c WHERE NOT EXISTS(SELECT 1 FROM files f WHERE f.name=c.name) LIMIT 1').get())failure('Paket görsel bağlantıları geçersiz.');
    return commit({checkpoint:{stage:'check-records',seq:0,rank:0},processed:0,total:n.n,phase:'Kayıtlar kontrol ediliyor'},'checking',{total:n.n,files:files.n});
   }
   if(c.stage==='check-records'){
    const records=[];let bytes=0,rank=c.rank;
    for(let i=0;i<batchSize;i++){
     const record=readRecord(pkg,c.seq+records.length+1);if(!record)break;
     const nextRank=KINDS.indexOf(record.kind);if(nextRank<rank)failure('Paket bağımlılık sırası geçersiz.');
     if(records.length&&(nextRank!==rank||bytes+record.bytes>MAX_RECORD))break;
     rank=nextRank;bytes+=record.bytes;
     records.push({...record,check:inspectRecord(db,pkg,id,record.kind,record.payload),key:recordKey(record.kind,record.payload),label:String(record.payload.title||record.payload.name||record.payload.filename||record.source_id).slice(0,300)});
    }
    if(!records.length)return commit({checkpoint:{stage:'check-files',after:'',offset:0},phase:'Görseller doğrulanıyor'},'checking');
    const last=records.at(-1);
    return commit({checkpoint:{...c,seq:last.seq,rank},processed:last.seq,phase:'Kayıtlar kontrol ediliyor'},'checking',undefined,()=>{
     for(const record of records)db.prepare('INSERT INTO content_transfer_items(transfer_id,seq,kind,source_id,state,target_id,detail,lookup_key,label) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(transfer_id,seq) DO UPDATE SET state=excluded.state,target_id=excluded.target_id,detail=excluded.detail,lookup_key=excluded.lookup_key,label=excluded.label').run(id,record.seq,record.kind,record.source_id,record.check.state,record.check.target,record.check.detail,record.key,record.label);
    });
   }
   if(c.stage==='check-files'){
    const file=pkg.prepare('SELECT * FROM files WHERE name>? ORDER BY name LIMIT 1').get(c.after);
    if(!file){const result=summary(db,id);return commit({done:true,phase:'Önizleme hazır',result},'preview',result);}
    if(!safeName(file.name)||!Number.isSafeInteger(file.size)||file.size<1||!/^[a-f0-9]{64}$/.test(file.sha))failure('Görsel kaydı geçersiz.');
    await mkdir(transferPath(DATA_DIR,id,'media'),{recursive:true,mode:0o700});const target=join(transferPath(DATA_DIR,id,'media'),file.name),out=await open(target,c.offset?'r+':'w',0o600);let offset=c.offset;
    try{for(let i=0;i<batchSize&&offset<file.size;i++){
     const meta=pkg.prepare('SELECT length(data) bytes FROM chunks WHERE name=? AND pos=?').get(file.name,offset);if(!meta||meta.bytes<1||meta.bytes>FILE_CHUNK||offset+meta.bytes>file.size)failure('Görsel parçası eksik veya çok büyük.');
     const part=pkg.prepare('SELECT data,sha FROM chunks WHERE name=? AND pos=?').get(file.name,offset),data=Buffer.from(part.data);if(hash(data)!==part.sha)failure('Görsel bütünlüğü doğrulanamadı.');
     await out.write(data,0,data.length,offset);offset+=data.length;
    }await out.sync();}finally{await out.close();}
    if(offset===file.size){if(await fileHash(target)!==file.sha)failure('Görsel dosyası doğrulanamadı.');const record=pkg.prepare("SELECT payload FROM records WHERE kind='media' AND json_extract(payload,'$.filename')=? AND length(payload)<=? LIMIT 1").get(file.name,MAX_RECORD);if(!record)failure('Görselin içerik kaydı yok.');const meta=JSON.parse(record.payload),head=Buffer.alloc(16),handle=await open(target,'r');try{await handle.read(head,0,16,0);}finally{await handle.close();}if(!imageSignature(head,meta.mime))failure('Görsel dosyasının türü içeriğiyle uyuşmuyor.');if(pkg.prepare('SELECT 1 FROM chunks WHERE name=? AND (pos<0 OR pos>=?) LIMIT 1').get(file.name,file.size))failure('Görselde fazladan parça var.');return commit({checkpoint:{...c,after:file.name,offset:0},phase:'Görseller doğrulanıyor'},'checking');}
    return commit({checkpoint:{...c,offset},phase:'Görseller doğrulanıyor'},'checking');
   }
  }finally{pkg.close();}
 }
 if(job.operation==='content-import'){
  const {db:pkg}=openPackage(packagePath);
  try{
   const seq=c.seq||0,record=readRecord(pkg,seq+1);
   if(!record){const result=summary(db,id),committed=commit({done:true,phase:'İçeri aktarma tamamlandı',result},'completed',result);pkg.close();if(committed)await rm(packagePath.replace('/package.arena',''),{recursive:true,force:true}).catch(()=>{});return committed;}
   const item=db.prepare('SELECT * FROM content_transfer_items WHERE transfer_id=? AND seq=?').get(id,record.seq);if(!item)failure('Kontrol edilmiş kayıt bulunamadı.');
   if(item.state==='new'&&record.kind==='media')await prepareLocalMedia(pkg,record,id);
   return commit({checkpoint:{seq:record.seq},processed:record.seq,total:pkg.prepare('SELECT COUNT(*) n FROM records').get().n,phase:'İçerikler taslak olarak aktarılıyor'},'importing',undefined,()=>{
    if(['new','existing'].includes(item.state)){
     const table=item.kind==='albums'?'media_albums':item.kind;
     const result=item.state==='existing'?(db.prepare('SELECT 1 FROM '+table+' WHERE id=?').get(item.target_id)?{state:'existing',target:item.target_id,detail:'Mevcut kayıt korundu.'}:{state:'invalid',target:'',detail:'Önizlemedeki mevcut kayıt sonradan silindi. Yeniden oluşturulmadı.'}):applyRecord(db,pkg,row,record,job.payload.authorId);db.prepare('UPDATE content_transfer_items SET state=?,target_id=?,detail=? WHERE transfer_id=? AND seq=?').run(result.state,result.target,result.detail,id,record.seq);
    }
   });
  }finally{if(pkg.isOpen)pkg.close();}
 }
 throw new Error('Unsupported transfer checkpoint');
}
