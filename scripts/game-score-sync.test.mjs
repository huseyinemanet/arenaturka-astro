import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ENGINE_VERSION} from '../src/lib/games/detection.mjs';
import {runGameChunk,scheduleGames} from '../src/lib/games/worker.mjs';

test('score sync uses the catalog worker, retries throttling and preserves missing scores and editor overrides',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-score-sync-'));
 process.env.DATA_DIR=dir;
 process.env.ARENA_LOCAL_IGDB_BULK_ONLY='1';
 process.env.ARENA_LOCAL_IGDB_BULK_AVAILABLE='1';
 process.env.IGDB_CLIENT_ID='fixture';
 process.env.IGDB_CLIENT_SECRET='fixture';
 const {db,run,one}=await import('../src/lib/db.mjs');
 try{
  const {jobs}=await import('../src/lib/background-jobs.mjs');
  const {GET,POST}=await import('../src/pages/api/game-score-sync.ts');
  const insert=db.prepare("INSERT INTO games(id,igdb_id,name,url,cover_id,metadata) VALUES(?,?,?,'https://www.igdb.com/games/fixture','fixture',?)");
  for(let id=1;id<=102;id++)insert.run(id,2000+id,'Game '+id,JSON.stringify({summary:'original',userScore:{value:80,count:4},criticScore:{value:75,count:2}}));
  const manual=JSON.stringify({revision:'keep',metadata:{userScore:{value:100,count:5},criticScore:null}});
  run("INSERT INTO settings(key,value) VALUES('game_profile:1',?)",manual);
  run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch',ENGINE_VERSION);
  jobs.heartbeat();
  const locals={admin:{csrf:'valid'}};
  const start=csrf=>POST({locals,request:new Request('https://arenaturka.com/api/game-score-sync',{method:'POST',headers:{'X-CSRF-Token':csrf}})});
  const read=async()=> (await GET({locals}).json()).job;
  assert.equal((await start('wrong')).status,403);
  const started=await (await start('valid')).json();
  assert.equal(started.job.total,102);
  assert.equal((await (await start('valid')).json()).job.id,started.job.id);
  insert.run(103,2103,'Added later',JSON.stringify({}));
  let throttled=true,now=Date.now();
  const client={configured:true,gameScores:async ids=>{
   assert(ids.length<=100);
   if(throttled){throttled=false;throw Object.assign(Error('fixture'),{status:429,retryAfter:2});}
   return ids.filter(id=>id!==2102).map(id=>id===2001?{id,rating:71,rating_count:8}:{id,rating:80,rating_count:4,aggregated_rating:75,aggregated_rating_count:2});
  }};
  async function tick(){
   assert(scheduleGames(jobs,now));
   const job=jobs.claim('score-fixture');
   await runGameChunk(job,{queue:jobs,client,now});
   assert.equal(jobs.get(job.id).status,'succeeded');
  }
  await tick();
  assert.equal((await read()).processed,0);
  assert(!scheduleGames(jobs,now+1000));
  now=one('SELECT next_api_at FROM game_runtime').next_api_at;
  await tick();
  assert.equal((await read()).processed,100);
  now+=1000;
  await tick();
  const result=await read();
  assert.deepEqual([result.status,result.processed,result.changed,result.unchanged,result.unavailable,result.missing],['done',102,1,100,1,1]);
  assert.deepEqual(JSON.parse(one('SELECT metadata FROM games WHERE id=1').metadata),{summary:'original',userScore:{value:71,count:8},criticScore:{value:75,count:2}});
  assert.equal(one("SELECT value FROM settings WHERE key='game_profile:1'").value,manual);
  assert.equal(one('SELECT metadata FROM games WHERE id=103').metadata,'{}');
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
