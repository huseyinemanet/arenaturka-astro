import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gta6Pilot} from '../src/lib/games/gta6-pilot.mjs';

test('GTA 6 pilot waits for the archive and proposes only eligible unassigned posts without writes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'arena-gta6-pilot-'));
 process.env.DATA_DIR=dir;
 const {db,run}=await import('../src/lib/db.mjs');
 try{
  run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");
  run("INSERT INTO categories VALUES(1,'GTA 6','','gta-6')");
  run("INSERT INTO games(id,igdb_id,name,url) VALUES(1,52189,'Grand Theft Auto VI','https://www.igdb.com/games/grand-theft-auto-vi')");
  const insert=(id,title,status='published')=>run(`INSERT INTO posts(id,title,slug,content,category_id,author_id,status,created_at,updated_at)
   VALUES(?,?,?,'<p>GTA 6 rehberi</p>',1,1,?,1,1)`,id,title,'post-'+id,status);
  insert(1,"GTA 6'da kayıt nasıl yapılır?");
  insert(2,'GTA 6 vs GTA V');
  insert(3,'GTA 6 rehberi','draft');
  insert(4,'GTA 6 karakterleri');
  insert(5,'GTA 60 söylentisi');
  insert(6,'Grand Theft Auto VI incelemesi');
  run("UPDATE game_match_state SET status='ambiguous' WHERE post_id<>6");
  run("UPDATE game_match_state SET mode='hidden' WHERE post_id=4");
  run('UPDATE game_runtime SET catalog_epoch=2,applied_epoch=1,backfill_after=backfill_max');
  assert.equal(gta6Pilot(db).status,'waiting');
  run('UPDATE game_runtime SET applied_epoch=catalog_epoch');
  assert.equal(gta6Pilot(db).status,'waiting');
  run("UPDATE game_match_state SET status='ambiguous' WHERE post_id=6");
  run("INSERT INTO post_games VALUES(6,1,'auto',1,1)");
  const before=db.prepare('SELECT * FROM post_games ORDER BY post_id').all();
  const result=gta6Pilot(db);
  assert.equal(result.status,'ready');
  assert.deepEqual(result.items.map(item=>item.id),[1]);
  assert.deepEqual(db.prepare('SELECT * FROM post_games ORDER BY post_id').all(),before);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
