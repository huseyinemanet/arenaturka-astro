import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-transfers-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {createHtmlInvalidation}=await import('../src/lib/html-invalidation.mjs');
const invalidation=createHtmlInvalidation(db);
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
const {createTransfer,acceptChunk,changeTransfer,getTransfer}=await import('../src/lib/content-transfers.mjs');
const {hash,transferPath,openPackage,UPLOAD_CHUNK,createPackage}=await import('../src/lib/content-package.mjs');
const {contentHistory,contentVersion,withContentWrite}=await import('../src/lib/content-history.mjs');
const {POST}=await import('../src/pages/api/content-transfers/index');
const owner=jobs.newOwner(),admin={csrf:'test',username:'Test admin'};
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
async function drain(id:string){for(let i=0;i<10000;i++){const row=getTransfer(id),job=jobs.get(row.job_id);if(['succeeded','failed'].includes(job.status))return row;await processWorkerTick(owner);}throw new Error('Did not finish');}
async function upload(path:string){const data=readFileSync(path),row=await createTransfer({action:'upload',filename:'test.arena',size:data.length},admin);for(let offset=0;offset<data.length;offset+=UPLOAD_CHUNK){const chunk=data.subarray(offset,offset+UPLOAD_CHUNK);await acceptChunk(row.id,offset,hash(chunk),chunk);}await changeTransfer({action:'finish',id:row.id});return drain(row.id);}
let exported:string,originalPost:number;
test('Export produces a private content-only package; import previews then creates guarded drafts and media',async()=>{
 run('DELETE FROM pages');
 run("INSERT INTO members(id,login,display_name,email,registered_at) VALUES(1,'author','Author','PRIVATE-EMAIL@example.test',1)");
 run("INSERT INTO categories(id,name,slug) VALUES(1,'Games','games')");run("INSERT INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(1,'Test','test','t',0,1)");
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMfoAAAAASUVORK5CYII=','base64'),filename='a'.repeat(24)+'.png';mkdirSync(join(dir,'media'));writeFileSync(join(dir,'media',filename),png);
 run('INSERT INTO media(id,filename,sha256,mime,size,created_at) VALUES(1,?,?,?,?,1)',filename,hash(png),'image/png',png.length);
 run("INSERT INTO media_albums(id,name,created_at,updated_at) VALUES(?, 'Album',1,1)",'b'.repeat(32));run('INSERT INTO media_album_items VALUES(?,1,0)','b'.repeat(32));
 const saved=withContentWrite('post',0,0,'Author','save',()=>{const id=Number(run("INSERT INTO posts(title,slug,content,category_id,author_id,status,created_at,updated_at,cover) VALUES('Story','story',?,1,1,'published',1,1,?)",'<p>Body<img src="/media/'+filename+'"></p>','/media/'+filename).lastInsertRowid);run('INSERT INTO post_tags VALUES(?,1)',id);return {id};});originalPost=saved.id;
 withContentWrite('page',0,0,'Author','save',()=>({id:Number(run("INSERT INTO pages(title,slug,content,status,footer_visible,created_at,updated_at) VALUES('Page','test-page','<p>Page</p>','published',1,1,1)").lastInsertRowid)}));
 const row=await createTransfer({action:'export',posts:true,pages:true,files:true},admin);assert.equal((await drain(row.id)).status,'ready');exported=transferPath(dir,row.id);
 assert(!readFileSync(exported).includes(Buffer.from('PRIVATE-EMAIL')));const pkg=openPackage(exported);assert.equal(pkg.db.prepare('SELECT COUNT(*) n FROM records').get().n,6);assert.equal(pkg.db.prepare('SELECT COUNT(*) n FROM files').get().n,1);pkg.db.close();
 const same=await upload(exported);assert.equal(same.status,'preview');assert.equal(JSON.parse(same.summary).existing,6);
 run('DELETE FROM post_tags');run('DELETE FROM posts');run('DELETE FROM pages');run('DELETE FROM media_album_items');run('DELETE FROM media_albums');run('DELETE FROM media');run('DELETE FROM tags');run('DELETE FROM categories');rmSync(join(dir,'media',filename));
 const incoming=await upload(exported);assert.equal(incoming.status,'preview');assert.equal(one('SELECT COUNT(*) n FROM posts').n,0);assert.equal(JSON.parse(incoming.summary).new,6);
 await assert.rejects(changeTransfer({action:'import',id:incoming.id,version:incoming.version-1,confirm:true,authorId:1}),/Önizleme/);
 await changeTransfer({action:'import',id:incoming.id,version:incoming.version,confirm:true,authorId:1});const done=await drain(incoming.id);assert.equal(done.status,'completed');assert.equal(JSON.parse(done.summary).created,6);
 const post=one<{id:number,content:string,status:string,author_id:number}>('SELECT * FROM posts');assert.equal(post.status,'draft');assert.equal(post.author_id,1);assert(post.content.includes(hash(png).slice(0,24)+'.png'));assert(existsSync(join(dir,'media',hash(png).slice(0,24)+'.png')));assert.equal(one('SELECT footer_visible FROM pages').footer_visible,0);assert.equal(one('SELECT status FROM pages').status,'draft');assert.equal(one('SELECT COUNT(*) n FROM post_tags').n,1);assert.equal(contentHistory('post',post.id)[0].operation,'content-import');assert.equal(one('SELECT COUNT(*) n FROM content_write_context').n,0);
 const duplicate=await upload(exported);assert.equal(JSON.parse(duplicate.summary).existing,6);await changeTransfer({action:'import',id:duplicate.id,version:duplicate.version,confirm:true,authorId:1});await drain(duplicate.id);assert.equal(one('SELECT COUNT(*) n FROM posts').n,1);
});
test('Upload resumes idempotently and rejects wrong hashes, offsets, invalid CSRF and unsupported packages',async()=>{
 const data=readFileSync(exported),t=await createTransfer({action:'upload',filename:'test.arena',size:data.length},admin);const first=data.subarray(0,Math.min(UPLOAD_CHUNK,data.length));
 await assert.rejects(acceptChunk(t.id,0,'0'.repeat(64),first),/doğrulanamadı/);await acceptChunk(t.id,0,hash(first),first);assert.equal(await acceptChunk(t.id,0,hash(first),first),first.length);
 const response=await POST({locals:{admin},request:new Request('http://localhost/api/content-transfers',{method:'POST',body:JSON.stringify({action:'export',posts:true}),headers:{'X-CSRF-Token':'wrong'}})} as any);assert.equal(response.status,403);
 await assert.rejects(acceptChunk(t.id,data.length,hash(Buffer.alloc(0)),Buffer.alloc(0)),/doğrulanamadı/);
 await changeTransfer({action:'cancel',id:t.id});await assert.rejects(acceptChunk(t.id,0,hash(first),first),/açık değil/);
 const bad=join(dir,'bad.arena');writeFileSync(bad,Buffer.alloc(1024));const rejected=await upload(bad);assert.equal(rejected.status,'failed');assert.equal(one('SELECT COUNT(*) n FROM posts').n,1);
 const unsafe=join(dir,'unsafe.arena'),p=createPackage(unsafe,{format:'arenaturka-content-v2',id:'c'.repeat(32),kinds:[]});p.exec('CREATE VIEW evil AS SELECT 1');p.close();assert.throws(()=>openPackage(unsafe),/yapısı/);
});
test('A failed import chunk rolls back both content and its checkpoint; retry and cancellation preserve committed work',async()=>{
 const path=join(dir,'resume.arena'),p=createPackage(path,{format:'arenaturka-content-v2',id:'d'.repeat(32),kinds:['categories','posts']});
 const records=[['categories','99',{name:'Resume',slug:'resume-category'}],['posts','99',{title:'Resume story',slug:'resume-story',content:'<p>Text</p>',category_id:99,tags:[]}]] as const;
 records.forEach(([kind,id,payload],i)=>{const json=JSON.stringify(payload);p.prepare('INSERT INTO records VALUES(?,?,?,?,?)').run(i+1,kind,id,json,hash(json));});p.close();
 const preview=await upload(path);assert.equal(preview.status,'preview');await changeTransfer({action:'import',id:preview.id,version:preview.version,confirm:true,authorId:1});
 const failing={...jobs,commit(job:any,changes:any,write=()=>{}){return jobs.commit(job,changes,()=>{write();throw new Error('Simulated interruption');});}};
 const fence=invalidation.token();
 await processWorkerTick(owner,{queue:failing});assert.deepEqual(invalidation.token(),fence);assert.equal(getTransfer(preview.id).status,'failed');assert.equal(one("SELECT COUNT(*) n FROM categories WHERE slug='resume-category'").n,0);assert.equal(jobs.get(getTransfer(preview.id).job_id).checkpoint,'{}');
 await changeTransfer({action:'retry',id:preview.id});await processWorkerTick(owner);assert(!invalidation.current(fence));assert.equal(one("SELECT COUNT(*) n FROM categories WHERE slug='resume-category'").n,1);
 await changeTransfer({action:'cancel',id:preview.id});await processWorkerTick(owner);assert.equal(getTransfer(preview.id).status,'cancelled');assert.equal(one("SELECT COUNT(*) n FROM posts WHERE slug='resume-story'").n,0);assert.equal(JSON.parse(getTransfer(preview.id).summary).created,1);
});
test('Deleting a destination after preview never resurrects it during import',async()=>{
 const preview=await upload(exported),post=one<{id:number}>('SELECT id FROM posts LIMIT 1');
 withContentWrite('post',post.id,contentVersion('post',post.id),'Other editor','delete-post',()=>{run('DELETE FROM post_tags WHERE post_id=?',post.id);run('DELETE FROM posts WHERE id=?',post.id);return {};});
 await changeTransfer({action:'import',id:preview.id,version:preview.version,confirm:true,authorId:1});const result=await drain(preview.id);assert.equal(result.status,'completed');assert.equal(one("SELECT COUNT(*) n FROM posts WHERE slug='story'").n,0);assert(JSON.parse(result.summary).invalid>=1);
});
test('The additive transfer schema remains readable by the previous migration reader',async()=>{
 const {copyFileSync}=await import('node:fs'),{verifyMigrations}=await import('../src/lib/schema-migrations.mjs');
 const previous=join(dir,'reader-v25');mkdirSync(previous);const source=join(process.cwd(),'src/lib/migrations'),manifest=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));manifest.migrations=manifest.migrations.slice(0,25);for(const entry of manifest.migrations)copyFileSync(join(source,entry.name),join(previous,entry.name));writeFileSync(join(previous,'manifest.json'),JSON.stringify(manifest));const result=verifyMigrations(db,{directory:previous});assert.equal(result.readerVersion,25);assert.equal(result.version,37);
});
test('Existing legacy tags are preserved and streamed downloads enforce authorization and byte ranges',async()=>{
 run("INSERT INTO tags(name,normalized,letter,source_usage_count,created_at) VALUES('#Legacy,','legacy-tag','l',0,1)");
 const path=join(dir,'legacy.arena'),pkg=createPackage(path,{format:'arenaturka-content-v2',id:'f'.repeat(32),kinds:['tags']}),payload=JSON.stringify({name:'#Legacy,',normalized:'legacy-tag'});pkg.prepare('INSERT INTO records VALUES(1,?,?,?,?)').run('tags','legacy',payload,hash(payload));pkg.close();const checked=await upload(path);assert.equal(JSON.parse(checked.summary).existing,1);assert.equal(JSON.parse(checked.summary).invalid,0);
 const {GET,PUT}=await import('../src/pages/api/content-transfers/[id]');const id=exported.split('/').at(-2);
 assert.equal((await GET({locals:{},params:{id}} as any)).status,403);
 const response=await GET({locals:{admin},params:{id},url:new URL('http://localhost/api/content-transfers/'+id+'?download=1'),request:new Request('http://localhost',{headers:{Range:'bytes=0-63'}})} as any);assert.equal(response.status,206);assert.equal(response.headers.get('content-length'),'64');assert.deepEqual(Buffer.from(await response.arrayBuffer()),readFileSync(exported).subarray(0,64));
 const uploadRow=await createTransfer({action:'upload',filename:'limited.arena',size:8192},admin);
 const tooLarge=await PUT({locals:{admin},params:{id:uploadRow.id},request:new Request('http://localhost',{method:'PUT',headers:{'X-CSRF-Token':'test','X-Upload-Offset':'0'},body:Buffer.alloc(UPLOAD_CHUNK+1)})} as any);assert.equal(tooLarge.status,413);assert.equal(getTransfer(uploadRow.id).received,0);await changeTransfer({action:'cancel',id:uploadRow.id});
});
test('A live process file lock excludes another lease owner; dead-owner locks recover',async()=>{
 const row=await createTransfer({action:'export',posts:true,pages:false,files:false},admin),lock=transferPath(dir,row.id).replace('/package.arena','/worker.lock');writeFileSync(lock,JSON.stringify({pid:process.pid,owner:'previous-owner'}));await processWorkerTick(owner);assert.equal(existsSync(transferPath(dir,row.id)),false);assert.equal(jobs.get(getTransfer(row.id).job_id).checkpoint,'{}');writeFileSync(lock,JSON.stringify({pid:99999999,owner:'dead-owner'}));await processWorkerTick(owner);assert.equal(existsSync(lock),false);assert.equal((await drain(row.id)).status,'ready');
});
test('A replacement background process recovers a lock with a reused PID',async()=>{
 const row=await createTransfer({action:'export',posts:true,pages:false,files:false},admin);
 const lock=transferPath(dir,row.id).replace('/package.arena','/worker.lock');
 writeFileSync(lock,JSON.stringify({pid:process.pid,owner:'retired',instance:'a'.repeat(32)}));
 await processWorkerTick(owner);
 assert.equal(existsSync(lock),false);
 assert.equal((await drain(row.id)).status,'ready');
});
