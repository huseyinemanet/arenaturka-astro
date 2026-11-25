import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-discovery-test-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {rssBody,llmsBody,discoveryResponse,xml}=await import('../src/lib/discovery.mjs');
const {robotsBody}=await import('../src/lib/robots.mjs');
const {structuredData,articleSchemaType,sharingImage}=await import('../src/lib/seo.mjs');
const {indexNowTick}=await import('../src/lib/indexnow.mjs');
const {sitemapIndex,sitemapSection}=await import('../src/lib/sitemap.mjs');
const config={origin:'https://arenaturka.com',indexable:true};
const env={INDEXNOW_ENABLED:'1',INDEXNOW_KEY:'local-fixture-key'};
const now=()=>Math.floor(Date.now()/1000);
const reset=()=>{db.exec("DELETE FROM indexnow_outbox;UPDATE indexnow_worker SET lease_until=0,next_at=0;DELETE FROM settings WHERE key='indexnow_enabled'");};
const enable=()=>db.exec("INSERT INTO settings VALUES('indexnow_enabled','1') ON CONFLICT(key) DO UPDATE SET value='1'");
const ready=()=>db.exec('UPDATE indexnow_worker SET lease_until=0,next_at=0;UPDATE indexnow_outbox SET next_at=0');
db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1);INSERT INTO categories VALUES(1,'Test & Oyun','','test');INSERT INTO categories VALUES(2,'Private','','private')");
const insert=db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,'<p>Body</p>','<script>bad</script><p>Summary & detail</p>',1,1,?,1,2)");
insert.run(1,'Title & <x>','public','published');insert.run(2,'Draft secret','draft-secret','draft');
test('RSS escapes text, uses canonical URLs, excludes drafts and has conditional caching',()=>{
 const body=rssBody();assert(body.includes('Title &amp; &lt;x&gt;'));assert(!body.includes('<script>'));assert(!body.includes('Draft secret'));assert(body.includes('https://arenaturka.com/public'));
 const a=discoveryResponse(body,'application/rss+xml');assert.equal(a.headers.get('cache-control'),'public, max-age=300');
 const b=discoveryResponse(body,'application/rss+xml',new Request('https://evil.test/rss.xml',{headers:{'If-None-Match':'W/'+a.headers.get('etag')}}));assert.equal(b.status,304);assert.equal(b.body,null);assert(!body.includes('evil.test'));
});
test('XML output is well-formed even for legacy control characters and lone surrogates',()=>{
 assert.equal(xml('a\u0000b\u000bc\ud800<&'),'abc�&lt;&amp;');
});
test('llms only lists populated public categories and preserves fixed canonical origin',()=>{
 const body=llmsBody();assert(body.includes('/kategori/test-oyun'));assert(!body.includes('Private'));assert(!body.includes('draft-secret'));assert(body.includes('deneysel'));
});
test('robots retains training opt-outs, private paths and sitemap; staging disallows all',()=>{
 const body=robotsBody(config);for(const bot of ['GPTBot','ClaudeBot','Google-Extended'])assert(body.includes('User-agent: '+bot+'\nDisallow: /'));
 assert(body.includes('Disallow: /admin'));assert(body.includes('Sitemap: https://arenaturka.com/sitemap.xml'));assert(body.includes('ai-train=no'));assert(!body.includes('User-agent: OAI-SearchBot'));assert.equal(robotsBody({...config,indexable:false}),'User-agent: *\nDisallow: /\n');
});
test('schema uses provided data without a lookup and only classifies explicit editorial categories',()=>{
 const post={slug:'not-in-db',title:'Explicit',category:'Haberler',author:'Real',author_login:'test',created_at:1,updated_at:2,cover:'/safe.webp'};
 const data=structuredData('/not-in-db','Explicit','Body',{post});assert(data.some(n=>n['@type']==='NewsArticle'));assert.equal(sharingImage('/not-in-db',{post}),'https://arenaturka.com/safe.webp');
 assert.equal(articleSchemaType({...post,source_message_id:1}),'BlogPosting');assert.equal(articleSchemaType({...post,category:'Oyun rehberleri'}),'Article');assert.equal(articleSchemaType({...post,category:'Minecraft'}),'BlogPosting');assert(!data.some(n=>n['@type']==='QAPage'||n.acceptedAnswer));
});
test('outbox defaults off; rollback is atomic; publish/update/rename/unpublish/delete coalesce safely',()=>{
 reset();db.exec("UPDATE posts SET title='Off' WHERE id=1");assert.equal(db.prepare('SELECT count(*) n FROM indexnow_outbox').get().n,0);enable();
 db.exec("BEGIN;UPDATE posts SET title='Rollback' WHERE id=1;ROLLBACK");assert.equal(db.prepare('SELECT count(*) n FROM indexnow_outbox').get().n,0);
 db.exec("UPDATE posts SET title='Changed' WHERE id=1;UPDATE posts SET title='Changed twice' WHERE id=1");assert.equal(db.prepare("SELECT generation FROM indexnow_outbox WHERE path='/public'").get().generation,2);
 db.exec("UPDATE posts SET slug='renamed' WHERE id=1");assert.equal(db.prepare('SELECT count(*) n FROM indexnow_outbox').get().n,2);
 db.exec("UPDATE posts SET status='draft',slug='private-name' WHERE id=1");assert(!db.prepare("SELECT 1 FROM indexnow_outbox WHERE path='/private-name'").get());
 db.exec("UPDATE posts SET status='published' WHERE id=1");assert(db.prepare("SELECT 1 FROM indexnow_outbox WHERE path='/private-name'").get());
 db.exec("UPDATE posts SET title='hidden edit' WHERE id=2");assert(!db.prepare("SELECT 1 FROM indexnow_outbox WHERE path='/draft-secret'").get());
 db.exec("INSERT INTO pages(id,title,slug,content,status,created_at,updated_at) VALUES(900,'page','test-page','public','published',1,2);DELETE FROM pages WHERE id=900");assert(db.prepare("SELECT 1 FROM indexnow_outbox WHERE path='/test-page'").get());
});
test('IndexNow uses a fixed provider, bounded batch, global throttle and accepts 202',async()=>{
 ready();let calls=0;
 const fetcher=async(url,options)=>{calls++;assert.equal(url,'https://api.indexnow.org/indexnow');assert.equal(options.redirect,'error');const body=JSON.parse(options.body);assert.equal(body.keyLocation,config.origin+'/indexnow-key.txt');assert(body.urlList.length<=100);return new Response(null,{status:202});};
 assert(await indexNowTick(db,{env,config,fetcher}));assert.equal(await indexNowTick(db,{env,config,fetcher}),false);assert.equal(calls,1);assert(db.prepare("SELECT count(*) n FROM indexnow_outbox WHERE code='http-202' AND status='done'").get().n>0);assert.equal(db.prepare("SELECT count(*) n FROM indexnow_outbox WHERE status='pending'").get().n,0);
});
test('IndexNow retries 429/network errors, persists state and guards concurrent content edits',async()=>{
 reset();enable();db.exec("UPDATE posts SET title='Retry' WHERE id=1");
 await indexNowTick(db,{env,config,fetcher:async()=>new Response(null,{status:429,headers:{'Retry-After':'120'}})});
 const row=db.prepare("SELECT * FROM indexnow_outbox WHERE path='/private-name'").get();assert.equal(row.status,'pending');assert(row.next_at>=now()+119);assert.equal(row.code,'http-429');
 ready();await indexNowTick(db,{env,config,fetcher:async()=>{throw new Error('sensitive provider detail');}});assert.equal(db.prepare('SELECT code FROM indexnow_outbox').get().code,'network');
 ready();await indexNowTick(db,{env,config,fetcher:async()=>{db.exec("UPDATE posts SET title='Concurrent' WHERE id=1");return new Response(null,{status:200});}});assert.equal(db.prepare('SELECT status FROM indexnow_outbox').get().status,'pending');
 ready();let requests=0;await indexNowTick(db,{env:{},config,fetcher:async()=>requests++});assert.equal(requests,0);
});
test('IndexNow serializes workers and terminates invalid URLs/permanent errors',async()=>{
 ready();let release;const fetcher=()=>new Promise(resolve=>{release=()=>resolve(new Response(null,{status:403}));});
 const running=indexNowTick(db,{env,config,fetcher});assert.equal(await indexNowTick(db,{env,config,fetcher}),false);release();await running;assert.equal(db.prepare('SELECT status FROM indexnow_outbox').get().status,'failed');
 db.prepare("INSERT INTO indexnow_outbox(path,updated_at) VALUES('//evil.test',?)").run(now());ready();await indexNowTick(db,{env,config,fetcher:()=>{throw new Error('should not fetch');}});assert.equal(db.prepare("SELECT code FROM indexnow_outbox WHERE path='//evil.test'").get().code,'invalid-path');
});
test('lastmod ignores timestamp-only writes and sitemap splits without rewriting legacy addresses',async()=>{
 reset();db.exec("UPDATE posts SET status='published',title='Meaningful',updated_at=100 WHERE id=1");
 const modified=db.prepare('SELECT modified_at FROM discovery_modified WHERE post_id=1').get().modified_at;
 db.exec('UPDATE posts SET updated_at=9999999999 WHERE id=1');assert.equal(db.prepare('SELECT modified_at FROM discovery_modified WHERE post_id=1').get().modified_at,modified);
 const xml=await sitemapSection('topics').text();assert(xml.includes(new Date(modified*1000).toISOString()));assert(!xml.includes('draft-secret'));
 db.exec('BEGIN');for(let i=10;i<5011;i++)insert.run(i,'Test','bulk-'+i,'published');db.exec('COMMIT');
 assert((await sitemapIndex().text()).includes('/sitemap-topics-2.xml'));const second=await sitemapSection('topics-2').text();assert.equal((second.match(/<url>/g)||[]).length,2);assert.equal(sitemapSection('topics-999999').status,404);assert.equal(sitemapSection('topics-1').status,404);
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
