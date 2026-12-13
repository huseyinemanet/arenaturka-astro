import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-search-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {siteSearch,normalizeSearch}=await import('../src/lib/site-search.mjs');
const {GET}=await import('../src/pages/tema-servis/search.ts');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
db.exec(`INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'t','T',1);INSERT INTO categories VALUES(1,'Oyun','','oyun');INSERT INTO games(id,igdb_id,name,url) VALUES(1,11,'Grand Theft Auto VI',''),(2,22,'Minecraft',''),(3,33,'Half Life',''),(4,44,'Half-Life','');INSERT INTO game_aliases VALUES(1,'GTA 6','gta 6','local_verified','1',1),(1,'GTA VI','gta vi','igdb','',1);INSERT INTO settings(key,value) VALUES('game_profile:2','{"name":"Minecraft Dünyası"}');`);
const post=(id,title,body,time=1,status='published')=>db.prepare('INSERT INTO posts(id,title,slug,content,search_text,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,1,1,?,?,1)').run(id,title,'p'+id,body,title+' '+body,status,time);
post(1,'GTA 6 sistem gereksinimleri','rehber',1);post(2,'Yeni teknoloji','GTA 6 sistem gereksinimleri',100);post(3,'GTA 6 gizli','gizli',101,'draft');post(4,'PC kurulum rehberi','sistem gereksinimleri',2);
db.exec("UPDATE game_match_state SET mode='manual' WHERE post_id=4;INSERT INTO post_games VALUES(4,1,'manual',0,0)");
test('title relevance wins over recency, newest remains optional, drafts excluded',()=>{assert.deepEqual(siteSearch('gta 6 sistem gereksinimleri').posts.map(p=>p.id),[1,4,2]);assert.equal(siteSearch('gta 6',{newest:true}).posts[0].id,2);});
test('catalog aliases, editorial names, no-article games and colliding slugs',()=>{assert.equal(siteSearch('gta vi').games[0].id,1);assert.equal(siteSearch('minecraft dunya').games[0].id,2);assert.deepEqual(siteSearch('half life').games.map(g=>g.url).sort(),['/oyun/half-life','/oyun/half-life-44']);});
test('normalization, order, prefix, literal punctuation and deterministic pagination',()=>{assert.equal(normalizeSearch('IŞIK İÇİN'),'isik icin');assert.equal(siteSearch('gereksinimleri sistem gta 6').posts[0].id,1);assert.equal(siteSearch('gta 6 sist').posts[0].id,1);assert.equal(siteSearch('%_').total,0);assert.deepEqual(siteSearch('gta 6',{limit:1,offset:1}).posts.map(p=>p.id),[4]);assert.equal(siteSearch('gta 6',{offset:999}).total,3);});
test('typos suggest without silently rewriting and never change numeric versions',()=>{assert.equal(siteSearch('minecrfat').suggestions[0].title,'Minecraft Dünyası');assert.equal(siteSearch('minecrfat').games.length,0);assert.equal(siteSearch('gta 7').suggestions.length,0);});
test('hidden and stale automatic links do not promote articles',()=>{db.exec("UPDATE game_match_state SET mode='hidden' WHERE post_id=4");assert(!siteSearch('gta 6').posts.some(p=>p.id===4));db.exec("UPDATE game_match_state SET mode='auto',status='matched' WHERE post_id=4");assert(!siteSearch('gta 6').posts.some(p=>p.id===4));});
test('versioned endpoint preserves legacy shape and limits suggestions',async()=>{const legacy=await GET({url:new URL('https://test/tema-servis/search?q=GTA')}).json();assert(Array.isArray(legacy));const modern=await GET({url:new URL('https://test/tema-servis/search?v=2&q=gta')}).json();assert(modern.games.length);assert(modern.games.length+modern.posts.length<=8);});
test('SQLite-only triggers keep the index current for old writers and rollback',()=>{
 post(50,'IŞIK İÇİN','eski metin');assert(siteSearch('ışık için').posts.some(p=>p.id===50));
 db.exec("UPDATE posts SET title='Yeni Ad',search_text='yeni ad' WHERE id=50");assert(!siteSearch('ışık için').posts.some(p=>p.id===50));assert(siteSearch('yeni ad').posts.some(p=>p.id===50));
 db.exec("BEGIN;UPDATE posts SET title='Geri alınan',search_text='geri alınan' WHERE id=50;ROLLBACK");assert(!siteSearch('geri alınan').posts.some(p=>p.id===50));
 db.exec('DELETE FROM posts WHERE id=50');assert(!siteSearch('yeni ad').posts.some(p=>p.id===50));
});
test('migration backfills existing rows and escaped queries never become FTS syntax',async()=>{
 const {DatabaseSync}=await import('node:sqlite'),{up}=await import('../src/lib/migrations/0030-public-search-index.mjs');
 const legacy=new DatabaseSync(':memory:');try{legacy.exec("CREATE TABLE posts(id INTEGER PRIMARY KEY,title TEXT,search_text TEXT);INSERT INTO posts VALUES(1,'Işık İçin','ışık için rehber')");up(legacy);assert.equal(legacy.prepare('SELECT rowid FROM public_search_fts WHERE public_search_fts MATCH ?').get('"isik" AND "icin"').rowid,1);}finally{legacy.close();}
 for(const q of ['" OR *','gta (6)','gta:6','%_','"gta" NEAR(6)'])assert.doesNotThrow(()=>siteSearch(q));
});
test('catalog refreshes across connections, profile edits and transaction rollback',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const writer=new DatabaseSync(join(dir,'arena.sqlite'));
 const revision=()=>db.prepare('SELECT revision FROM game_search_revision').get().revision;
 try{
  assert.equal(siteSearch('yeniad').games.length,0);
  const before=revision();
  writer.exec("INSERT INTO settings(key,value) VALUES('unrelated_search_test','1')");
  assert.equal(revision(),before);
  writer.exec("INSERT INTO games(id,igdb_id,name,url) VALUES(99,99,'Yeniad','')");
  assert.equal(siteSearch('yeniad').games[0].id,99);
  writer.exec("INSERT INTO game_aliases VALUES(99,'A Test','a test','igdb','',1)");
  assert.equal(siteSearch('a te').games[0].id,99);
  writer.exec("INSERT INTO settings(key,value) VALUES('game_profile:99','{\"name\":\"Özel Ad\"}')");
  assert.equal(siteSearch('test a').games[0].title,'Özel Ad');
  db.exec("BEGIN; UPDATE games SET name='Geçici' WHERE id=99");
  try{assert.equal(siteSearch('gecici').games[0].id,99);}finally{db.exec('ROLLBACK');}
  writer.exec("DELETE FROM settings WHERE key='game_profile:99'");
  assert.equal(siteSearch('gecici').games.length,0);
  assert.equal(siteSearch('yeniad').games[0].title,'Yeniad');
  writer.exec("DELETE FROM game_aliases WHERE game_id=99; DELETE FROM games WHERE id=99");
  assert.equal(siteSearch('a test').games.length,0);
  assert.equal(siteSearch('yeniad').games.length,0);
 }finally{writer.close();}
});
