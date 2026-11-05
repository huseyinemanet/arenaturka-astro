// Synthetic, isolated v24/v25 comparison. No production paths or data.
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {migrate} from '../src/lib/schema-migrations.mjs';
import {createHtmlInvalidation} from '../src/lib/html-invalidation.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-invalidation-bench-'));
const stats=values=>{values.sort((a,b)=>a-b);return {samples:values.length,p50Ms:values[Math.floor(values.length*.5)],p95Ms:values[Math.floor(values.length*.95)]};};
const sample=(n,fn)=>{const result=[];for(let i=0;i<n;i++){const start=performance.now();fn(i);result.push(performance.now()-start);}return stats(result);};
try{
 const old=join(dir,'v24');mkdirSync(old);const manifest=JSON.parse(readFileSync('src/lib/migrations/manifest.json','utf8'));manifest.migrations=manifest.migrations.slice(0,24);writeFileSync(join(old,'manifest.json'),JSON.stringify(manifest));for(const m of manifest.migrations)writeFileSync(join(old,m.name),readFileSync('src/lib/migrations/'+m.name));
 const result={fixture:'synthetic 1000 posts; sequential WAL writers; warm prepared reads; no HTTP/cache; Mac host, not 384 MiB cgroup',node:process.version,rounds:[]};
 for(const version of [24,25,25,24]){
  const path=join(dir,'db-'+result.rounds.length),db=new DatabaseSync(path);try{
   db.exec('PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;PRAGMA busy_timeout=0');await migrate(db,{directory:old});
   db.exec("BEGIN;INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Fixture',1);INSERT INTO categories VALUES(1,'Fixture','','fixture')");
   const insert=db.prepare("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(?,?,?,'<p>Fixture body.</p>',1,1,1,1)");for(let id=1;id<=1000;id++)insert.run(id,'Title '+id,'fixture-'+id);db.exec('COMMIT');if(version===25)await migrate(db);
   db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
   const update=db.prepare('UPDATE posts SET title=? WHERE id=?');for(let i=0;i<20;i++)update.run('Warm '+i,i+1);
   const cpu=process.cpuUsage(),writes=sample(200,i=>{db.exec('BEGIN IMMEDIATE');for(let n=0;n<20;n++)update.run('Batch '+i+' item '+n,1+(i*20+n)%1000);db.exec('COMMIT');});
   const used=process.cpuUsage(cpu),row={version,writes20: writes,cpuMs:(used.user+used.system)/1000,rssMiB:process.memoryUsage().rss/1048576,walBytes:statSync(path+'-wal').size};
   if(version===25){const store=createHtmlInvalidation(db);row.generationRead=sample(10000,()=>store.token());row.plan=db.prepare('EXPLAIN QUERY PLAN SELECT * FROM html_invalidation WHERE id=1').all().map(r=>r.detail);row.outboxRows=db.prepare('SELECT count(*) n FROM html_invalidation').get().n;}
   result.rounds.push(row);
  }finally{db.close();}
 }
 console.log(JSON.stringify(result,null,2));
}finally{rmSync(dir,{recursive:true,force:true});}
