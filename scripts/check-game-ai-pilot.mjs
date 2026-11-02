// Explicit local, isolated regression pilot. Expected labels never reach either provider.
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [sourcePath,output,mode='ai']=process.argv.slice(2);assert(sourcePath&&output&&['ai','rules'].includes(mode));
const labels=JSON.parse(readFileSync('docs/verification/game-rules5-holdout100-labels.json','utf8')).articles;
const articles=JSON.parse(readFileSync(sourcePath,'utf8'));assert.equal(articles.length,100);assert(articles.every(p=>labels.some(l=>l.id===p.id)));
const dir=mkdtempSync(join(tmpdir(),'arena-ai-pilot-'));process.env.DATA_DIR=dir;delete process.env.ARENA_SCHEMA_PREPARED;
const {db}=await import('../src/lib/db.mjs');const {jobs}=await import('../src/lib/background-jobs.mjs');
const {runGameChunk}=await import('../src/lib/games/worker.mjs');const {nextAI,aiStats}=await import('../src/lib/games/ai-worker.mjs');
const {createIGDB}=await import('../src/lib/games/igdb.mjs');const {createOpenAI}=await import('../src/lib/games/openai.mjs');
let http=0,aiHttp=0,last=0,virtual=Date.now();const started=Date.now();
const igdb=createIGDB({fetcher:async(...args)=>{await delay(Math.max(0,550-(Date.now()-last)));last=Date.now();http++;return fetch(...args);}});
const ai=createOpenAI({fetcher:async(...args)=>{aiHttp++;return fetch(...args);}});
try{
 db.prepare("INSERT INTO members(id,login,display_name,registered_at) VALUES(1,'pilot','Pilot',1)").run();
 let tag=0;for(const p of articles){db.prepare('INSERT OR IGNORE INTO categories VALUES(?,?,?,?)').run(p.category_id,p.category,'','pilot-'+p.category_id);db.prepare("INSERT INTO posts(id,title,slug,content,excerpt,category_id,author_id,status,created_at,updated_at) VALUES(?,?,?,?,?,?,1,'published',1,1)").run(p.id,p.title,'pilot-'+p.id,p.content,p.excerpt||'',p.category_id);for(const name of p.tags){const n=name.toLowerCase();db.prepare('INSERT OR IGNORE INTO tags(id,name,normalized,letter,source_usage_count,created_at) VALUES(?,?,?,?,0,1)').run(++tag,name,n,name[0]);const t=db.prepare('SELECT id FROM tags WHERE normalized=?').get(n);db.prepare('INSERT OR IGNORE INTO post_tags VALUES(?,?)').run(p.id,t.id);}}
 db.prepare('UPDATE game_ai_runtime SET enabled=?').run(mode==='ai'?1:0);
 let cycles=0;for(;cycles<10000;cycles++){
 assert(http<900&&aiHttp<=100);assert(Date.now()-started<1200000);assert.equal(db.prepare("SELECT value FROM settings WHERE key='game_cards_visible'").get().value,'0');
 const r=db.prepare('SELECT * FROM game_runtime').get();
 const pending=db.prepare("SELECT 1 FROM game_match_state WHERE status='pending'").get();
 const due=db.prepare("SELECT 1 FROM game_candidates c WHERE status IN ('pending','error','not_found','ambiguous','context_rejected') AND next_at<=? AND EXISTS(SELECT 1 FROM game_candidate_posts cp WHERE cp.candidate_id=c.id)").get(virtual);
 if(!pending&&!due&&!nextAI(db,virtual)&&r.engine&&r.applied_epoch===r.catalog_epoch&&r.backfill_after>=r.backfill_max)break;
 const j=jobs.enqueue('maintenance','game-cycle'),job=jobs.claim('pilot');assert(job&&job.id===j.id);await runGameChunk(job,{queue:jobs,client:igdb,aiClient:ai,now:virtual});virtual+=15000;
 if(cycles%50===0)console.log(JSON.stringify({cycles,igdbRequests:http,aiRequests:aiHttp}));
 }
 const results=articles.map(p=>{const actual=db.prepare("SELECT g.igdb_id FROM post_games pg JOIN games g ON g.id=pg.game_id WHERE pg.post_id=?").get(p.id)?.igdb_id||null;const expected=labels.find(l=>l.id===p.id);return {id:p.id,title:p.title,eligible:expected.eligible,expected:expected.expectedIds,actual,correct:actual?expected.eligible&&expected.expectedIds.includes(actual):false,state:db.prepare('SELECT status,reason FROM game_match_state WHERE post_id=?').get(p.id),ai:db.prepare('SELECT status,result,error FROM game_ai_runs WHERE post_id=? ORDER BY content_version DESC LIMIT 1').get(p.id)};});
 const correct=results.filter(r=>r.correct).length,wrong=results.filter(r=>r.actual&&!r.correct).length,eligible=results.filter(r=>r.eligible).length;
 const report={mode,model:'gpt-6-luna',sample:'Previously used Rules-5 holdout; development regression, not independent',articles:100,eligible,correct,wrong,coverage:correct/eligible,aiRequests:aiHttp,igdbRequests:http,spend:aiStats(db),catalog:db.prepare('SELECT COUNT(*) n FROM games').get().n,seconds:(Date.now()-started)/1000,corpusHash:createHash('sha256').update(JSON.stringify(articles.map(p=>[p.id,p.title,p.content,p.tags]))).digest('hex'),results};
 writeFileSync(output,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({...report,results:undefined}));
}finally{db.close();rmSync(dir,{recursive:true,force:true});}
