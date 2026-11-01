import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ENGINE_VERSION,normalize,mentions,ruleDetector,validateDetection,articleText} from '../src/lib/games/detection.mjs';
import {atomic,putGame,addVerifiedAlias,editAssignment,primaryGame,loadArticle,gameStats} from '../src/lib/games/repository.mjs';
import {runGameChunk,scheduleGames} from '../src/lib/games/worker.mjs';
import {createIGDB,selectExact,IGDB_FIELDS} from '../src/lib/games/igdb.mjs';
const dir=mkdtempSync(join(tmpdir(),'arena-game-cards-'));process.env.DATA_DIR=dir;
const {db}=await import('../src/lib/db.mjs');const {jobs}=await import('../src/lib/background-jobs.mjs');
const run=(sql,...args)=>db.prepare(sql).run(...args),one=(sql,...args)=>db.prepare(sql).get(...args);
after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
run("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'test','Test',1)");run("INSERT INTO categories VALUES(1,'GTA 6','','gta6')");
const game=atomic(db,()=>putGame(db,{id:1,name:'Grand Theft Auto VI',url:'https://www.igdb.com/games/grand-theft-auto-vi',aliases:['GTA 6','GTA VI']}));
let id=0;function post(title='GTA 6 yeni haber',content='<p>GTA 6 dünyasından bilgiler.</p>'){const n=++id;run('INSERT INTO posts(id,title,slug,content,category_id,author_id,created_at,updated_at) VALUES(?,?,?,?,1,1,1,1)',n,title,'game-test-'+n,content);return n;}
async function cycle(options={}){const row=jobs.enqueue('maintenance','game-cycle');const job=jobs.claim('games');assert.equal(job.id,row.id);await runGameChunk(job,{queue:jobs,...options});return jobs.get(row.id);}
function aliases(){return db.prepare('SELECT game_id,normalized FROM game_aliases').all();}
test('Unicode boundaries, Turkish suffixes and ignored rich-text regions',()=>{
 assert.equal(mentions('GTA 6’da gelişme','gta 6'),1);assert.equal(mentions('GTA 60','gta 6'),0);assert.equal(normalize('İÇİN'),'için');assert.equal(articleText('<p>Haber</p><aside>GTA 6</aside><blockquote>GTA 6</blockquote>'),'Haber');
});
test('Provider evidence passes through conservative shared acceptance',()=>{
 const detect=(title,content='',category='')=>validateDetection(ruleDetector.detect({title,content,category},aliases()));
 assert.equal(detect('GTA VI yeni haber','GTA VI yeni bilgiler','GTA 6').gameId,game);assert.equal(detect('Rockstar haberi','GTA 6 yeni GTA 6 bilgisi','GTA 6').gameId,null);assert.equal(detect('Yeni bilgisayar','GTA 6 bir örnek').gameId,null);assert.equal(detect('Oyun haberi','','GTA 6').gameId,null);
 const two=[...aliases(),{game_id:99,normalized:'minecraft'}];assert.equal(validateDetection(ruleDetector.detect({title:'GTA 6 ve Minecraft karşılaştırması'},two)).status,'ambiguous');
 assert.equal(validateDetection(ruleDetector.detect({title:'Control sistemleri'},[{game_id:9,normalized:'control'}])).gameId,null);
});
test('Local aliases survive refresh; collisions never auto-assign',()=>{
 atomic(db,()=>{addVerifiedAlias(db,game,'GTA Altı','tester');putGame(db,{id:1,name:'Grand Theft Auto VI',url:'https://www.igdb.com/games/grand-theft-auto-vi',aliases:['GTA 6','GTA VI']});});
 assert(one("SELECT 1 FROM game_aliases WHERE normalized='gta alti' AND source='local_verified'"));
 assert.equal(validateDetection(ruleDetector.detect({title:'GTA 6 haberi'},[...aliases(),{game_id:99,normalized:'gta 6'}])).gameId,null);
});
test('Matching is local; visibility is independent; content changes hide stale cards',async()=>{
 const p=post();await cycle();assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'matched');assert.equal(primaryGame(db,p),null);assert.equal(primaryGame(db,p,{preview:true}).id,game);
 run("UPDATE settings SET value='1' WHERE key='game_cards_visible'");assert.equal(primaryGame(db,p).id,game);run("UPDATE posts SET title='Yeni bilgisayar' WHERE id=?",p);assert.equal(primaryGame(db,p),null);
 await cycle();assert.equal(gameStats(db).scanned,1);
});
test('Concurrent editing rejects stale worker results and stale manual forms',async()=>{
 const p=post();let edited=false;await cycle({beforeWrite(){if(!edited){edited=true;run("UPDATE posts SET title='Başka haber' WHERE id=?",p);}}});assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'pending');
 assert.throws(()=>atomic(db,()=>editAssignment(db,{postId:p,contentVersion:0,controlVersion:1,mode:'manual',gameId:game})),e=>e.status===409);
 const article=loadArticle(db,p);atomic(db,()=>editAssignment(db,{postId:p,contentVersion:article.version,controlVersion:1,mode:'manual',gameId:game}));await cycle();assert.equal(primaryGame(db,p,{preview:true}).id,game);
 run("UPDATE posts SET title='Düzenlenmiş haber' WHERE id=?",p);await cycle();assert.equal(primaryGame(db,p,{preview:true}).id,game);
 const s=one('SELECT * FROM game_match_state WHERE post_id=?',p);atomic(db,()=>editAssignment(db,{postId:p,contentVersion:loadArticle(db,p).version,controlVersion:s.control_version,mode:'hidden',gameId:0}));assert.equal(primaryGame(db,p,{preview:true}),null);await cycle();
});
test('Queue saturation never blocks article saves; scheduler deduplicates and preserves priority',()=>{
 const p=post();for(let i=0;i<100;i++)jobs.enqueue('maintenance','recount');assert.doesNotThrow(()=>run("UPDATE posts SET title='GTA 6 güncelleme' WHERE id=?",p));assert.equal(scheduleGames(jobs),false);run("DELETE FROM background_jobs WHERE status='queued'");assert(scheduleGames(jobs));assert.equal(scheduleGames(jobs),false);run("DELETE FROM background_jobs WHERE status='queued'");
});
test('Expired owner cannot commit results; work resumes',async()=>{
 post();const row=jobs.enqueue('maintenance','game-cycle'),old=jobs.claim('old');await runGameChunk(old,{queue:jobs,beforeWrite(){run('UPDATE background_jobs SET lease_until=0 WHERE id=?',row.id);jobs.claim('new');}});assert.equal(jobs.get(row.id).status,'running');const replacement=jobs.claim('new');await runGameChunk(replacement,{queue:jobs});assert.equal(jobs.get(row.id).status,'succeeded');
});
test('Discovery retries not-found candidates and reprocesses linked articles on resolution',async()=>{
 const p=post('Future Quest: ilk bilgiler','<p>Future Quest yeni bir oyun.</p>');run("INSERT INTO categories VALUES(2,'Future Quest','','future-quest')");run('UPDATE posts SET category_id=2 WHERE id=?',p);await cycle();
 // Finish catalogue invalidation before isolating the due discovery candidate.
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);run("UPDATE game_candidates SET next_at=?",Date.now()+86400000);
 const candidate=one("SELECT * FROM game_candidates WHERE normalized='future quest'");assert(candidate);run('UPDATE game_candidates SET next_at=0 WHERE id=?',candidate.id);
 const now=Date.now();await cycle({now,client:{configured:true,games:async()=>[]}});assert.equal(one('SELECT next_at FROM game_candidates WHERE id=?',candidate.id).next_at,now+7*86400000);
 run('UPDATE game_candidates SET next_at=0 WHERE id=?',candidate.id);run('UPDATE game_runtime SET next_api_at=0');
 await cycle({now:now+1000,client:{configured:true,games:async()=>[{id:100,name:'Future Quest',url:'https://www.igdb.com/games/future-quest'}]}});
 assert.equal(one('SELECT status FROM game_candidates WHERE id=?',candidate.id).status,'resolved');assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'pending');await cycle();assert.equal(primaryGame(db,p,{preview:true}).igdb_id,100);
});
test('Provider errors remain distinct from no results, credentials never enter request URL',async()=>{
 let time=1000,requests=[];const api=createIGDB({clientId:'test-id',clientSecret:'test-secret',clock:()=>time,fetcher:async(url,options)=>{requests.push({url,options});return new Response(JSON.stringify(url.includes('oauth2')?{access_token:'token',expires_in:3600}:[]),{status:200});}});
 assert.deepEqual(await api.games('GTA 6'),{tokenReady:true});time+=1000;assert.deepEqual(await api.games('GTA 6'),[]);assert.equal(requests.length,2);assert(!requests[0].url.includes('test-secret'));assert(!/age_ratings\.(category|rating)([,;]|$)/.test(IGDB_FIELDS));assert.equal(selectExact([{id:1,name:'Wrong',url:'https://www.igdb.com/games/wrong'}],'Right'),null);
});
test('Deleting a post removes sidecars without resurrecting work',()=>{const p=post();run('DELETE FROM posts WHERE id=?',p);assert.equal(one('SELECT * FROM game_match_state WHERE post_id=?',p),undefined);});
test('Base games cannot swallow unknown sequels or unrelated platform articles',()=>{
 const a=[{game_id:1,normalized:'minecraft'},{game_id:2,normalized:'fortnite'}];
 for(const title of ['Minecraft Dungeons II çıktı','Minecraft Legends duyuruldu','Yeni Epic Games Launcher Preview çıktı: Fortnite için çalışma sürüyor'])assert.equal(validateDetection(ruleDetector.detect({title,content:'Epic launcher yeni sürümü.',category:'Yazılım'},a)).gameId,null);
});
test('A catalogue change during analysis leaves the work pending',async()=>{
 const p=post();await cycle({beforeWrite(){atomic(db,()=>addVerifiedAlias(db,game,'Grand Theft Auto Altı','reviewer'));}});assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'pending');await cycle();
});
test('Authentication failure pauses discovery, does not mark an unknown game absent',async()=>{
 const p=post('New Universe: duyuru');await cycle();run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='new universe'");assert(c);run('UPDATE game_candidates SET next_at=0 WHERE id=?',c.id);
 await cycle({client:{configured:true,games:async()=>{throw Object.assign(new Error('auth'),{status:401});}}});assert.equal(one('SELECT status FROM game_candidates WHERE id=?',c.id).status,'error');assert(one('SELECT auth_error FROM game_runtime').auth_error);assert.equal(primaryGame(db,p,{preview:true}),null);run("UPDATE game_runtime SET auth_error='' ");
});
test('An unknown second game in comparisons cannot yield a known-game card',()=>{
 for(const title of ['GTA 6 vs Unknown Quest','GTA 6 ve Unknown Quest karşılaştırması'])assert.equal(validateDetection(ruleDetector.detect({title,content:'GTA 6 yeni haber'},aliases())).status,'ambiguous');
});

