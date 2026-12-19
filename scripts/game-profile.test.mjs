import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'arena-game-profile-'));process.env.DATA_DIR=dir;
const {db,run,one}=await import('../src/lib/db.mjs');
const {advisorCovers,catalogPage,profilesById,publicGames,gameBySlug,gameSlugById,gamePosts,similarGames,readProfile,readProfileRecord,profileKey}=await import('../src/lib/games/profiles.mjs');
const {trKey}=await import('../src/lib/games/enrichment.mjs');
const {POST:manage}=await import('../src/pages/api/manage.ts');
const {POST:requestImages,GET:readImages}=await import('../src/pages/api/game-profile-images.ts');
const origin='https://arenaturka.com';
const form=values=>{const f=new FormData();for(const [k,v] of Object.entries(values))f.set(k,v);return f;};
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'t','T',1)");run("INSERT INTO categories VALUES(1,'Oyun','','oyun')");
const post=(id,title)=>run("INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at,status) VALUES(?,?,?,?,1,1,?,?,'published')",id,title,'p'+id,'Body '+id,100+id,100+id);
const game=(id,igdb,name,genres)=>run("INSERT INTO games(id,igdb_id,name,url,cover_id,metadata) VALUES(?,?,?,?,?,?)",id,igdb,name,'https://www.igdb.com/games/x','cv'+id,JSON.stringify({genres}));
const link=(postId,gameId,mode='manual')=>{run("INSERT INTO game_match_state(post_id,mode,status) VALUES(?,?,?) ON CONFLICT(post_id) DO UPDATE SET mode=excluded.mode,status=excluded.status",postId,mode,mode==='manual'?'manual':'matched');run("INSERT OR REPLACE INTO post_games VALUES(?,?,?,0,0)",postId,gameId,mode==='manual'?'manual':'auto');};
post(1,'Bir');post(2,'Iki');post(3,'Uc');post(4,'Gizli');
game(1,11,'Half Life',['Shooter']);game(2,22,'Half-Life',['Shooter']);game(3,33,'Portal',['Puzzle']);game(4,44,'Hiç haber yok',['Shooter']);
link(1,1);link(2,1);link(3,2);run("INSERT INTO game_match_state(post_id,mode,status) VALUES(4,'hidden','matched') ON CONFLICT(post_id) DO UPDATE SET mode='hidden',status='matched'");run("INSERT INTO post_games VALUES(4,3,'auto',0,0)");
test('Advisor returns only three covers in catalog order and honors editorial changes',()=>{
 const compare=()=>assert.deepEqual(advisorCovers(db).map(g=>g.cover||g.cover_id),
  publicGames(db).filter(g=>g.cover||g.cover_id).slice(0,3).map(g=>g.cover||g.cover_id));
 compare();
 db.exec('BEGIN');
 try{
  run("UPDATE games SET cover_id='' WHERE id IN (1,2)");
  run("INSERT INTO settings(key,value) VALUES(?,?)",profileKey(2),JSON.stringify({cover:'custom'}));
  compare();
  assert.equal(advisorCovers(db)[0].cover,'custom');
 }finally{db.exec('ROLLBACK');}
 compare();
});
test('prepared directory preserves coverage order, collisions, profile and recommendations',async()=>{
 const {advanceDirectory}=await import('../src/lib/games/directory.mjs');
 const snapshot=()=>[catalogPage(db,1),gameBySlug(db,'half-life-22'),similarGames(db,gameBySlug(db,'half-life'))];
 const expected=snapshot();
 while(advanceDirectory(db,2))assert.deepEqual(snapshot(),expected);
 db.exec('BEGIN');
 try {
  run("UPDATE games SET cover_id='fresh' WHERE id=2");
  assert.equal(catalogPage(db,1).games.find(g=>g.id===2).cover_id,'fresh');
 }finally{db.exec('ROLLBACK');}
 assert.deepEqual(snapshot(),expected);
});
test('catalog profiles are public without visible articles and keep unique slugs',()=>{
 const games=publicGames(db);
 assert.deepEqual(games.map(g=>g.name),['Half Life','Half-Life','Hiç haber yok','Portal']);
 assert.deepEqual(games.map(g=>g.slug).sort(),['half-life','half-life-22','hic-haber-yok','portal']);
 assert.equal(gameSlugById(db,2),'half-life-22');
 assert.equal(gameSlugById(db,999),undefined);
 assert.equal(gameBySlug(db,'portal').count,0);
 assert.deepEqual(gamePosts(db,3),[]);
 assert.equal(gameBySlug(db,'half-life').count,2);
});
test('profile posts, similar games and editorial fields',()=>{
 const g=gameBySlug(db,'half-life');
 assert.deepEqual(gamePosts(db,g.id,10).map(p=>p.title),['Iki','Bir']);
 assert.equal(similarGames(db,g).length,2);
 assert.deepEqual(readProfile(db,g.id),{summary:'',note:'',hero:'',storyline:'',translated:null,price:null});
});
test('similar games favor franchise and gameplay over article count or broad themes',()=>{
 const profile={genres:['Shooter','Adventure'],themes:['Action','Horror','Survival','Stealth'],franchises:['The Last of Us'],perspectives:['Third person'],gameModes:['Single player']};
 const rows=[
  {id:1,igdb_id:1,name:'The Last of Us',metadata:{...profile,genres:['Nişancı','Macera'],themes:['Aksiyon','Korku','Hayatta kalma','Gizlilik'],perspectives:['Üçüncü şahıs'],gameModes:['Tek oyunculu']},count:0},
  {id:2,igdb_id:2,name:'Grand Theft Auto VI',metadata:{...profile,themes:['Action','Comedy','Open world'],franchises:['Grand Theft Auto']},count:38},
  {id:3,igdb_id:3,name:'World of Warcraft',metadata:{genres:['Adventure'],themes:['Action','Fantasy'],gameModes:['Massively Multiplayer Online (MMO)']},count:20},
  {id:4,igdb_id:4,name:'Resident Evil 4',metadata:{...profile,themes:['Action','Horror','Survival'],franchises:['Resident Evil']},count:0},
  {id:5,igdb_id:5,name:'The Last of Us Part II',metadata:profile,count:0},
  {id:6,igdb_id:6,name:'Resident Evil 5',metadata:{...profile,themes:['Horror','Survival'],franchises:['Resident Evil']},count:0},
  {id:7,igdb_id:7,name:'Resident Evil 6',metadata:{...profile,themes:['Horror','Survival'],franchises:['Resident Evil']},count:0},
 ];
 db.exec('BEGIN');
 try{
  for(const row of rows)run("INSERT INTO games(id,igdb_id,name,url,metadata) VALUES(?,?,?,'',?)",
   row.id+1000,row.igdb_id+1000,row.name,JSON.stringify(row.metadata));
  assert.deepEqual(similarGames(db,{...rows[0],id:1001}).map(row=>row.name),['The Last of Us Part II','Resident Evil 4','Resident Evil 5']);
 }finally{db.exec('ROLLBACK');}
});
test('stored translations are hidden unless the translation switch is on',()=>{
 const g=gameBySlug(db,'half-life');
 run("INSERT INTO settings(key,value) VALUES(?,?)",trKey(g.id),JSON.stringify({hash:'h',done:true,summary:'Ozet',storyline:'Hikaye'}));
 assert.equal(readProfile(db,g.id).translated,null);
 run("INSERT INTO settings(key,value) VALUES('game_translation_enabled','1')");
 assert.deepEqual(readProfile(db,g.id).translated,{hash:'h',summary:'Ozet',storyline:'Hikaye'});
 run("DELETE FROM settings WHERE key IN ('game_translation_enabled',?)",trKey(g.id));
});
test('save-game-profile requires CSRF/session and stores bounded editorial fields',async()=>{
 const admin={csrf:'ok',username:'a'};
 const g=gameBySlug(db,'half-life');
 const call=(values,locals={admin})=>manage({request:new Request(origin+'/api/manage',{method:'POST',headers:{Origin:origin},body:form({action:'save-game-profile',csrf:'ok',game_id:g.id,slug:g.slug,...values})}),locals,redirect:(path,status)=>new Response(null,{status,headers:{Location:path}}),cookies:{get(){return undefined;}}});
 assert.equal((await call({summary:'x'},{admin:null})).status,403);
 assert.equal((await call({summary:'x'.repeat(1501)})).status,400);
 assert.equal((await call({hero:'javascript:alert(1)'})).status,400);
 const saved=await call({summary:'Ozet',note:'Not'});
 assert.equal(saved.status,303);
 assert.equal(saved.headers.get('Location'),'/oyun/half-life?kaydedildi=1');
 assert.deepEqual(readProfile(db,g.id),{summary:'Ozet',note:'Not',hero:'',storyline:'',translated:null,price:null});
 await call({summary:'',note:'',hero:''});
 assert.equal(one('SELECT 1 FROM settings WHERE key=?',profileKey(g.id)),undefined);
});
test('saving prefilled IGDB text preserves source tracking and stores only edited text',async()=>{
 const gameId=4;
 run('UPDATE games SET metadata=? WHERE id=?',JSON.stringify({summary:'Refreshed description',storyline:'Source story'}),gameId);
 const response=await manage({
  request:new Request(origin+'/api/manage',{method:'POST',body:form({
   action:'save-game-profile',csrf:'ok',game_id:gameId,profile_revision:'',
   summary:'Original description',summary_source:'Original description',
   storyline:'Editörün hikayesi',storyline_source:'Source story',
  })}),
  locals:{admin:{csrf:'ok',username:'a'}},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}}),
 });
 assert.equal(response.status,303);
 const record=readProfileRecord(db,gameId);
 assert.equal(record.summary,undefined);
 assert.equal(record.storyline,'Editörün hikayesi');
 assert.equal(gameBySlug(db,'hic-haber-yok').sourceMetadata.summary,'Refreshed description');
});
test('catalog edits override refreshed provider data, preserve the public URL and reject stale saves',async()=>{
 const admin={csrf:'ok',username:'a'};
 const call=values=>manage({
  request:new Request(origin+'/api/manage',{method:'POST',body:form({action:'save-game-profile',csrf:'ok',game_id:1,profile_revision:'',...values})}),
  locals:{admin},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}}),
 });
 assert.equal((await call({firstReleaseDate:'2026-02-30'})).status,400);
 const response=await call({name:'Half-Life Düzenleme',genres:'Taktik',storyline:'Hikaye',userScore:'0 | 1',screenshots:'—',price:'499,90'});
 assert.equal(response.status,303);
 assert.equal(response.headers.get('Location'),'/admin/oyunlar?oyun=1&kaydedildi=1');
 run('UPDATE games SET metadata=? WHERE id=1',JSON.stringify({genres:['Shooter'],developers:['Valve'],screenshots:['fixture']}));
 const game=gameBySlug(db,'half-life');
 assert.equal(game.name,'Half-Life Düzenleme');
 assert.deepEqual(game.metadata.genres,['Taktik']);
 assert.deepEqual(game.metadata.developers,['Valve']);
 assert.deepEqual(game.metadata.userScore,{value:0,count:1});
 assert.deepEqual(game.metadata.screenshots,[]);
 assert.equal(readProfile(db,1).storyline,'Hikaye');
 assert.equal(readProfile(db,1).price.final,49990);
 assert.equal((await call({name:'Eski form'})).status,409);
 const reset=await call({profile_revision:readProfileRecord(db,1).revision});
 assert.equal(reset.status,303);
 assert.equal(gameBySlug(db,'half-life').name,'Half Life');
 assert.deepEqual(gameBySlug(db,'half-life').metadata.screenshots,['fixture']);
 assert.equal(readProfile(db,1).price,null);
});
test('IGDB background options are separate from the saved profile and require an admin CSRF token',async()=>{
 const url=new URL(origin+'/api/game-profile-images?oyun=3');
 const admin={csrf:'ok',username:'a'};
 const call=csrf=>requestImages({locals:{admin},request:new Request(url,{method:'POST',headers:{'x-csrf-token':csrf}})});
 run('UPDATE games SET metadata=? WHERE id=3',JSON.stringify({artworks:['cv3','artwork42'],screenshots:['artwork42','capture42','https://example.test/external.jpg']}));
 assert.equal((await call('wrong')).status,403);
 const result=await (await call('ok')).json();
 assert.equal(result.queued,true);
 assert.deepEqual(result.images,[
  'https://images.igdb.com/igdb/image/upload/t_1080p/artwork42.jpg',
  'https://images.igdb.com/igdb/image/upload/t_1080p/capture42.jpg',
 ]);
 assert.equal(readProfile(db,3).hero,'');
 assert.ok(one('SELECT next_at FROM games WHERE id=3').next_at<0);
 assert.deepEqual((await (await readImages({locals:{admin},url})).json()).images,result.images);
 const fillUrl=new URL(url);
 fillUrl.searchParams.set('fields','1');
 const snapshot=await (await readImages({locals:{admin},url:fillUrl})).json();
 assert.equal(snapshot.fields.name,'Portal');
 assert.equal(snapshot.fields.cover,'https://images.igdb.com/igdb/image/upload/t_cover_big/cv3.jpg');
 assert.equal(snapshot.fields.hero,result.images[0]);
 assert.equal(snapshot.fields.screenshots,'artwork42\ncapture42');
 assert.equal(readProfileRecord(db,3).cover,undefined);
 const response=await manage({request:new Request(origin+'/api/manage',{method:'POST',body:form({
  action:'save-game-profile',csrf:'ok',game_id:3,profile_revision:'',cover:snapshot.fields.cover,hero:result.images[1],
  videos:'https://youtu.be/dQw4w9WgXcQ | Fragman',screenshots:result.images[0],turkishSupport:'Altyazı',
 })}),locals:{admin},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}})});
 assert.equal(response.status,303);
 assert.equal(readProfile(db,3).hero,result.images[1]);
 assert.equal(readProfileRecord(db,3).cover,snapshot.fields.cover);
 assert.deepEqual(readProfileRecord(db,3).metadata,{turkishSupport:['Subtitles'],videos:[{id:'dQw4w9WgXcQ',name:'Fragman'}],screenshots:['artwork42']});
});
test('admin can search IGDB through the worker and import a selected result once',async()=>{
 const {POST,GET}=await import('../src/pages/api/game-import.ts');
 const {jobs}=await import('../src/lib/background-jobs.mjs');
 const {runGameChunk}=await import('../src/lib/games/worker.mjs');
 const {ENGINE_VERSION}=await import('../src/lib/games/detection.mjs');
 const admin={token_hash:'game-import-fixture',csrf:'ok',username:'a'};
 const url=new URL(origin+'/api/game-import');
 const call=(values,csrf='ok')=>POST({locals:{admin},request:new Request(url,{method:'POST',headers:{'x-csrf-token':csrf},body:form(values)})});
 assert.equal((await call({operation:'search',query:'Fixture'},'bad')).status,403);
 process.env.ARENA_IGDB_AVAILABLE='0';
 const fallback=await (await call({operation:'search',query:'Half'})).json();
 assert.equal(fallback.catalogOnly,true);
 assert.equal(fallback.results.length,2);
 assert.match(fallback.results[0].location,/^\/admin\/oyunlar\?oyun=/);
 assert.equal((await call({operation:'search',query:'%_'})).status,200);
 process.env.ARENA_IGDB_AVAILABLE='1';
 jobs.heartbeat();
 const request=await call({operation:'search',query:'Fixture'});
 assert.equal(request.status,202);
 const {id}=await request.json();
 url.searchParams.set('id',id);
 assert.equal((await GET({url,locals:{admin:{...admin,token_hash:'other'}}})).status,404);
 assert.equal((await (await GET({url,locals:{admin}})).json()).status,'pending');
 run("UPDATE game_match_state SET status='unmatched' WHERE status='pending'");
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,next_api_at=0',ENGINE_VERSION);
 const queued=jobs.enqueue('maintenance','game-cycle');
 const job=jobs.claim('fixture');
 assert.equal(job.id,queued.id);
 await runGameChunk(job,{queue:jobs,client:{configured:true,games:async query=>{
  assert.equal(query,'Fixture');
  return [{id:891,name:'Fixture Game',url:'https://www.igdb.com/games/fixture',summary:'Provider summary',genres:[{name:'Shooter'}],cover:{image_id:'fixturecover'}}];
 }}});
 assert.equal(jobs.get(queued.id).status,'succeeded');
 const result=await (await GET({url,locals:{admin}})).json();
 assert.equal(result.results[0].name,'Fixture Game');
 assert.deepEqual(result.results[0].genres,['Nişancı']);
 assert.equal((await call({operation:'import',id,game:'999'})).status,404);
 const chosen={operation:'import',id,game:'891'};
 const first=await (await call(chosen)).json();
 const second=await (await call(chosen)).json();
 assert.equal(second.location,first.location);
 const stored=one('SELECT id,metadata,cover_id FROM games WHERE igdb_id=891');
 assert.equal(first.location,'/admin/oyunlar?oyun='+stored.id);
 assert.equal(JSON.parse(stored.metadata).summary,'Provider summary');
 assert.equal(stored.cover_id,'fixturecover');
});
test('catalog deletion rejects stale requests and removes game links without deleting the article',async()=>{
 const id=91,igdbId=901,postId=92;
 game(id,igdbId,'Removal fixture',[]);
 post(postId,'Removal fixture article');
 link(postId,id);
 run("INSERT INTO settings(key,value) VALUES(?,?)",profileKey(id),JSON.stringify({revision:'current'}));
 run("INSERT INTO game_candidates(query,normalized,status,game_id) VALUES('Removal fixture','removal fixture','resolved',?)",id);
 const request=(revision,csrf='ok')=>manage({
  request:new Request(origin+'/api/manage',{method:'POST',body:form({
   action:'delete-game',csrf,game_id:id,igdb_id:igdbId,updated_at:0,profile_revision:revision,
  })}),
  locals:{admin:{auth_kind:'member',member_id:1,role:'admin',csrf:'ok',username:'a'}},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}}),
 });
 assert.equal((await request('current','wrong')).status,403);
 assert.equal((await request('stale')).status,409);
 assert.equal((await request('current')).headers.get('Location'),'/admin/oyunlar?silindi=1');
 assert.equal(one('SELECT id FROM games WHERE id=?',id),undefined);
 assert.equal(one('SELECT id FROM posts WHERE id=?',postId).id,postId);
 assert.equal(one('SELECT mode FROM game_match_state WHERE post_id=?',postId).mode,'auto');
 assert.equal(one('SELECT game_id FROM game_candidates WHERE normalized=?','removal fixture').game_id,null);
 assert.equal(one('SELECT value FROM settings WHERE key=?','game_catalog_excluded:'+igdbId).value,'1');
 assert.equal(one('SELECT value FROM settings WHERE key=?',profileKey(id)),undefined);
});
test('saving a new story pins its selected game and stale assignment changes roll back the story save',async()=>{
 const {primaryGame}=await import('../src/lib/games/repository.mjs');
 const send=(values)=>manage({
  request:new Request(origin+'/api/manage',{method:'POST',body:form({action:'save-post',csrf:'ok',
   title:'Game picker fixture',slug:'game-picker-fixture',content:'<p>Fixture description.</p>',category_id:1,author_id:1,status:'published',...values})}),
  locals:{admin:{csrf:'ok',username:'test'}},redirect:(path,status)=>new Response(null,{status,headers:{Location:path}}),
 });
 assert.equal((await send({post_game_id:99999,game_control_version:1})).status,409);
 assert(!one("SELECT id FROM posts WHERE slug='game-picker-fixture'"));
 const saved=await send({post_game_id:2,game_control_version:1});
 assert.equal(saved.status,303);
 const story=one("SELECT id FROM posts WHERE slug='game-picker-fixture'");
 assert.equal(primaryGame(db,story.id,{preview:true}).id,2);
 const {version}=one("SELECT version FROM content_versions WHERE kind='post' AND entity_id=?",story.id);
 const conflict=await send({id:story.id,version,title:'Stale editor',post_game_id:1,game_control_version:1});
 assert.equal(conflict.status,409);
 assert.equal(one('SELECT title FROM posts WHERE id=?',story.id).title,'Game picker fixture');
 assert.equal(primaryGame(db,story.id,{preview:true}).id,2);
 const {control_version}=one('SELECT control_version FROM game_match_state WHERE post_id=?',story.id);
 assert.equal((await send({id:story.id,version,post_game_id:'',game_control_version:control_version})).status,303);
 assert.equal(primaryGame(db,story.id,{preview:true}),null);
});

