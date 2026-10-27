import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
// Always create fresh disposable data, even if the caller supplied DATA_DIR.
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'arena-discovery-fixture-'));
const {db}=await import('../src/lib/db.mjs');
db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Yerel Test',1);INSERT INTO categories VALUES(1,'Minecraft','','minecraft')");
const insert=db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at,cover) VALUES(?,?,?,'<h2>Adimlar</h2><p>Yerel SSR ve performans test icerigi.</p>','Yerel test ozeti',1,1,'published',1,2,'/tema/images/fallback-1280.webp')");
for(let i=1;i<=50;i++)insert.run(i,'Yerel test '+i,'yerel-test-'+i);
const comment=db.prepare("INSERT INTO comments(post_id,author_id,author_name,content,created_at) VALUES(50,1,'Yerel fixture','<p>Yerel sayfalama testi</p>',?)");for(let i=1;i<=31;i++)comment.run(i);db.close();

console.log(process.env.DATA_DIR);
