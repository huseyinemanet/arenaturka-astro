import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {capacityRun} from './capacity-client.mjs';
test('capacity evidence rejects HTTP/network errors and remote targets',async()=>{
 const data=mkdtempSync(join(tmpdir(),'arena-capacity-client-'));const db=new DatabaseSync(join(data,'arena.sqlite'));db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT)');db.close();writeFileSync(join(data,'capacity-routes.json'),JSON.stringify(['/fixture']));let mode='ok',fixtureCalls=0;
 const server=createServer((req,res)=>{if(req.url==='/api/database-capacity'){res.end(JSON.stringify({performance:{totals:{},htmlCache:{enabled:false}}}));return;}if(req.url==='/fixture'&&mode==='network'){req.socket.destroy();return;}const fail=req.url==='/fixture'&&(mode==='http'||mode==='warmup'&&fixtureCalls++===0);res.writeHead(fail?503:200,{'Content-Type':'text/html'});res.end('public fixture');});server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const config={host:'127.0.0.1',port:server.address().port,data,id:'fixture',urls:1,requests:4,concurrency:2,warm:false};
  let result=await capacityRun(config);assert(result.valid);assert(result.latency.p99>=0);assert.equal(result.statuses[200],4);
  mode='http';result=await capacityRun(config);assert(!result.valid);assert.equal(result.latency,null);assert.equal(result.statuses[503],4);
  mode='warmup';fixtureCalls=0;result=await capacityRun({...config,warm:true});assert.equal(result.warmup.errors,1);assert(!result.valid);assert.equal(result.latency,null);assert.equal(result.statuses[200],4);
  mode='network';result=await capacityRun(config);assert(!result.valid);assert.equal(result.latency,null);assert.equal(result.errorDetails.length,4);assert(!JSON.stringify(result).includes('/fixture'));
  await assert.rejects(()=>capacityRun({...config,host:'arenaturka.com'}),/Local benchmark/);
 }finally{await new Promise(r=>server.close(r));rmSync(data,{recursive:true,force:true});}
});