test.after(()=>rmSync(dir,{recursive:true,force:true}));

test('catalog pages and selected profiles match legacy order across pages and rollback',()=>{
 const cards=games=>games.map(({id,name,slug,count,cover,cover_id,latest_at})=>({id,name,slug,count,cover,cover_id,latest_at}));
 const before=catalogPage(db,1);
 db.exec('BEGIN');
 try{
  for(let i=100;i<205;i++)game(i,i+1000,i%2?'Örnek':'Örnek '+i,['Puzzle']);
  run("INSERT OR REPLACE INTO settings VALUES(?,?)",profileKey(101),JSON.stringify({name:'Custom',cover:'edit'}));
  const expected=publicGames(db);
  const pages=[1,2,3].map(n=>catalogPage(db,n));
  assert.equal(pages[0].total,expected.length);
  assert.deepEqual(cards(pages.flatMap(p=>p.games)),cards(expected));
  assert.equal(catalogPage(db,99999).page,3);
  assert.equal(catalogPage(db,-1).page,1);
  assert.equal(pages[0].games.length,48);
  assert.ok(pages.every(p=>p.games.every(g=>!('metadata' in g))));
  const selected=[expected.at(-1),expected[0],expected[50]];
  assert.deepEqual(profilesById(db,selected.map(g=>g.id)),selected);
  for(const g of selected)assert.deepEqual(gameBySlug(db,g.slug),g);
  assert.equal(gameBySlug(db,'missing'),null);
 }finally{db.exec('ROLLBACK');}
 assert.deepEqual(catalogPage(db,1),before);
});
