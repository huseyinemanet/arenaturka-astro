import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'arena-topic-cover-'));
const {run}=await import('../src/lib/db.mjs');
const {topicGameCover}=await import('../src/lib/article-sidebar.ts');
const game=(id,name,cover,aliases)=>{
 run("INSERT INTO games(id,igdb_id,name,url,cover_id) VALUES(?,?,?,?,?)",id,id*10,name,'https://www.igdb.com/games/g'+id,cover);
 for(const alias of aliases)run("INSERT INTO game_aliases VALUES(?,?,?,'igdb','',0)",id,alias,alias.toLocaleLowerCase('tr'));
};
game(1,'Grand Theft Auto VI','cocv1v',['Grand Theft Auto VI','GTA 6']);
game(2,'Sonic Racing','co1',['Sonic Racing','Racing']);
game(3,'Another Racing','co2',['Another Racing','Racing']);
game(4,'Coverless','',['Coverless']);
test('a topic named by a game alias shows that game cover',()=>{
 assert.deepEqual(topicGameCover('GTA 6'),{src:'https://images.igdb.com/igdb/image/upload/t_cover_big/cocv1v.jpg',alt:'Grand Theft Auto VI kapak görseli'});
 assert.equal(topicGameCover('#GTA 6')?.alt,'Grand Theft Auto VI kapak görseli','tag hash prefix is ignored');
});
test('topics that are not games, ambiguous aliases and coverless games show no cover',()=>{
 assert.equal(topicGameCover('Rockstar'),undefined);
 assert.equal(topicGameCover('Racing'),undefined,'two games share this alias');
 assert.equal(topicGameCover('Coverless'),undefined);
 assert.equal(topicGameCover('x'),undefined);
});
test('an editorial profile cover wins over the catalog cover',()=>{
 run("INSERT INTO settings(key,value) VALUES('game_profile:1',?)",JSON.stringify({cover:'https://example.test/own-cover.jpg'}));
 assert.equal(topicGameCover('GTA 6').src,'https://example.test/own-cover.jpg');
});
