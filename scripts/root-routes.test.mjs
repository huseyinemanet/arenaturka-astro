import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {DatabaseSync} from 'node:sqlite';
const dir=mkdtempSync(join(tmpdir(),'arena-root-routes-'));process.env.DATA_DIR=dir;
// Rehearse the additive migration against the previous guest-comment schema.
const previous=new DatabaseSync(join(dir,'arena.sqlite'));previous.exec("CREATE TABLE guest_comments(id INTEGER PRIMARY KEY,post_id INTEGER NOT NULL,author_name TEXT NOT NULL,content TEXT NOT NULL,created_at INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',request_hash TEXT UNIQUE NOT NULL);INSERT INTO guest_comments VALUES(1,4313,'Eski ziyaretçi','Korunacak yorum',1,'pending','legacy');");previous.close();
const {db,run,one}=await import('../src/lib/db.mjs');
const {legacyPath,resolvePublicRoute}=await import('../src/lib/public-routes.mjs');
const {structuredData}=await import('../src/lib/seo.mjs');
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'source','Source',1)");run("INSERT INTO categories VALUES(1,'Test','','test')");run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(4313,'Jason Duval','jason-duval','Body',1,1,1,1)");
test('Legacy article/static URLs redirect directly to the root URL preserving relevant parameters',()=>{
 const check=(path,want)=>assert.equal(legacyPath(new URL(path,'https://arenaturka.com')),want);
 check('/yazi/jason-duval','/jason-duval');check('/yazi/jason-duval/?utm_source=test','/jason-duval?utm_source=test');
 check('/yazi/smf-topic-4313','/jason-duval');check('/smf-topic-4313','/jason-duval');
 check('/yazi/jason-duval?sayfa=2&preview=1','/jason-duval/yorumlar/sayfa/2?preview=1');
 check('/yazi/jason-duval/yorumlar/sayfa/2','/jason-duval/yorumlar/sayfa/2');
 check('/jason-duval/yorumlar/sayfa/1','/jason-duval');check('/jason-duval?sayfa=2','/jason-duval/yorumlar/sayfa/2');
 check('/bilgi/hakkimizda','/hakkimizda');check('/bilgi/site-haritasi','/sitemap.xml');check('/site-haritasi','/sitemap.xml');
 check('/jason-duval',null);check('/hakkimizda',null);
});
test('Known legacy topic paths redirect to their current published root URL while unknown paths stay untouched',()=>{
 const check=path=>legacyPath(new URL(path,'https://arenaturka.com'));
 check('/pubg-battlegrounds/pubg-yuksek-islemci-kullanimini-azaltma-yontemleri','/pubg-yuksek-islemci-kullanimini-azaltma-yontemleri');
 check('/dizi-film-onerileri/your-lie-in-april-duygusal-muzik-dolu-ve-sakin-akan-bir-anime','/your-lie-in-april-duygusal-muzik-dolu-ve-sakin-akan-bir-anime');
 check('/donanim/ryzen-5-7500f-alinir-mi','/ryzen-5-7500f-alinir-mi');
 assert.equal(check('/unmapped-category/unmapped-article'),null);
});
test('Root routing keeps archives reserved and preserves article schema and comment pagination',()=>{
 assert.equal(resolvePublicRoute('/jason-duval').kind,'post');assert.equal(resolvePublicRoute('/jason-duval/yorumlar/sayfa/2').page,2);
 assert.equal(resolvePublicRoute('/hakkimizda').kind,'info');assert.equal(resolvePublicRoute('/yorum-kurallari').kind,'info');
 assert.equal(resolvePublicRoute('/haberler').kind,'archive');assert.equal(resolvePublicRoute('/admin'),null);
 const article=structuredData('/jason-duval','Jason Duval','Description').find(s=>s['@type']==='BlogPosting');assert.equal(article.mainEntityOfPage,'https://arenaturka.com/jason-duval');
 const crumbs=structuredData('/jason-duval','Jason Duval','Description')[0].itemListElement;assert.equal(crumbs[1].name,'Haberler');assert.equal(crumbs.at(-1).item,article.mainEntityOfPage);
});
test('Legacy logo redirects to the real asset without accepting other legacy asset paths',()=>{
 const check=path=>legacyPath(new URL(path,'https://arenaturka.com'));
 assert.equal(check('/framer/assets/logo-symbol.svg'),'/tema/assets/logo-symbol.svg');
 assert.equal(check('/framer/assets/logo-symbol.svg?v=1'),'/tema/assets/logo-symbol.svg?v=1');
 for(const path of ['/tema/assets/logo-symbol.svg','/framer/assets/missing.svg','/framer/assets/logo-symbol.svg/extra','/framer/assets/LOGO-symbol.svg'])assert.equal(check(path),null);
});
test('Email migration preserves previous comments and does not expose email in the public view',()=>{
 assert.equal(one('SELECT content,author_email FROM guest_comments WHERE id=1').content,'Korunacak yorum');assert.equal(one('SELECT author_email FROM guest_comments WHERE id=1').author_email,'');
 assert(!Object.keys(one('SELECT * FROM comment_entries WHERE id=-1')).includes('author_email'));
});
test('Management refuses root slugs reserved by site pages without changing posts',async()=>{
 const {POST}=await import('../src/pages/api/manage.ts');const before=one('SELECT COUNT(*) n FROM posts').n,form=new FormData();
 for(const [key,value] of Object.entries({csrf:'valid',action:'save-post',id:'0',title:'Yeni yazı',slug:'hakkimizda',content:'<p>Yazı içeriği</p>',category_id:'1',author_id:'1',status:'published'}))form.set(key,value);
 const response=await POST({request:new Request('https://arenaturka.com/api/manage',{method:'POST',body:form}),locals:{admin:{csrf:'valid'}}});
 assert.equal(response.status,409);assert.equal(one('SELECT COUNT(*) n FROM posts').n,before);
});
test('SMF message links resolve to the correct visible comment page',()=>{
 for(let i=1;i<=31;i++)run("INSERT INTO comments(id,post_id,author_id,author_name,content,created_at) VALUES(?,4313,1,'Source','Comment',?)",7000+i,i);
 assert.equal(legacyPath(new URL('https://arenaturka.com/index.php?topic=4313.msg7031')),'/jason-duval/yorumlar/sayfa/2#yorum-7031');
 assert.equal(legacyPath(new URL('https://arenaturka.com/index.php?topic=4313.msg7001')),'/jason-duval#yorum-7001');
 assert.equal(legacyPath(new URL('https://arenaturka.com/index.php?topic=4313.msg99999')),'/jason-duval');
});
test('Renames preserve every alias directly, reject reuse and roll back atomically',async()=>{
 const {savePostWithHistory,slugOwner}=await import('../src/lib/post-slugs.mjs');
 let post=one('SELECT * FROM posts WHERE id=4313');assert(savePostWithHistory(post,'new-jason',()=>run("UPDATE posts SET slug='new-jason' WHERE id=4313")));
 post=one('SELECT * FROM posts WHERE id=4313');assert(savePostWithHistory(post,'final-jason',()=>run("UPDATE posts SET slug='final-jason' WHERE id=4313")));
 const check=path=>legacyPath(new URL(path,'https://arenaturka.com'));
 assert.equal(check('/jason-duval'),'/final-jason');assert.equal(check('/new-jason'),'/final-jason');assert.equal(check('/yazi/jason-duval'),'/final-jason');assert.equal(check('/jason-duval/yorumlar/sayfa/2?utm_source=test'),'/final-jason/yorumlar/sayfa/2?utm_source=test');
 assert.equal(slugOwner('jason-duval'),4313);assert.equal(savePostWithHistory(null,'jason-duval',()=>assert.fail('must not save')),false);
 assert.throws(()=>savePostWithHistory(post,'rolled-back',()=>{throw new Error('test rollback');}));assert.equal(one("SELECT * FROM post_slug_history WHERE slug='final-jason'"),undefined);
 run("UPDATE posts SET status='draft' WHERE id=4313");assert.equal(check('/jason-duval'),null);run("UPDATE posts SET status='published' WHERE id=4313");
});
test.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
