import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'arena-phase1-test-'));
process.env.ARENA_PERFORMANCE='1';
const {db,all,one,run,postSelect,cardSelect}=await import('../src/lib/db.mjs');
const {withRequestPerformance,performanceSnapshot}=await import('../src/lib/request-performance.mjs');
const {mediaMetadataForUrl,preloadMediaMetadata}=await import('../src/lib/media-lookup.mjs');
const {mediaReferenceKey}=await import('../src/lib/asset-identity.mjs');
const {postData}=await import('../src/lib/theme.mjs');
const cloud='https://res.cloudinary.com/dr0lghkx2/image/upload/v123/arena/test.png';
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'qa','QA',1)");run("INSERT INTO categories VALUES(1,'QA','','qa')");
for(const id of [1,2])run('INSERT INTO media(id,filename,sha256,mime,size,created_at,alt,cloudinary_url) VALUES(?,?,?,?,?,?,?,?)',id,`alias${id}.png`,'hash'+id,'image/png',100,1,'alt-'+id,cloud);
function original(url){if(!url)return null;let filename='';try{const u=new URL(url,'https://arenaturka.com');if(u.pathname.startsWith('/media/')&&['arenaturka.com','www.arenaturka.com','localhost','127.0.0.1'].includes(u.hostname))filename=u.pathname.slice(7);}catch{}return one('SELECT * FROM media WHERE filename=? OR cloudinary_url=? OR original_url=? ORDER BY id DESC LIMIT 1',filename,url,url)||all('SELECT * FROM media').find(m=>['/media/'+m.filename,m.original_url,m.cloudinary_url].filter(Boolean).some(v=>mediaReferenceKey(v)===mediaReferenceKey(url)))||null;}
test('batch media lookup preserves direct, normalized, duplicate and missing precedence',async()=>{
 const urls=[cloud,cloud.replace('/v123/','/c_limit,w_640,f_webp/v999/').replace('.png','.webp'),'/media/alias1.png','https://www.arenaturka.com/media/alias2.png','/media/alias1.png?q=1','https://unknown.test/image.png','',null];
 const expected=urls.map(original);
 await withRequestPerformance('/',async()=>{preloadMediaMetadata(urls);assert.deepEqual(urls.map(mediaMetadataForUrl),expected);assert.deepEqual(urls.map(mediaMetadataForUrl),expected);});
 const metric=performanceSnapshot().routes.home.at(-1);assert.ok(metric.sqlCount<=3,JSON.stringify(metric));
 await withRequestPerformance('/',async()=>{assert.equal(mediaMetadataForUrl(cloud).alt,'alt-2');run("UPDATE media SET alt='changed' WHERE id=2");assert.equal(mediaMetadataForUrl(cloud).alt,'changed');});
});
test('card projection returns no body but exactly preserves all rendered card values',async()=>{
 const bodies=['','<p>Merhaba &amp; dünya</p>','<script>hidden()</script><p>İstanbul  oyun</p>','<p>'+Array(300).fill('kelime').join(' ')+'</p>'];
 for(let i=0;i<bodies.length;i++)for(const excerpt of ['', 'Özel özet']){
  run('INSERT INTO posts(title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at,cover) VALUES(?,?,?,?,1,1,\'published\',1,1,?)','Haber','test-'+i+'-'+excerpt,bodies[i],excerpt,cloud);
  const id=one('SELECT MAX(id) id FROM posts').id;
  await withRequestPerformance('/',async()=>{const original=one(postSelect+' WHERE p.id=?',id),card=one(cardSelect+' WHERE p.id=?',id);assert.equal(card.content,'');assert.deepEqual(postData(card),postData(original));});
 }
});
test.after(()=>{db.close();rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
test('card metadata is derived only after pagination and reflects changed bodies',async()=>{
 const {cardSummary}=await import('../src/lib/card-summary.mjs');
 const calls=[];
 db.function('arena_card_summary',(id,content,excerpt)=>{calls.push(id);return JSON.stringify(cardSummary(content,excerpt));});
 for(let i=0;i<40;i++)run("INSERT INTO posts(title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,1,1,'published',2,2)",'Sort '+i,'sort-'+i,'<p>'+i+' kelime</p>');
 const clause=" WHERE p.status='published' AND p.category_id=? ORDER BY p.created_at DESC,p.id DESC LIMIT ? OFFSET ?";
 const expected=all(postSelect+clause,1,5,3).map(p=>p.id);
 await withRequestPerformance('/',async()=>{
  const cards=all(cardSelect+clause,1,5,3);assert.deepEqual(cards.map(p=>p.id),expected);assert.deepEqual(calls,expected);
  const id=cards[0].id;run('UPDATE posts SET content=? WHERE id=?','<p>Değişen yeni üç kelime</p>',id);
  assert.deepEqual(JSON.parse(one(cardSelect+' WHERE p.id=?',id).card_summary),cardSummary('<p>Değişen yeni üç kelime</p>',''));
 });
});
