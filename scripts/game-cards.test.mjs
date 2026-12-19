import test,{after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ENGINE_VERSION,normalize,mentions,ruleDetector,validateDetection,articleText} from '../src/lib/games/detection.mjs';
import {atomic,putGame,addVerifiedAlias,editAssignment,primaryGame,loadArticle,gameStats} from '../src/lib/games/repository.mjs';
import {runGameChunk,scheduleGames} from '../src/lib/games/worker.mjs';
import {createIGDB,selectExact,IGDB_FIELDS,decodeGame,gameAliases} from '../src/lib/games/igdb.mjs';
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

test('Regression: calendar dates and patch versions are not sequels; actual sequels still abstain',()=>{
 const decide=(title,content='Silver Palace yeni haber.',name='Silver Palace')=>validateDetection(ruleDetector.detect({title,content,category:name},[{game_id:1001,normalized:normalize(name)}]));
 for(const title of ['Silver Palace 14 Aralık’ta çıkıyor','Silver Palace 2027’ye ertelendi','Silver Palace 4.7 güncellemesi çıktı','Silver Palace güncelleme 2 çıktı','Silver Palace 2 numaralı güncelleme çıktı'])assert.equal(decide(title).gameId,1001,title);
 for(const title of ['Silver Palace 2 duyuruldu','Silver Palace II çıktı','Silver Palace 2.0 adlı devam oyunu duyuruldu','Silver Palace Remastered çıktı'])assert.equal(decide(title).gameId,null,title);
});
test('Regression: compact numbered hashtags corroborate only an unambiguous full title in prose',()=>{
 const a=[{game_id:1,normalized:'helldivers 2'}];
 const article={title:'Helldivers 2 yeni haber',content:'Helldivers 2 yeni haber.',category:'Oyun Haberleri',tags:['#Helldivers2']};
 assert.equal(validateDetection(ruleDetector.detect(article,a)).gameId,1);
 assert.equal(validateDetection(ruleDetector.detect({...article,title:'Helldivers 20 duyuruldu'},a)).gameId,null);
 assert.equal(validateDetection(ruleDetector.detect(article,[...a,{game_id:2,normalized:'helldivers2'}])).gameId,null);
 assert.equal(validateDetection(ruleDetector.detect({title:'Control sistemleri',content:'Control sistemleri.',tags:['#Control'],category:'Genel'},[{game_id:3,normalized:'control'}])).gameId,null);
});
test('Regression: provider family collision selects main only with a verified parent link and matching article context',()=>{
 const main={id:2903,name:'Warframe',url:'https://www.igdb.com/games/warframe',game_type:{type:'Main Game'}};
 const update={id:356126,name:'Warframe: The Old Peace',url:'https://www.igdb.com/games/warframe-the-old-peace',game_type:{type:'Update'},parent_game:2903,alternative_names:[{name:'Warframe'}]};
 const a={title:'Warframe yeni güncelleme geliyor',content:'Warframe yeni güncelleme.',category:'Oyun Haberleri',tags:['Warframe']};
 assert.equal(selectExact([main,update],'Warframe',[a])?.id,2903);
 assert.equal(selectExact([main,update],'Warframe',[{...a,title:'Warframe Tau geliyor',content:'Warframe: Tau geliyor.'}]),null);
 assert.equal(selectExact([main,{...update,parent_game:99}],'Warframe',[a]),null);
 assert.equal(selectExact([main,update],'Warframe',[{...a,title:'Warframe: The Old Peace çıktı',content:'Warframe: The Old Peace yeni güncelleme.'}])?.id,356126);
 assert.equal(selectExact([main,update],'Warframe',[{...a,title:'Başka konu'}]),null);
});
test('Regression: identical verified aliases do not invalidate an already-known catalog',()=>{
 atomic(db,()=>addVerifiedAlias(db,game,'GTA doğrulanmış isim','tester'));
 const epoch=one('SELECT catalog_epoch FROM game_runtime').catalog_epoch;
 atomic(db,()=>addVerifiedAlias(db,game,'GTA doğrulanmış isim','tester'));
 assert.equal(one('SELECT catalog_epoch FROM game_runtime').catalog_epoch,epoch);
});
test('Regression: rejection states have separate retry windows',async()=>{
 const p=post('Cobalt Forest yeni haber','Cobalt Forest yeni haber.');await cycle();
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);
 run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='cobalt forest'");assert(c);
 const row={id:8801,name:'Cobalt Forest',url:'https://www.igdb.com/games/cobalt-forest'};
 const now=Date.now();
 for(const [response,status,days] of [[[],'not_found',7],[[row,{...row,id:8802}],'ambiguous',30],[[row],'context_rejected',90]]){
 run('UPDATE game_candidates SET next_at=0,attempts=0 WHERE id=?',c.id);run('UPDATE game_runtime SET next_api_at=0');
 await cycle({now,client:{configured:true,games:async()=>response}});
 const result=one('SELECT * FROM game_candidates WHERE id=?',c.id);assert.equal(result.status,status);assert.equal(result.next_at,now+days*86400000);assert(result.error);
 }
 assert.equal(primaryGame(db,p,{preview:true}),null);
});
test('Regression: clustered catalog changes preserve active cursor and new articles take priority',async()=>{
 run("UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,catalog_after=0",ENGINE_VERSION);
 const now=Date.now();atomic(db,()=>putGame(db,{id:8803,name:'Quartz World',url:'https://www.igdb.com/games/quartz-world'},now));
 const runtime=one('SELECT * FROM game_runtime');assert.equal(runtime.catalog_due_at,now+30000);
 run('UPDATE game_runtime SET catalog_after=7');atomic(db,()=>putGame(db,{id:8804,name:'Quartz Ocean',url:'https://www.igdb.com/games/quartz-ocean'},now+1000));
 assert.equal(one('SELECT * FROM game_runtime').catalog_after,7);assert.equal(one('SELECT * FROM game_runtime').catalog_due_at,now+31000);
 const p=post();await cycle({now:now+2000,client:{configured:false}});assert.equal(one('SELECT status FROM game_match_state WHERE post_id=?',p).status,'matched');
});
test('Regression: orphan discovery candidates cannot keep the scheduler busy',()=>{
 const saved=[process.env.IGDB_CLIENT_ID,process.env.IGDB_CLIENT_SECRET];process.env.IGDB_CLIENT_ID='test';process.env.IGDB_CLIENT_SECRET='test';
 try{
 run("UPDATE game_match_state SET status='unmatched' WHERE status='pending'");run('UPDATE games SET next_at=?',Date.now()+86400000);run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);run("INSERT INTO game_candidates(query,normalized) VALUES('Orphan Quest','orphan quest')");
 run("UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0,auth_error=''",ENGINE_VERSION);
 assert.equal(scheduleGames(jobs),false);
 }finally{for(const [i,key] of ['IGDB_CLIENT_ID','IGDB_CLIENT_SECRET'].entries())if(saved[i]===undefined)delete process.env[key];else process.env[key]=saved[i];run("DELETE FROM background_jobs WHERE status='queued'");}
});
test('Verified child identity stays distinct in an already populated catalog',()=>{
 const main={id:9900,name:'Nebula Arena',url:'https://www.igdb.com/games/nebula-arena',game_type:{type:'Main Game'}};
 const child=decodeGame({id:9901,name:'Nebula Arena: Winter',url:'https://www.igdb.com/games/nebula-arena-winter',game_type:{type:'Update'},parent_game:main,alternative_names:[{name:'Nebula Arena'}]});
 assert.deepEqual(child.aliases,[]);
 const aliases=[...gameAliases(decodeGame(main)),...gameAliases(child)];
 const decide=(title,tags=['Nebula Arena'])=>validateDetection(ruleDetector.detect({title,content:title,category:'Oyun Haberleri',tags},aliases));
 assert.equal(decide('Nebula Arena yeni harita').gameId,9900);
 assert.equal(decide('Nebula Arena: Winter çıktı').gameId,9901);
 assert.equal(decide('Nebula Arena: Winter çıktı',[]).gameId,null);
 assert.equal(decide('Nebula Arena: Winter ve Other Game karşılaştırması').gameId,null);
});
test('Catalog scan snapshots its epoch, preserves manual controls and revisits earlier IDs after later changes',async()=>{
 const now=Date.now();const p=post('Later World','Later World');const unrelated=post('Unknown subject','Unknown subject');await cycle({client:{configured:false}});
 run("UPDATE game_runtime SET engine=?,catalog_epoch=100,applied_epoch=99,catalog_target_epoch=0,catalog_due_at=0,catalog_after=0",ENGINE_VERSION);
 await cycle({now,client:{configured:false}});
 const start=one('SELECT * FROM game_runtime');assert.equal(start.catalog_target_epoch,100);assert(start.catalog_after>0);
 atomic(db,()=>putGame(db,{id:9910,name:'Later World',url:'https://www.igdb.com/games/later-world'},now+1));
 assert.equal(one('SELECT * FROM game_runtime').catalog_after,start.catalog_after);
 for(let i=0;i<20&&one('SELECT * FROM game_runtime').applied_epoch!==100;i++)await cycle({now:now+2,client:{configured:false}});
 assert.equal(one('SELECT * FROM game_runtime').applied_epoch,100);assert.equal(one('SELECT * FROM game_runtime').catalog_epoch,101);
 const generation=one('SELECT generation FROM game_match_state WHERE post_id=?',p).generation;
 const unchanged=one('SELECT generation FROM game_match_state WHERE post_id=?',unrelated).generation;
 for(let i=0;i<20&&one('SELECT * FROM game_runtime').applied_epoch!==101;i++)await cycle({now:now+120001,client:{configured:false}});
 assert.equal(one('SELECT generation FROM game_match_state WHERE post_id=?',unrelated).generation,unchanged);
 assert.equal(one('SELECT * FROM game_runtime').applied_epoch,101);assert(one('SELECT generation FROM game_match_state WHERE post_id=?',p).generation>generation);
 assert.equal(one("SELECT COUNT(*) n FROM game_match_state WHERE mode='hidden' AND status<>'hidden'").n,0);
});
test('New evidence wakes a context-rejected candidate even when its query is unchanged',async()=>{
 const p=post('Retry Grove yeni haber','Retry Grove yeni haber');await cycle({client:{configured:false}});
 const c=one("SELECT * FROM game_candidates WHERE normalized='retry grove'");assert(c);
 run("UPDATE game_candidates SET status='context_rejected',next_at=? WHERE id=?",Date.now()+90*86400000,c.id);
 run("UPDATE posts SET content='Retry Grove yeni güncelleme haberi' WHERE id=?",p);
 await cycle({client:{configured:false}});assert.equal(one('SELECT next_at FROM game_candidates WHERE id=?',c.id).next_at,0);
});
test('A relationship-only refresh invalidates identity decisions, visual metadata does not',()=>{
 const base={id:9920,name:'Hollow World',url:'https://www.igdb.com/games/hollow-world',metadata:{type:'Main Game'}};
 atomic(db,()=>putGame(db,base));let epoch=one('SELECT catalog_epoch FROM game_runtime').catalog_epoch;
 atomic(db,()=>putGame(db,{...base,coverId:'updated',metadata:{...base.metadata,genres:['Adventure']}}));assert.equal(one('SELECT catalog_epoch FROM game_runtime').catalog_epoch,epoch);
 atomic(db,()=>putGame(db,{...base,metadata:{type:'Update',parentId:900,parentAliases:['Hollow']}}));assert.equal(one('SELECT catalog_epoch FROM game_runtime').catalog_epoch,epoch+1);
});
test('Independent sample regression: qualified remasters must never inherit the original game',()=>{
 const aliases=[{game_id:7159,normalized:'resonance of fate'}];
 for(const edition of ['Enhanced Remaster','Enhanced Edition','Definitive Edition','Complete Edition','Ultimate Edition']){
 const title='Resonance of Fate '+edition+' çıktı';
 assert.equal(validateDetection(ruleDetector.detect({title,content:title,tags:['Resonance of Fate'],category:'Oyun Haberleri'},aliases)).gameId,null,edition);
 }
});
test('Named expansions, unknown title extensions and inflected DLC labels fail closed',()=>{
 const aliases=[{game_id:1001,normalized:'silver palace',canonical:'silver palace',type:'Main Game'}];
 for(const [title,content] of [
 ['Silver Palace: Iron Road çıktı','Silver Palace: Iron Road yeni bir genişleme.'],
 ['Silver Palace Forever geliyor','Silver Palace Forever yeni bir oyun.'],
 ['Silver Palace DLC’si çıktı','Silver Palace DLC’si çıktı.'],
 ['Silver Palace’ın yeni haritası geldi','Silver Palace’ın Winter DLC’si çıktı.'],
 ['Silver Palace Mirrors High çıktı','Silver Palace Mirrors High bugün çıktı.'],
 ])assert.equal(validateDetection(ruleDetector.detect({title,content,tags:['Silver Palace'],category:'Oyun Haberleri'},aliases)).gameId,null,title);
});
test('Unknown title extensions remain unsafe when the lead starts with a studio; dual editions abstain',()=>{
 const aliases=[{game_id:1,normalized:'silver palace',canonical:'silver palace',type:'Main Game'}];
 for(const [title,content] of [['Silver Palace Forever yeni haber','Studio, Silver Palace Forever duyurusunu yaptı.'],['Silver Palace yeni haber','Studio, Silver Palace ve Silver Palace Mobile için yeni özellik açıkladı.']])assert.equal(validateDetection(ruleDetector.detect({title,content,tags:['Silver Palace']},aliases)).gameId,null);
 assert.equal(validateDetection(ruleDetector.detect({title:'Silver Palace, Studio için satış rekoru kırdı',content:'Silver Palace satış rekoru kırdı.',tags:['Silver Palace']},aliases)).gameId,1);
});

