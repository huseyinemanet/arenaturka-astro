// Offline labels never enter the worker. Public article snapshots are supplied explicitly.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const [corpusPath,output]=process.argv.slice(2);
if(!corpusPath||!output)throw Error('Usage: node --env-file=PRIVATE_ENV scripts/check-game-discovery-independent.mjs CORPUS_JSON REPORT_JSON');
const corpus=JSON.parse(readFileSync(corpusPath,'utf8'));
const replay=corpus.replayFile?JSON.parse(readFileSync(corpus.replayFile,'utf8')):null;
const replayMisses=new Set();let simulatedNow=Date.now();const now=()=>replay?simulatedNow:Date.now();
const modules=new URL('../src/lib/games/',import.meta.url);
const engineSourceHash=createHash('sha256').update(['detection.mjs','igdb.mjs','repository.mjs','worker.mjs'].map(name=>readFileSync(new URL(name,modules),'utf8')).join('\n')).digest('hex');
const {createIGDB}=await import(new URL('igdb.mjs',modules));
const {runGameChunk,scheduleGames}=await import(new URL('worker.mjs',modules));
const {primaryGame}=await import(new URL('repository.mjs',modules));
assert.equal(engineSourceHash,corpus.engineSourceHash,'Detector source changed after pre-registration');
assert.equal(corpus.articles.length,100);assert.equal(new Set(corpus.articles.map(a=>a.id)).size,100);
assert(corpus.articles.every(a=>!corpus.excludedIds.includes(a.id)));
const {ENGINE_VERSION,ruleDetector:defaultDetector,normalize}=await import(new URL('detection.mjs',modules));
const ruleDetector=corpus.detectorFile?(await import(new URL(corpus.detectorFile,import.meta.url))).ruleDetector:defaultDetector;
const {pruneNonGameQueries}=await import('./lib/game-discovery-experiments.mjs');
const detector=corpus.earlyPrune?{...ruleDetector,detect(article,aliases){return pruneNonGameQueries(article,ruleDetector.detect(article,aliases));}}:ruleDetector;
const dir=mkdtempSync(join(tmpdir(),'arena-discovery-sample-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;
let db;const requests=[],searches=[];let requestContext=null;const started=Date.now();
try{
 ({db}=await import('../src/lib/db.mjs'));const {jobs}=await import('../src/lib/background-jobs.mjs');
 db.prepare("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'validation','Validation',1)").run();
 let tagId=0;
 for(const p of corpus.articles){
 db.prepare('INSERT OR IGNORE INTO categories(id,name,description,slug) VALUES(?,?,?,?)').run(p.category_id,p.category,'','test-'+p.category_id);
 db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,1,'published',1,1)").run(p.id,p.title,'test-'+p.id,p.content,p.excerpt||'',p.category_id);
 for(const name of p.tags){const id=++tagId;db.prepare('INSERT OR IGNORE INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,?,0,1)').run(id,name,name.toLowerCase(),name[0]);const actual=db.prepare('SELECT id FROM tags WHERE normalized=?').get(name.toLowerCase()).id;db.prepare('INSERT OR IGNORE INTO post_tags VALUES(?,?)').run(p.id,actual);}
 }
 assert.equal(db.prepare('SELECT COUNT(*) n FROM games').get().n,0);
 const {putGame}=await import('../src/lib/games/repository.mjs');
 const {decodeGame}=await import('../src/lib/games/igdb.mjs');
 const seedRows=corpus.seedFile?JSON.parse(readFileSync(corpus.seedFile,'utf8')):[];
 for(const row of seedRows)putGame(db,decodeGame(row),now());
 const record=status=>{requests.push({status,...requestContext});if(!replay&&requests.length%25===0)console.log(JSON.stringify({requests:requests.length,elapsedSeconds:Math.round((Date.now()-started)/1000)}));};
 const api=replay?{configured:true,supportsExactSearch:true,async games(query,options){const key=JSON.stringify([query,!!options?.exact]);record(200);if(!(key in replay)){replayMisses.add(key);return [];}return replay[key];}}:createIGDB({onRequest:record});assert(api.configured,'IGDB credentials must be supplied privately');
 const client={configured:true,supportsExactSearch:api.supportsExactSearch&&corpus.exactFallback!==false,async games(query,options){
 const posts=typeof query==='string'?db.prepare('SELECT cp.post_id FROM game_candidates c JOIN game_candidate_posts cp ON cp.candidate_id=c.id WHERE c.query=? ORDER BY cp.post_id').all(query).map(r=>r.post_id):[];
 requestContext={query,postIds:posts,categories:[...new Set(posts.map(id=>corpus.labels[id].category))],kind:'games',exact:!!options?.exact};
 const before=requests.length;const rows=await api.games(query,options);
 if(rows.tokenReady)for(const request of requests.slice(before)){request.kind='oauth';request.postIds=[];request.categories=[];delete request.query;}
 if(Array.isArray(rows))searches.push({query,exact:!!options?.exact,rows});return rows;
 }};
 let cycles=0;
 while(cycles++<20000){
 assert(requests.length<1000,'API budget exceeded');assert(Date.now()-started<1200000,'Sample timeout');
 assert.equal(db.prepare("SELECT value FROM settings WHERE key='game_cards_visible'").get().value,'0');
 const r=db.prepare('SELECT * FROM game_runtime').get();
 const pending=db.prepare("SELECT 1 FROM game_match_state WHERE status='pending' LIMIT 1").get();
 const due=db.prepare("SELECT 1 FROM game_candidates c WHERE status IN ('pending','not_found','ambiguous','context_rejected','error') AND next_at<=? AND EXISTS(SELECT 1 FROM game_candidate_posts cp WHERE cp.candidate_id=c.id) LIMIT 1").get(now());
 if(r.auth_error)throw Error('IGDB authentication paused');
 if(!pending&&!due&&r.catalog_epoch===r.applied_epoch&&r.backfill_after>=r.backfill_max&&r.engine===ENGINE_VERSION)break;
 if(scheduleGames(jobs,now())){const job=jobs.claim('sample');assert(job);await runGameChunk(job,{queue:jobs,client,detector,now:now()});}else if(!replay)await delay(200);
 if(replay)simulatedNow+=1000;
 }
 assert(cycles<20000,'Worker did not drain');
 const finalAliases=db.prepare('SELECT a.game_id,a.normalized,g.igdb_id,g.name,g.metadata FROM game_aliases a JOIN games g ON g.id=a.game_id').all().map(a=>({...a,canonical:normalize(a.name),...JSON.parse(a.metadata)}));
 const results=corpus.articles.map(p=>{const game=primaryGame(db,p.id,{preview:true}),state=db.prepare('SELECT status,reason FROM game_match_state WHERE post_id=?').get(p.id);return {id:p.id,title:p.title,expected:corpus.labels[p.id],actual:game?.name||null,igdbId:game?.igdb_id||null,state,evidence:ruleDetector.detect(p,finalAliases),candidates:db.prepare('SELECT c.query,c.status,c.error,c.next_at,c.attempts FROM game_candidates c JOIN game_candidate_posts cp ON cp.candidate_id=c.id WHERE cp.post_id=?').all(p.id)};});
 const report={seedGames:seedRows.length,earlyPrune:!!corpus.earlyPrune,detectorFile:corpus.detectorFile||null,detectorSourceHash:corpus.detectorFile?createHash('sha256').update(readFileSync(new URL(corpus.detectorFile,import.meta.url))).digest('hex'):engineSourceHash,seedHash:corpus.seedFile?createHash('sha256').update(readFileSync(corpus.seedFile)).digest('hex'):null,measurement:replay?'recorded-response-replay':'real-igdb',replayMisses:[...replayMisses],exactFallback:corpus.exactFallback!==false,engine:ENGINE_VERSION,engineSourceHash,preRegistrationHash:corpus.preRegistrationHash,corpusHash:createHash('sha256').update(JSON.stringify(corpus)).digest('hex'),started:new Date(started).toISOString(),seconds:(Date.now()-started)/1000,cycles,visibility:0,requests:requests.length,requestTrace:requests,errors:requests.filter(r=>r.status<200||r.status>=300).length,limited:requests.filter(r=>r.status===429).length,catalog:db.prepare('SELECT igdb_id,name,metadata FROM games').all(),results,searches};
 writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({output,engine:ENGINE_VERSION,articles:results.length,cards:results.filter(r=>r.actual).length,requests:requests.length,errors:report.errors,seconds:report.seconds}));
}catch(error){writeFileSync(output+'.failure.json',JSON.stringify({requests:requests.length,requestTrace:requests,errors:requests.filter(r=>r.status<200||r.status>=300).length,reason:error.message,searches},null,2));throw error;}finally{db?.close();rmSync(dir,{recursive:true,force:true});}
