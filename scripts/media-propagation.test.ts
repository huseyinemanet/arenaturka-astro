import type {PostRow} from '../src/lib/db-types';
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'media-propagation-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {mediaVersion}=await import('../src/lib/media-history.mjs');
const {saveMediaMetadata:saveMetadata}=await import('../src/lib/media-metadata.mjs');
const saveMediaMetadata=(input:any)=>saveMetadata({...input,version:mediaVersion(Number(input.id))});
const {mediaAliases,propagateMediaHtml}=await import('../src/lib/media-propagation.mjs');
const cloud='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arena/test.png';
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'qa','QA',1)");run("INSERT INTO categories VALUES(1,'QA','','qa')");
for(const id of [1,2])run('INSERT INTO media(id,filename,sha256,mime,size,created_at,alt,cloudinary_url) VALUES(?,?,?,?,?,?,?,?)',id,`alias${id}.png`,'hash'+id,'image/png',100,1,'old',cloud);
const media=one('SELECT * FROM media WHERE id=1'),keys=mediaAliases(media);
const values={id:'1',title:'Library title',alt:'Yeni <alt>',caption:'Yeni & altyazı',description:'Private note'};
function post(id,content,status='published',cover=cloud){run('INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at,cover) VALUES(?,?,?,?,1,1,?,1,1,?)',id,'Haber '+id,'haber-'+id,content,status,cover);}
test('Updates exact asset identity across aliases and variants while preserving unrelated HTML and link wrappers',()=>{
 const html='<p>Önce</p><p><a href="/source"><img src="/media/alias2.png" alt="old" width="500"></a></p><figure class="existing"><img src="'+cloud.replace('/v123/','/c_limit,w_640,f_webp/v999/').replace('.png','.webp')+'"><figcaption>Eski</figcaption></figure><img src="https://other.test/test.png" alt="keep"><p>Sonra</p>';
 const updated=propagateMediaHtml(html,keys,values);
 assert.match(updated,/<figure><a href="\/source"><img[^>]*alt="Yeni &lt;alt&gt;"/);assert.equal((updated.match(/<figcaption>/g)||[]).length,2);assert(!updated.includes('Eski'));assert(updated.includes('<img src="https://other.test/test.png" alt="keep">'));assert(updated.endsWith('<p>Sonra</p>'));
 assert.equal(propagateMediaHtml(updated,keys,values),updated);
 const cleared=propagateMediaHtml(updated,keys,{alt:'',caption:''});assert(!cleared.includes('figcaption'));assert.match(cleared,/alt=""/);
});
test('Adjacent images and images inside text paragraphs keep captions with their own image',()=>{
 const adjacent=propagateMediaHtml('<img src="/media/alias1.png"><img src="/media/alias2.png">',keys,values);
 assert.equal((adjacent.match(/<figure>/g)||[]).length,2);assert(adjacent.includes('</figcaption></figure><figure><img'));
 const mixed=propagateMediaHtml('<p>Önce <a href="/ref"><img src="/media/alias1.png"></a> sonra</p>',keys,values);
 assert(mixed.startsWith('<p>Önce </p><figure><a'));assert(mixed.endsWith('</figure><p> sonra</p>'));
});
const {jobs}=await import('../src/lib/background-jobs.mjs');
const {processWorkerTick}=await import('../src/lib/job-worker.mjs');
const drain=async(id:number)=>{for(let i=0;i<100;i++){const row=jobs.get(id);if(['succeeded','failed'].includes(row.status))return row;await processWorkerTick('media-test',{batchSize:2});}throw new Error('Not finished');};
test('Save queues durable propagation, then chunks update all post states and alias metadata',async()=>{
 post(1,'<p><img src="/media/alias1.png" alt="old"></p>');post(2,'<figure><img src="'+cloud+'"><figcaption>Eski</figcaption></figure>','draft');post(3,'<img src="/media/alias2.png">','archived');post(4,'<p>Dokunma</p>','published','');
 const result=saveMediaMetadata(values);assert.equal(result.job.status,'queued');assert.match(one<PostRow>('SELECT content FROM posts WHERE id=1').content,/alt="old"/);
 const done=await drain(result.job.id);assert.equal(done.status,'succeeded');assert.equal(JSON.parse(done.result).updatedPosts,3);
 for(const id of [1,2,3]){const p=one<PostRow>('SELECT * FROM posts WHERE id=?',id);assert.match(p.content,/Yeni &amp; altyazı/);assert.match(p.content,/Yeni &lt;alt&gt;/);assert.equal(p.updated_at,1);assert(p.search_text.includes('altyaz'));}
 assert.equal(one('SELECT content FROM posts WHERE id=4').content,'<p>Dokunma</p>');assert.equal(one('SELECT alt FROM media WHERE id=2').alt,values.alt);
});
test('A failed chunk rolls back its post writes and checkpoint, persists failure and resumes on retry',async()=>{
 const body=one('SELECT content FROM posts WHERE id=1').content;
 db.exec("CREATE TRIGGER fail_media_propagation BEFORE UPDATE ON posts WHEN OLD.id=2 BEGIN SELECT RAISE(ABORT,'forced failure'); END");
 const saved=saveMediaMetadata({...values,alt:'Retry alt',caption:'Retry caption'});
 const failed=await drain(saved.job.id);assert.equal(failed.status,'failed');assert.equal(failed.error_code,'job-failed');assert.equal(one('SELECT content FROM posts WHERE id=1').content,body);assert.equal(one('SELECT alt FROM media WHERE id=1').alt,'Retry alt');
 db.exec('DROP TRIGGER fail_media_propagation');assert(jobs.retry(saved.job.id));assert.equal((await drain(saved.job.id)).status,'succeeded');
 assert.match(one<PostRow>('SELECT content FROM posts WHERE id=1').content,/Retry alt/);
 await drain(saveMediaMetadata(values).job.id);
});
test('Cover alt resolves Cloudinary URLs and local aliases, including empty decorative alt',async()=>{
 const {postData}=await import('../src/lib/theme.mjs');
 const input={title:'Test',slug:'test',content:'Text',cover:cloud,author:'QA',author_login:'qa',author_id:1,created_at:1};
 assert.equal(postData(input).cover_alt,'Yeni &lt;alt&gt;');assert.equal(postData(input).cover_caption,'Yeni &amp; altyazı');
 await drain(saveMediaMetadata({...values,alt:'',caption:''}).job.id);assert.equal(postData({...input,cover:'/media/alias2.png'}).cover_alt,'');
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