test('Exact-name fallback persists across cycles, uses another rate slot and never retries indefinitely',async()=>{
 const p=post('Exact Meadow yeni haber','Exact Meadow yeni haber');await cycle({client:{configured:false}});
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);
 run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='exact meadow'");run('UPDATE game_candidates SET next_at=0 WHERE id=?',c.id);
 const now=Date.now(),calls=[];const client={configured:true,supportsExactSearch:true,games:async(query,options)=>{calls.push(options);return [];}};
 await cycle({now,client});assert.equal(one('SELECT exact_search FROM game_candidates WHERE id=?',c.id).exact_search,1);assert.equal(calls.length,1);
 await cycle({now:now+500,client});assert.equal(calls.length,1);
 await cycle({now:now+1000,client});assert.equal(calls.length,2);assert.equal(calls[1].exact,true);
 const final=one('SELECT * FROM game_candidates WHERE id=?',c.id);assert.equal(final.exact_search,0);assert.equal(final.status,'not_found');assert.equal(final.next_at,now+1000+7*86400000);
});

test('Remake relationships invalidate existing matches without erasing verified aliases',()=>{
 const base={id:9930,name:'Quiet Valley',url:'https://www.igdb.com/games/quiet-valley',metadata:{type:'Main Game'}};
 const id=atomic(db,()=>putGame(db,base));atomic(db,()=>addVerifiedAlias(db,id,'Quiet V','tester'));
 const epoch=one('SELECT catalog_epoch FROM game_runtime').catalog_epoch;
 atomic(db,()=>putGame(db,{...base,metadata:{...base.metadata,relatedIdentities:[{id:9931,name:'Quiet Valley: Dawn',kind:'remakes'}]}}));
 assert.equal(one('SELECT catalog_epoch FROM game_runtime').catalog_epoch,epoch+1);
 assert(one("SELECT 1 FROM game_aliases WHERE game_id=? AND source='local_verified'",id));
});