test('Context is required even for a unique provider name; identity aliases share support',()=>{
 const a=[{game_id:1,normalized:'nebula quest'},{game_id:1,normalized:'nq'},{game_id:2,normalized:'studio nova'}];
 const decide=article=>validateDetection(ruleDetector.detect(article,a));
 assert.equal(decide({title:'NQ yeni harita',content:'NQ yeni haritasi yayinda.',category:'Nebula Quest'}).gameId,1);
 for(const article of [
 {title:'Studio Nova yeni oyununu anlatti',content:'Studio Nova Nebula Quest uzerinde calisiyor.',category:'Nebula Quest'},
 {title:'Nebula Quest yeni bolum',content:'Nebula Quest yeni bolumu yayinlandi.',category:'Dizi & film yorumları',tags:['Nebula Quest']},
 {title:'Other World platformda buyuyor',content:'Nebula Quest yeni bir platform haberi.',category:'Nebula Quest'},
 {title:'Nebula Quest and Unknown World duyuruldu',content:'Nebula Quest yeni haber.',category:'Nebula Quest'},
 {title:'Studio Collection: Nebula Quest, Unknown World',content:'Nebula Quest ilk oyun.',category:'Nebula Quest'},
 {title:'Nebula Quest yeni harita',content:'Diger haberler',category:'Nebula Quest'},
 {title:'Nebula Quest yeni harita',content:'Nebula Quest yeni haber.',category:'Genel'},
 ])assert.equal(decide(article).gameId,null,article.title);
});
test('Discovery does not admit a namesake without article context',async()=>{
 const p=post('Studio Nova yeni oyun haberi','Studio Nova yeni oyun haberi.');await cycle();
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);
 run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='studio nova'");assert(c);run('UPDATE game_candidates SET next_at=0 WHERE id=?',c.id);
 await cycle({client:{configured:true,games:async()=>[{id:9876,name:'Studio Nova',url:'https://www.igdb.com/games/studio-nova'}]}});
 assert.equal(one('SELECT id FROM games WHERE igdb_id=9876'),undefined);
 assert.equal(one('SELECT error FROM game_candidates WHERE id=?',c.id).error,'context-unverified');
 assert.equal(primaryGame(db,p,{preview:true}),null);
});
test('Discovery rechecks article context after network work and before catalogue admission',async()=>{
 run("INSERT INTO categories VALUES(3,'Orbit Quest','','orbit-quest')");
 const p=post('Orbit Quest yeni harita','Orbit Quest yeni harita haberi.');run('UPDATE posts SET category_id=3 WHERE id=?',p);await cycle();
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='orbit quest'");assert(c);run('UPDATE game_candidates SET next_at=0 WHERE id=?',c.id);
 await cycle({client:{configured:true,games:async()=>[{id:9877,name:'Orbit Quest',url:'https://www.igdb.com/games/orbit-quest'}]},beforeWrite(){run("UPDATE posts SET title='Farkli haber' WHERE id=?",p);}});
 assert.equal(one('SELECT id FROM games WHERE igdb_id=9877'),undefined);assert.equal(one('SELECT status FROM game_candidates WHERE id=?',c.id).status,'pending');
});
