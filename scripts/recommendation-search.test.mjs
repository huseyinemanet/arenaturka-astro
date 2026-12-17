import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-search-'));
process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');
const {searchRecommendations}=await import('../src/lib/games/recommendation-search.mjs');
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
test('search matches abbreviations and refreshes names and exclusions after profile edits',()=>{
 db.prepare('INSERT INTO games(id,igdb_id,name,url,metadata,updated_at,next_at) VALUES(1,11,?,?,?,1,0)').run('Grand Theft Auto: Vice City','https://example.invalid/1',JSON.stringify({genres:['Adventure']}));
 assert.equal(searchRecommendations(db,'gta')[0].id,1);
 assert.equal(searchRecommendations(db,'vice city')[0].id,1);
 assert.deepEqual(searchRecommendations(db,'v'),[]);
 db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('game_profile:1',JSON.stringify({name:'Edited Game',metadata:{genres:['Puzzle']}}));
 assert.deepEqual(searchRecommendations(db,'vice city'),[]);
 assert.deepEqual(searchRecommendations(db,'edited')[0].traits,['Puzzle']);
 db.prepare('UPDATE settings SET value=? WHERE key=?').run(JSON.stringify({recommendation:{excluded:true}}),'game_profile:1');
 assert.deepEqual(searchRecommendations(db,'gta'),[]);
});

test('ranks exact and word matches ahead of substrings and initials before limiting',()=>{
 const insert=db.prepare('INSERT INTO games(id,igdb_id,name,url,metadata,updated_at,next_at) VALUES(?,?,?,?,?,1,0)');
 for(let i=10;i<22;i++)insert.run(i,i+100,'Very Interesting Challenge '+i,'https://example.invalid/'+i,'{}');
 for(const [id,name] of [[30,'Device'],[31,'Grand Theft Auto: Vice City Stories'],[32,'Grand Theft Auto: Vice City'],[33,'Vice'],[34,'Vice City']])insert.run(id,id,name,'https://example.invalid/'+id,'{}');
 assert.deepEqual(searchRecommendations(db,'vice city').slice(0,3).map(g=>g.id),[34,32,31]);
 assert.equal(searchRecommendations(db,'VIC')[0].id,33);
 assert.equal(searchRecommendations(db,'Grand Theft Auto: Vice City')[0].id,32);
 assert.equal(searchRecommendations(db,'grand theft auto vice city')[0].id,32);
 assert.equal(searchRecommendations(db,'vic').length,10);
 assert(searchRecommendations(db,'vic').findIndex(g=>g.id===30)>searchRecommendations(db,'vic').findIndex(g=>g.id===32));
});

test('tolerates missing, extra, swapped and wrong letters without outranking exact names',()=>{
 const insert=db.prepare('INSERT INTO games(id,igdb_id,name,url,metadata,updated_at,next_at) VALUES(?,?,?,?,?,1,0)');
 for(const [id,name] of [[50,'Elden Ring'],[51,'Red Dead Redemption 2'],[52,'Elden Rign'],[53,'Red Dead Redemption 3']])insert.run(id,id+100,name,'https://example.invalid/'+id,'{}');
 for(const query of ['elden rign','eldn ring','eldden ring','eldem ring','elden rin','red redemption 2'])assert(searchRecommendations(db,query).some(g=>g.id===(query.startsWith('red')?51:50)),query);
 assert.equal(searchRecommendations(db,'elden rign')[0].id,52);
 assert.equal(searchRecommendations(db,'elden ring')[0].id,50);
 assert(!searchRecommendations(db,'red dead redemtion 2').some(g=>g.id===53));
 assert(searchRecommendations(db,'vice cty').some(g=>g.id===32));
 assert.deepEqual(searchRecommendations(db,'zzzz qqqq'),[]);
 assert(!searchRecommendations(db,'eldem ring ring').some(g=>g.id===50));
});