test('Exact-search phase survives a provider outage and resumes without repeating fuzzy search',async()=>{
 const p=post('Exact Harbor yeni haber','Exact Harbor yeni haber');await cycle({client:{configured:false}});
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0',ENGINE_VERSION);
 run('UPDATE game_candidates SET next_at=?',Date.now()+86400000);
 const c=one("SELECT * FROM game_candidates WHERE normalized='exact harbor'");run('UPDATE game_candidates SET next_at=0,exact_search=1 WHERE id=?',c.id);
 const now=Date.now();await cycle({now,client:{configured:true,supportsExactSearch:true,games:async(_query,options)=>{assert.equal(options.exact,true);throw Object.assign(new Error('offline'),{status:503});}}});
 const interrupted=one('SELECT * FROM game_candidates WHERE id=?',c.id);assert.equal(interrupted.exact_search,1);assert.equal(interrupted.status,'error');
 await cycle({now:interrupted.next_at,client:{configured:true,supportsExactSearch:true,games:async(_query,options)=>{assert.equal(options.exact,true);return [];}}});
 assert.equal(one('SELECT exact_search FROM game_candidates WHERE id=?',c.id).exact_search,0);
});

test('Content summary excludes private, hidden and stale assignments',async()=>{
 const {gameContent}=await import('../src/lib/games/repository.mjs');
 const isolated=atomic(db,()=>putGame(db,{id:991199,name:'Summary Test',url:'https://www.igdb.com/games/summary-test'}));
 const create=(status,mode='manual')=>{const p=post('Summary Test');run('UPDATE posts SET status=? WHERE id=?',status,p);atomic(db,()=>editAssignment(db,{postId:p,contentVersion:loadArticle(db,p).version,controlVersion:1,mode:'manual',gameId:isolated}));if(mode!=='manual')run('UPDATE game_match_state SET mode=? WHERE post_id=?',mode,p);return p;};
 const visible=create('published');create('draft');create('archived');create('published','hidden');create('published','auto');
 const summary=gameContent(db,isolated);assert.equal(summary.count,1);assert.equal(summary.latest.length,1);
 assert.deepEqual(gameContent(db,isolated,visible),{count:0,latest:[]});
});

