import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createManualGame} from '../src/lib/games/manual.mjs';
import {atomic,putGame,editAssignment,primaryGame,loadArticle} from '../src/lib/games/repository.mjs';
import {startScoreSync,scoreSyncBatch} from '../src/lib/games/score-sync.mjs';
import {nextTranslation} from '../src/lib/games/enrichment.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-manual-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const input={name:'Yeni Oyun',url:'https://example.com/game',summary:'Resmi adı henüz açıklanmayan proje.',note:'Geçici ad.'};
test('manual entries are distinct, idempotent and excluded from provider work',()=>{
 const id=atomic(db,()=>createManualGame(db,input,'test'));
 assert.equal(atomic(db,()=>createManualGame(db,input,'test')),id);
 const row=db.prepare('SELECT * FROM games WHERE id=?').get(id);
 assert(row.igdb_id<0);assert.equal(row.next_at,Number.MAX_SAFE_INTEGER);
 assert.equal(JSON.parse(row.metadata).catalogSource,'manual');
 assert.equal(db.prepare('SELECT source FROM game_aliases WHERE game_id=?').get(id).source,'local_verified');
 const provider=atomic(db,()=>putGame(db,{id:123,name:'Yeni Oyun',url:'https://www.igdb.com/games/test',metadata:{}}));
 assert.notEqual(provider,id);
 const state=startScoreSync(db);assert.equal(state.total,1);
 assert.deepEqual(scoreSyncBatch(db,state).map(r=>r.id),[provider]);
 assert.equal(nextTranslation(db),null);
 assert.equal(db.prepare('SELECT id FROM games WHERE igdb_id>0 AND next_at<=?').all(Date.now()).length,0);
});
test('invalid inputs and failed assignments roll back creation',()=>{
 for(const patch of [{url:'javascript:alert(1)'},{url:'https://user:pass@example.com'},{name:''},{name:'x'.repeat(201)},{summary:''}]){
  assert.throws(()=>atomic(db,()=>createManualGame(db,{...input,...patch},'test')),e=>e.status===400);
 }
 const before=db.prepare('SELECT COUNT(*) n FROM games').get().n;
 assert.throws(()=>atomic(db,()=>{
  const gameId=createManualGame(db,{...input,name:'Başka oyun'},'test');
  editAssignment(db,{postId:999,contentVersion:1,controlVersion:1,mode:'manual',gameId});
 }),e=>e.status===409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM games').get().n,before);
});
test('manual games work with version-checked assignments and preserve article text',()=>{
 db.prepare("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)").run();
 db.prepare("INSERT INTO categories VALUES(1,'Oyun','','oyun')").run();
 db.prepare("INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at) VALUES(1,'Yeni Oyun','manual-game','Metin',1,1,'published',1,1)").run();
 const article=loadArticle(db,1),gameId=db.prepare('SELECT id FROM games WHERE igdb_id<0').get().id;
 atomic(db,()=>editAssignment(db,{postId:1,contentVersion:article.version,controlVersion:1,mode:'manual',gameId}));
 assert.equal(primaryGame(db,1,{preview:true}).id,gameId);
 assert.deepEqual(loadArticle(db,1),article);
 assert.throws(()=>atomic(db,()=>editAssignment(db,{postId:1,contentVersion:article.version,controlVersion:1,mode:'manual',gameId})),e=>e.status===409);
});
test('manual API enforces admin/CSRF and never queues IGDB refresh',async()=>{
 const {POST}=await import('../src/pages/api/game-import.ts');
 const admin={csrf:'ok',token_hash:'fixture',username:'test'};
 const call=(locals,csrf='ok',values={...input,name:'API oyunu'})=>{
  const body=new FormData();for(const [k,v] of Object.entries({operation:'manual',...values}))body.set(k,v);
  return POST({locals,request:new Request('https://arenaturka.com/api/game-import',{method:'POST',headers:{'x-csrf-token':csrf},body})});
 };
 assert.equal((await call({})).status,403);
 assert.equal((await call({admin},'bad')).status,403);
 assert.equal((await call({admin},'ok',{...input,url:'http://example.com'})).status,400);
 const response=await call({admin});assert.equal(response.status,200);
 const {location}=await response.json(),id=Number(new URL(location,'https://arenaturka.com').searchParams.get('oyun'));
 const {POST:refresh}=await import('../src/pages/api/game-profile-images.ts');
 const refreshed=await refresh({locals:{admin},request:new Request('https://arenaturka.com/api/game-profile-images?fields=1&oyun='+id,{method:'POST',headers:{'x-csrf-token':'ok'}})});
 const result=await refreshed.json();assert.equal(result.queued,false);assert.equal(result.unavailable,true);
 assert.equal(db.prepare('SELECT next_at FROM games WHERE id=?').get(id).next_at,Number.MAX_SAFE_INTEGER);
 assert.throws(()=>atomic(db,()=>putGame(db,{id:-1,name:'Bad',url:'https://example.com'})),/Invalid IGDB/);
});
test('worker does not request a manual identity even when its deadline is due',async()=>{
 const {runGameChunk}=await import('../src/lib/games/worker.mjs');
 const {ENGINE_VERSION}=await import('../src/lib/games/detection.mjs');
 const {jobs}=await import('../src/lib/background-jobs.mjs');
 db.prepare('UPDATE games SET next_at=? WHERE igdb_id>0').run(Number.MAX_SAFE_INTEGER);
 db.prepare('UPDATE games SET next_at=0 WHERE igdb_id<0').run();
 db.prepare('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,catalog_target_epoch=0').run(ENGINE_VERSION);
 db.prepare("UPDATE game_match_state SET status='manual',processed_generation=generation").run();
 db.prepare("DELETE FROM settings WHERE key='game_score_sync'").run();
 const row=jobs.enqueue('maintenance','game-cycle'),job=jobs.claim('manual-worker');
 assert.equal(row.id,job.id);
 await runGameChunk(job,{queue:jobs,client:{configured:true,games:()=>{throw Error('manual identity sent to provider')}}});
 assert.equal(jobs.get(row.id).status,'succeeded');
});
test('manual catalog deletion retains the existing stale-version protection',async()=>{
 const {gamesAction}=await import('../src/lib/management-actions/games.ts');
 const row=db.prepare("SELECT * FROM games WHERE name='API oyunu'").get();
 const call=updated=>{
  const form=new FormData();for(const [k,v] of Object.entries({game_id:row.id,igdb_id:row.igdb_id,updated_at:updated,profile_revision:''}))form.set(k,String(v));
  return gamesAction({action:'delete-game',form,request:new Request('https://arenaturka.com/api/manage',{method:'POST'}),redirect:(path,status)=>new Response(null,{status,headers:{location:path}})});
 };
 assert.equal((await call(row.updated_at-1)).status,409);
 assert.equal((await call(row.updated_at)).status,303);
 assert.equal(db.prepare('SELECT id FROM games WHERE id=?').get(row.id),undefined);
 assert.equal(db.prepare('SELECT value FROM settings WHERE key=?').get('game_catalog_excluded:'+row.igdb_id),undefined);
});
