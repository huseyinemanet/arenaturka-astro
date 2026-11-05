// Synthetic in-memory instrumentation-cost probe; no application database.
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
if(process.argv.includes('--worker')){
 const {DatabaseSync}=await import('node:sqlite');
 const {instrumentDatabase,withRequestPerformance}=await import('../src/lib/request-performance.mjs');
 const db=instrumentDatabase(new DatabaseSync(':memory:'));
 db.exec('CREATE TABLE sample(id INTEGER PRIMARY KEY,value TEXT); INSERT INTO sample VALUES(1,\'fixture\')');
 const request=()=>withRequestPerformance('/',async()=>{for(let i=0;i<10;i++)db.prepare('SELECT value FROM sample WHERE id=?').get(1);});
 for(let i=0;i<100;i++)await request();
 const start=performance.now();for(let i=0;i<1000;i++)await request();
 console.log(JSON.stringify({microsecondsPerRequest:(performance.now()-start)*1000/1000,queriesPerRequest:10}));db.close();
}else{
 const samples={off:[],on:[]};
 for(let repeat=0;repeat<5;repeat++)for(const enabled of [0,1]){
  const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'--worker'],{encoding:'utf8',env:{...process.env,ARENA_PERFORMANCE:String(enabled)}});
  if(child.status!==0)throw new Error('Instrumentation probe failed');
  samples[enabled?'on':'off'].push(JSON.parse(child.stdout).microsecondsPerRequest);
 }
 const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
 console.log(JSON.stringify({samples,medianOffMicroseconds:median(samples.off),medianOnMicroseconds:median(samples.on),addedMicrosecondsPerTenQueryRequest:median(samples.on)-median(samples.off)},null,2));
}
