import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ENGINE_VERSION} from '../src/lib/games/detection.mjs';
import {createIGDB,decodeGame} from '../src/lib/games/igdb.mjs';
import {readBulkImport} from '../src/lib/games/bulk-import.mjs';
import {atomic,putGame} from '../src/lib/games/repository.mjs';
import {runGameChunk,scheduleGames} from '../src/lib/games/worker.mjs';

test('Top 500 preview and queued import enforce eligibility, preserve existing games and resume after throttling',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'arena-game-bulk-'));
 process.env.DATA_DIR=directory;
 process.env.IGDB_CLIENT_ID='fixture';
 process.env.IGDB_CLIENT_SECRET='fixture';
 const {db,run,one}=await import('../src/lib/db.mjs');
 try{
  const {jobs}=await import('../src/lib/background-jobs.mjs');
  const {GET,POST}=await import('../src/pages/api/game-bulk-import.ts');
  const url=new URL('https://arenaturka.com/api/game-bulk-import?adaylar=1');
  const locals={admin:{csrf:'fixture'}};
  const send=(body,csrf='fixture')=>POST({locals,request:new Request(url,{method:'POST',headers:{'X-CSRF-Token':csrf},body:JSON.stringify(body)})});
  const read=()=>GET({locals,url}).json();
  const row=id=>({id,name:'Oyun '+id,url:'https://www.igdb.com/games/fixture-'+id,game_type:{type:id===5?'DLC':'Main Game'},first_release_date:1000,
   summary:'Source summary '+id,storyline:'Source storyline '+id,
   themes:id===2?[{id:42,name:'Erotic'}]:[],keywords:id===3?[{name:'pornography'}]:[]});
  const rank=Array.from({length:600},(_,index)=>index+1);
  rank[105]=4; // A duplicate across popularity pages must not affect the target.
  let throttle=true;
  const client=createIGDB({fetcher:async(raw,options)=>{
   const path=new URL(raw).pathname;
   if(path.endsWith('/token'))return Response.json({access_token:'fixture',expires_in:600});
   if(path.endsWith('/popularity_primitives')){
    assert.match(options.body,/popularity_type = 4; sort value desc/);
    const offset=Number(options.body.match(/offset (\d+)/)[1]);
    if(throttle){throttle=false;return new Response(null,{status:429,headers:{'Retry-After':'2'}});}
    return Response.json(rank.slice(offset,offset+100).map(game_id=>({game_id})));
   }
   const cursor=options.body.match(/where id > (\d+)/);
   if(cursor){
    assert.match(options.body,/sort id asc; limit 25/);
    return Response.json(Array.from({length:25},(_,index)=>row(Number(cursor[1])+index+1)));
   }
   assert.match(options.body,/themes != \(42\)/);
   const ids=options.body.match(/where id = \(([\d,]+)\)/)[1].split(',').map(Number);
   assert(ids.length<=25);
   return Response.json(ids.map(row).reverse()); // Provider details need not preserve rank.
  }});
  let now=Date.now();
  const cycle=async()=>{
   assert(scheduleGames(jobs,now));
   const job=jobs.claim('bulk-fixture');
   await runGameChunk(job,{queue:jobs,client,now});
   assert.equal(jobs.get(job.id).status,'succeeded');
   now+=1000;
  };
  atomic(db,()=>putGame(db,decodeGame(row(1)),now));
  run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch WHERE id=1',ENGINE_VERSION);
  jobs.heartbeat();
  assert.equal((await send({operation:'preview'},'invalid')).status,403);
  assert.equal((await send({operation:'preview'})).status,202);
  assert.equal((await send({operation:'preview'})).status,409);
  await cycle(); // OAuth is its own worker cycle.
  await cycle(); // First popularity request is throttled.
  assert.equal(readBulkImport(db).status,'previewing');
  assert.equal(readBulkImport(db).offset,0);
  assert(!scheduleGames(jobs,now));
  now=one('SELECT next_api_at FROM game_runtime').next_api_at;
  for(let step=0;readBulkImport(db).status==='previewing'&&step<40;step++)await cycle();
  const {job:preview}=await read();
  assert.equal(preview.status,'ready');
  assert.equal(preview.eligible,500);
  const paging=await GET({locals,url:new URL('?sayfa=2',url)}).json();
  assert.equal(paging.page,2);
  assert.match(paging.pagination,/501 kayıttan 26–50 arası/);
  assert.match(paging.pagination,/class="page-numbers current" aria-current="page" aria-label="2\. sayfa/);
  assert.equal(preview.existing,1);
  assert.equal(preview.filtered,2);
  assert.equal(preview.review,1);
  assert.deepEqual(preview.candidates.slice(0,3).map(game=>game.id),[3,4,6]);
  assert.equal(one('SELECT COUNT(*) n FROM games').n,1);
  assert.equal((await send({operation:'import',id:preview.id,ids:[3]})).status,400);
  assert.equal((await send({operation:'import',id:'stale',ids:[4]})).status,409);
  const ids=preview.candidates.filter(game=>!game.review).map(game=>game.id).filter(id=>id!==6);
  atomic(db,()=>putGame(db,decodeGame({...row(4),name:'Existing edit'}),now));
  assert.equal((await send({operation:'import',id:preview.id,ids})).status,202);
  await cycle();
  assert.equal((await read()).job.processed,20);
  for(let step=0;readBulkImport(db).status==='importing'&&step<30;step++)await cycle();
  const {job:done}=await read();
  assert.equal(done.status,'done');
  assert.equal(done.added,498);
  assert.equal(done.skipped,1);
  const imported=JSON.parse(one('SELECT metadata FROM games WHERE igdb_id=7').metadata);
  assert.equal(imported.summary,'Source summary 7');
  assert.equal(imported.storyline,'Source storyline 7');
  assert.equal(one('SELECT name FROM games WHERE igdb_id=4').name,'Existing edit');
  assert.equal(one('SELECT COUNT(*) n FROM games WHERE igdb_id IN (2,3,5,6)').n,0);
  assert.equal((await send({operation:'preview',source:'catalog',target:75})).status,400);
  assert.equal((await send({operation:'preview',source:'catalog',target:100})).status,202);
  for(let step=0;readBulkImport(db).status==='previewing'&&step<35;step++)await cycle();
  const {job:catalog}=await read();
  assert.equal(catalog.status,'ready');
  assert.equal(catalog.source,'catalog');
  assert.equal(catalog.eligible,100);
  assert.equal(catalog.candidates.find(game=>!game.review).id,6);
  const cursor=readBulkImport(db).cursor;
  assert.equal(catalog.candidates.at(-1).id,cursor);
  assert.equal((await send({operation:'import',id:catalog.id,ids:[6]})).status,202);
  await cycle();
  const catalogGame=JSON.parse(one('SELECT metadata FROM games WHERE igdb_id=6').metadata);
  assert.equal(catalogGame.summary,'Source summary 6');
  assert.equal(catalogGame.storyline,'Source storyline 6');
  assert.equal((await send({operation:'preview',source:'catalog',target:250})).status,202);
  assert.equal(readBulkImport(db).cursor,cursor);
  await cycle();
  assert.equal(readBulkImport(db).cursor,cursor+25);
 }finally{
  db.close();
  rmSync(directory,{recursive:true,force:true});
 }
});
