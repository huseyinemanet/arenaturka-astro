// Real worker, empty isolated DB/catalog. Labels are used only for selecting and scoring the corpus.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {createIGDB} from '../src/lib/games/igdb.mjs';
import {normalize,ruleDetector} from '../src/lib/games/detection.mjs';
import {runGameChunk,scheduleGames} from '../src/lib/games/worker.mjs';
import {primaryGame,loadArticle} from '../src/lib/games/repository.mjs';
const [sourcePath,output,fixturePath]=process.argv.slice(2);
if(!sourcePath||!output)throw Error('Usage: node --env-file=PRIVATE_ENV scripts/check-game-cards-cold-start.mjs READ_ONLY_DATABASE REPORT_JSON [FROZEN_HOLDOUT_JSON]');
assert.match(process.env.IGDB_CLIENT_SECRET||'',/^[a-zA-Z0-9]{20,100}$/);
const original=JSON.parse(readFileSync(new URL('./fixtures/game-cards-corpus.json',import.meta.url)));
const fixture=fixturePath?JSON.parse(readFileSync(resolve(fixturePath))):original;
if(fixturePath){assert.equal(Object.keys(fixture.labels).length,100);assert(Object.keys(fixture.labels).every(id=>!(id in original.labels)));assert.equal(fixture.baseline.length,100);}
const previous=fixturePath?{results:fixture.baseline}:JSON.parse(readFileSync(new URL('../docs/verification/game-cards-igdb-metrics.json',import.meta.url)));
const dir=mkdtempSync(join(tmpdir(),'arena-game-cold-start-'));process.env.DATA_DIR=dir;
let db,source;const started=Date.now(),requests=[],searches=[],snapshots=[];
try{
 ({db}=await import('../src/lib/db.mjs'));const {jobs}=await import('../src/lib/background-jobs.mjs');
 source=new DatabaseSync(resolve(sourcePath),{readOnly:true});
 db.prepare("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'validation','Validation',1)").run();
 for(const id of Object.keys(fixture.labels)){
 const p=source.prepare('SELECT p.*,c.name category FROM posts p JOIN categories c ON c.id=p.category_id WHERE p.id=?').get(Number(id));assert(p);
 db.prepare('INSERT OR IGNORE INTO categories(id,name,description,slug) VALUES(?,?,?,?)').run(p.category_id,p.category,'','test-category-'+p.category_id);
 db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,1,'published',1,1)").run(p.id,p.title,'test-'+p.id,p.content,p.excerpt,p.category_id);
 for(const t of source.prepare('SELECT t.id,t.name FROM tags t JOIN post_tags pt ON pt.tag_id=t.id WHERE pt.post_id=?').all(p.id)){
 db.prepare('INSERT OR IGNORE INTO tags(id,name,slug) VALUES(?,?,?)').run(t.id,t.name,'test-tag-'+t.id);
 db.prepare('INSERT INTO post_tags(post_id,tag_id) VALUES(?,?)').run(p.id,t.id);
 }
 }
 source.close();source=null;
 assert.equal(db.prepare('SELECT COUNT(*) n FROM games').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM game_aliases').get().n,0);
 const api=createIGDB({onRequest:status=>requests.push({status})});
 const client={configured:api.configured,async games(query){
 const rows=await api.games(query);
 if(Array.isArray(rows)){const exact=rows.filter(r=>[r.name,...(r.alternative_names||[]).map(a=>a.name)].some(n=>normalize(n)===normalize(query)));searches.push({query,exact:exact.map(r=>({id:r.id,name:r.name})),returned:rows.map(r=>({id:r.id,name:r.name}))});console.log(JSON.stringify({query,exact:exact.length,requests:requests.length}));}
 return rows;
 }};
 let cycles=0,stop='';
 while(cycles<10000&&requests.length<400){
 const r=db.prepare('SELECT * FROM game_runtime WHERE id=1').get();
 if(r.auth_error){stop='auth_error';break;}
 const pending=db.prepare("SELECT COUNT(*) n FROM game_match_state WHERE status='pending' AND next_at<=?").get(Date.now()).n;
 const due=db.prepare("SELECT COUNT(*) n FROM game_candidates WHERE status IN ('pending','not_found','error') AND next_at<=? AND EXISTS(SELECT 1 FROM game_candidate_posts cp WHERE cp.candidate_id=game_candidates.id)").get(Date.now()).n;
 if(!pending&&r.engine&&r.catalog_epoch===r.applied_epoch&&r.backfill_after>=r.backfill_max&&!due){stop='first_pass_quiescent';break;}
 if(!pending&&r.catalog_epoch===r.applied_epoch&&r.next_api_at>Date.now()){await delay(Math.min(1000,r.next_api_at-Date.now()));continue;}
 if(!scheduleGames(jobs)){await delay(100);continue;}
 const job=jobs.claim('cold-start-validation');assert(job);await runGameChunk(job,{queue:jobs,client});assert.equal(jobs.get(job.id).status,'succeeded');cycles++;
 if(cycles%50===0)snapshots.push({cycles,requests:requests.length,games:db.prepare('SELECT COUNT(*) n FROM games').get().n});
 }
 assert.equal(stop,'first_pass_quiescent','Run must drain all currently due work');
 const results=Object.entries(fixture.labels).map(([id,expected])=>{
 const article=loadArticle(db,Number(id)),game=primaryGame(db,Number(id),{preview:true}),state=db.prepare('SELECT * FROM game_match_state WHERE post_id=?').get(Number(id));
 assert.equal(primaryGame(db,Number(id)),null);
 const previousRow=previous.results.find(r=>r.id===Number(id));
 const hashInput={id:article.id,title:article.title,content:article.content,excerpt:article.excerpt,category:article.category,tags:article.tags};
 const sha256=createHash('sha256').update(JSON.stringify(hashInput)).digest('hex');assert.equal(sha256,previousRow.sha256,'Corpus changed');
 return {id:Number(id),title:article.title,sha256,expected,expectedId:previousRow.expectedId,actual:game?.name||null,actualId:game?.igdb_id||null,correct:game&&expected?(previousRow.expectedId?game.igdb_id===previousRow.expectedId:normalize(game.name)===normalize(expected)):false,status:state.status,reason:state.reason,evidence:ruleDetector.detect(article,db.prepare('SELECT game_id,normalized FROM game_aliases').all()),candidates:db.prepare('SELECT c.query,c.status,c.error,c.attempts,c.failures,c.next_at,c.game_id FROM game_candidates c JOIN game_candidate_posts cp ON cp.candidate_id=c.id WHERE cp.post_id=?').all(Number(id))};
 });
 const matched=results.filter(r=>r.actualId),wrong=matched.filter(r=>!r.correct),eligible=results.filter(r=>r.expected),catalog=db.prepare('SELECT id,igdb_id,name FROM games').all();
 const report={fixture:fixturePath||'original',fixtureHash:createHash('sha256').update(JSON.stringify(fixture)).digest('hex'),runtimeHashes:Object.fromEntries(['detection.mjs','worker.mjs','igdb.mjs','repository.mjs'].map(name=>[name,createHash('sha256').update(readFileSync(new URL('../src/lib/games/'+name,import.meta.url))).digest('hex')])),date:new Date().toISOString(),method:'Fresh SQLite database, zero games/aliases, real queue and worker, actual IGDB calls; no labels used to seed discovery. First currently-due pass only; future retry deadlines not advanced.',durationMs:Date.now()-started,stop,cycles,total:results.length,eligible:eligible.length,shown:matched.length,correct:matched.length-wrong.length,wrong:wrong.length,eligibleCoverage:(matched.length-wrong.length)/eligible.length,statusCounts:Object.fromEntries(['matched','ambiguous','unmatched'].map(s=>[s,results.filter(r=>r.status===s).length])),requests:{total:requests.length,errors:requests.filter(r=>r.status!==200).length,limited:requests.filter(r=>r.status===429).length},visible:db.prepare("SELECT value FROM settings WHERE key='game_cards_visible'").get().value,localAliases:db.prepare("SELECT COUNT(*) n FROM game_aliases WHERE source='local_verified'").get().n,candidateStates:db.prepare('SELECT status,COUNT(*) n FROM game_candidates GROUP BY status').all(),catalog,searches,snapshots,results};
 writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,catalog:undefined,searches:undefined,snapshots:undefined,results:undefined}));
}finally{source?.close();db?.close();rmSync(dir,{recursive:true,force:true});}
