import test,{after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-newsroom-game-'));process.env.DATA_DIR=dir;
const {db,one,run}=await import('../src/lib/db.mjs');
const {GET,POST}=await import('../src/pages/api/newsroom/game-profile.ts');
const {newsroomTokenAllows}=await import('../src/lib/newsroom-token.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
const admin={csrf:'test',username:'Newsroom'};
beforeEach(()=>{
 for(const table of ['games'])run('DELETE FROM '+table);
 run("DELETE FROM settings WHERE key LIKE 'game_profile:%'");
 run("INSERT INTO games(id,igdb_id,name,url,metadata) VALUES(1,100,'Test Game','https://www.igdb.com/games/test',?)",JSON.stringify({summary:'English summary',storyline:'English story'}));
});
const read=async(id)=>{const r=GET({url:new URL('https://arenaturka.com/api/newsroom/game-profile?game_id='+id),locals:{admin}});return {status:r.status,body:await r.json()};};
const save=async(fields,raw)=>{const r=await POST({request:new Request('https://arenaturka.com/api/newsroom/game-profile',{method:'POST',headers:{'Content-Type':'application/json'},body:raw??JSON.stringify({csrf:'test',...fields})}),locals:{admin}});return {status:r.status,body:await r.json()};};

test('token may use only the game routes it needs',()=>{
 assert.ok(newsroomTokenAllows('/api/game-import','POST'));assert.ok(newsroomTokenAllows('/api/newsroom/game-profile','POST'));
 assert.equal(newsroomTokenAllows('/api/manage','POST'),false);
});
test('reads source text and stores Turkish text against the captured revision',async()=>{
 const first=await read(1);
 assert.equal(first.body.game.source.summary,'English summary');assert.equal(first.body.game.url,'https://arenaturka.com/oyun/test-game');assert.equal(first.body.game.profile.revision,'');
 const ok=await save({game_id:1,profile_revision:'',summary:'Türkçe açıklama',storyline:'Türkçe hikaye'});
 assert.equal(ok.status,200);
 const stored=JSON.parse(one("SELECT value FROM settings WHERE key='game_profile:1'").value);
 assert.equal(stored.summary,'Türkçe açıklama');assert.equal(stored.storyline,'Türkçe hikaye');assert.equal(stored.revision,ok.body.revision);
 const stale=await save({game_id:1,profile_revision:'',summary:'Başka'});
 assert.equal(stale.status,409);assert.equal(stale.body.code,'conflict');
 assert.equal(JSON.parse(one("SELECT value FROM settings WHERE key='game_profile:1'").value).summary,'Türkçe açıklama');
});
test('rejects bad csrf, unknown fields, empty text, circumflex and missing games',async()=>{
 assert.equal((await save({csrf:'x',game_id:1,profile_revision:'',summary:'a'})).status,403);
 assert.equal((await save({game_id:1,profile_revision:'',summary:'a',name:'x'})).status,400);
 assert.equal((await save({game_id:1,profile_revision:''})).status,400);
 assert.equal((await save({game_id:1,profile_revision:'',summary:'Hâlâ'})).body.code,'writing_style');
 assert.equal((await save({game_id:99,profile_revision:'',summary:'a'})).status,404);
 assert.equal((await save({},'{')).status,400);
 assert.equal((await read(99)).status,404);
});
