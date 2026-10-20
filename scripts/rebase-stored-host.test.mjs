import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {rebaseStoredHost,migrateStoredHost} from './rebase-stored-host.mjs';
const host='retired.example.invalid';
test('retired-host migration preserves paths, queries, fragments and unrelated domains',()=>{
 assert.equal(rebaseStoredHost('<a href="https://'+host+'/media/a.webp?q=1#image">Text</a>',host),'<a href="https://arenaturka.com/media/a.webp?q=1#image">Text</a>');
 assert.equal(rebaseStoredHost('http://'+host+':80/path',host),'https://arenaturka.com/path');
 assert.equal(rebaseStoredHost('https://'+host+'.evil.test/path',host),'https://'+host+'.evil.test/path');
 assert.equal(rebaseStoredHost('https://not-'+host+'/path',host),'https://not-'+host+'/path');
 assert.equal(rebaseStoredHost('https://RETIRED.EXAMPLE.INVALID/path',host),'https://arenaturka.com/path');
 const escaped='{"src":"https:\\/\\/'+host+'\\/media\\/a.webp"}';
 assert.equal(JSON.parse(rebaseStoredHost(escaped,host)).src,'https://arenaturka.com/media/a.webp');
 for(const value of ['arenaturka.com','www.arenaturka.com','https://'+host,'bad/host'])assert.throws(()=>rebaseStoredHost('',value));
});
test('preview is read-only; apply is idempotent and preserves publication dates, source evidence and error logs',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE posts(id INTEGER PRIMARY KEY,content TEXT,updated_at INTEGER,source_hash TEXT);CREATE TABLE error_logs(id INTEGER PRIMARY KEY,message TEXT);CREATE TABLE source_archive(id INTEGER PRIMARY KEY,content TEXT)');
  const original='<a href="https://'+host+'/article">Link</a>';
  db.prepare('INSERT INTO posts VALUES(1,?,123,?)').run(original,'unchanged');
  db.prepare('INSERT INTO error_logs VALUES(1,?)').run(host);db.prepare('INSERT INTO source_archive VALUES(1,?)').run(original);
  assert.equal(migrateStoredHost(db,host).changes[0].rows,1);assert.equal(db.prepare('SELECT content FROM posts').get().content,original);
  assert.equal(migrateStoredHost(db,host,{apply:true}).changes[0].rows,1);
  const row=db.prepare('SELECT * FROM posts').get();assert.equal(row.content,'<a href="https://arenaturka.com/article">Link</a>');assert.equal(row.updated_at,123);assert.equal(row.source_hash,'unchanged');
  assert.equal(db.prepare('SELECT message FROM error_logs').get().message,host);assert.equal(db.prepare('SELECT content FROM source_archive').get().content,original);
  assert.deepEqual(migrateStoredHost(db,host,{apply:true}).changes,[]);
 }finally{db.close();}
});
