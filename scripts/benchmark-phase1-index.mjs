// Read-only source backup, candidate indexes only in a disposable copy.
import {DatabaseSync,backup} from 'node:sqlite';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
const sourcePath=process.argv[2];if(!sourcePath)throw new Error('Usage: node scripts/benchmark-phase1-index.mjs ISOLATED_SQLITE [RESULT_JSON]');
const directory=mkdtempSync(join(tmpdir(),'arena-phase1-index-'));
const source=new DatabaseSync(resolve(sourcePath),{readOnly:true});
let db;
try{
 await backup(source,join(directory,'index.sqlite'));source.close();
 db=new DatabaseSync(join(directory,'index.sqlite'));
 const category=db.prepare("SELECT category_id FROM posts WHERE status='published' GROUP BY category_id ORDER BY count(*) DESC LIMIT 1").get().category_id;
 const queries={home:["SELECT id,title,slug FROM posts WHERE status='published' ORDER BY created_at DESC,id DESC LIMIT 15",[]],category:["SELECT id,title,slug FROM posts WHERE status='published' AND category_id=? ORDER BY created_at DESC,id DESC LIMIT 10",[category]]};
 const result={sqlite:db.prepare('SELECT sqlite_version() version').get().version,iterations:300,existing:{},candidate:{}};
 const expected={};
 for(const phase of ['existing','candidate']){
  if(phase==='candidate')db.exec('CREATE INDEX phase1_date ON posts(status,created_at DESC,id DESC); CREATE INDEX phase1_category ON posts(category_id,status,created_at DESC,id DESC)');
  for(const [name,[sql,args]]of Object.entries(queries)){
   const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(r=>r.detail),statement=db.prepare(sql),samples=[];
   const rows=JSON.stringify(statement.all(...args));if(phase==='existing')expected[name]=rows;else if(rows!==expected[name])throw new Error('Index changed result ordering');
   for(let i=0;i<300;i++){const start=performance.now();statement.all(...args);samples.push(performance.now()-start);}
   samples.sort((a,b)=>a-b);result[phase][name]={plan,p50Ms:samples[150],p95Ms:samples[284]};
  }
 }
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result,null,2));
}finally{db?.close();try{source.close();}catch{}rmSync(directory,{recursive:true,force:true});}