test('Profile refresh fetches playtime in its own rate slot and keeps platform-specific limits',async()=>{
 const now=Date.now();
 const row={id:25076,name:'Red Dead Redemption 2',url:'https://www.igdb.com/games/red-dead-redemption-2',
  multiplayer_modes:[{platform:{name:'PC (Microsoft Windows)'},onlinecoopmax:4}]};
 const gameId=atomic(db,()=>putGame(db,decodeGame(row),now));
 run("UPDATE game_match_state SET status='matched' WHERE status='pending'");
 run('UPDATE game_runtime SET engine=?,applied_epoch=catalog_epoch,backfill_after=backfill_max,next_api_at=0,auth_error=\'\'',ENGINE_VERSION);
 run('UPDATE games SET next_at=? WHERE id=?',-now,gameId);
 const requests=[];
 const client={configured:true,gameTimeToBeat:async id=>{
  requests.push(['duration',id]);
  return [{game_id:id,hastily:175371,normally:322200,completely:749781,count:30}];
 },games:async id=>{requests.push(['game',id]);return [row];}};
 await cycle({now,client});
 assert.deepEqual(requests,[['duration',row.id]]);
 const key='game_time_to_beat:'+gameId;
 const record=()=>JSON.parse(one('SELECT value FROM settings WHERE key=?',key).value);
 assert.deepEqual(record().estimate,{main:175371,extras:322200,complete:749781,count:30});
 await cycle({now:now+1000,client});
 assert.deepEqual(requests,[['duration',row.id],['game',row.id]]);
 assert.deepEqual(JSON.parse(one('SELECT metadata FROM games WHERE id=?',gameId).metadata).multiplayerLimits,
  [{platform:'PC (Microsoft Windows)',onlineCoop:4,online:0,localCoop:0}]);
 assert.equal(record().checkedAt,now);
});

test('catalog scheduling leaves SQLite available for OAuth and rechecks competing reservations',async()=>{
 const {DatabaseSync}=await import('node:sqlite');
 const web=new DatabaseSync(join(dir,'arena.sqlite'));
 let scanned=false;
 try{
  run("DELETE FROM background_jobs WHERE operation='game-cycle'");
  run("DELETE FROM settings WHERE key='game_price_next_at'");
  run("UPDATE game_runtime SET engine='old'");
  const worker=new Proxy(db,{get(target,key){
   if(key==='prepare')return sql=>{
    if(!scanned&&sql.includes('store.steampowered.com/app/')){
     scanned=true;
     web.exec("BEGIN IMMEDIATE; INSERT INTO background_jobs(kind,operation,created_at,updated_at) VALUES('maintenance','game-cycle',1,1); COMMIT");
    }
    return target.prepare(sql);
   };
   return typeof target[key]==='function'?target[key].bind(target):target[key];
  }});
  assert.equal(scheduleGames({...jobs,db:worker}),false);
  assert.ok(scanned);
  assert.equal(one("SELECT COUNT(*) n FROM background_jobs WHERE operation='game-cycle'").n,1);
 }finally{web.close();}
});
