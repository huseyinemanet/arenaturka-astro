import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

test('calendar history returns newest visible changes without sorting the entire join',()=>{
 const source=readFileSync(new URL('../src/components/Calendar.astro',import.meta.url),'utf8');
 const sql=source.match(/"(SELECT g.name,r.period,h.event[^"\n]+)"/)[1];
 const db=new DatabaseSync(':memory:');
 try {
  db.exec(`CREATE TABLE games(id INTEGER PRIMARY KEY,name TEXT);
   CREATE TABLE game_releases(id INTEGER PRIMARY KEY,game_id INTEGER,period TEXT,hidden INTEGER);
   CREATE TABLE game_release_history(id INTEGER PRIMARY KEY,release_id INTEGER,event TEXT);
   INSERT INTO games VALUES(1,'Visible'),(2,'Hidden');
   INSERT INTO game_releases VALUES(1,1,'2026-12-17',0),(2,2,'2027-01-01',1);`);
  const insert=db.prepare('INSERT INTO game_release_history VALUES(?,?,?)');
  for(let i=1;i<=100;i++)insert.run(i,i%3===0?2:1,i%4===0?'Yeni kayıt':'Tarih değişti');
  const old=sql.replaceAll('CROSS JOIN','JOIN');
  assert.deepEqual(db.prepare(sql).all(),db.prepare(old).all());
  assert.equal(db.prepare(sql).all().length,5);
  const plan=db.prepare('EXPLAIN QUERY PLAN '+sql).all().map(r=>r.detail).join('\n');
  assert.doesNotMatch(plan,/TEMP B-TREE/);
  assert.match(plan,/SCAN h/);
 } finally { db.close(); }
});
