// Disposable production-sized search benchmark; never opens an existing database.
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-search-bench-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {siteSearch}=await import('../src/lib/site-search.mjs');
try{
 db.exec("BEGIN;INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'t','T',1);INSERT INTO categories VALUES(1,'Oyun','','oyun')");
 const game=db.prepare("INSERT INTO games(id,igdb_id,name,url) VALUES(?,?,?,'')"),alias=db.prepare("INSERT INTO game_aliases VALUES(?,?,?,'igdb','',1)");
 for(let i=1;i<=8200;i++){const name=i===1?'Grand Theft Auto VI':i===2?'Minecraft':'Catalog Game '+i;game.run(i,i,name);alias.run(i,name,name.toLowerCase());}alias.run(1,'GTA 6','gta 6');
 const post=db.prepare("INSERT INTO posts(title,slug,content,search_text,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?, ?,1,1,'published',?,1)");
 const body='Yeni oyun özellikleri ve sistem gereksinimleri hakkında geliştirici açıklamalarını inceleyin. '.repeat(36);
 for(let i=0;i<8000;i++){const title=i%10===0?'GTA 6 sistem gereksinimleri '+i:'Yeni oyun haberi '+i;post.run(title,'haber-'+i,body,title+' '+body,i);}
 db.exec('COMMIT');
 const samples=[];for(const q of ['gta 6','minecraft','minecrfat','sistem gereksinimleri','zzzznotfound']){siteSearch(q);for(let i=0;i<4;i++){const start=performance.now();siteSearch(q);samples.push(performance.now()-start);}}
 samples.sort((a,b)=>a-b);const p95=samples[Math.ceil(samples.length*.95)-1];console.log(JSON.stringify({posts:8000,games:8200,p95Ms:Math.round(p95),maxMs:Math.round(samples.at(-1))}));if(p95>150)process.exitCode=1;
}finally{db.close();rmSync(dir,{recursive:true,force:true});}
