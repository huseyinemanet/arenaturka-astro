import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
const dir=mkdtempSync(join(tmpdir(),'arena-projection-'));
process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {publicGames,gameSlugById}=await import('../src/lib/games/profiles.mjs');
const {releaseList}=await import('../src/lib/games/calendar.mjs');
const {publicProjection}=await import('../src/lib/games/projection-cache.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
db.exec(`INSERT INTO games(id,igdb_id,name,url,metadata,updated_at,next_at) VALUES
 (1,11,'Shared','https://example.invalid/1','{"genres":["Adventure"]}',1,0),
 (2,12,'Shared','https://example.invalid/2','{}',1,0);
 INSERT INTO game_releases(game_id,platform,region,period,kind,state,updated) VALUES
 (1,'PC','worldwide','2027-01-01','main','planned',1),
 (2,'PS5','worldwide','2027-01-02','main','planned',1);`);
test('public projections survive unrelated settings and scheduler writes, including another connection',()=>{
 const catalog=publicGames(db),first=releaseList(db)[0];
 const writer=new DatabaseSync(join(dir,'arena.sqlite'));
 try{writer.exec(`INSERT INTO settings(key,value) VALUES('projection-test-heartbeat','1');
 UPDATE settings SET value='2' WHERE key='projection-test-heartbeat';
 UPDATE games SET next_at=1234,updated_at=4321; UPDATE game_releases SET updated=2;`);}finally{writer.close();}
 assert.equal(publicGames(db),catalog);
 assert.equal(releaseList(db)[0],first);
 assert.equal(gameSlugById(db,2),'shared-12');
});
test('profile and price edits invalidate immediately; SQL writes from older images are covered',()=>{
 const first=releaseList(db)[0];
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('game_profile:1',JSON.stringify({name:'Edited',metadata:{genres:['Puzzle']}}));
 assert.equal(publicGames(db).find(g=>g.id===1).name,'Edited');
 assert.equal(releaseList(db)[0].title,'Edited');
 assert.notEqual(releaseList(db)[0],first);
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('game_price:1','{"free":true}');
 assert.equal(releaseList(db)[0].free,1);
 db.exec("DELETE FROM settings WHERE key='game_profile:1'");
 assert.equal(publicGames(db).find(g=>g.id===1).name,'Shared');
});
test('slug collisions, filtered widgets and result order remain correct after edits',()=>{
 db.exec("UPDATE games SET name='Different' WHERE id=1");
 assert.equal(gameSlugById(db,2),'shared');
 assert.equal(releaseList(db,'AND r.game_id=?',[2])[0].href,'/oyun/shared');
 const rows=releaseList(db);rows.reverse();
 assert.equal(releaseList(db)[0].game_id,1);
 db.exec("UPDATE game_releases SET hidden=1 WHERE game_id=2");
 assert.equal(releaseList(db,'AND r.game_id=?',[2]).length,0);
 db.exec("UPDATE game_releases SET hidden=0 WHERE game_id=2");
});
test('rollback never publishes transaction-local data under a later reused revision',()=>{
 const original=publicGames(db).find(g=>g.id===1).name;
 db.exec('BEGIN');
 db.exec("UPDATE games SET name='Rolled back' WHERE id=1");
 assert.equal(publicGames(db).find(g=>g.id===1).name,'Rolled back');
 assert.match(releaseList(db)[0].href,/rolled-back/);
 db.exec('ROLLBACK');
 assert.equal(publicGames(db).find(g=>g.id===1).name,original);
 db.exec("UPDATE games SET name='Committed' WHERE id=1");
 assert.equal(publicGames(db).find(g=>g.id===1).name,'Committed');
 assert.equal(releaseList(db)[0].href,'/oyun/committed');
});
test('follow and vote changes refresh public totals without sharing personal filters',()=>{
 db.exec("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'fixture','Fixture',1)");
 assert.equal(releaseList(db)[0].followers,0);
 db.exec('INSERT INTO game_follows VALUES(1,1,1); INSERT INTO game_expectations VALUES(1,1,4)');
 assert.equal(releaseList(db)[0].followers,1);assert.equal(releaseList(db)[0].score,80);
 db.exec('DELETE FROM game_follows; UPDATE game_expectations SET score=5');
 assert.equal(releaseList(db)[0].followers,0);assert.equal(releaseList(db)[0].score,100);
});
test('bounded cache evicts old filter keys',()=>{
 let loads=0;
 for(let i=0;i<40;i++)publicProjection(db,'calendar','bound-'+i,()=>++loads);
 publicProjection(db,'calendar','bound-39',()=>++loads);assert.equal(loads,40);
 publicProjection(db,'calendar','bound-0',()=>++loads);assert.equal(loads,41);
});
test('Steam price retry bookkeeping cannot evict calendars; free-state changes still refresh immediately',()=>{
 const write=db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value");
 write.run('game_price:1','{"free":true}');
 const before=releaseList(db)[0];
 const writer=new DatabaseSync(join(dir,'arena.sqlite'));
 try {
  const update=writer.prepare('UPDATE settings SET value=? WHERE key=?');
  update.run('{"free":true,"retryAt":123,"at":456,"final":100,"error":"steam-temporary"}','game_price:1');
  assert.equal(releaseList(db)[0],before);
  write.run('game_price:2','{"retryAt":999}');
  assert.equal(releaseList(db)[0],before);
  db.exec("DELETE FROM settings WHERE key='game_price:2'");
  assert.equal(releaseList(db)[0],before);
  update.run('{"free":false,"retryAt":123}','game_price:1');
  assert.equal(releaseList(db)[0].free,0);
  assert.notEqual(releaseList(db)[0],before);
  db.exec("UPDATE settings SET key='other-price-record' WHERE key='game_price:1'");
  assert.equal(releaseList(db)[0].free,null);
  db.exec("UPDATE settings SET key='game_price:1' WHERE key='other-price-record'");
  assert.equal(releaseList(db)[0].free,0);
  db.exec("DELETE FROM settings WHERE key='game_price:1'");
  assert.equal(releaseList(db)[0].free,null);
 } finally { writer.close(); }
});
test('unchanged public data does not force a catalog-sized refill when a minute passes',t=>{
 const games=publicGames(db),release=releaseList(db)[0],now=Date.now();
 t.mock.method(Date,'now',()=>now+3600000);
 assert.equal(publicGames(db),games);
 assert.equal(releaseList(db)[0],release);
});

test('large nested release lists cannot displace small cached calendar windows',()=>{
 const small=publicProjection(db,'calendar','small',()=>[1]);
 let loads=0;
 const large=()=>publicProjection(db,'calendar','oversize',()=>({releases:Array(100001),version:++loads}));
 assert.notEqual(large().version,large().version);
 assert.equal(publicProjection(db,'calendar','small',()=>[2]),small);
});
