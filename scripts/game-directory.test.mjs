import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const data=mkdtempSync(join(tmpdir(),'directory-index-'));
process.env.DATA_DIR=data;
const {db}=await import('../src/lib/db.mjs');
const {catalogPage,publicGames,gameBySlug,gameSlugById}=await import('../src/lib/games/profiles.mjs');
const {advanceDirectory,directoryReady}=await import('../src/lib/games/directory.mjs');
const old=new DatabaseSync(join(data,'arena.sqlite'));
old.exec('PRAGMA foreign_keys=ON');
after(()=>{old.close();db.close();rmSync(data,{recursive:true,force:true});});
const add=old.prepare("INSERT INTO games(id,igdb_id,name,url) VALUES(?,?,?,'')");
function drain(){
  for(let i=0;i<500;i++)if(!advanceDirectory(db,7))return;
  assert.fail('Directory failed to converge');
}
function compare(){
  const all=publicGames(db);
  const fields=g=>[g.id,g.name,g.count,g.slug,g.cover,g.cover_id,g.latest_at];
  for(let i=0;i<all.length;i+=48){
    const result=catalogPage(db,1+i/48);
    assert.equal(result.total,all.length);
    assert.deepEqual(result.games.map(fields),all.slice(i,i+48).map(fields));
  }
  for(const game of all){
    assert.equal(gameBySlug(db,game.slug)?.id,game.id);
    assert.equal(gameSlugById(db,game.id),game.slug);
  }
}
test('checkpoint, later collision, restart, deletion and rollback preserve legacy addresses',()=>{
  assert.equal(directoryReady(db),true);
  add.run(1,1,'İzmir');add.run(2,2,'Izmir');add.run(3,3,'Izmir 2');
  for(let i=4;i<=154;i++)add.run(i,i,i%3?'Orbit '+i:'Örnek');
  assert.ok(advanceDirectory(db,2));
  assert.ok(!directoryReady(db));
  assert.equal(gameBySlug(db,'izmir-2-3').id,3);
  old.exec("UPDATE games SET name='Other' WHERE id=1");
  assert.equal(advanceDirectory(old,3),true);
  drain();compare();
  old.exec('BEGIN;DELETE FROM games WHERE id=2;ROLLBACK');
  assert.ok(directoryReady(db));
  old.exec('DELETE FROM games WHERE id=2');
  assert.ok(!directoryReady(db));
  drain();compare();
  add.run(2,2,'İzmir');
  drain();compare();
  old.exec("UPDATE games SET name='İzmir' WHERE id=1");
  drain();compare();
  old.exec("UPDATE games SET cover_id='new' WHERE id=2");
  assert.ok(directoryReady(db));
  compare();
});
test('failed batch cannot publish a partial directory or advance its cursor',()=>{
  add.run(155,155,'New');
  old.exec("CREATE TRIGGER fail_directory BEFORE INSERT ON game_directory BEGIN SELECT RAISE(ABORT,'rollback');END");
  assert.throws(()=>advanceDirectory(db),/rollback/);
  assert.equal(db.prepare('SELECT next_id FROM game_directory_work').get().next_id,155);
  assert.equal(db.isTransaction,false);
  old.exec('DROP TRIGGER fail_directory');
  drain();compare();
});

test('publish count with the final batch and recover from a failed publication',()=>{
  const total=()=>old.prepare('SELECT total FROM game_directory_size WHERE id=1').get().total;
  const previous=total();
  add.run(156,156,'Late insertion');
  old.exec("CREATE TRIGGER fail_publication BEFORE UPDATE ON game_directory_size BEGIN SELECT RAISE(ABORT,'rollback');END");
  try{
    assert.throws(()=>advanceDirectory(db),/rollback/);
    assert.equal(total(),previous);
    assert.equal(directoryReady(old),false);
    assert.equal(catalogPage(db,1).total,previous+1);
  }finally{old.exec('DROP TRIGGER fail_publication');}
  drain();
  assert.equal(total(),previous+1);
  compare();
});
