// Explicit large-file acceptance check. It creates and removes only its own
// isolated directory. No production connection, browser or provider is used.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,statSync} from 'node:fs';
import {open} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=mkdtempSync(join(tmpdir(),'arena-large-transfer-'));process.env.DATA_DIR=dir;
let database;
try{
 const {db}=await import('../src/lib/db.mjs');database=db;
 const {jobs}=await import('../src/lib/background-jobs.mjs');
 const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
 const {createTransfer,acceptChunk,changeTransfer,getTransfer}=await import('../src/lib/content-transfers.mjs');
 const {createPackage,hash,FILE_CHUNK,UPLOAD_CHUNK,MAX_PACKAGE}=await import('../src/lib/content-package.mjs');
 const path=join(dir,'large.arena'),pkg=createPackage(path,{format:'arenaturka-content-v2',id:'e'.repeat(32),kinds:['media'],files:true});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMfoAAAAASUVORK5CYII=','base64');
 for(let file=0;file<6;file++){
  const name=String(file+1).repeat(24)+'.png',size=(file===5?90:80)*1024*1024,h=createHash('sha256');pkg.exec('BEGIN');
  for(let offset=0;offset<size;offset+=FILE_CHUNK){const chunk=Buffer.alloc(Math.min(FILE_CHUNK,size-offset));if(!offset)png.copy(chunk);h.update(chunk);pkg.prepare('INSERT INTO chunks VALUES(?,?,?,?)').run(name,offset,chunk,hash(chunk));}
  const sha=h.digest('hex'),payload=JSON.stringify({id:file+1,filename:name,sha256:sha,mime:'image/png'});pkg.prepare('INSERT INTO records VALUES(?,?,?,?,?)').run(file+1,'media',String(file+1),payload,hash(payload));pkg.prepare('INSERT INTO files VALUES(?,?,?)').run(name,size,sha);pkg.exec('COMMIT');
 }
 pkg.close();const size=statSync(path).size;assert(size<MAX_PACKAGE);assert(size>480*1024*1024);
 let peak=process.memoryUsage().rss;const admin={username:'Large-file test'},transfer=await createTransfer({action:'upload',filename:'large.arena',size},admin),input=await open(path,'r');
 try{for(let offset=0;offset<size;offset+=UPLOAD_CHUNK){const chunk=Buffer.alloc(Math.min(UPLOAD_CHUNK,size-offset));await input.read(chunk,0,chunk.length,offset);await acceptChunk(transfer.id,offset,hash(chunk),chunk);peak=Math.max(peak,process.memoryUsage().rss);}}finally{await input.close();}
 await changeTransfer({action:'finish',id:transfer.id});const owner=jobs.newOwner();let ticks=0;
 while(!['succeeded','failed'].includes(jobs.get(getTransfer(transfer.id).job_id).status)&&ticks++<10000){await processWorkerTick(owner);peak=Math.max(peak,process.memoryUsage().rss);}
 const checked=getTransfer(transfer.id);assert.equal(checked.status,'preview',checked.summary);assert.equal(JSON.parse(checked.summary).new,6);assert.equal(db.prepare('SELECT COUNT(*) n FROM media').get().n,0);
 await assert.rejects(createTransfer({action:'upload',filename:'too-big.arena',size:MAX_PACKAGE+1},admin));
 console.log(JSON.stringify({ok:true,packageBytes:size,packageMiB:Number((size/1024/1024).toFixed(1)),peakRssMiB:Math.ceil(peak/1024/1024),ticks,previewNew:6,liveContentWrites:0}));
}finally{database?.close();rmSync(dir,{recursive:true,force:true});}
