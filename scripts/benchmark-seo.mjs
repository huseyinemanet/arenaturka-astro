// Isolated synthetic workload; never opens the application data directory.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
const dir=mkdtempSync(join(tmpdir(),'arena-geo-bench-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
try{
 db.prepare("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)").run();
 db.prepare("INSERT INTO categories VALUES(1,'Test','','test')").run();
 const insert=db.prepare("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,'<p>Public content</p>',1,1,'published',1,2)");
 db.exec('BEGIN');for(let i=1;i<=3174;i++)insert.run(i,'Title '+i,'post-'+i);db.exec('COMMIT');
 const {structuredDataDocument}=await import('../src/lib/seo.mjs');
 const {sitemapSection}=await import('../src/lib/sitemap.mjs');
 const post=db.prepare("SELECT p.*,m.display_name author,m.login author_login,c.name category FROM posts p JOIN members m ON m.id=p.author_id JOIN categories c ON c.id=p.category_id WHERE p.id=1").get();
 const measure=async(fn,n)=>{for(let i=0;i<10;i++)await fn();const a=performance.now();let body;for(let i=0;i<n;i++)body=await fn();return {meanMs:+((performance.now()-a)/n).toFixed(3),bytes:Buffer.byteLength(body)};};
 console.log(JSON.stringify({schema:await measure(()=>JSON.stringify(structuredDataDocument('/post-1','Title 1','Public content',{post})),300),sitemap:await measure(()=>sitemapSection('topics').text(),30)},null,2));
}finally{db.close();rmSync(dir,{recursive:true,force:true});}
